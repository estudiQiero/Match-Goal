// Córners. En cuanto el balón sale, los dos equipos van solos al área:
//  - Atacan: unos cuantos rematadores repartidos por el área, dos a la frontal y dos se quedan atrás.
//  - Defienden: cada uno se empareja con un rival y se pone entre él y la portería, por el lado del
//    balón, sin despegarse. Los que sobran: uno al primer palo, otro corta el centro raso y corto, y un
//    delantero se queda arriba para salir a la contra.
// Tras el golpeo siguen con su marca unos segundos, y los que están donde va a caer el balón van a por él.
import { PITCH, FIELD } from './config.js';
import { Ball } from './ball.js';

const CY = PITCH.width / 2, F = FIELD;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const SIM = new Ball();

export const CORNER = {
  after: 5,          // segundos que siguen las marcas tras el golpeo
  range: 26,         // y mientras el balón esté a menos de esto de la portería
  waitMax: 6,        // la CPU no saca hasta que están colocados, o pasan estos segundos
  goalSide: 0.75,    // el defensa, a esto de su hombre hacia la portería…
  ballSide: 0.45,    // …y a esto hacia el balón
  duel: 1.2,         // en el salto, un rival a menos de esto disputa el remate
  duelDef: 0.75,     // y lo gana el que defiende estas veces
};

// Sitios, en metros: [distancia a la línea de gol, distancia al centro hacia el lado del balón].
const BOX = [[5, 3.5], [6.5, -0.5], [6, -5], [10.5, 1.5], [10, -5]];
const EDGE = [[18.5, 5], [19, -7]];
const BACK = [[46, 8], [48, -8]];
const NEAR_POST = [0.8, 3.3], FRONT = [6, 8.5], OUTLET = [34, 0];

const spot = (c, [x, y]) => ({
  x: c.gx + c.dir * x * F.boxDepth / PITCH.boxDepth,
  y: CY + c.side * y * F.boxWidth / PITCH.boxWidth,
});

export function startCorner(match, team, x, y) {
  const def = team.opponent;
  match.corner = { att: team, def, gx: def.ownGoalX, dir: def.dir, side: y < CY ? -1 : 1, jobs: null, taker: null, t: 0, ready: 0 };
}

// Reparto: a cada sitio (o rival) va el más cercano de los que quedan, empezando por lo más importante.
function assign(c, taker) {
  const jobs = new Map();
  c.jobs = jobs; c.taker = taker;
  const take = (free, at, job) => {
    if (!free.length) return null;
    const p = free.reduce((a, b) => (dist(a.x, a.y, at.x, at.y) <= dist(b.x, b.y, at.x, at.y) ? a : b));
    free.splice(free.indexOf(p), 1);
    jobs.set(p, job);
    return p;
  };
  // Atacantes. Atrás se quedan los más defensivos (si son muchos); al área, los demás.
  const att = c.att.players.filter(p => p !== taker && !p.isGK).sort((a, b) => a.slot.d - b.slot.d);
  const back = att.length >= 7 ? att.splice(0, 2) : [];
  for (const s of BACK) take(back, spot(c, s), { at: spot(c, s) });
  for (const s of [...BOX, ...EDGE]) take(att, spot(c, s), { at: spot(c, s) });
  for (const p of att) jobs.set(p, { at: spot(c, BACK[0]) });
  // Defensas: primero las marcas, de más a menos peligro; el delantero más adelantado, el último en contar.
  const def = c.def.players.filter(p => !p.isGK).sort((a, b) => a.slot.d - b.slot.d);
  const out = def.length >= 9 ? def.pop() : null;
  const men = [...jobs].filter(([p]) => p.team === c.att && !BACK.some(b => dist(jobs.get(p).at.x, jobs.get(p).at.y, spot(c, b).x, spot(c, b).y) < 1))
    .sort((a, b) => dist(a[1].at.x, a[1].at.y, c.gx, CY) - dist(b[1].at.x, b[1].at.y, c.gx, CY));
  for (const [man, job] of men) take(def, job.at, { man });
  take(def, spot(c, NEAR_POST), { at: spot(c, NEAR_POST) });
  take(def, spot(c, FRONT), { at: spot(c, FRONT) });
  for (const p of def) jobs.set(p, { at: spot(c, [13, 0]) });
  if (out) jobs.set(out, { at: spot(c, OUTLET) });
}

// Se llama en cada paso del partido: reparte, comprueba si están listos y acaba cuando pasa el peligro.
export function updateCorner(match, dt) {
  const c = match.corner;
  if (!c) return;
  const b = match.ball, taker = match.out ? match.out.taker : b.owner?.mustPass ? b.owner : c.taker;
  if (match.out ? match.out.kind !== 'corner' : !['restart', 'play'].includes(match.state)) { match.corner = null; return; }
  const waiting = !!match.out || !!b.owner?.mustPass;
  if (waiting) {
    if (!c.jobs || c.taker !== taker) assign(c, taker);
    if (!match.out) {
      c.ready += dt;
      c.set = [...c.jobs].every(([p]) => { const s = jobSpot(match, p); return !s || dist(p.x, p.y, s.x, s.y) < 2.5; });
    }
    return;
  }
  // Ya se ha sacado.
  c.kicked = true;
  c.t += dt;
  if (c.t > CORNER.after || dist(b.x, b.y, c.gx, CY) > CORNER.range * F.boxDepth / PITCH.boxDepth && c.t > 1.5 ||
      b.owner?.team === c.def) { match.corner = null; return; }
  c.drop = !b.owner && b.z > 0.3 ? dropPoint(b) : null;
}

