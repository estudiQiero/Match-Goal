import { goalThreat } from './keeper.js';
import { startCorner, updateCorner, placeCorner, aerialDuel, crowded } from './corner.js';
import { PITCH, PLAYER, BALL, FATIGUE, OUT, WALLS, FIELD, setField, RESTART, KEEPER, PACE, FOUL, shotScale } from './config.js';
import { Ball } from './ball.js';
import { Team } from './team.js';
import { sfx } from './sound.js';
import { Referee, Linesman } from './referee.js';
import { TunnelShow } from './tunnel.js';
import { recordFrame, noteKick, onGoal } from './goallog.js';

const L = PITCH.length, W = PITCH.width, CY = W / 2;
// Líneas, porterías y áreas del campo en juego (el grande o el de entrenamiento); L, W y CY son las
// del estadio. El centro (L / 2, CY) es el mismo en los dos campos.
const F = FIELD;
// Tiempo cumplido: segundos (reales) que, como mucho, el árbitro espera a que acabe una ocasión.
const EXTRA_MAX = 12;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const OFFSIDE_TOL = 0.3;   // margen (m): «en línea» no es fuera de juego
const OFFSIDE_FLAG = 3;    // segundos con la bandera en alto (fuera de juego)
const SIGNAL_FLAG = 2;     // …y en faltas y saques de banda

// Mapa de pisadas: celdas de WEAR_CELL m desde (-WEAR_PAD, -WEAR_PAD).
export const WEAR_CELL = 0.5, WEAR_PAD = 2;
export const WEAR_W = Math.ceil((L + 2 * WEAR_PAD) / WEAR_CELL), WEAR_H = Math.ceil((W + 2 * WEAR_PAD) / WEAR_CELL);
// Cuánto desgasta pisar: escalado por la duración de la parte para que un partido
// largo o corto acabe igual de gastado.
const WEAR_RATE = 0.15;

export class Match {
  constructor(opts) {
    this.opts = opts;
    this.pace = PACE[opts.pace] || PACE.pausado;
    this.ball = new Ball();
    this.home = new Team(opts.home, 1);
    this.away = new Team(opts.away, -1);
    this.home.opponent = this.away;
    this.away.opponent = this.home;
    this.teams = [this.home, this.away];
    // Entrenamiento: sin tiempo, solo los porteros, tu jugador y quien hayas elegido.
    this.training = opts.training || null;
    // Campo pequeño de entrenamiento (fútbol 7), dentro del grande.
    this.small = !!this.training?.small;
    setField(this.small);
    if (this.training) {
      const keep = (team, idx) => { team.players = team.players.filter(p => p.isGK || idx.includes(p.index)); };
      const { mates, rivals } = this.training;
      // 3 contra 3 (2 compañeros y 3 rivales): un defensa, un medio y un delantero por equipo, para que
      // los dos ataquen y defiendan. Si no, un medio (tú), si acaso un delantero, y defensas rivales.
      const full = mates >= 2 && rivals >= 3;
      keep(this.home, full ? [6, 9, 3] : [6, 9].slice(0, 1 + mates));
      keep(this.away, full ? [2, 6, 9] : [2, 3, 1].slice(0, rivals));
    }
    this.referee = new Referee();
    // Linieres: uno arriba (mitad derecha) y otro abajo (mitad izquierda).
    // En el campo pequeño no hay linieres (ni fuera de juego).
    this.linesmen = this.small ? [] : [new Linesman(-1, 1, 5), new Linesman(1, 0, 6)];
    this.offside = null;     // pase en curso con compañeros en fuera de juego: { team, kicker, flagged, last }
    // Desgaste del césped y la cal: celdas de medio metro (con margen fuera del campo).
    // Empieza a cero y crece donde los jugadores pisan corriendo.
    this.wear = new Float32Array(WEAR_W * WEAR_H);
    this.humans = [];
    this.halfDuration = opts.halfMinutes * 60;
    this.half = 1;
    this.clock = 0;
    this.time = 0;
    this.state = 'kickoff';
    this.stateT = 0;
    this.restartWait = 0;
    this.restartTaker = null;
    this.message = '';
    this.messageT = 0;
    this.stats = { shots: [0, 0], possession: [0, 0], fouls: [0, 0] };
    this.events = [];
    this.setupKickoff(this.home);
    // Partido de verdad (no el de fondo del menú ni las pruebas): empieza saliendo del vestuario.
    if (opts.walkOut && !this.small) this.walkOut(this.home);
  }

  get players() { return [...this.home.players, ...this.away.players]; }

  addHuman(h) { this.humans.push(h); }

  // Minuto de partido (0-90).
  get minute() {
    const m = Math.min(45, (this.clock / this.halfDuration) * 45);
    return Math.floor(m + (this.half - 1) * 45);
  }

  show(text, t = 1.5) { this.message = text; this.messageT = t; }

  // ---------- Distancia en los saques ----------

  // Saque en espera: quien saca tiene el balón y aún no ha golpeado. Mientras, los rivales tienen que
  // estar a la distancia reglamentaria del balón. { x, y, r, team } o null.
  get restartGuard() {
    const o = this.ball.owner;
    if (!o || !o.mustPass || this.state === 'kickoff' || this.state === 'out') return null;
    const k = this.restartKind;
    if (!k || k === 'kickoff') return null;
    const r = k === 'throw' ? RESTART.throw : this.small ? F.centerRadius : RESTART.corner;
    return { x: this.ball.x, y: this.ball.y, r, team: o.team, kind: k };
  }

  // Los rivales que maneja la IA respetan la distancia: si están dentro, salen; si están al borde,
  // no entran. A quien manejas tú no se le mueve: si te quedas dentro, el árbitro te amonesta.
  keepRestartDistance(g) {
    for (const o of g.team.opponent.players) {
      if (o.human || o.state !== 'normal') continue;
      const dx = o.x - g.x, dy = o.y - g.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      if (d < g.r + 0.3) { o.mx = ux; o.my = uy; }
      else if (d < g.r + 1.5) {
        const rad = o.mx * ux + o.my * uy;
        if (rad < 0) { o.mx -= rad * ux; o.my -= rad * uy; }
      }
    }
  }

  // Árbitro: quien se queda dentro de la distancia más de RESTART.encroachTime segundos se lleva
  // un toque de silbato y una tarjeta amarilla (y lo apartan). Con la segunda amarilla, expulsado.
  checkEncroach(g, dt) {
    for (const t of this.teams) for (const o of t.players) {
      const inside = g && t === g.team.opponent && dist(o.x, o.y, g.x, g.y) < g.r - 0.5;
      o.encroachT = inside ? (o.encroachT || 0) + dt : 0;
      if (inside && o.encroachT > RESTART.encroachTime) this.caution(o, g);
    }
  }

  caution(p, g, reason = 'distancia') {
    sfx.whistle(0.5);
    p.encroachT = 0;
    p.yellows = (p.yellows || 0) + 1;
    const red = p.yellows >= 2;
    p.card = red ? 'red' : 'yellow';
    p.cardT = RESTART.cardShow;
    const who = `${p.team.name} · ${p.number}`;
    if (red) {
      this.show(`Segunda amarilla: ¡expulsado! (${who})`, 2.5);
      this.sendOff(p);
      return;
    }
    this.show(`Tarjeta amarilla (${who}): ${reason === 'falta' ? 'falta' : 'no respeta la distancia'}`, 2.5);
    if (!g) return;
    // Lo apartan hasta la distancia.
    const dx = p.x - g.x, dy = p.y - g.y, d = Math.hypot(dx, dy) || 1;
    p.place(g.x + dx / d * (g.r + 1), g.y + dy / d * (g.r + 1));
  }

