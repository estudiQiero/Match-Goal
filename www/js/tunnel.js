// Túnel de vestuarios: entrada al descanso y al final del partido, y salida para la segunda parte.
//
// Entrada: al pitar el final de una parte los jugadores se paran y descansan un poco; la valla del
// medio campo (banda lejana) se aparta, se abren las puertas y cada uno va hacia el túnel desde donde
// esté, en dos filas, mezclados los dos equipos. El árbitro recoge el balón y, con los linieres, espera
// junto a la boca; cuando ha entrado el último jugador entran los tres en formación: delante el árbitro
// con el balón y detrás los dos linieres.
// Salida: primero el trío arbitral en la misma formación; al pisar el césped los linieres se van a su
// banda y el árbitro lleva el balón al centro, lo deja en el suelo y se va a su sitio. Detrás salen los
// dos equipos, uno por fila, y cada jugador va a su sitio del saque de centro.
// Se puede saltar (espacio, Esc o un toque): fundido a negro y todos ya en su sitio.
import { PITCH, WALLS } from './config.js';
import { turnToward } from './player.js';

// Medidas del túnel (m). y0: boca, a ras de la valla; back: las puertas, al fondo de la rampa.
export const TUNNEL = { x: PITCH.length / 2, w: 6, wall: 0.6, depth: 5, drop: 1.4, doorH: 2.1, height: 2.2 };
export const TUNNEL_Y0 = -WALLS.far - 0.25;
export const TUNNEL_BACK = TUNNEL_Y0 - TUNNEL.depth;

const L = PITCH.length, CY = PITCH.width / 2;
const LANE = 0.8;           // separación de cada fila respecto al centro
const GAP = 1.25;           // distancia mínima con el de delante en la misma fila
// Todos van andando: es una pausa (quien tenga prisa la salta con la barra espaciadora).
const WALK = 2.1;           // m/s andando
const ACCEL = 6;
// La salida al campo dura como mucho esto: luego funde a negro y todos aparecen en el saque de centro
// (ya se ha visto lo importante; no hace falta esperar a que lleguen todos andando).
const OUT_MAX = 25;
// Dentro del túnel la rampa sube hacia la cámara: en pantalla, avanzar y subir casi se anulan y
// parecían quietos moviendo las piernas. Ahí van más deprisa (con el mismo paso de piernas), para
// que se les vea salir y entrar con agilidad.
const RAMP = 3.4;
// Algunos, al azar, se ponen a trotar un rato para llegar antes (solo por el césped, nunca en la fila
// del túnel): uno de cada tres, tras unos segundos andando, a esta proporción de su paso.
const JOG_CHANCE = 0.33, JOG = 2.1;
const jogPlan = () => Math.random() < JOG_CHANCE ? { jogAt: 0.5 + Math.random() * 3, jog: JOG + Math.random() * 0.4 } : {};
const TRIO_SIDE = 0.9;      // linieres: a cada lado del árbitro…
const TRIO_BACK = 1.3;      // …y este tanto por detrás
const SPLIT_Y = 1.0;        // al salir, aquí (ya en el césped) el trío se separa

// Tiempos (s).
const REST = 2.2;           // parados tras el pitido
const SLIDE = 1.2;          // la valla se aparta
const DOORS = 0.9;          // las puertas se abren
const CLOSE = 0.9;          // puertas y valla vuelven a su sitio
const FADE = 0.35;          // fundido a negro al saltar la escena (y otro tanto de vuelta)

const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

// Puntos del recorrido a una distancia dx del centro del túnel: delante de la boca (en el césped),
// boca, puerta y dentro (ya a oscuras).
function path(dx) {
  const x = TUNNEL.x + dx;
  return {
    front: [x, -WALLS.far + 1.6],
    mouth: [x, TUNNEL_Y0 - 0.3],
    door: [x, TUNNEL_BACK - 0.2],
    inside: [x, TUNNEL_BACK - 1.7],
  };
}

