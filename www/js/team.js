import { PITCH, PLAYER, FIELD, shotScale } from './config.js';
import { FORMATIONS, MENTALITIES, PASSING } from './tactics.js';
import { Player } from './player.js';

const CY = PITCH.width / 2;
// Líneas y porterías del campo en juego (el grande o el de entrenamiento, centrado en el estadio).
const F = FIELD;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const MARK_ZONE = 14;     // un jugador marca a un rival que esté a menos de esto de su sitio en el esquema
const TIRED_PENALTY = 8;  // metros «de más» para ir a presionar que cuenta un jugador agotado
const HUMAN_PRESS = 12;   // si tú estás a menos de esto del rival con balón, la IA te deja presionarle a ti
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
// El portero en su área se impone a los jugadores de campo.
export const KEEPER_BOX = {
  looseSpeed: 9,      // un balón suelto en el área más lento que esto (m/s) es del portero…
  looseRange: 16,     // …si está a menos de esto de él
  fastRunner: 5.5,    // …salvo que un rival vaya a por él a más de esto (m/s) y llegue antes
  oneOnOne: 12,       // rival solo con balón en el área a menos de esto de la portería: va a por el balón
  approach: 12,       // rival solo a menos de esto fuera del área: le sale al paso…
  gap: 4,             // …quedándose a esto de él (y siempre dentro del área)
  cover: 5,           // un defensa a menos de esto del rival, y entre él y la portería, le encara
};

export class Team {
  constructor(cfg, dir) {
    this.name = cfg.name;
    this.color = cfg.color;
    this.gkColor = cfg.gkColor || '#3c3c3c';
    this.formation = cfg.formation || '4-4-2';
    this.mentality = cfg.mentality || 'equilibrada';
    this.passing = cfg.passing || 'mixto';
    this.dir = dir;           // +1 ataca hacia la derecha (x = FIELD.x1), -1 hacia la izquierda (FIELD.x0)
    this.score = 0;
    this.skill = cfg.skill ?? 1;
    this.cpu = cfg.cpu ?? true;
    // Estrategia de «pressing» (aún sin opción en el menú): un segundo jugador presiona al rival
    // con balón, a cambio de más desgaste.
    this.pressing = cfg.pressing ?? false;
    this.players = FORMATIONS[this.formation].map((s, i) => new Player(this, i, s));
    this.players.forEach(p => (p.skill = this.cpu ? this.skill : 1));
    this.opponent = null;
    this.thinkT = 0;
  }

  setFormation(name) {
    this.formation = name;
    // Por el número de cada jugador (en el entrenamiento no están todos).
    for (const p of this.players) { const s = FORMATIONS[name][p.index]; p.slot = s; p.role = s.role; }
  }

  get ownGoalX() { return this.dir > 0 ? F.x0 : F.x1; }
  get oppGoalX() { return this.dir > 0 ? F.x1 : F.x0; }
  get gk() { return this.players[0]; }
  get tactic() { return MENTALITIES[this.mentality]; }
  get passStyle() { return PASSING[this.passing]; }

  // Progreso de una x en el sentido de ataque (0 = propia portería, 1 = rival).
  progress(x) { return this.dir > 0 ? (x - F.x0) / F.length : (F.x1 - x) / F.length; }
  xFromProgress(d) { return this.dir > 0 ? F.x0 + d * F.length : F.x1 - d * F.length; }
  yFromWidth(w) { return this.dir > 0 ? F.y0 + (1 - w) * F.width : F.y0 + w * F.width; }