  // Expulsado: se va del campo y su equipo juega con uno menos.
  sendOff(p) {
    const t = p.team;
    p.hasBall = false;
    t.players = t.players.filter(q => q !== p);
    this.sentOff = [...(this.sentOff || []), p];
    for (const h of this.humans) {
      if (h.player === p) h.setPlayer(t.nearestTo(p.x, p.y, q => !q.isGK) || t.players[0] || null);
    }
  }

  // ---------- Saques ----------

  setupKickoff(team) {
    const ball = this.ball;
    ball.reset(L / 2, CY);
    this.referee.place(...this.referee.target(ball));
    for (const t of this.teams) {
      for (const p of t.players) {
        const h = t.homePos(p, ball, t === team, true);
        if (p.isGK) { h.x = t.ownGoalX + t.dir * 1.5; h.y = CY; }
        // Fuera del círculo central.
        const dc = dist(h.x, h.y, L / 2, CY);
        if (dc < F.centerRadius + 0.5) {
          h.x = L / 2 - t.dir * (F.centerRadius + 0.5);
        }
        p.place(h.x, h.y);
        p.fx = t.dir; p.fy = 0;
        p.hasBall = false; p.mustPass = false;
      }
    }
    this.restartKind = 'kickoff';
    // En el entrenamiento el saque siempre es tuyo.
    if (this.training) team = this.home;
    const field = team.players.filter(p => !p.isGK);
    const fws = field.filter(p => p.role === 'FW');
    const taker = fws[0] || field[field.length - 1];
    taker.place(L / 2 - team.dir * 0.4, CY);
    const mate = fws[1] || field.find(p => p !== taker);
    if (mate && mate !== taker) mate.place(L / 2 - team.dir * 0.5, CY + 6);
    this.giveBall(taker, true);
    // Todos quietos en su campo hasta el silbato; después solo actúa quien saca,
    // y el juego no empieza para los demás hasta que él toca el balón.
    this.state = 'kickoff';
    this.restartWait = 1.6;            // tiempo hasta el silbato
    this.whistled = false;
    this.kickDelay = 0.3 + Math.random() * 0.5;   // reacción de quien saca tras el silbato (IA)
    this.restartTaker = taker;
    this.show('Saque inicial', 1.2);
    this.restartName = 'Saque inicial';
  }

  // ---------- Fuera de juego ----------

  // En cada golpeo: se apuntan los compañeros que están en fuera de juego en ese instante (campo
  // rival, por delante del balón y del penúltimo defensor). Si uno de ellos es el siguiente en tocar
  // el balón, es fuera de juego. Saques de banda, de esquina y de puerta no cuentan.
  offsideOnKick(p) {
    const o = this.offside;
    // Golpea (de cabeza, de volea…) uno que estaba en fuera de juego del pase anterior.
    if (o && p !== o.kicker && o.team === p.team && o.flagged.has(p)) { this.callOffside(p, o.flagged.get(p)); return; }
    this.offside = null;
    if (p.restartKick) { p.restartKick = false; return; }
    if (this.small) return;                                   // en el campo de entrenamiento no hay fuera de juego
    const team = p.team, opp = team.opponent;
    const ballProg = team.progress(this.ball.x);
    const deep = opp.players.map(q => team.progress(q.x)).sort((a, b) => b - a);
    const line = Math.max(ballProg, deep[1] ?? 1);          // el penúltimo defensor (o el balón)
    const flagged = new Map();
    for (const q of team.players) {
      if (q === p || q.isGK) continue;
      const pr = team.progress(q.x);
      if (pr > 0.5 && pr > line + OFFSIDE_TOL / F.length) flagged.set(q, { x: q.x, y: q.y });
    }
    if (flagged.size) this.offside = { team, kicker: p, flagged, last: p };
  }

  // Tras cada paso de juego: ¿quién ha tocado el balón ahora?
  checkOffside() {
    const o = this.offside, lt = this.ball.lastTouch;
    if (!o || !lt || lt === o.last) return;
    o.last = lt;
    if (lt.team === o.team && o.flagged.has(lt)) this.callOffside(lt, o.flagged.get(lt));
    else if (lt !== o.kicker) this.offside = null;        // lo ha tocado otro: el pase ya no cuenta
  }

  // Fuera de juego: el linier de esa mitad levanta el banderín, el árbitro pita y se para el juego.
  // Falta para el rival desde donde estaba el jugador en fuera de juego.
  callOffside(p, pos) {
    this.offside = null;
    const team = p.team.opponent;
    const x = Math.max(F.x0 + 1, Math.min(F.x1 - 1, pos.x)), y = Math.max(F.y0 + 1, Math.min(F.y1 - 1, pos.y));
    this.raiseFlag(x, OFFSIDE_FLAG);
    this.startFreekick(team, x, y, 'Fuera de juego');
  }

  // El linier de esa mitad del campo levanta la bandera (con la mano derecha) unos segundos.
  raiseFlag(x, t = SIGNAL_FLAG) {
    const lm = this.linesmen.find(l => (x >= L / 2) === (l.half === 1));
    if (lm) lm.flagT = Math.max(lm.flagT, t);
  }

  // Juego parado para una falta (o un penalti) a favor de `team` en (x, y): el árbitro va a por el
  // balón y lo planta en el sitio; luego saca el jugador más cercano.
  startFreekick(team, x, y, msg, penalty = false) {
    const ball = this.ball;
    if (ball.owner) ball.owner.hasBall = false;
    ball.owner = null;
    ball.dead = true;
    this.offside = null;
    for (const q of this.players) { q.mustPass = false; q.carrying = false; q.throwIn = false; }
    this.out = { kind: 'freekick', team, taker: null, fetcher: null, x, y, penalty, phase: 'settle', t: 0, crowdT: 0, fetchT: 0 };
    this.outActors = new Set();
    this.state = 'out';
    this.restartTaker = null;
    this.restartWait = 99;
    this.show(msg, 2);
    this.restartName = penalty ? 'Penalti' : 'Falta';
    sfx.whistle(0.6);
  }

  // ---------- Faltas ----------

  // Doble toque: quien saca (de centro, falta, penalti, banda, córner o puerta) vuelve a tocar el
  // balón sin que lo haya tocado nadie más. Falta para el rival donde ha sido (nunca penalti).
  doubleTouch(p) {
    this.twoTouch = null;
    const b = this.ball;
    const x = Math.max(F.x0 + 1, Math.min(F.x1 - 1, b.x)), y = Math.max(F.y0 + 1, Math.min(F.y1 - 1, b.y));
    this.stats.fouls[p.team === this.home ? 0 : 1]++;
    this.raiseFlag(x);
    this.startFreekick(p.team.opponent, x, y, 'Falta · doble toque');
  }

  // ¿Llega `p` por detrás de `v`? (desde la espalda, según hacia dónde corre o mira `v`)
  fromBehind(p, v) {
    const sp = Math.hypot(v.vx, v.vy);
    const fx = sp > 1 ? v.vx / sp : v.fx, fy = sp > 1 ? v.vy / sp : v.fy;
    const dx = p.x - v.x, dy = p.y - v.y, d = Math.hypot(dx, dy) || 1;
    return (dx * fx + dy * fy) / d < -0.35;
  }

  // Falta de `f` sobre `v`: el árbitro pita. Falta directa a favor del equipo de `v` donde ha sido;
  // dentro del área de `f`, penalti. Por detrás o muy fuerte, a menudo tarjeta amarilla.
  callFoul(f, v) {
    if (this.state !== 'play') return false;
    const team = v.team;
    let x = Math.max(F.x0 + 1, Math.min(F.x1 - 1, v.x)), y = Math.max(F.y0 + 1, Math.min(F.y1 - 1, v.y));
    const penalty = f.team.progress(x) < F.boxDepth / F.length && Math.abs(y - CY) < F.boxWidth / 2;
    if (penalty) { x = f.team.ownGoalX + f.team.dir * F.penaltySpot; y = CY; }
    this.stats.fouls[f.team === this.home ? 0 : 1]++;
    this.raiseFlag(x);
    this.startFreekick(team, x, y, penalty ? '¡Penalti!' : `Falta de ${f.team.name} · ${f.number}`, penalty);
    const behind = this.fromBehind(f, v), hard = Math.hypot(f.vx, f.vy) > 6;
    const card = (behind ? FOUL.cardBehind : FOUL.card) + (hard ? FOUL.cardHard : 0);
    if (Math.random() < card) this.caution(f, null, 'falta');
    return true;
  }