// Dónde bajará el balón a la altura de la cabeza.
function dropPoint(b) {
  SIM.reset(b.x, b.y);
  for (const k of ['z', 'vx', 'vy', 'vz', 'spin']) SIM[k] = b[k];
  for (let i = 1; i <= 120; i++) {
    SIM.update(1 / 40);
    if (SIM.vz < 0 && SIM.z < 2.1) return { x: SIM.x, y: SIM.y, t: i / 40 };
  }
  return null;
}

// Dónde tiene que estar `p` ahora mismo, o null si no tiene tarea.
export function jobSpot(match, p) {
  const c = match.corner, job = c?.jobs?.get(p);
  if (!job) return null;
  if (!job.man) return job.at;
  // Marca: si su hombre aún viene de camino, le espera donde va a colocarse.
  const theirs = c.jobs.get(job.man)?.at;
  const m = !c.kicked && theirs && dist(job.man.x, job.man.y, theirs.x, theirs.y) > 4 ? theirs : job.man;
  const g = dist(m.x, m.y, c.gx, CY) || 1, b = dist(m.x, m.y, match.ball.x, match.ball.y) || 1;
  return {
    x: m.x + (c.gx - m.x) / g * CORNER.goalSide + (match.ball.x - m.x) / b * CORNER.ballSide,
    y: m.y + (CY - m.y) / g * CORNER.goalSide + (match.ball.y - m.y) / b * CORNER.ballSide,
  };
}

// Mueve a `p` según su tarea en el córner. Devuelve false si no tiene ninguna.
export function cornerMove(match, p) {
  const c = match.corner;
  let s = jobSpot(match, p);
  if (!s) return false;
  // Balón por el aire: los dos de cada equipo que estén más cerca de donde cae van a por él.
  if (c.drop) {
    const d = dist(p.x, p.y, c.drop.x, c.drop.y);
    if (d < 7 && p.team.players.filter(q => q !== p && !q.isGK && dist(q.x, q.y, c.drop.x, c.drop.y) < d).length < (p.team === c.def ? 2 : 1)) s = c.drop;
  }
  const d = dist(p.x, p.y, s.x, s.y);
  p.sprinting = d > 8;
  p.resting = false;
  if (d < 0.25) { p.mx = p.my = 0; }
  else { const k = Math.min(1, d / 1.2); p.mx = (s.x - p.x) / d * k; p.my = (s.y - p.y) / d * k; }
  if (Math.hypot(p.vx, p.vy) < 1) p.faceTo(match.ball.x, match.ball.y);
  return true;
}

// Pausa saltada con un botón: todos aparecen ya colocados.
export function placeCorner(match) {
  const c = match.corner;
  if (!c) return;
  if (!c.jobs || c.taker !== match.restartTaker) assign(c, match.restartTaker);
  // Primero los que tienen sitio fijo; luego, las marcas, que dependen de dónde está su hombre.
  for (const man of [false, true]) for (const [p, job] of c.jobs) {
    if (!!job.man !== man) continue;
    const s = jobSpot(match, p);
    p.place(s.x, s.y); p.faceTo(match.ball.x, match.ball.y);
  }
  const k = c.def.gk;
  if (k?.isGK) { k.place(c.gx + c.dir * 1.2, CY); k.faceTo(match.ball.x, match.ball.y); }
}

// Centro de la CPU: por alto, a uno de los rematadores del área. null si aún no toca sacar.
export function cornerCross(match, p) {
  const c = match.corner;
  if (!c?.jobs) return undefined;
  if (!c.set && c.ready < CORNER.waitMax && !p.human) return null;
  const men = [...c.jobs].filter(([q, j]) => q.team === c.att && j.at && Math.abs(j.at.x - c.gx) < F.boxDepth * 0.8).map(([q]) => q);
  if (!men.length) return undefined;
  const q = men[Math.floor(Math.random() * men.length)];
  // Al hueco, un paso por delante del rematador hacia la portería.
  return { x: q.x - c.dir * (0.5 + Math.random()), y: q.y + (Math.random() - 0.5) * 2.5 };
}

// Balón de cabeza disputado: ¿quién salta mejor? Devuelve quien se lo lleva (p u otro rival pegado).
export function aerialDuel(match, p) {
  const c = match.corner;
  if (!c?.kicked) return p;
  const b = match.ball;
  const r = p.team.opponent.nearestTo(b.x, b.y, q => !q.isGK && !q.human && (q.state === 'normal' || q.state === 'jump') && q.kickCD <= 0);
  if (!r || dist(r.x, r.y, b.x, b.y) > CORNER.duel) return p;
  const defends = p.team === c.def ? p : r;
  return Math.random() < CORNER.duelDef ? defends : defends === p ? r : p;
}

// Remate con un defensa encima: sale con menos fuerza y peor dirigido. 0 = solo, 1 = muy tapado.
export function crowded(match, p) {
  const c = match.corner;
  if (!c?.kicked || p.team !== c.att) return 0;
  const r = c.def.nearestTo(p.x, p.y, q => !q.isGK && q.state !== 'fallen');
  return r ? Math.max(0, Math.min(1, (1.8 - dist(r.x, r.y, p.x, p.y)) / 1)) : 0;
}