export class TunnelShow {
  // mode: 'in' (entran al vestuario) | 'out' (salen al campo).
  // out: { ref: { x, y }, linesmen: [{ e, x, y, fx, fy }], players: [{ e, x, y, fx, fy, lane }] }
  // con el sitio final de cada uno (el del árbitro, después de dejar el balón en el centro).
  constructor(match, mode, out = null) {
    this.match = match;
    this.mode = mode;
    this.t = 0;
    this.slide = 0;
    this.doors = 0;
    this.fade = 0;             // 0..1: negro por encima de todo (al saltar la escena)
    this.cut = false;          // ya se ha saltado: la cámara vuelve al juego
    this.done = false;
    this.walkers = [];
    this.carrier = null;       // quien lleva el balón en la mano (el árbitro)
    if (mode === 'in') this.setupIn(); else this.setupOut(out);
  }

  // ---------- Entrada al vestuario ----------

  setupIn() {
    const m = this.match;
    const front = path(0).front;
    const d = e => Math.hypot(e.x - front[0], e.y - front[1]);
    for (const e of [...m.players, m.referee, ...m.linesmen]) {
      e.state = 'normal'; e.stateT = 0; e.z = 0; e.vz = 0; e.flagT = 0;
      if ('hasBall' in e) { e.hasBall = false; e.mustPass = false; }
    }
    if (m.ball.owner) m.ball.owner.hasBall = false;
    m.ball.owner = null;
    // Mezclados: cada uno a la fila que le toca según llega (los más cercanos, primero).
    const rank = [...m.players].sort((a, b) => d(a) - d(b));
    rank.forEach((p, i) => {
      const lane = i % 2 ? 1 : -1;
      this.walkers.push({ e: p, kind: 'player', dx: lane * LANE, lane, start: REST * 0.6 + i * 0.08 + Math.random() * 0.4, ...jogPlan() });
    });
    this.chain();
    // Trío arbitral.
    this.ref = { e: m.referee, kind: 'ref', dx: 0, start: REST * 0.5, phase: 'ball' };
    this.walkers.push(this.ref);
    m.linesmen.forEach((l, i) => this.walkers.push({ e: l, kind: 'line', dx: (i ? 1 : -1) * TRIO_SIDE, start: REST + 0.4 + i * 0.3 }));
  }

  // Quién va delante de quién en cada fila.
  chain() {
    for (const lane of [-1, 1]) {
      const ws = this.walkers.filter(w => w.lane === lane);
      ws.forEach((w, i) => { w.ahead = ws[i - 1] || null; });
    }
  }

  // ---------- Salida al campo ----------

  setupOut(out) {
    const m = this.match;
    const inside = path(0).inside;
    const put = (e, x, y) => {
      e.x = x; e.y = y; e.vx = e.vy = 0; e.fx = 0; e.fy = 1; e.hidden = false;
      e.state = 'normal'; e.stateT = 0; e.z = 0; e.flagT = 0;
    };
    // El trío delante, el árbitro con el balón.
    put(m.referee, inside[0], inside[1]);
    this.ref = { e: m.referee, kind: 'ref', dx: 0, start: SLIDE + DOORS * 0.6, target: [out.ref.x, out.ref.y], face: [0, 1] };
    this.walkers.push(this.ref);
    this.carrier = m.referee;
    out.linesmen.forEach((o, i) => {
      const dx = (i ? 1 : -1) * TRIO_SIDE;
      put(o.e, inside[0] + dx, inside[1] - TRIO_BACK);
      this.walkers.push({ e: o.e, kind: 'line', dx, start: this.ref.start, target: [o.x, o.y], face: [o.fx, o.fy] });
    });
    // Los equipos detrás, uno en cada fila.
    const counts = { [-1]: 0, [1]: 0 };
    for (const o of out.players) {
      const k = counts[o.lane]++;
      const P = path(o.lane * LANE);
      put(o.e, P.inside[0], P.inside[1] - TRIO_BACK - 1 - k * GAP * 0.6);
      this.walkers.push({ e: o.e, kind: 'player', lane: o.lane, dx: o.lane * LANE, k, start: Infinity, target: [o.x, o.y], face: [o.fx, o.fy], ...jogPlan() });
    }
    this.chain();
  }