  // Quién saca y desde dónde (con los casos del entrenamiento sin jugadores de campo).
  chooseRestart(kind, team, x, y) {
    let taker;
    if (kind === 'goalkick') taker = team.gk;
    else taker = team.nearestTo(x, y, p => !p.isGK);
    if (!taker) {
      team = team.opponent;
      if (kind === 'corner') { kind = 'goalkick'; taker = team.gk; x = team.ownGoalX + team.dir * F.smallBoxDepth; y = CY; }
      else taker = team.nearestTo(x, y, p => !p.isGK);
    }
    return { kind, team, taker, x, y };
  }

  // El balón ha salido: pausa. Sigue rodando (o rebota en la valla, o se va a la grada), el que va
  // a sacar va a por él, lo coge con las manos, lo lleva al punto del saque y desde ahí saca.
  beginOut(kind, team, x, y) {
    const r = this.chooseRestart(kind, team, x, y);
    const ball = this.ball;
    if (ball.owner) ball.owner.hasBall = false;
    ball.owner = null;
    ball.dead = true;
    for (const p of this.players) { p.mustPass = false; p.carrying = false; p.throwIn = false; }
    this.corner = null;
    if (r.kind === 'corner') startCorner(this, r.team, r.x, r.y);
    this.out = { ...r, fetcher: r.taker, phase: 'settle', t: 0, crowdT: 0, fetchT: 0 };
    this.outActors = new Set([r.taker]);
    this.state = 'out';
    this.restartTaker = r.taker;
    this.restartWait = 99;
    const names = { throw: 'Saque de banda', corner: 'Córner', goalkick: 'Saque de puerta' };
    this.show(names[r.kind], 1.5);
    this.restartName = names[r.kind];
    sfx.whistle(0.2);
  }

  // ¿Se puede saltar ahora la pausa (ir a por el balón, llevarlo al sitio…)?
  get canSkipOut() { return this.state === 'out' && !this.outCut && this.out.t >= OUT.skipAfter; }

  // Saltar la pausa: fundido a negro y, al volver, todo listo para sacar.
  skipOut() {
    if (!this.canSkipOut) return false;
    this.outCut = { fade: 0, back: false, snap: false };
    return true;
  }

  stepOutCut(dt) {
    const s = this.outCut;
    // Si el saque ha quedado listo él solo durante el fundido, se vuelve sin más.
    if (this.state !== 'out') s.back = true;
    s.fade += (s.back ? -dt : dt) / OUT.skipFade;
    if (s.back) { if (s.fade <= 0) this.outCut = null; return; }
    if (s.fade < 1) return;
    s.fade = 1; s.back = true; s.snap = true;      // snap: la cámara va al balón de golpe
    this.fastForwardOut();
    // Se espera a que vuelva la imagen antes de poder sacar.
    this.restartWait += OUT.skipFade;
  }

  // En negro, la pausa se juega entera de una vez: todos acaban donde habrían llegado esperando.
  // Los avisos y las tarjetas conservan el tiempo que les quedaba, para que se vean al volver.
  fastForwardOut() {
    const { message, messageT } = this, cards = this.players.map(p => [p, p.cardT]);
    for (const h of this.humans) if (h.player) { h.player.mx = h.player.my = 0; h.player.sprinting = false; }
    this.fastForward = true;
    for (let i = 0; i < 60 * 40 && this.state === 'out'; i++) this.update(1 / 60);
    this.fastForward = false;
    placeCorner(this);
    this.message = message; this.messageT = messageT;
    for (const [p, t] of cards) p.cardT = t;
  }

  // Durante la pausa: el que saca camina hacia el balón o, con él en las manos, hacia el punto del saque.
  outMove() {
    const o = this.out, ball = this.ball;
    if (!o) return;
    if (o.kind === 'freekick') {
      if (o.phase === 'fetch' && o.taker?.state === 'normal') o.taker.moveTo(ball.x - (o.team.dir * 0.5), ball.y, OUT.fetchSpeed, 0.05);
      return;
    }
    const f = o.fetcher || o.taker, p = o.taker;
    // En un saque de puerta que recoge un defensa, el portero espera en el punto del saque.
    if (f !== p && p.state === 'normal') p.moveTo(o.x, o.y, OUT.carrySpeed, 0.05);
    if (f.state !== 'normal') return;
    if (o.phase === 'fetch') f.moveTo(ball.x, ball.y, OUT.fetchSpeed, 0.05);
    else if (o.phase === 'walk') {
      // Lo lleva al punto del saque (o, si no es él quien saca, al portero que espera).
      const tx = f === p ? o.x : p.x, ty = f === p ? o.y : p.y;
      f.moveTo(tx, ty, OUT.carrySpeed, 0.05);
    } else { f.mx = f.my = 0; }
  }

  // Quién va a por el balón, cuando ya se ha parado: el jugador del equipo que saca más cercano a él.
  // En un saque de puerta, el portero si es quien está más cerca; si no, el defensa más cercano,
  // que se lo lleva al portero para que saque.
  pickFetcher() {
    const o = this.out, ball = this.ball;
    const near = o.team.nearestTo(ball.x, ball.y, p => !p.isGK && p.state === 'normal');
    if (o.kind !== 'goalkick') {
      if (near) { o.taker = near; o.fetcher = near; }
      return;
    }
    const gk = o.team.gk;
    const dGK = dist(gk.x, gk.y, ball.x, ball.y), dN = near ? dist(near.x, near.y, ball.x, ball.y) : Infinity;
    o.taker = gk;
    o.fetcher = dN + 3 < dGK ? near : gk;
  }

  outProgress(dt) {
    const o = this.out, p = o.taker, ball = this.ball;
    o.t += dt;
    if (o.kind === 'freekick') return this.freekickProgress(dt);
    if (o.phase === 'settle') {
      // En el campo de entrenamiento hay balones de sobra: no se va a buscar el que ha salido, sale
      // otro enseguida junto al punto del saque (como cuando el público devuelve uno de la grada).
      if (ball.inCrowd || this.small) {
        // El público lo devuelve: aparece fuera, junto al punto del saque.
        if ((o.crowdT += dt) > (this.small ? OUT.spareBall : OUT.crowdReturn)) {
          const ox = o.x < L / 2 ? -1.2 : 1.2, oy = o.y < CY ? -1.2 : 1.2;
          ball.reset(o.kind === 'throw' ? o.x : o.x + ox, o.kind === 'throw' ? o.y + oy : o.y);
          ball.dead = true;
          o.phase = 'fetch';
        }
      } else if ((o.t > OUT.settleMin && ball.speed < 0.6 && ball.z < 0.05) || o.t > OUT.settleMax) {
        o.phase = 'fetch'; o.fetchT = 0;
        this.pickFetcher();
        this.restartTaker = o.taker;
        this.outActors = new Set([o.taker, o.fetcher]);
      }
    } else if (o.phase === 'fetch' || o.phase === 'walk') {
      const f = o.fetcher || p;
      // Red de seguridad: si por lo que sea no llega en un rato, se saca igualmente.
      if ((o.fetchT += dt) > OUT.giveUp) { this.finishRestart(o); return; }
      if (o.phase === 'fetch') {
        // Lo recoge cuando lo tiene a mano (y no va disparado).
        if (dist(f.x, f.y, ball.x, ball.y) < 0.8 && ball.z < 1.3 && ball.speed < 4) {
          ball.vx = ball.vy = ball.vz = 0;
          this.giveBall(f, false);
          f.carrying = true;
          o.phase = 'walk';
        }
      } else if (f !== p) {
        // El defensa llega al portero y se lo da.
        if (dist(f.x, f.y, p.x, p.y) < 1.3) {
          f.carrying = false; f.hasBall = false;
          this.giveBall(p, false);
          p.carrying = true;
          o.fetcher = p;
        }
      } else if (dist(p.x, p.y, o.x, o.y) < 0.3) this.finishRestart(o);
    }
  }

