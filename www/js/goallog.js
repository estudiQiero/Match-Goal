// Registro de goles (modo desarrollo) para estudiar al portero.
//
// Mientras se juega guarda los últimos segundos del balón y de los dos porteros (unas 20 veces por
// segundo). Al marcarse un gol, copia ese tramo junto con el último toque (quién chutó, de qué tipo y
// desde dónde) en match.goalLog. Desde la pausa se descarga como JSON.
const KEEP = 3;          // segundos que se guardan antes del gol
const STEP = 0.05;       // cada cuánto se toma una muestra (s)

const r2 = v => Math.round(v * 100) / 100;

function keeperSample(k) {
  return { x: r2(k.x), y: r2(k.y), z: r2(k.z || 0), vx: r2(k.vx || 0), vy: r2(k.vy || 0),
    state: k.state, stateT: r2(k.stateT || 0), hasBall: !!k.hasBall };
}

export function recordFrame(match, dt) {
  if (!match.devLog || match.state !== 'play') return;
  const rec = match._rec ??= { t: 0, buf: [] };
  rec.t += dt;
  if (rec.t < STEP) return;
  rec.t = 0;
  const b = match.ball;
  rec.buf.push({
    time: r2(match.time),
    ball: { x: r2(b.x), y: r2(b.y), z: r2(b.z), vx: r2(b.vx), vy: r2(b.vy), vz: r2(b.vz || 0),
      owner: b.owner ? `${b.owner.team === match.home ? 'L' : 'V'}${b.owner.index}` : null },
    gk: [keeperSample(match.home.gk), keeperSample(match.away.gk)],
  });
  const n = Math.ceil(KEEP / STEP);
  if (rec.buf.length > n) rec.buf.splice(0, rec.buf.length - n);
}

export function noteKick(match, p, type) {
  if (!match.devLog) return;
  const b = match.ball;
  match._lastKick = {
    time: r2(match.time), type, by: `${p.team === match.home ? 'L' : 'V'}${p.index}`,
    human: !!p.human, x: r2(p.x), y: r2(p.y),
    speed: r2(Math.hypot(b.vx, b.vy)), vz: r2(b.vz || 0),
  };
}

export function onGoal(match, scorer) {
  if (!match.devLog) return;
  const keeper = scorer.opponent.gk;
  (match.goalLog ??= []).push({
    when: new Date().toISOString(),
    matchTime: r2(match.time),
    scorer: scorer === match.home ? 'L' : 'V',
    keeperTeam: scorer.opponent === match.home ? 'L' : 'V',
    keeperIndex: 0,
    lastKick: match._lastKick || null,
    goal: { x: scorer.opponent.ownGoalX },
    frames: (match._rec?.buf || []).map(f => ({ time: f.time, ball: f.ball, gk: f.gk[scorer.opponent === match.home ? 0 : 1] })),
    keeperNow: keeperSample(keeper),
  });
  if (match._rec) match._rec.buf = [];
  try {
    const all = goalLogAll();
    all.push(match.goalLog[match.goalLog.length - 1]);
    localStorage.setItem(STORE, JSON.stringify(all.slice(-MAX)));
  } catch { /* sin almacenamiento o lleno */ }
}

// Todos los goles guardados en este navegador (hasta MAX, los más recientes).
const STORE = 'matchgoal-goallog';
const MAX = 100;
export function goalLogAll() {
  try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch { return []; }
}
export const goalLogCount = () => goalLogAll().length;
export function goalLogClear() { try { localStorage.removeItem(STORE); } catch { /* nada */ } }