  // ---------- Paso ----------

  update(dt) {
    if (this.done) return;
    this.t += dt;
    if (this.skipT == null && this.mode === 'out' && this.t >= OUT_MAX) this.skip();
    if (this.skipT != null) return this.stepSkip(dt);
    const ws = this.walkers;
    if (this.mode === 'in') {
      this.slide = ease((this.t - REST) / SLIDE);
      this.doors = ease((this.t - REST - SLIDE) / DOORS);
      this.playersIn = ws.every(w => w.kind !== 'player' || w.passed || w.e.hidden);
      for (const w of ws) this.stepIn(w, dt);
      if (this.closing == null && ws.every(w => w.e.hidden)) this.closing = this.t;
    } else {
      this.slide = ease(this.t / SLIDE);
      this.doors = ease((this.t - SLIDE * 0.6) / DOORS);
      // Los jugadores salen cuando el trío ya ha cruzado la boca.
      if ((this.ref.leg ?? 0) >= 2) for (const w of ws) if (w.kind === 'player' && w.start === Infinity) w.start = this.t + 0.3 + w.k * 0.4 + (w.lane > 0 ? 0.2 : 0);
      for (const w of ws) this.stepOut(w, dt);
      // Cuando salen los últimos jugadores, la cámara se va al centro del campo (y allí espera al saque).
      this.toCenter ||= ws.every(w => w.kind !== 'player' || (w.leg ?? 0) >= 2);
      if (this.closing == null && ws.every(w => w.arrived)) this.closing = this.t;
    }
    if (this.closing != null) {
      this.doors = Math.min(this.doors, 1 - ease((this.t - this.closing) / CLOSE));
      this.slide = Math.min(this.slide, 1 - ease((this.t - this.closing - CLOSE * 0.5) / CLOSE));
      if (this.t > this.closing + CLOSE * 1.5) this.done = true;
    }
    this.holdBall();
  }

  // El balón va en la mano de quien lo lleva (el render lo dibuja junto a su cadera).
  holdBall() {
    const b = this.match.ball, c = this.carrier;
    if (!c) return;
    b.x = c.x; b.y = c.y + 0.02; b.z = 0; b.vx = b.vy = b.vz = 0;
    b.owner = null;
  }

  // Lleva a uno hacia (tx, ty) a la velocidad pedida, sin pisar al de delante de su fila.
  // through: es un punto de paso (sigue de largo, sin frenar al llegar).
  move(w, tx, ty, speed, dt, through = false) {
    const e = w.e;
    const ramp = e.y < TUNNEL_Y0 && Math.abs(e.x - TUNNEL.x) < TUNNEL.w / 2 ? RAMP : 1;
    let want = speed * ramp;
    const a = w.ahead?.e;
    if (a && !a.hidden && w.queued) {
      const gap = Math.hypot(a.x - e.x, a.y - e.y);
      if (gap < GAP) want = 0;
      else if (gap < GAP * 2) want = Math.min(want, (gap - GAP) * 2);
    }
    const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
    const v = d > 0.01 ? (through ? want : Math.min(want, d * 4)) : 0;
    const wx = d > 0.01 ? dx / d * v : 0, wy = d > 0.01 ? dy / d * v : 0;
    const dv = Math.hypot(wx - e.vx, wy - e.vy), k = Math.min(1, ACCEL * dt / Math.max(0.01, dv));
    e.vx += (wx - e.vx) * k; e.vy += (wy - e.vy) * k;
    e.x += e.vx * dt; e.y += e.vy * dt;
    const sp = Math.hypot(e.vx, e.vy);
    if (sp > 0.3) [e.fx, e.fy] = turnToward(e.fx, e.fy, e.vx / sp, e.vy / sp, 7 * dt);
    e.anim = (e.anim || 0) + sp / ramp * dt * 1.6;
    return d;
  }