  // Tras un fuera de juego: pausa, el árbitro va a por el balón, lo lleva en las manos y lo planta
  // donde estaba el jugador en fuera de juego; luego el jugador más cercano del equipo que saca va al
  // balón y saca la falta con el pie.
  freekickProgress(dt) {
    const o = this.out, ball = this.ball, ref = this.referee;
    if (o.t > OUT.giveUp * 2.5) { this.placeFreekickBall(); o.taker ??= this.freekickTaker(); ref.goTo = null; return this.finishRestart(o); }
    if (o.phase === 'settle') {
      if ((o.t > OUT.settleMin && ball.speed < 1 && ball.z < 0.05) || o.t > OUT.settleMax) o.phase = 'ref';
    } else if (o.phase === 'ref') {
      ref.goTo = { x: ball.x, y: ball.y };
      if (dist(ref.x, ref.y, ball.x, ball.y) < 0.8) {
        ball.held = ref;
        ref.goTo = { x: o.x, y: o.y };
        o.phase = 'refwalk';
      }
    } else if (o.phase === 'refwalk') {
      if (dist(ref.x, ref.y, o.x, o.y) < 0.4) {
        this.placeFreekickBall();
        ref.goTo = { x: o.x + (L / 2 - o.x) * 0.15, y: o.y + (o.y < CY ? 6 : -6) };   // se aparta un poco
        o.taker = this.freekickTaker();
        o.fetcher = o.taker;
        this.restartTaker = o.taker;
        this.outActors = new Set([o.taker]);
        o.phase = 'fetch'; o.fetchT = 0;
      }
    } else if (o.phase === 'fetch') {
      const p = o.taker;
      if (dist(p.x, p.y, ball.x, ball.y) < 0.7 || (o.fetchT += dt) > OUT.giveUp) {
        ref.goTo = null;
        this.finishRestart(o);
      }
    }
  }

  placeFreekickBall() {
    const o = this.out, ball = this.ball;
    ball.held = null;
    ball.reset(o.x, o.y);
    ball.dead = true;
  }

  freekickTaker() {
    const o = this.out;
    return o.team.nearestTo(o.x, o.y, p => p.state === 'normal' && !p.isGK) || o.team.gk;
  }

  // Ya en el punto: saque de banda con el balón por encima de la cabeza; córner y saque de puerta,
  // con el balón en el suelo. A partir de aquí, como siempre: hay que golpear (o saca solo).
  finishRestart(r) {
    const { kind, team, taker, x, y } = r;
    const ball = this.ball;
    if (r.fetcher && r.fetcher !== taker) { r.fetcher.carrying = false; r.fetcher.hasBall = false; }
    this.outActors = null;
    taker.place(x, y);
    taker.carrying = false;
    taker.throwIn = kind === 'throw';
    taker.faceTo(kind === 'corner' ? team.oppGoalX - team.dir * 11 : kind === 'freekick' ? team.oppGoalX : L / 2, CY);
    // Saques de banda, de esquina y de puerta: no hay fuera de juego en ese golpeo.
    taker.restartKick = kind === 'throw' || kind === 'corner' || kind === 'goalkick' || !!r.penalty;
    this.restartKind = r.penalty ? 'penalty' : kind;
    if (r.penalty) {
      // Penalti: el portero en la línea de gol, y el resto fuera del área (a 9,15 m del punto).
      const def = team.opponent, gk = def.gk;
      if (gk) { gk.place(def.ownGoalX + def.dir * 0.3, CY); gk.faceTo(x, y); }
      const edge = def.ownGoalX + def.dir * (F.boxDepth + 1.5);
      for (const q of this.players) {
        if (q === taker || q === gk) continue;
        if (def.progress(q.x) < (F.boxDepth + 1) / F.length && Math.abs(q.y - CY) < F.boxWidth / 2 + 1) q.place(edge, q.y);
      }
    }
    if (kind === 'freekick') {
      // En la falta, los rivales a 9,15 m del balón.
      for (const o2 of team.opponent.players) {
        const d = dist(o2.x, o2.y, x, y);
        if (d < F.centerRadius && !o2.isGK) {
          const k = F.centerRadius / (d || 1);
          o2.place(x + (o2.x - x) * k, y + (o2.y - y) * k + (d === 0 ? F.centerRadius : 0));
        }
      }
    }
    ball.dead = false; ball.inCrowd = false;
    this.giveBall(taker, true);
    // El balón, ya en su sitio: encima de la cabeza (banda) o en el suelo delante del pie.
    ball.z = taker.throwIn ? OUT.throwHeight : 0;
    ball.x = taker.x + taker.fx * (taker.throwIn ? 0.05 : 0.55);
    ball.y = taker.y + taker.fy * (taker.throwIn ? 0.05 : 0.55);
    ball.vx = ball.vy = ball.vz = 0;
    this.out = null;
    this.state = 'restart';
    this.restartWait = 0.6;
    this.restartTaker = taker;
  }

  setupRestart(kind, team, x, y) {
    const ball = this.ball;
    let taker;
    if (kind === 'goalkick') taker = team.gk;
    else taker = team.nearestTo(x, y, p => !p.isGK);
    // Entrenamiento: si el saque es para un equipo sin jugadores de campo, es para el tuyo
    // (un córner a tu favor no tiene sentido en tu propia portería: saque de puerta).
    if (!taker) {
      team = team.opponent;
      if (kind === 'corner') { kind = 'goalkick'; taker = team.gk; x = team.ownGoalX + team.dir * F.smallBoxDepth; y = CY; }
      else taker = team.nearestTo(x, y, p => !p.isGK);
    }
    ball.reset(x, y);
    taker.place(x - (kind === 'throw' ? 0 : 0), y);
    // Mira hacia dentro del campo.
    taker.faceTo(kind === 'corner' ? team.oppGoalX - team.dir * 11 : L / 2, CY);
    this.giveBall(taker, true);
    // Los rivales se apartan.
    for (const o of team.opponent.players) {
      const d = dist(o.x, o.y, x, y);
      if (d < 6 && !o.isGK) {
        const k = 6 / (d || 1);
        o.place(x + (o.x - x) * k, y + (o.y - y) * k + (d === 0 ? 6 : 0));
      }
    }
    this.state = 'restart';
    this.restartWait = 1.0;
    this.restartTaker = taker;
    this.restartKind = kind;
    const names = { throw: 'Saque de banda', corner: 'Córner', goalkick: 'Saque de puerta' };
    this.show(names[kind], 1.0);
    this.restartName = names[kind];
    sfx.whistle(0.15);
  }