  // Posición en la formación según dónde esté el balón.
  homePos(p, ball, inPossession, kickoff = false) {
    const s = p.slot;
    if (kickoff) {
      // Saque de centro: cada uno en su sitio del esquema, pero más cerca del centro del campo.
      const d = Math.min(0.44, 0.2 + s.d * 0.3);
      return { x: this.xFromProgress(d), y: this.yFromWidth(0.5 + (s.w - 0.5) * 0.9) };
    }
    // La forma del equipo sigue la ZONA del balón (con algo de retraso), no cada pase:
    // así nadie corre de un lado a otro con cada balón largo.
    const zone = this.zone || ball;
    const pb = this.progress(zone.x), pbReal = this.progress(ball.x), push = this.tactic.push;
    // Cada línea sigue al balón a su manera: la defensa se mueve poco, el medio campo más.
    const shift = p.role === 'DF' ? 0.3 : p.role === 'FW' ? 0.4 : 0.45;
    // Con el balón el equipo se estira (más distancia entre líneas); sin él, se junta algo, sin apelotonarse.
    const len = inPossession ? 0.62 : 0.47;
    let d = 0.5 + (s.d - 0.45) * len + (pb - 0.5) * shift + push + (inPossession ? 0.05 : -0.03);
    // Atacando, la defensa se queda en su campo.
    if (inPossession && p.role === 'DF') d = Math.min(d, 0.47 + push);
    // Defendiendo, la defensa se queda por detrás del balón y el medio campo, como mucho, a su altura…
    if (!inPossession && p.role === 'DF') d = Math.min(d, pbReal - 0.03);
    if (!inPossession && p.role === 'MF') d = Math.min(d, pbReal + 0.04);
    // …y los delanteros esperan cerca del medio campo para salir a la contra.
    if (!inPossession && p.role === 'FW') d = Math.max(d, 0.4 + push * 0.5);
    d = clamp(d, 0.05, 0.93);
    // A lo ancho: con el balón se abren hasta las bandas (dan opciones de pase); sin él, se cierran algo.
    const spread = inPossession ? 1.3 : 0.85;
    let y = this.yFromWidth(clamp(0.5 + (s.w - 0.5) * spread, 0.05, 0.95));
    y += (zone.y - y) * (inPossession ? 0.08 : 0.18);
    return { x: this.xFromProgress(d), y: clamp(y, F.y0 + 2, F.y1 - 2) };
  }