  // Trote: cuenta el tiempo andando por el césped y, si le toca, se pone a trotar; a pocos metros de
  // donde va (su sitio o la fila del túnel) vuelve a andar. Devuelve por cuánto multiplicar su paso.
  jogging(w, dt, left) {
    if (!w.jog) return 1;
    w.walkT = (w.walkT || 0) + dt;
    return w.walkT > w.jogAt && left > 3 ? w.jog : 1;
  }

  // Quieto: frena poco a poco.
  idle(e, dt) {
    const k = Math.exp(-4 * dt);
    e.vx *= k; e.vy *= k;
    e.x += e.vx * dt; e.y += e.vy * dt;
    e.anim = (e.anim || 0) + Math.hypot(e.vx, e.vy) * dt * 1.6;
  }

  // Sitio de un linier en la formación: detrás del árbitro, según hacia dónde van.
  trioSpot(w) {
    const r = this.ref.e, dir = this.mode === 'in' ? -1 : 1;     // hacia el vestuario: -y; al salir: +y
    return [r.x + w.dx, r.y - dir * TRIO_BACK];
  }

  stepIn(w, dt) {
    const e = w.e;
    if (e.hidden) return;
    if (this.t < w.start) return this.idle(e, dt);
    const P = path(w.dx);
    const pts = [P.front, P.mouth, P.door, P.inside];
    const open = this.doors > 0.8;
    const done = () => { e.hidden = true; e.vx = e.vy = 0; };

    if (w.kind === 'player') {
      w.leg ??= 0;
      const [tx, ty] = pts[w.leg];
      const far = Math.hypot(e.x - P.front[0], e.y - P.front[1]);
      w.queued = far < 6 || w.leg > 0;
      let speed = WALK * (0.92 + (e.index % 5) * 0.03);         // cada uno a su paso
      if (w.leg === 0 && !w.queued) speed *= this.jogging(w, dt, far - 6);
      const d = this.move(w, tx, ty, w.leg === 0 || open ? speed : 0, dt, w.leg > 0 && w.leg < pts.length - 1);
      if (d < 0.35 && (w.leg > 0 || open)) {
        w.leg++;
        if (w.leg === 1) w.passed = true;
        if (w.leg >= pts.length) done();
      }
      return;
    }

    // Trío arbitral: espera junto a la boca (el árbitro, con el balón) hasta que entra el último jugador.
    const wait = [TUNNEL.x, P.front[1] + 3.5];
    const ref = this.ref;
    if (w.kind === 'ref') {
      const b = this.match.ball;
      if (w.phase === 'ball') {
        // A por el balón.
        const d = this.move(w, b.x, b.y, WALK, dt);
        if (d < 0.5) { this.carrier = e; w.phase = 'wait'; }
        return;
      }
      if (w.phase === 'wait') {
        const far = Math.hypot(e.x - wait[0], e.y - wait[1]);
        this.move(w, wait[0], wait[1], WALK, dt);
        const ready = this.walkers.filter(v => v.kind === 'line').every(v => {
          const [sx, sy] = this.trioSpot(v);
          return Math.hypot(v.e.x - sx, v.e.y - sy) < 0.6;
        });
        if (far < 0.3 && this.playersIn && open && ready) { w.phase = 'go'; w.leg = 0; }
        return;
      }
      // En formación hacia dentro.
      const [tx, ty] = pts[w.leg];
      const d = this.move(w, tx, ty, WALK * 0.9, dt, w.leg < pts.length - 1);
      if (d < 0.35 && ++w.leg >= pts.length) { done(); this.carrier = null; }
      return;
    }

    // Linier: mientras el árbitro va a por el balón, a su sitio de espera; luego, detrás de él.
    if (ref.phase !== 'go' && (ref.phase === 'ball' || Math.hypot(ref.e.x - wait[0], ref.e.y - wait[1]) > 3)) {
      this.move(w, wait[0] + w.dx, wait[1] + TRIO_BACK, WALK, dt);
      return;
    }
    // Cuando el árbitro ya ha entrado, siguen hasta dentro por su lado.
    const [tx, ty] = ref.e.hidden ? P.inside : this.trioSpot(w);
    const d = this.move(w, tx, ty, ref.phase === 'go' ? WALK * 1.1 : WALK, dt);
    if (ref.e.hidden && d < 0.35) done();
  }