  giveBall(p, mustPass = false) {
    const ball = this.ball;
    // Doble toque: quien ha sacado no puede volver a jugar el balón hasta que lo toque otro.
    if (this.twoTouch && !mustPass) {
      if (p === this.twoTouch && this.state === 'play') { this.doubleTouch(p); return; }
      this.twoTouch = null;
    }
    if (mustPass) this.twoTouch = null;
    p.restartBall = mustPass;          // este balón es un saque: su primer golpeo cuenta como tal
    if (ball.owner) ball.owner.hasBall = false;
    ball.owner = p;
    p.hasBall = true;
    p.mustPass = mustPass;
    p.stealCD = 0.4;
    // Si es su propio balón, que se le había adelantado un poco al conducir, sigue con la jugada:
    // no vuelve a controlar ni a pensar desde cero.
    const again = ball.lastTouch === p && p.lostT != null && this.time - p.lostT < 1.2 && !mustPass;
    ball.lastTouch = p;
    if (again) return;
    p.holdT = 0;
    // Recibe, mira, controla y juega: lo que tarda depende del ritmo elegido (con un rival encima, menos).
    const pace = this.pace, rival = p.team.opponent?.nearestTo(p.x, p.y);
    const pressed = rival && Math.hypot(rival.x - p.x, rival.y - p.y) < pace.pressDist;
    p.thinkT = pressed ? pace.pressured + Math.random() * 0.15
      : pace.control[0] + Math.random() * (pace.control[1] - pace.control[0]);
    p.ctrlT = p.thinkT;           // mientras mira y piensa, lleva el balón sin prisa (no se queda parado)
    p.regateT = 0; p.carryA = undefined; p.fetching = false;
    p.touchCD = 0;
    // Primer control: durante un instante atrae el balón al pie, delante y hacia donde quiere ir.
    p.trapT = PLAYER.trapTime;
    // El portero la coge con las manos en su área; fuera, juega con los pies.
    p.atFeet = p.isGK && !mustPass && !this.inOwnBox(p);
    if (this.inHands(p) || mustPass) { ball.vx = ball.vy = 0; }
    ball.vz = 0;
  }

  onKick(p, type) {
    if (this.twoTouch) {
      if (p !== this.twoTouch) this.twoTouch = null;
      else if (this.state === 'play') { this.doubleTouch(p); return; }
    }
    if (p.restartBall) { p.restartBall = false; this.twoTouch = p; }
    this.offsideOnKick(p);
    noteKick(this, p, type);
    if (this.state !== 'play' && this.state !== 'restart' && this.state !== 'kickoff') return;
    if (type === 'shot') this.stats.shots[p.team === this.home ? 0 : 1]++;
    sfx.kick(type === 'shot' ? 1 : type === 'loft' ? 0.8 : 0.55);
  }

  // ---------- Bucle principal ----------

  update(dt) {
    if (!(dt > 0)) return;            // un paso nulo o negativo rompe la física (NaN)
    // El campo en juego es global: si se cambió para otro partido (el de fondo del menú), se repone.
    if (F.small !== this.small) setField(this.small);
    this.time += dt;
    this.messageT = Math.max(0, this.messageT - dt);

    // Escena del túnel de vestuarios (entrada al descanso o al final, salida a la segunda parte).
    if (this.tunnelShow) {
      const show = this.tunnelShow;
      this.ball.update(dt);
      show.update(dt);                 // después: si el árbitro lleva el balón, lo coloca en su mano
      if (show.done) this.afterTunnel();
      return;
    }
    if (this.outCut && !this.fastForward) this.stepOutCut(dt);
    // Descanso con todos en el vestuario (menú) o partido acabado: nada se mueve.
    if (this.state === 'interval' || this.state === 'over') return;
    recordFrame(this, dt);             // registro de goles (solo en modo desarrollo)

    if (this.state === 'goal' || this.state === 'half' || this.state === 'end') {
      this.stateT -= dt;
      // Los jugadores siguen moviéndose un poco (celebración / vuelta).
      for (const p of this.players) { p.mx *= 0.9; p.my *= 0.9; p.update(dt); }
      this.referee.update(dt, this.ball);
      for (const l of this.linesmen) l.update(dt, this.ball);
      this.ball.update(dt);
      if (this.stateT <= 0) this.afterPause();
      return;
    }

    if (this.state === 'kickoff') {
      this.restartWait -= dt;
      if (!this.whistled && this.restartWait <= 0) { this.whistled = true; sfx.whistle(0.4); }
      // Empieza el juego cuando quien saca suelta el balón.
      if (this.whistled && this.ball.owner !== this.restartTaker) {
        this.state = 'play';
        this.restartTaker = null;
      }
    } else if (this.state === 'restart') {
      this.restartWait -= dt;
      if (this.restartWait <= 0) {
        this.state = 'play';
        this.restartTaker = null;
      }
    }

    updateCorner(this, dt);
    if (!this.fastForward) for (const h of this.humans) h.update(this, dt);
    for (const t of this.teams) t.updateAI(this, dt);
    const guard = this.restartGuard;
    if (guard) this.keepRestartDistance(guard);
    this.checkEncroach(guard, dt);
    for (const p of this.players) if (p.cardT > 0) p.cardT -= dt;
    if (this.state === 'out') this.outMove();
    for (const p of this.players) p.update(dt);
    this.referee.update(dt, this.ball);
    for (const l of this.linesmen) l.update(dt, this.ball);

    this.dribble(dt);
    const ev = this.ball.update(dt);
    if (this.state === 'out') this.outProgress(dt);

    if (this.state === 'play') {
      this.clock += dt;
      this.trample(dt);
      // Cansancio, en minutos de partido (45 por parte, dure lo que dure la parte de verdad).
      const gameMin = dt * 45 / this.halfDuration;
      const wear = this.half === 2 ? FATIGUE.secondHalf : 1;
      for (const p of this.players) if (!p.isGK) p.tire(gameMin, wear);   // el portero no se cansa
      const owner = this.ball.owner || this.ball.lastTouch;
      if (owner) this.stats.possession[owner.team === this.home ? 0 : 1] += dt;
      this.contacts(dt);
      if (this.ball.onPost) { sfx.post(); this.ball.onPost = false; }
      if (this.state === 'play') this.checkOffside();
      // Ya lo ha tocado otro (un rival, un compañero, el portero…): quien sacó puede volver a jugar.
      if (this.twoTouch && this.ball.lastTouch && this.ball.lastTouch !== this.twoTouch) this.twoTouch = null;
      if (this.state !== 'play') return;
      if (ev) this.handleEvent(ev);
      // Al cumplirse el tiempo, el árbitro no pita en mitad de una ocasión: espera a que acabe
      // (como mucho EXTRA_MAX segundos más), igual para los dos equipos.
      else if (this.clock >= this.halfDuration && !this.training &&
        (this.clock >= this.halfDuration + EXTRA_MAX || !this.dangerPlay())) this.endHalf();
    }
  }