  nearestTo(x, y, filter = () => true) {
    let best = null, bd = Infinity;
    for (const p of this.players) {
      if (!filter(p)) continue;
      const d = dist(p.x, p.y, x, y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // ---------- IA ----------

  updateAI(match, dt) {
    const ball = match.ball;
    const owner = ball.owner;
    const inPossession = owner ? owner.team === this : ball.lastTouch?.team === this;
    const restart = match.state !== 'play';
    // Zona del balón con retraso (~1 s); en los saques, al momento.
    if (!this.zone || restart) this.zone = { x: ball.x, y: ball.y };
    else { const k = Math.min(1, dt / 1.0); this.zone.x += (ball.x - this.zone.x) * k; this.zone.y += (ball.y - this.zone.y) * k; }

    // Quién va a por el balón.
    // Sin balón de nadie: el más cercano (si eres tú, la IA no va). Con un rival en posesión,
    // solo UNO le presiona; los demás cubren a los rivales libres. Si tú ya vas a por él
    // (estás cerca del poseedor), ningún compañero de la IA se suma a tu lucha.
    // Excepciones: cerca de la propia portería un segundo jugador tapa el tiro (sin entrar), y con
    // la estrategia de «pressing» (this.pressing) un segundo jugador presiona de verdad, a cambio
    // de más desgaste.
    const pred = predictBall(ball, 0.35);
    // Un jugador cansado deja la presión a un compañero más fresco que esté casi igual de cerca
    // (cuenta como si estuviera hasta TIRED_PENALTY metros más lejos). Tú cuentas tal cual.
    const cost = p => dist(p.x, p.y, pred.x, pred.y) + (p.human ? 0 : (1 - (p.stamina ?? 1)) * TIRED_PENALTY);
    const byDist = this.players
      .filter(p => !p.isGK && p.state === 'normal')
      .sort((a, b) => cost(a) - cost(b));
    const aiByDist = byDist.filter(p => !p.human);
    const chasers = new Set();
    let firstChaser = null;          // el que presiona y entra al balón
    let secondPresser = null;        // con pressing, el segundo que también presiona
    let contain = null;              // el que cierra el camino a portería mientras presionas tú
    const keeperHolds = owner && owner.isGK && !owner.mustPass;
    // Cerca de la propia portería se defiende entre dos: uno al balón y otro tapando el tiro.
    const danger = owner && owner.team !== this && this.progress(ball.x) < 0.3;
    if (!restart && owner?.team !== this && !keeperHolds) {
      const human = owner && byDist.find(p => p.human && dist(p.x, p.y, owner.x, owner.y) < HUMAN_PRESS);
      if (!owner) {
        if (byDist[0] && !byDist[0].human) chasers.add(firstChaser = byDist[0]);
      } else {
        const ai = [...aiByDist];
        firstChaser = human || ai.shift();
        if (firstChaser && !firstChaser.human) chasers.add(firstChaser);
        // Si tú presionas desde detrás (no estás entre él y nuestra portería), un compañero le
        // cierra el camino a portería sin entrarle (contención): el que esté más a mano por delante.
        if (human && !danger && !this.pressing) {
          const gx = this.ownGoalX;
          const goalSide = q => dist(q.x, q.y, gx, CY) < dist(owner.x, owner.y, gx, CY);
          if (!goalSide(human)) {
            const c = ai.filter(goalSide).sort((a, b) => dist(a.x, a.y, owner.x, owner.y) - dist(b.x, b.y, owner.x, owner.y))[0];
            if (c) { chasers.add(c); ai.splice(ai.indexOf(c), 1); contain = c; }
          }
        }
        if (this.pressing && ai.length) chasers.add(secondPresser = ai.shift());
        if (danger && ai.length) chasers.add(ai.shift());
      }
    }
    const opp = this.opponent;
    const offLine = this.offsideLine(ball);

    // Apoyo al compañero que lleva el balón (uno solo, el más cercano que no esté ya en una tarea).
    let support = null;
    if (!restart && owner && owner.team === this && !owner.isGK) {
      support = this.nearestTo(owner.x, owner.y, p => p !== owner && !p.isGK && !p.human && !chasers.has(p) && p.state === 'normal');
    }
    // Marcajes: sin el balón, se cubre a los rivales libres. Primero los más peligrosos (cerca de
    // nuestra portería y del balón, que son las opciones de pase del que lo lleva); a cada uno va el
    // compañero libre que lo tenga más a mano desde su sitio en el esquema. Los delanteros no
    // bajan a marcar. El que lleva el balón ya lo presiona otro (o tú).
    const marks = new Map();
    if (!restart && !inPossession) {
      const markers = this.players.filter(p => !p.isGK && p.role !== 'FW' && !chasers.has(p) && !p.human && p.state === 'normal');
      const homes = new Map(markers.map(p => [p, this.homePos(p, ball, false)]));
      const gx = this.ownGoalX;
      const threat = o => dist(o.x, o.y, gx, CY) + 0.5 * dist(o.x, o.y, ball.x, ball.y);
      const free = opp.players.filter(o => !o.isGK && o !== owner).sort((a, b) => threat(a) - threat(b));
      for (const o of free) {
        // Un rival cerca del balón se cubre aunque esté algo más lejos de la zona de cada uno.
        const zone = MARK_ZONE + (dist(o.x, o.y, ball.x, ball.y) < 20 ? 4 : 0);
        let best = null, bd = zone;
        for (const p of markers) {
          if (marks.has(p)) continue;
          const h = homes.get(p), d = dist(o.x, o.y, h.x, h.y);
          if (d < bd) { bd = d; best = p; }
        }
        if (best) marks.set(best, o);
      }
    }

    // Saque de centro: todos esperan quietos; tras el silbato, solo quien saca juega el balón.
    if (match.state === 'kickoff') {
      for (const p of this.players) {
        if (p.human) continue;
        if (match.whistled && p === match.restartTaker && owner === p && match.restartWait <= -match.kickDelay) this.carrierAI(match, p, dt);
        else { p.mx = p.my = 0; }
      }
      return;
    }

    for (const p of this.players) {
      if (p.human || p.state !== 'normal') continue;
      if (p === match.restartTaker || match.outActors?.has(p)) { p.mx = p.my = 0; continue; }
      if (p.isGK) { this.keeperAI(match, p, dt); continue; }
      if (owner === p) { this.carrierAI(match, p, dt); continue; }

      if (chasers.has(p)) {
        const t = owner ? 0.2 : clamp(dist(p.x, p.y, ball.x, ball.y) / 8, 0, 0.8);
        const target = predictBall(ball, t);
        const cover = p !== firstChaser && p !== secondPresser;
        if (owner) {
          // Se coloca entre el poseedor y su portería; el segundo, más atrás, tapando el tiro.
          const gx = this.ownGoalX;
          const k = (p === contain ? 6 : cover ? 3.5 : 1.2) / (dist(owner.x, owner.y, gx, CY) || 1);
          target.x = owner.x + (gx - owner.x) * k;
          target.y = owner.y + (CY - owner.y) * k;
          // Con pressing, el segundo cierra por el lado contrario al primero (le quita la salida).
          if (p === secondPresser && firstChaser) {
            target.x = owner.x + (owner.x - firstChaser.x) * 0.6;
            target.y = owner.y + (owner.y - firstChaser.y) * 0.6;
          }
        }
        p.moveTo(target.x, target.y, 1, 0.1);
        // La IA entra al balón si lo tiene cerca (con más decisión cerca de su portería).
        if (owner && !owner.mustPass && !cover && dist(p.x, p.y, ball.x, ball.y) < 2.2 && Math.random() < dt * (danger ? 1.8 : 0.8) * p.skill) {
          p.faceTo(ball.x, ball.y);
          p.slide();
        }
        continue;
      }

      const home = this.homePos(p, ball, inPossession);
      // Desmarques de los delanteros cuando tenemos el balón.
      if (inPossession && p.role === 'FW' && owner) {
        home.x += this.dir * 4 * Math.sin(match.time * 0.7 + p.index);
      }
      // Apoyo: el compañero más cercano al que lleva el balón se le ofrece para un pase corto.
      if (p === support) {
        const sp = this.supportSpot(owner, opp);
        home.x = sp.x; home.y = sp.y;
      }
      // Marcaje por zonas: sin el balón, cada uno vigila al rival que entra en su zona,
      // colocándose entre él y la portería, sin abandonar del todo su sitio en el esquema.
      const mk = marks.get(p);
      if (mk) {
        const gx = this.ownGoalX, gl = dist(mk.x, mk.y, gx, CY) || 1;
        const side = Math.min(2.8, gl * 0.5);
        const tx = mk.x + (gx - mk.x) / gl * side, ty = mk.y + (CY - mk.y) / gl * side;
        home.x += (tx - home.x) * 0.7; home.y += (ty - home.y) * 0.7;
      }
      // Fuera de juego: en campo rival no se adelanta más allá del penúltimo defensor (o del balón).
      if (p.role !== 'GK' && this.progress(home.x) > 0.5 && this.progress(home.x) > offLine - 1 / F.length) {
        home.x = this.xFromProgress(Math.max(0.5, offLine - 1 / F.length));
      }
      // Sin prisa, anda: corre solo si se ha quedado descolocado o la jugada está cerca.
      const dHome = dist(p.x, p.y, home.x, home.y), dBall = dist(p.x, p.y, ball.x, ball.y);
      let urgency = 0.3 + 0.55 * clamp((dHome - 4) / 6, 0, 1);
      // Cerca de la jugada se activa: trotando suave si su equipo tiene el balón (salvo delanteros).
      if (dBall < 12) urgency = Math.max(urgency, inPossession && p.role !== 'FW' ? 0.45 : 0.6);
      // Al perder el balón, quien está en campo rival por delante de él vuelve corriendo;
      // ya en su campo, anda o trota según dónde esté la jugada.
      const prog = this.progress(p.x);
      if (!inPossession && prog > 0.5 && prog > this.progress(ball.x)) { urgency = 0.95; p.resting = false; }
      // Lejos de la jugada se conforma con estar cerca de su sitio: si se ha parado,
      // no vuelve a moverse hasta que su sitio se le aleja bastante.
      if (p.resting && dBall > 18 && dHome < 5) { p.mx = p.my = 0; p.faceTo(ball.x, ball.y); continue; }
      p.resting = p.moveTo(home.x, home.y, urgency, dBall > 20 ? 3 : 1.5) < (dBall > 20 ? 3 : 1.5);
      if (Math.hypot(p.mx, p.my) < 0.05) p.faceTo(ball.x, ball.y);
    }
  }

  // Dónde ofrecerse para un pase corto al que lleva el balón: en diagonal hacia delante, a unos
  // 9 m, por el lado con menos rivales.
  supportSpot(owner, opp) {
    const fwd = this.dir;
    let best = null, bestScore = -Infinity;
    for (const side of [-1, 1]) {
      const x = clamp(owner.x + fwd * 6, F.x0 + 3, F.x1 - 3), y = clamp(owner.y + side * 7, F.y0 + 3, F.y1 - 3);
      let free = 99;
      for (const o of opp.players) free = Math.min(free, dist(o.x, o.y, x, y));
      const score = free - Math.abs(y - CY) * 0.05;
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
    return best;
  }

  carrierAI(match, p, dt) {
    const ball = match.ball;
    p.thinkT = (p.thinkT || 0) - dt;
    const opp = this.opponent;
    const gx = this.oppGoalX;
    const dGoal = dist(p.x, p.y, gx, CY);
    const nearOpp = opp.nearestTo(p.x, p.y);
    const pressure = nearOpp ? dist(nearOpp.x, nearOpp.y, p.x, p.y) : 99;

    // El balón va a toques: si se le ha ido un poco, primero lo alcanza (sin decidir nada aún).
    const dBall = dist(p.x, p.y, ball.x, ball.y);
    if (!p.mustPass && dBall > PLAYER.kickReach) {
      const t = Math.min(0.4, dBall / 8);
      p.moveTo(ball.x + ball.vx * t, ball.y + ball.vy * t, 1, 0.05);
      return;
    }

    if (p.thinkT <= 0 || p.mustPass) {
      p.thinkT = 0.22 + (1 - p.skill) * 0.4 + Math.random() * 0.15;

      if (p.mustPass && match.restartWait > 0) return;

      // Chut.
      const angleOk = Math.abs(p.y - CY) < dGoal * 0.9;
      const ss = shotScale();                       // en el campo pequeño, distancias de tiro más cortas
      if (dGoal < 26 * ss && angleOk && !p.mustPass) {
        const chance = dGoal < 14 * ss ? 0.85 : dGoal < 20 * ss ? 0.45 : 0.18;
        if (Math.random() < chance + (pressure < 2 ? 0.2 : 0)) return this.shoot(match, p);
      }

      // Pase.
      const pass = this.bestPass(match, p, pressure);
      if (pass && (p.mustPass || pressure < 3.5 || pass.score > 1.3 || Math.random() < 0.1)) {
        p.passTo(ball, pass.x, pass.y, pass.lofted);
        match.onKick(p, pass.lofted ? 'loft' : 'ground');
        return;
      }
      if (p.mustPass) {
        // Sin opciones claras: balón largo hacia delante.
        const tx = p.x + this.dir * Math.min(30, F.length * 0.4), ty = CY + (Math.random() - 0.5) * Math.min(30, F.width * 0.8);
        p.passTo(ball, clamp(tx, F.x0 + 5, F.x1 - 5), ty, true);
        match.onKick(p, 'loft');
        return;
      }
    }

    // Conducción: hacia la portería esquivando rivales.
    let dx = gx - p.x, dy = CY - p.y;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    for (const o of opp.players) {
      const ox = o.x - p.x, oy = o.y - p.y;
      const od = Math.hypot(ox, oy);
      if (od < 6 && od > 0.01 && ox * dx + oy * dy > -1) {
        const w = (6 - od) / 6 * 1.4;
        dx -= (ox / od) * w; dy -= (oy / od) * w;
      }
    }
    // Lejos de la portería, prefiere avanzar por su carril.
    if (dGoal > 35) dy *= 0.5;
    if (p.y < F.y0 + 3) dy = Math.abs(dy) + 0.5;
    if (p.y > F.y1 - 3) dy = -Math.abs(dy) - 0.5;
    const l = Math.hypot(dx, dy) || 1;
    p.mx = dx / l; p.my = dy / l;
  }

  shoot(match, p) {
    const ball = match.ball;
    const gx = this.oppGoalX;
    const keeper = this.opponent.gk;
    // Apunta al palo más alejado del portero, pero no siempre a la escuadra:
    // a veces el tiro va más centrado, y cuanto más lejos, más se desvía.
    const side = keeper.y > CY ? -1 : 1;
    const dShot = dist(p.x, p.y, gx, CY);
    const err = (1.4 - p.skill) * (Math.random() - 0.5) * 4 + (Math.random() - 0.5) * dShot * 0.12;
    const ty = CY + side * (F.goalWidth / 2 - 0.6 - Math.random() * Math.min(2, F.goalWidth / 4)) + err;
    const dGoal = dist(p.x, p.y, gx, ty);
    const power = clamp(0.75 + dGoal / 60 + Math.random() * 0.1, 0.75, 1);
    p.kick(ball, gx - p.x, ty - p.y, power, 'ground', (Math.random() - 0.5) * 4);
    match.onKick(p, 'shot');
  }

  // Línea del fuera de juego para este equipo: el penúltimo rival (normalmente el último defensa)
  // o el balón, si está más adelantado. En progreso 0..1 hacia la portería rival.
  offsideLine(ball) {
    const deep = this.opponent.players.map(q => this.progress(q.x)).sort((a, b) => b - a);
    return Math.max(this.progress(ball.x), deep[1] ?? 1);
  }

  bestPass(match, p, pressure) {
    const opp = this.opponent;
    const style = this.passStyle;
    const myProg = this.progress(p.x);
    const offLine = this.offsideLine(match.ball);
    let best = null;
    for (const t of this.players) {
      if (t === p || t.state !== 'normal') continue;
      // No se la pasa a un compañero en fuera de juego (salvo en un saque de banda, córner o puerta).
      if (!p.restartKick && this.progress(t.x) > 0.5 && this.progress(t.x) > offLine + 0.3 / F.length) continue;
      if (t.isGK && pressure > 2 && myProg > 0.2) continue;
      const lead = 0.6;
      const tx = clamp(t.x + t.vx * lead, F.x0 + 1, F.x1 - 1);
      const ty = clamp(t.y + t.vy * lead, F.y0 + 1, F.y1 - 1);
      const d = dist(p.x, p.y, tx, ty);
      if (d < 6 || d > style.maxDist) continue;

      let free = 99;
      for (const o of opp.players) free = Math.min(free, dist(o.x, o.y, tx, ty));
      if (free < 2) continue;

      const blocked = opp.players.some(o => segDist(o.x, o.y, p.x, p.y, tx, ty) < 1.6 &&
        dist(o.x, o.y, p.x, p.y) > 1);
      const lofted = blocked || d > 30;
      if (lofted && d < 14) continue;

      const gain = (this.progress(tx) - myProg) * F.length;
      let score = gain / 20 * (0.6 + this.tactic.risk) + Math.min(free, 8) / 8 - d / 60;
      score += style.longBias * d / 30;
      if (lofted) score -= 0.35;
      if (gain < -10) score -= 0.5;
      if (!best || score > best.score) best = { x: tx, y: ty, lofted, score, target: t };
    }
    return best;
  }

  // ¿Llega el rival con balón sin ningún defensa cerca entre él y la portería?
  strikerAlone(o) {
    const po = this.progress(o.x);
    return !this.players.some(q => !q.isGK && q.state === 'normal' &&
      dist(q.x, q.y, o.x, o.y) < KEEPER_BOX.cover && this.progress(q.x) <= po + 1 / F.length);
  }

  // El punto más cercano dentro del área propia (el portero no sale de ella al encarar).
  keepInBox(x, y) {
    const d = clamp((x - this.ownGoalX) * this.dir, 0.5, F.boxDepth - 0.6);
    return { x: this.ownGoalX + this.dir * d, y: clamp(y, CY - F.boxWidth / 2 + 0.6, CY + F.boxWidth / 2 - 0.6) };
  }

  // El portero corre a por el balón a toda velocidad.
  keeperRush(k, x, y) {
    const dx = x - k.x, dy = y - k.y, d = Math.hypot(dx, dy) || 1;
    k.mx = dx / d; k.my = dy / d;
    k.sprinting = true;
    k.faceTo(x, y);
  }

  keeperAI(match, k, dt) {
    const ball = match.ball;
    k.sprinting = false;
    const gx = this.ownGoalX;
    const dir = this.dir;

    if (ball.owner === k) {
      // Saca de mano tras un momento.
      k.holdT = (k.holdT || 0) + dt;
      k.mx = k.my = 0;
      if (k.holdT > 1.2) {
        k.holdT = 0;
        const pass = this.bestPass(match, k, 99);
        if (pass && Math.random() < 0.6) {
          k.passTo(ball, pass.x, pass.y, pass.lofted);
        } else {
          k.passTo(ball, this.xFromProgress(0.6), CY + (Math.random() - 0.5) * Math.min(36, F.width * 0.7), true);
        }
        ball.z = 1;
        match.onKick(k, 'loft');
      }
      return;
    }

    const bd = dist(ball.x, ball.y, gx, CY);
    let tx = gx + dir * clamp(1 + bd * 0.05, 1, 4.5);
    let ty = CY + clamp((ball.y - CY) * 0.45, -3.4, 3.4);

    // ¿Viene un tiro?
    // Tiempo de reacción: tarda un instante en leer el tiro.
    const towards = ball.vx * dir < -4 && ball.age > 0.12 / k.skill;
    if (towards && !ball.owner) {
      const t = (k.x - ball.x) / ball.vx;
      if (t > 0 && t < 1.6) {
        const py = ball.y + ball.vy * t;
        if (Math.abs(py - CY) < F.goalWidth / 2 + 1.5) {
          ty = py;
          if (Math.abs(py - k.y) > 1.1 && t < 0.6 && k.state === 'normal') {
            k.dive(Math.sign(py - k.y), clamp(Math.abs(py - k.y) / Math.max(t, 0.15), 3, 9));
            return;
          }
        }
      }
    }

    // En su área manda el portero (ver KEEPER_BOX).
    const inBox = this.progress(ball.x) < F.boxDepth / F.length && Math.abs(ball.y - CY) < F.boxWidth / 2;
    // Balón suelto y flojo en el área: es suyo y sale a por él, salvo que un rival vaya ya lanzado
    // a por el balón y llegue antes.
    const bSpeed = Math.hypot(ball.vx, ball.vy);
    if (!ball.owner && inBox && ball.z < 1.5 && bSpeed < KEEPER_BOX.looseSpeed) {
      const myD = dist(k.x, k.y, ball.x, ball.y);
      const myT = myD / (PLAYER.speed * 1.1);
      const beaten = this.opponent.players.some(o => {
        if (o.state !== 'normal') return false;
        const od = dist(o.x, o.y, ball.x, ball.y);
        const ov = Math.hypot(o.vx, o.vy);
        const toward = od > 0.01 ? ((ball.x - o.x) * o.vx + (ball.y - o.y) * o.vy) / (od * (ov || 1)) : 1;
        const fast = ov > KEEPER_BOX.fastRunner && toward > 0.8;
        return fast && od / ov < myT - 0.15;
      });
      if (!beaten && myD < KEEPER_BOX.looseRange) return this.keeperRush(k, ball.x, ball.y);
    }
    // Un rival se acerca solo con el balón (sin defensas que le encaren): el portero le sale al paso
    // por la línea entre el balón y el centro de la portería, sin salir del área. Cuanto más se
    // acerca, más portería tapa. Si ya está cerca dentro del área, va a por el balón (uno contra uno;
    // en el área, si llega, se lo queda: ver match.js). Con defensas encarándole, se queda en su sitio.
    const owner = ball.owner;
    if (owner && owner.team === this.opponent && this.strikerAlone(owner)) {
      const od = dist(ball.x, ball.y, gx, CY);
      if (inBox && od < KEEPER_BOX.oneOnOne) {
        const p = this.keepInBox(ball.x, ball.y);
        return this.keeperRush(k, p.x, p.y);
      }
      if (od < F.boxDepth + KEEPER_BOX.approach) {
        const out = Math.max(1, od - KEEPER_BOX.gap);
        const p = this.keepInBox(gx + (ball.x - gx) / od * out, CY + (ball.y - CY) / od * out);
        tx = p.x; ty = p.y;
      }
    }
    k.moveTo(tx, ty, 1, 0.15);
    if (Math.hypot(k.mx, k.my) < 0.05) k.faceTo(ball.x, ball.y);
  }
}

export function predictBall(ball, t) {
  if (ball.owner) return { x: ball.x + ball.owner.vx * t, y: ball.y + ball.owner.vy * t };
  return { x: ball.x + ball.vx * t * 0.85, y: ball.y + ball.vy * t * 0.85 };
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