  stepOut(w, dt) {
    const e = w.e;
    if (w.arrived) return;
    if (this.t < w.start || this.doors < 0.8) return;
    const P = path(w.dx);
    w.leg ??= 0;

    if (w.kind === 'line' && !w.split) {
      // En formación detrás del árbitro hasta pisar el césped.
      const [tx, ty] = this.trioSpot(w);
      this.move(w, tx, ty, WALK * 1.2, dt);
      if (this.ref.e.y > SPLIT_Y) w.split = true;
      return;
    }

    let pts;
    // El árbitro sale, lleva el balón al centro, lo deja y se va a su sitio.
    if (w.kind === 'ref') pts = [P.door, P.mouth, P.front, [L / 2 - 0.6, CY - 0.4], w.target];
    else if (w.kind === 'line') pts = [w.target];
    else pts = [P.door, P.mouth, P.front, w.target];
    const last = pts.length - 1;
    const [tx, ty] = pts[Math.min(w.leg, last)];
    w.queued = w.kind === 'player' && w.leg < last;
    const far = Math.hypot(e.x - w.target[0], e.y - w.target[1]);
    let speed = WALK * (w.kind === 'player' ? 0.92 + (e.index % 5) * 0.03 : 1);
    if (w.kind === 'ref' && w.leg < 4) speed = WALK * (w.leg === 3 ? 1.3 : 0.9);
    if (w.kind === 'player' && w.leg === last) speed *= this.jogging(w, dt, far);   // ya en el césped
    if (w.pause > 0) { w.pause -= dt; speed = 0; }
    // Los puntos del túnel y la boca se pasan de largo; el árbitro sí se para junto al centro.
    const d = this.move(w, tx, ty, speed, dt, w.leg < last && !(w.kind === 'ref' && w.leg === 3));
    if (w.leg < last && d < 0.35) {
      w.leg++;
      // Junto al punto central: deja el balón en el suelo.
      if (w.kind === 'ref' && w.leg === 4) {
        this.carrier = null;
        this.match.ball.reset(L / 2, CY);
        w.pause = 0.6;
      }
    } else if (w.leg === last && d < 0.08 && Math.hypot(e.vx, e.vy) < 0.3) {
      w.arrived = true;
      e.x = w.target[0]; e.y = w.target[1]; e.vx = e.vy = 0;
      [e.fx, e.fy] = w.face;
    }
    if (w.leg === last && d < 1.5) [e.fx, e.fy] = turnToward(e.fx, e.fy, w.face[0], w.face[1], 5 * dt);
  }

  // ---------- Saltar la escena ----------

  // Fundido a negro; en negro todos pasan a su sitio final y se vuelve a ver el juego.
  skip() {
    if (this.skipT == null && !this.done) this.skipT = 0;
  }

  stepSkip(dt) {
    this.skipT += dt;
    if (!this.cut) {
      this.fade = ease(this.skipT / FADE);
      if (this.skipT >= FADE) { this.finish(); this.cut = true; this.skipT = 0; }
      // Al vestuario: en negro ya se puede pasar al menú.
      if (this.cut && this.mode === 'in') this.done = true;
      return;
    }
    this.fade = 1 - ease(this.skipT / FADE);
    if (this.skipT >= FADE) { this.fade = 0; this.done = true; }
  }

  finish() {
    for (const w of this.walkers) {
      w.arrived = true;
      if (this.mode === 'in') { w.e.hidden = true; w.e.vx = w.e.vy = 0; continue; }
      w.e.x = w.target[0]; w.e.y = w.target[1]; w.e.vx = w.e.vy = 0;
      [w.e.fx, w.e.fy] = w.face;
    }
    if (this.mode === 'out') this.match.ball.reset(L / 2, CY);
    this.carrier = null;
    this.slide = 0; this.doors = 0;
  }
}