  // Cada jugador que corre gasta un poco la celda que pisa (y menos las de al lado).
  trample(dt) {
    const k = dt * WEAR_RATE * 60 / this.halfDuration;
    for (const p of [...this.players, this.referee]) {
      const sp = Math.hypot(p.vx, p.vy);
      if (sp < 1) continue;
      const cx = Math.floor((p.x + WEAR_PAD) / WEAR_CELL), cy = Math.floor((p.y + WEAR_PAD) / WEAR_CELL);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= WEAR_W || y >= WEAR_H) continue;
        const i = y * WEAR_W + x;
        this.wear[i] = Math.min(1, this.wear[i] + k * sp * (dx || dy ? 0.35 : 1));
      }
    }
  }

  // Conducción. El balón solo va pegado en las manos del portero y en los saques;
  // el resto del tiempo rueda libre y el jugador lo va empujando con toques cortos.
  dribble(dt) {
    const ball = this.ball;
    const p = ball.owner;
    ball.attached = false;
    if (ball.held) {
      // En las manos del árbitro (tras un fuera de juego), a media altura.
      const h = ball.held;
      ball.x = h.x + h.fx * 0.3; ball.y = h.y + h.fy * 0.3; ball.z = OUT.carryHeight;
      ball.vx = ball.vy = ball.vz = 0;
      ball.attached = true;
      return;
    }
    if (!p) return;
    // Si el portero sale del área con el balón en las manos, lo baja al pie y sigue como un jugador más.
    if (this.inHands(p) && !p.carrying && !this.inOwnBox(p)) { p.atFeet = true; ball.z = 0; p.trapT = PLAYER.trapTime; }
    // El portero no suelta el balón al levantarse de una estirada.
    const holding = p.state === 'dive' || p.state === 'jump' || (this.inHands(p) && p.state === 'getup');
    if (p.state !== 'normal' && !holding) { ball.owner = null; p.hasBall = false; return; }
    if (this.inHands(p) || p.mustPass || p.carrying) {
      // En las manos del portero, en los brazos (llevándolo al saque), encima de la cabeza (saque
      // de banda) o en el suelo delante del pie (córner, saque de puerta, saque de centro).
      const off = p.throwIn ? 0.05 : p.carrying ? 0.35 : p.isGK ? 0.35 : 0.55;
      const tx = p.x + p.fx * off, ty = p.y + p.fy * off;
      const k = Math.min(1, dt * 16);
      ball.x += (tx - ball.x) * k;
      ball.y += (ty - ball.y) * k;
      ball.z = p.throwIn ? OUT.throwHeight : p.carrying ? OUT.carryHeight : p.isGK && !p.mustPass ? 1.1 + p.z : 0;
      ball.vx = p.vx; ball.vy = p.vy; ball.vz = 0;
      ball.spin = 0;
      ball.attached = true;
      return;
    }

    const dx = ball.x - p.x, dy = ball.y - p.y, d = Math.hypot(dx, dy);
    // Se le ha escapado: el balón queda suelto y se lo lleva quien llegue antes (él también).
    if (d > PLAYER.loseDist) { ball.owner = null; p.hasBall = false; p.lostT = this.time; return; }
    p.touchCD = Math.max(0, (p.touchCD || 0) - dt);
    if (ball.z > 0.3 || p.state !== 'normal') return;

    const sp = Math.hypot(p.vx, p.vy);
    // Hacia dónde quiere ir: lo que pide el mando (o la IA); si no pide nada, hacia donde corre o mira.
    let mx = p.mx, my = p.my;
    const ml = Math.hypot(mx, my);
    if (ml >= 0.2) { mx /= ml; my /= ml; }
    else if (sp > 0.8) { mx = p.vx / sp; my = p.vy / sp; }
    else { mx = p.fx; my = p.fy; }
    const fwd = dx * mx + dy * my, side = -dx * my + dy * mx;

    // Control: si el balón está dentro de su radio pero no delante, en la línea por la que quiere
    // correr (le llega de lado, por detrás, o acaba de hacerse con él), lo atrae con el pie y lo deja
    // delante, orientado hacia donde quiere ir. Parado, lo mismo: lo deja delante del pie.
    const ahead = fwd > 0.15 && Math.abs(side) < PLAYER.touchSide * 0.7;
    if (d < PLAYER.controlDist && (p.trapT > 0 || sp < 0.8 || !ahead)) {
      p.trapT = Math.max(0, (p.trapT || 0) - dt);
      const tx = p.x + mx * 0.45, ty = p.y + my * 0.45;
      const k = 1 - Math.exp(-PLAYER.trapPull * dt);
      ball.vx += (p.vx + (tx - ball.x) * 8 - ball.vx) * k;
      ball.vy += (p.vy + (ty - ball.y) * 8 - ball.vy) * k;
      ball.vz = 0; ball.spin = 0;
      ball.lastTouch = p;
      return;
    }
    // Tú, al soltar la dirección con el balón cerca: lo pisas y se queda contigo (no se te escapa).
    if (p.human && ml < 0.2 && d < 1.6 && ball.z < 0.3) {
      const k = 1 - Math.exp(-PLAYER.stopBall * dt);
      ball.vx += (p.vx - ball.vx) * k; ball.vy += (p.vy - ball.vy) * k;
      return;                 // (y no le da otro toque hacia delante mientras frena)
    }
    if (sp < 0.8) return;

    // Corriendo: toca el balón cuando lo tiene delante y a su alcance.
    if (p.touchCD > 0 || d > PLAYER.touchReach || fwd < -0.15 || Math.abs(side) > PLAYER.touchSide) return;
    // El toque sale hacia donde quiere ir (y no exactamente hacia donde mira): así se gira con el balón.
    // Cuanto menos hábil, más largo y más torcido el toque.
    const clumsy = Math.max(0, 1.1 - p.touchSkill);
    // Se toca según la velocidad a la que quiere ir (al arrancar aún va despacio, pero acelera enseguida).
    const want = (sp + Math.max(sp, Math.min(1, ml) * p.maxSpeed * p.skill * PLAYER.dribbleSpeed)) / 2;
    const push = want * ((p.human ? PLAYER.humanTouchPush : PLAYER.touchPush) + Math.random() * (p.human ? 0.05 : 0.12) + clumsy * 0.8);
    const ang = (Math.random() - 0.5) * (0.05 + clumsy * 0.9);
    const c = Math.cos(ang), s = Math.sin(ang);
    ball.vx = (mx * c - my * s) * push;
    ball.vy = (mx * s + my * c) * push;
    ball.vz = 0;
    ball.spin = 0;
    ball.lastTouch = p;
    p.touchCD = PLAYER.touchCooldown;
  }

  contacts(dt) {
    const ball = this.ball;
    const owner = ball.owner;
    const players = this.players;

    // Balón que se le ha alejado al que lo conduce: lo coge quien esté más cerca y a su alcance.
    if (owner && !ball.attached && ball.z < 0.6) {
      const dOwn = dist(owner.x, owner.y, ball.x, ball.y);
      if (dOwn > 0.9) {
        for (const o of players) {
          if (o === owner || o.state !== 'normal' || o.kickCD > 0) continue;
          const d = dist(o.x, o.y, ball.x, ball.y);
          const rel = Math.hypot(ball.vx - o.vx, ball.vy - o.vy);
          if (d < PLAYER.controlDist && d < dOwn - 0.3 && rel < PLAYER.controlMaxSpeed) {
            this.giveBall(o);
            if (o.team !== owner.team) sfx.kick(0.3);
            return;
          }
        }
      }
    }

    // Robos al poseedor.
    // (Nadie puede quitarle el balón a quien va a sacar: primero tiene que golpear.)
    if (owner && owner.stealCD <= 0 && !owner.mustPass && !this.inHands(owner)) {
      for (const o of owner.team.opponent.players) {
        if (o.state !== 'normal' || o.kickCD > 0) continue;
        // El portero en su área se tira a los pies y se lo queda casi seguro (uno contra uno).
        const gkBox = o.isGK && this.inOwnBox(o);
        if (dist(o.x, o.y, ball.x, ball.y) < (gkBox ? o.keeperReach.reach : 0.8)) {
          const rate = (gkBox ? KEEPER.smother : o.human ? 2.6 : 1.5) * o.skill *
            (owner.isGK ? 1 + KEEPER.feetSteal * (1 - owner.touchSkill) : 1);
          if (Math.random() < rate * dt) {
            owner.kickCD = 0.4;
            this.giveBall(o);
            o.stealCD = 0.6;
            sfx.kick(0.3);
            break;
          }
        }
      }
    }

    // Entradas en plancha.
    for (const p of players) {
      if (p.state !== 'slide' || p.slideHit) continue;
      if (dist(p.x, p.y, ball.x, ball.y) < 1.1 && ball.z < 0.6 && ball.owner !== p && !ball.owner?.mustPass) {
        // Llega al balón, pero si entra por la espalda del que lo lleva y lo derriba, es falta.
        const victim = ball.owner && ball.owner.team !== p.team ? ball.owner : null;
        const foul = victim && this.fromBehind(p, victim) && Math.random() < FOUL.behindBall;
        if (ball.owner) ball.owner.fall(0.7);
        if (foul) { p.slideHit = true; if (this.callFoul(p, victim)) return; }
        ball.owner = null;
        const sp = Math.hypot(p.vx, p.vy);
        ball.kick(p.fx * (6 + sp * 0.6), p.fy * (6 + sp * 0.6) + (Math.random() - 0.5) * 3, 0.5);
        ball.lastTouch = p;
        p.slideHit = true;
        p.kickCD = 0.2;
        sfx.kick(0.5);
      } else {
        for (const o of p.team.opponent.players) {
          if (o.state === 'normal' && !(o === ball.owner && this.inHands(o)) && dist(p.x, p.y, o.x, o.y) < 0.8) {
            o.fall();
            p.slideHit = true;
            if (o === ball.owner) { ball.owner = null; o.hasBall = false; }
            // Se lleva al jugador sin tocar el balón: falta.
            if (this.callFoul(p, o)) return;
          }
        }
      }
    }
    for (const p of players) if (p.state !== 'slide') p.slideHit = false;

    if (ball.owner || ball.inNet) return;

    this.aiJumps();

    // Balón suelto: control, despeje, rebote o parada.
    let best = null, bestD = Infinity, bestDist = 0;
    for (const p of players) {
      if (p.kickCD > 0) continue;
      if (p === this.twoTouch && !p.human) continue;     // la IA no comete doble toque: lo deja pasar
      const d = dist(p.x, p.y, ball.x, ball.y);
      const gkHands = p.isGK && this.inOwnBox(p);
      // El portero alcanza según su postura (de pie, estirándose en el aire o ya tumbado).
      const reach = gkHands ? p.keeperReach.reach : PLAYER.controlDist;
      const maxZ = gkHands ? p.keeperReach.maxZ : 0.6;
      if (p.state === 'fallen' || p.state === 'slide' || p.state === 'getup') continue;
      const rel = ball.z - p.z;            // altura del balón respecto a los pies
      const airborne = p.state === 'jump';
      // En el aire, un jugador de campo no puede controlar un balón con el pie.
      // En su área, el portero que llega al balón se impone al jugador de campo que también llega.
      const dEff = gkHands ? d - KEEPER.priority : d;
      if (d < reach && ball.z < maxZ && ball.z >= (gkHands ? p.keeperReach.minZ : 0) && dEff < bestD && (!airborne || gkHands)) { best = p; bestD = dEff; bestDist = d; }

      // Ritmo pausado: un balón a media altura, sin rivales cerca y lejos del área rival, se controla
      // (pecho, muslo) en vez de rematarlo a la primera.
      if (this.pace.cushion && !p.human && !p.isGK && p.state === 'normal' && d < PLAYER.controlDist + 0.3 &&
          rel >= 0.6 && rel < 1.4 && p.team.progress(p.x) < 0.78 &&
          Math.hypot(ball.vx - p.vx, ball.vy - p.vy) < PLAYER.controlMaxSpeed) {
        const rival = p.team.opponent.nearestTo(p.x, p.y);
        if (!rival || Math.hypot(rival.x - p.x, rival.y - p.y) > 3) {
          this.giveBall(p);
          ball.vx = p.vx; ball.vy = p.vy;      // amortigua: el balón le cae a los pies
          p.stealCD = 0.25;
          return;
        }
      }
      // Cabezazos y voleas automáticos de la IA (también saltando).
      if (!p.human && !p.isGK && (p.state === 'normal' || airborne) &&
          d < PLAYER.headReach && rel >= 0.6 && ball.z < p.headZ) {
        this.aiAerial(aerialDuel(this, p));
        return;
      }
      // Rebote en el cuerpo.
      if (d < PLAYER.radius + BALL.radius && rel > -0.1 && rel < PLAYER.height && !gkHands) {
        const nx = (ball.x - p.x) / (d || 1), ny = (ball.y - p.y) / (d || 1);
        const rvx = ball.vx - p.vx, rvy = ball.vy - p.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0 && Math.hypot(rvx, rvy) > PLAYER.controlMaxSpeed) {
          ball.vx -= 1.35 * vn * nx; ball.vy -= 1.35 * vn * ny;
          ball.vz += Math.random() * 2;
          ball.lastTouch = p;
          p.kickCD = 0.25;
          sfx.kick(0.4);
          return;
        }
      }
    }
    if (!best) return;

    const rel = Math.hypot(ball.vx - best.vx, ball.vy - best.vy) + Math.abs(ball.vz) * 0.5;
    if (best.isGK && this.inOwnBox(best)) {
      // Una sola oportunidad por golpeo: si está estirado y el tiro es fuerte, puede no llegar.
      if (best.triedKick === ball.kickId) {
        // Ya falló la estirada: solo puede recogerla si va lenta.
        if (rel < 9) { this.giveBall(best); sfx.catch(); }
        return;
      }
      best.triedKick = ball.kickId;
      // Tiro flojo a puerta: casi siempre suyo, pero a veces se le escurre (una «cantada»).
      if (Math.hypot(ball.vx, ball.vy) < KEEPER.slowShot && !best.human && goalThreat(best.team, this) && Math.random() < KEEPER.slowMiss) {
        best.kickCD = 1.4;           // se le ha ido: ya no llega a tiempo
        return;
      }
      const reach = best.keeperReach.reach;
      // Lo que importa es a qué distancia de él pasa el balón: al cuerpo es suyo; a la punta de los dedos
      // y fuerte, cuesta más.
      const bs = Math.hypot(ball.vx, ball.vy);
      const wide = bs > 1 ? Math.abs((best.x - ball.x) * ball.vy - (best.y - ball.y) * ball.vx) / bs : bestDist;
      const stretch = Math.min(1, wide / reach);
      const far = best.state === 'dive' ? Math.max(0, best.diveFrom - KEEPER.standSave) * (best.human ? KEEPER.humanDive : 1) : 0;
      const late = Math.max(0, 1 - (ball.age ?? 1) / KEEPER.pointBlank) * Math.min(1, wide / 0.6);
      const reachChance = 1 - (Math.max(0, stretch - 0.3) * KEEPER.stretchMiss + far * KEEPER.diveMiss + late * 1.2) * Math.min(1, rel / 22);
      if (Math.random() > reachChance * best.skill) return;
      const lastOwn = ball.lastTouch && ball.lastTouch.team === best.team && ball.lastTouch !== best;
      const catchChance = rel < 14 ? 0.97 : rel < 22 ? 0.7 : 0.4;
      if (Math.random() < catchChance * best.skill || rel < 8) {
        if (lastOwn && rel > 3) {
          // Cesión de un compañero: la controla con el pie.
          this.giveBall(best);
        } else {
          this.giveBall(best);
          best.holdT = 0;
          if (rel > 14) this.show('¡Paradón!', 1);
        }
        sfx.catch();
      } else {
        // Despeje de puños.
        ball.vx = -ball.vx * 0.35 + best.team.dir * 3;
        ball.vy = ball.vy * 0.4 + (Math.random() - 0.5) * 10;
        ball.vz = 2 + Math.random() * 4;
        ball.lastTouch = best;
        best.kickCD = 0.4;
        sfx.kick(0.6);
      }
      return;
    }
    if (rel < PLAYER.controlMaxSpeed) {
      this.giveBall(best);
      best.stealCD = 0.25;
    }
  }

  // La IA salta si el balón le va a pasar por encima de la cabeza pero a su alcance saltando.
  // Calcula dónde estará el balón cuando le llegue y salta con el tiempo justo.
  aiJumps() {
    const ball = this.ball;
    const standHead = PLAYER.height + 0.15;
    for (const p of this.players) {
      if (p.human || p.state !== 'normal' || p.z > 0) continue;
      if (p.isGK && !this.inOwnBox(p)) continue;
      const dx = p.x - ball.x, dy = p.y - ball.y;
      const d = Math.hypot(dx, dy);
      if (d > 3) continue;
      // Velocidad del balón hacia el jugador y tiempo hasta que llegue.
      const vTo = (ball.vx * dx + ball.vy * dy) / (d || 1);
      const t = d < 0.6 ? 0 : d / Math.max(vTo, 0.5);
      if (t > 0.4) continue;
      const zAt = ball.z + ball.vz * t - 4.905 * t * t;
      const reachTop = p.isGK ? 2.7 + 0.8 : standHead + 0.8;
      const reachLow = p.isGK ? 2.5 : standHead - 0.1;
      if (zAt > reachLow && zAt < reachTop && Math.random() < 0.85 * p.skill) p.jump(1);
    }
  }

  aiAerial(p) {
    const ball = this.ball;
    const type = ball.z - p.z > 1.3 ? 'header' : 'volley';
    const play = p.team.aerialPlay(this, p, type);
    // En un córner, con un defensa encima el remate sale flojo y desviado.
    const c = play.shot ? crowded(this, p) : 0;
    p.kick(ball, play.dx, play.dy + (Math.random() - 0.5) * 9 * c, play.power * (1 - 0.35 * c), type);
    this.onKick(p, play.shot ? 'shot' : 'ground');
  }

  // ¿Tiene el portero el balón en las manos? (No al sacar de puerta ni si lo lleva en los pies.)
  inHands(p) { return p.isGK && p.hasBall && !p.mustPass && !p.atFeet; }

  inOwnBox(p) {
    const t = p.team;
    return t.progress(p.x) < (F.boxDepth + 0.5) / F.length &&
      Math.abs(p.y - CY) < F.boxWidth / 2 + 0.5;
  }

  handleEvent(ev) {
    const ball = this.ball;
    const last = ball.lastTouch?.team || this.home;
    if (ev.type === 'goal') {
      const scorer = ev.side === 'left'
        ? (this.home.dir < 0 ? this.home : this.away)
        : (this.home.dir > 0 ? this.home : this.away);
      scorer.score++;
      onGoal(this, scorer);
      this.state = 'goal';
      this.stateT = 3;
      this.lastScorer = scorer;
      this.show('¡GOOOL!', 3);
      sfx.goal();
      for (const p of this.players) p.hasBall = false;
      ball.owner = null;
      return;
    }
    if (ev.type === 'throw') {
      const team = last.opponent;
      const x = Math.max(F.x0 + 1, Math.min(F.x1 - 1, ball.x));
      const y = ball.y < CY ? F.y0 : F.y1;
      this.raiseFlag(x);
      this.beginOut('throw', team, x, y);
      return;
    }
    // Línea de fondo.
    const gx = ev.side === 'left' ? F.x0 : F.x1;
    const defending = this.teams.find(t => t.ownGoalX === gx);
    if (last === defending) {
      const att = defending.opponent;
      this.beginOut('corner', att, gx === F.x0 ? F.x0 + 0.5 : F.x1 - 0.5, ball.y < CY ? F.y0 + 0.5 : F.y1 - 0.5);
    } else {
      this.beginOut('goalkick', defending, gx + defending.dir * F.smallBoxDepth, CY + (ball.y < CY ? -4 : 4));
    }
  }

  // ¿Hay una ocasión en marcha? Alguien con el balón cerca del área rival (a menos de unos 30 m de
  // la portería), un tiro o un balón que va hacia una portería, o un balón suelto cerca de un área.
  dangerPlay() {
    const b = this.ball, o = b.owner;
    const ss = shotScale();
    const gDist = (x, y) => Math.min(dist(x, y, F.x0, CY), dist(x, y, F.x1, CY));
    if (o) return !o.isGK && dist(o.x, o.y, o.team.oppGoalX, CY) < 30 * ss;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 6) {
      // Va hacia una portería: dónde estará en 2 s.
      const t = 2, nx = b.x + b.vx * t, ny = b.y + b.vy * t;
      if (gDist(nx, ny) < gDist(b.x, b.y) && gDist(b.x, b.y) < 40 * ss) return true;
    }
    return gDist(b.x, b.y) < 20 * ss;
  }

  endHalf() {
    sfx.whistle(1.2);
    // En el campo grande: se paran, descansan y se van al vestuario por el túnel.
    if (!this.small) {
      this.state = this.half === 1 ? 'half' : 'end';
      this.show(this.half === 1 ? 'Descanso' : 'Final del partido', 3.5);
      this.tunnelShow = new TunnelShow(this, 'in');
      return;
    }
    if (this.half === 1) {
      this.state = 'half';
      this.stateT = 3;
      this.show('Descanso', 3);
    } else {
      this.state = 'end';
      this.stateT = 9999;
      this.show('Final del partido', 9999);
    }
  }

  // Al acabar la escena del túnel.
  afterTunnel() {
    const show = this.tunnelShow;
    this.tunnelShow = null;
    if (show.mode === 'in') {
      this.state = this.state === 'half' ? 'interval' : 'over';
      return;
    }
    // Ya están todos en su sitio: saque de centro de la segunda parte.
    for (const e of [...this.players, this.referee, ...this.linesmen]) e.hidden = false;
    this.ball.reset(L / 2, CY);
    this.giveBall(this.restartTaker, true);
    this.state = 'kickoff';
    this.restartWait = 1.6;
    this.whistled = false;
    this.kickDelay = 0.3 + Math.random() * 0.5;
    this.show(this.half === 1 ? 'Saque inicial' : 'Segunda parte', 1.6);
  }

  // Tras el menú del descanso: segunda parte. Sale del túnel el trío arbitral (el árbitro con el balón,
  // que deja en el centro) y detrás los dos equipos, en dos filas; cada uno va a su sitio del saque.
  startSecondHalf() {
    this.half = 2;
    this.clock = 0;
    for (const p of this.players) p.stamina = Math.min(1, p.stamina + FATIGUE.halfTime);
    for (const t of this.teams) t.dir *= -1;
    this.walkOut(this.away);
  }

  // Salida del vestuario hasta el saque de centro de `team` (al empezar el partido y tras el descanso).
  walkOut(team) {
    this.setupKickoff(team);
    // El balón espera en el centro; quien saca lo recibe al llegar a su sitio.
    this.ball.owner = null;
    for (const p of this.players) p.hasBall = false;
    const r = this.referee;
    const out = { ref: { x: r.x, y: r.y }, linesmen: [], players: [] };
    for (const l of this.linesmen) {
      out.linesmen.push({ e: l, x: l.half ? L * 0.75 : L * 0.25, y: l.side < 0 ? -1.2 : W + 1.2, fx: 0, fy: -l.side });
    }
    const hp = this.home.players, ap = this.away.players;
    for (let i = 0; i < Math.max(hp.length, ap.length); i++) {
      for (const [p, lane] of [[hp[i], -1], [ap[i], 1]]) if (p) out.players.push({ e: p, x: p.x, y: p.y, fx: p.fx, fy: p.fy, lane });
    }
    this.state = 'walkon';
    this.messageT = 0;
    this.tunnelShow = new TunnelShow(this, 'out', out);
  }

  afterPause() {
    if (this.state === 'goal') {
      this.setupKickoff(this.lastScorer.opponent);
    } else if (this.state === 'half') {
      this.half = 2;
      this.clock = 0;
      // En el descanso se recuperan dos niveles de cansancio.
      for (const p of this.players) p.stamina = Math.min(1, p.stamina + FATIGUE.halfTime);
      for (const t of this.teams) t.dir *= -1;
      this.setupKickoff(this.away);
    }
  }
}
