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
    // Atacando, la defensa se queda en su campo (sin pasar de unos 42 m de su portería).
    if (inPossession && p.role === 'DF') d = Math.min(d, 0.40 + push);
    if (!inPossession) {
      // Defendiendo, la línea de defensa va según el balón: en el borde del área si el balón está en
      // nuestro tercio (~17 m), a ~26 m con el balón en el centro y a ~35 m en campo rival. La
      // mentalidad la sube o la baja unos 5 m. Si el que lleva el balón está libre (nadie le aprieta),
      // la línea recula un poco más: que no haya espacio a la espalda para un pase en profundidad.
      const line = this.defLine(pb, ball);
      if (p.role === 'DF') d = Math.min(line + (s.d - 0.18) * 0.5, pbReal - 0.03);
      // El medio campo, junto a la defensa (bloque compacto: unos 13 m entre líneas) y, como mucho,
      // a la altura del balón.
      if (p.role === 'MF') d = Math.min(d, line + 0.13 + (s.d - 0.46) * 0.6, pbReal + 0.04);
    }
    // …y los delanteros esperan cerca del medio campo para salir a la contra.
    if (!inPossession && p.role === 'FW') d = Math.max(d, 0.4 + push * 0.5);
    d = clamp(d, 0.05, 0.93);
    // A lo ancho: con el balón se abren hasta las bandas (dan opciones de pase); sin él, se cierran algo.
    const spread = inPossession ? 1.3 : 0.85;
    let y = this.yFromWidth(clamp(0.5 + (s.w - 0.5) * spread, 0.05, 0.95));
    y += (zone.y - y) * (inPossession ? 0.08 : 0.18);
    return { x: this.xFromProgress(d), y: clamp(y, F.y0 + 2, F.y1 - 2) };
  }

  // Altura de la línea de defensa sin el balón (progreso desde nuestra portería).
  defLine(pb, ball) {
    let line = 0.10 + pb * 0.26 + this.tactic.push * 0.6;
    const o = ball.owner;
    if (o && o.team !== this && this.progress(o.x) < 0.6) {
      const near = this.nearestTo(o.x, o.y);
      if (!near || dist(near.x, near.y, o.x, o.y) > 4) line -= 0.04;
    }
    return clamp(line, 0.1, 0.4);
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
    // (Quien acaba de sacar no va a por el balón hasta que lo toque otro: sería doble toque.)
    const byDist = this.players
      .filter(p => !p.isGK && p.state === 'normal' && !(p === match.twoTouch && !p.human))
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

    // Con el balón, los compañeros se desmarcan:
    //  - Dos apoyos cortos, uno a cada lado del que lleva el balón, donde la línea de pase esté libre.
    //  - Un desmarque al espacio (un delantero, o un extremo), a la altura del último defensa, cuando
    //    el que lleva el balón tiene tiempo (nadie encima) y está de medio campo en adelante.
    //  - El resto, si un rival le tapa la línea de pase, se mueve unos metros hasta tenerla libre.
    const supports = new Map();      // jugador → lado (-1 / 1)
    let runner = null;
    const ownerFree = owner && owner.team === this && !owner.isGK && !restart;
    if (ownerFree) {
      const free = q => q !== owner && !q.isGK && !q.human && !chasers.has(q) && q.state === 'normal';
      const byOwner = this.players.filter(free).sort((a, b) => dist(a.x, a.y, owner.x, owner.y) - dist(b.x, b.y, owner.x, owner.y));
      for (const side of [-1, 1]) {
        // Para cada lado, el más cercano que esté (o pueda estar) por ese lado.
        const c = byOwner.find(q => !supports.has(q) && (q.y - owner.y) * side > -3) || byOwner.find(q => !supports.has(q));
        if (c) supports.set(c, side);
      }
      const near = opp.nearestTo(owner.x, owner.y);
      const time = !near || dist(near.x, near.y, owner.x, owner.y) > 4;
      if (time && this.progress(owner.x) > 0.35) {
        const cands = this.players.filter(q => free(q) && !supports.has(q) &&
          (q.role === 'FW' || (q.role === 'MF' && Math.abs(q.slot.w - 0.5) > 0.3)));
        let best = -Infinity;
        for (const q of cands) {
          let room = 99;
          for (const o of opp.players) if (!o.isGK) room = Math.min(room, dist(o.x, o.y, q.x, q.y));
          const sc = room - Math.abs(this.progress(q.x) - offLine) * F.length * 0.2;
          if (sc > best) { best = sc; runner = q; }
        }
      }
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
        // Por la espalda casi nunca (sería falta), salvo a la desesperada cerca de su portería.
        if (owner && !owner.mustPass && !cover && dist(p.x, p.y, ball.x, ball.y) < 2.2 && Math.random() < dt * (danger ? 1.8 : 0.8) * p.skill &&
            (!match.fromBehind(p, owner) || Math.random() < (danger ? 0.15 : 0.05))) {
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
      // Apoyos cortos, a cada lado del que lleva el balón.
      if (supports.has(p)) {
        const sp = this.supportSpot(owner, opp, supports.get(p));
        home.x = sp.x; home.y = sp.y;
      } else if (p === runner) {
        // Desmarque al espacio: a la altura del último defensa (sin pasarse: fuera de juego), por su carril.
        home.x = this.xFromProgress(clamp(offLine - 0.6 / F.length, 0.5, 0.92));
        home.y = clamp(p.y + (home.y - p.y) * 0.3, F.y0 + 4, F.y1 - 4);
      } else if (ownerFree && dist(p.x, p.y, owner.x, owner.y) < 32) {
        // Línea de pase tapada: se mueve a un lado hasta tenerla libre.
        const blocked = o => segDist(o.x, o.y, owner.x, owner.y, home.x, home.y) < 1.6;
        if (opp.players.some(blocked)) {
          for (const dy of [3.5, -3.5, 6, -6]) {
            const y = clamp(home.y + dy, F.y0 + 2, F.y1 - 2);
            if (!opp.players.some(o => segDist(o.x, o.y, owner.x, owner.y, home.x, y) < 1.6)) { home.y = y; break; }
          }
        }
      }
      // Marcaje por zonas: sin el balón, cada uno vigila al rival que entra en su zona,
      // colocándose entre él y la portería, sin abandonar del todo su sitio en el esquema.
      const mk = marks.get(p);
      if (mk) {
        const gx = this.ownGoalX, gl = dist(mk.x, mk.y, gx, CY) || 1;
        const side = Math.min(2.8, gl * 0.5);
        const tx = mk.x + (gx - mk.x) / gl * side, ty = mk.y + (CY - mk.y) / gl * side;
        home.x += (tx - home.x) * 0.7; home.y += (ty - home.y) * 0.7;
        // Un defensa no rompe la línea por seguir a su hombre: como mucho, 3 m por delante de ella.
        if (p.role === 'DF') {
          const line = this.progress(this.homePos(p, ball, false).x) + 3 / F.length;
          if (this.progress(home.x) > line) home.x = this.xFromProgress(line);
        }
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
      // Un defensa por delante de su sitio, sin el balón: se repliega corriendo (no andando).
      else if (!inPossession && p.role === 'DF' && prog > this.progress(home.x) + 3 / F.length) { urgency = 0.9; p.resting = false; }
      // Muy cansado (naranja-rojo), para colocarse va andando, salvo ese repliegue: así no se agota.
      else if (p.fatigueLevel >= 3) urgency = Math.min(urgency, 0.3);
      // Lejos de la jugada se conforma con estar cerca de su sitio: si se ha parado,
      // no vuelve a moverse hasta que su sitio se le aleja bastante.
      if (p === runner || supports.has(p)) { urgency = Math.max(urgency, p === runner ? 0.95 : 0.7); p.resting = false; }
      if (p.resting && dBall > 18 && dHome < 5) { p.mx = p.my = 0; p.faceTo(ball.x, ball.y); continue; }
      p.resting = p.moveTo(home.x, home.y, urgency, dBall > 20 ? 3 : 1.5) < (dBall > 20 ? 3 : 1.5);
      if (Math.hypot(p.mx, p.my) < 0.05) p.faceTo(ball.x, ball.y);
    }
  }

  // Dónde ofrecerse para un pase corto al que lleva el balón: en diagonal hacia delante, a unos
  // 9 m, por el lado con menos rivales.
  supportSpot(owner, opp, side) {
    // Busca, por su lado, un sitio a 7–11 m del que lleva el balón (en diagonal hacia delante, a su
    // altura o algo por detrás) con la línea de pase libre y lejos de los rivales.
    const fwd = this.dir;
    let best = null, bestScore = -Infinity;
    for (const ax of [6, 2, -3]) for (const ay of [7, 10]) {
      const x = clamp(owner.x + fwd * ax, F.x0 + 3, F.x1 - 3), y = clamp(owner.y + side * ay, F.y0 + 3, F.y1 - 3);
      let free = 99;
      for (const o of opp.players) free = Math.min(free, dist(o.x, o.y, x, y));
      const clear = !opp.players.some(o => segDist(o.x, o.y, owner.x, owner.y, x, y) < 1.6);
      const score = Math.min(free, 8) + (clear ? 4 : 0) + ax * 0.25 - Math.abs(y - CY) * 0.03;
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
    // Y si lo tiene a la espalda o a un lado fuera del pie, se da la vuelta y va a por él hasta
    // tenerlo bajo control (sin esto, arrancaba hacia delante, el balón se le quedaba atrás, volvía
    // a por él... y daba vueltas buscándolo).
    const dBall = dist(p.x, p.y, ball.x, ball.y);
    const bdx = (ball.x - p.x) / (dBall || 1), bdy = (ball.y - p.y) / (dBall || 1);
    const behind = bdx * p.fx + bdy * p.fy < 0.3;
    // (Una vez que se gira a por él, sigue hasta tenerlo en su radio de control, donde ya se lo
    // coloca delante; si lo dejase antes, a menos de un metro pero sin control, se giraba hacia la
    // portería, el balón volvía a quedarle detrás... y se quedaba girando sin parar.)
    if (dBall < PLAYER.controlDist * 0.75 || (!behind && dBall < PLAYER.controlDist * 0.9)) p.fetching = false;
    else if (behind && dBall > PLAYER.controlDist * 0.9) p.fetching = true;
    if (!p.mustPass && (p.fetching || dBall > PLAYER.kickReach)) {
      // Sin frenar al acercarse (moveTo frena): así no pierde ritmo toque a toque hasta pararse.
      const t = Math.min(0.4, dBall / 8);
      const tx = ball.x + ball.vx * t - p.x, ty = ball.y + ball.vy * t - p.y, l = Math.hypot(tx, ty) || 1;
      const k = (p.ctrlT > 0 ? 0.75 : 1);
      p.mx = tx / l * k; p.my = ty / l * k;
      p.ctrlT = Math.max(0, (p.ctrlT || 0) - dt);
      return;
    }

    if (p.thinkT <= 0 || p.mustPass) {
      p.thinkT = 0.22 + (1 - p.skill) * 0.4 + Math.random() * 0.15;

      if (p.mustPass && match.restartWait > 0) return;
      // Penalti: chuta.
      if (p.mustPass && match.restartKind === 'penalty') return this.shoot(match, p);

      // Decide con criterio, por este orden:
      //  1. Tiro: a distancia, con ángulo y sin un rival tapando la línea.
      //  2. Espacio por delante: sale conduciendo (salvo un pase claramente mejor, al espacio).
      //  3. Pase a un compañero desmarcado (libre y con la línea limpia), mejor si hace avanzar.
      //  4. Presionado y sin nada hacia delante: pase corto o atrás, al compañero más seguro.
      //  5. Si no: protege el balón y conduce (más abajo).
      const ss = shotScale();                       // en el campo pequeño, distancias de tiro más cortas
      const angleOk = Math.abs(p.y - CY) < dGoal * 0.9;
      const shotLineClear = !opp.players.some(o => !o.isGK && segDist(o.x, o.y, p.x, p.y, gx, CY) < 1.0 &&
        dist(o.x, o.y, p.x, p.y) < dGoal);
      if (dGoal < 26 * ss && angleOk && !p.mustPass) {
        // Con un rival en la línea de tiro, chuta mucho menos (salvo muy cerca: ahí se intenta igual).
        const chance = (dGoal < 14 * ss ? 0.85 : dGoal < 20 * ss ? 0.45 : 0.15) * (shotLineClear || dGoal < 11 * ss ? 1 : 0.35);
        if (Math.random() < chance + (pressure < 2 ? 0.2 : 0)) return this.shoot(match, p);
      }

      const pressed = pressure < 2;
      const space = !pressed && this.spaceAhead(p) && dGoal > 18 * ss;
      const pass = this.bestPass(match, p, pressure, pressed ? 'safe' : 'normal');
      const go = pass && (p.mustPass ||
        (space ? pass.score > 1.5 : pressed || pass.score > 0.9));
      if (go) {
        p.passTo(ball, pass.x, pass.y, pass.lofted);
        match.onKick(p, pass.lofted ? 'loft' : 'ground');
        return;
      }
      // Con espacio, conduce y vuelve a mirar enseguida (por si se le acerca alguien).
      if (space) p.thinkT = Math.min(p.thinkT, 0.4);
      if (p.mustPass) {
        // Sin opciones claras: balón largo hacia delante.
        const tx = p.x + this.dir * Math.min(30, F.length * 0.4), ty = CY + (Math.random() - 0.5) * Math.min(30, F.width * 0.8);
        p.passTo(ball, clamp(tx, F.x0 + 5, F.x1 - 5), ty, true);
        match.onKick(p, 'loft');
        return;
      }
    }

    // Conducción: nunca se queda clavado. Elige el camino con más espacio (mejor si avanza) y,
    // con un rival encima cortándole el paso, le encara y le regatea por un lado.
    this.carry(p, dt, pressure, nearOpp);
  }

  // Lleva el balón. Recién recibido (mientras mira y piensa) va sin prisa; con espacio, a buen ritmo;
  // con un rival delante a menos de ~3 m, regate: se compromete a un lado y arranca.
  carry(p, dt, pressure, rival) {
    const gx = this.oppGoalX;
    // Lejos de la portería prefiere avanzar por su carril (no se mete en diagonal hacia el centro).
    const far = Math.abs(gx - p.x) > 35;
    const ga = Math.atan2((CY - p.y) * (far ? 0.5 : 1), gx - p.x);
    p.ctrlT = Math.max(0, (p.ctrlT || 0) - dt);
    p.regateT = Math.max(0, (p.regateT || 0) - dt);

    // Regate en curso: sigue por el lado elegido hasta superar al rival.
    if (p.regateT > 0) {
      p.mx = Math.cos(p.carryA); p.my = Math.sin(p.carryA);
      return;
    }

    const a = this.carryDir(p, ga);
    // Rival delante y cerca: encara y regatea (sale con un acelerón hacia el lado con más hueco).
    if (rival && pressure < 3) {
      const rx = rival.x - p.x, ry = rival.y - p.y;
      const inFront = (rx * Math.cos(ga) + ry * Math.sin(ga)) / (pressure || 1) > 0.3;
      if (inFront && p.ctrlT <= 0 && Math.random() < dt * 2.5 * (0.6 + p.skill * 0.4)) {
        const side = Math.sin(a - ga) >= 0 ? 1 : -1;
        p.carryA = ga + side * (0.9 + Math.random() * 0.4);
        p.regateT = 0.55 + Math.random() * 0.2;
        p.burst();
        p.mx = Math.cos(p.carryA); p.my = Math.sin(p.carryA);
        return;
      }
    }
    p.carryA = a;
    // Sin prisa mientras controla y piensa (si nadie le aprieta); si no, a su ritmo de conducción.
    const pace = p.ctrlT > 0 && pressure > 4 ? 0.7 : 1;
    p.mx = Math.cos(a) * pace; p.my = Math.sin(a) * pace;
  }

  // Dirección para conducir: prueba varios ángulos alrededor de la portería rival y puntúa cada uno
  // por el espacio libre que hay (a 2,5 y 5,5 m), lo que avanza y lo poco que cambia de rumbo.
  carryDir(p, ga) {
    const opp = this.opponent.players;
    const cur = p.carryA ?? ga;
    let best = ga, bestS = -1e9;
    for (const off of [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.1, -2.1, Math.PI]) {
      const a = ga + off, cx = Math.cos(a), cy = Math.sin(a);
      let room = 99;
      for (const o of opp) {
        if (o.state !== 'normal' && o.state !== 'jump') continue;
        for (const k of [2.5, 5.5]) room = Math.min(room, dist(o.x, o.y, p.x + cx * k, p.y + cy * k) * (k < 3 ? 1 : 1.3));
      }
      const ex = p.x + cx * 6, ey = p.y + cy * 6;
      const out = (ey < F.y0 + 2 || ey > F.y1 - 2 ? 5 : 0) + (ex < F.x0 + 1 || ex > F.x1 - 1 ? 5 : 0);
      const turn = Math.abs(Math.atan2(Math.sin(a - cur), Math.cos(a - cur)));
      const score = Math.min(room, 7) + Math.cos(off) * 2.5 - out - turn * 0.9;
      if (score > bestS) { bestS = score; best = a; }
    }
    return best;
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

  // ¿Tiene espacio por delante? Ningún rival en unos 9 m en la dirección de la portería rival.
  spaceAhead(p) {
    const gx = this.oppGoalX;
    let dx = gx - p.x, dy = CY - p.y;
    const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    return !this.opponent.players.some(o => {
      const ox = o.x - p.x, oy = o.y - p.y, od = Math.hypot(ox, oy);
      return od < 9 && (ox * dx + oy * dy) / (od || 1) > 0.45;
    });
  }

  // mode 'normal': busca al desmarcado que más haga avanzar. 'safe' (presionado): el pase más
  // seguro, corto y a quien esté más libre, aunque sea hacia atrás.
  bestPass(match, p, pressure, mode = 'normal') {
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
      // Al que corre (un desmarque), el pase se le da por delante, al espacio.
      const lead = Math.hypot(t.vx, t.vy) > 4 ? 1.1 : 0.6;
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
      let score;
      if (mode === 'safe') {
        // Seguro: lo que cuenta es lo libre que está y que sea corto; avanzar, un poco.
        if (free < 3 || lofted) continue;
        score = Math.min(free, 10) / 10 * 1.5 - d / 40 + gain / 60;
      } else {
        // Desmarcado: con un rival a menos de 3 m no se considera libre.
        if (free < 3) continue;
        score = gain / 20 * (0.6 + this.tactic.risk) + Math.min(free, 8) / 8 - d / 60;
        score += style.longBias * d / 30;
        if (lofted) score -= 0.35;
        if (gain < -10) score -= 0.5;
      }
      if (!best || score > best.score) best = { x: tx, y: ty, lofted, score, target: t };
    }
    return best;
  }

  // Cabezazo o volea sin controlar (balón por el aire): ¿a dónde? Con criterio, no a cualquier sitio.
  //  1. Cerca de la portería rival y con ángulo: remate a puerta.
  //  2. Si hay un compañero libre a su alcance (y la línea limpia): se la deja a él, mejor si avanza.
  //  3. Si no: despeje con sentido, hacia la banda de su lado y lejos de su portería.
  // Devuelve { dx, dy, power, shot }.
  aerialPlay(match, p, type) {
    const opp = this.opponent;
    const gx = this.oppGoalX;
    const dGoal = dist(p.x, p.y, gx, CY);
    if (dGoal < 16 * shotScale() && Math.abs(p.y - CY) < dGoal * 0.8) {
      return { dx: gx - p.x, dy: CY + (Math.random() - 0.5) * F.goalWidth * 0.7 - p.y, power: 0.85, shot: true };
    }
    const [dMin, dMax] = type === 'header' ? [4, 16] : [6, 26];
    const myProg = this.progress(p.x);
    let best = null;
    for (const t of this.players) {
      if (t === p || t.isGK || t.state !== 'normal') continue;
      const tx = t.x + t.vx * 0.5, ty = t.y + t.vy * 0.5;
      const d = dist(p.x, p.y, tx, ty);
      if (d < dMin || d > dMax) continue;
      let free = 99;
      for (const o of opp.players) free = Math.min(free, dist(o.x, o.y, tx, ty));
      if (free < 3) continue;
      if (opp.players.some(o => segDist(o.x, o.y, p.x, p.y, tx, ty) < 1.4 && dist(o.x, o.y, p.x, p.y) > 1)) continue;
      // Cerca de su portería, nunca hacia atrás de cabeza (es regalar un gol).
      const gain = (this.progress(tx) - myProg) * F.length;
      if (myProg < 0.3 && gain < 2) continue;
      const score = Math.min(free, 8) / 8 + gain / 20 - d / 40;
      if (!best || score > best.score) best = { tx, ty, d, score };
    }
    if (best) {
      const power = type === 'header' ? clamp((best.d - 4) / 13, 0, 1) : clamp((best.d - 6) / 22, 0, 1);
      return { dx: best.tx - p.x, dy: best.ty - p.y, power, shot: false };
    }
    // Despeje: hacia delante y a la banda de su lado (nunca cruzado delante de su portería).
    const side = p.y < CY ? -1 : 1;
    return { dx: this.dir * 12, dy: side * (6 + Math.random() * 4), power: myProg < 0.4 ? 1 : 0.75, shot: false };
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
