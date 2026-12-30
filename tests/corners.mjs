// Córners: los dos equipos van solos al área, cada rematador tiene su marca y casi nunca remata cómodo.
globalThis.window = {};
const { Match } = await import('../www/js/match.js');
const { Human } = await import('../www/js/human.js');
const { COLORS, PITCH } = await import('../www/js/config.js');
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'OK    ' : 'FALLO ') + msg); if (!ok) fails++; };
const CY = PITCH.width / 2, DT = 1 / 60, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Córner contra `side` ('home' | 'away'), con el juego en marcha un rato antes para que estén repartidos.
function corner({ human = false, side = 'home', top = true, training = null } = {}) {
  const m = new Match({ halfMinutes: 30, training,
    home: { name: 'A', color: COLORS[0], cpu: !human, skill: 1 }, away: { name: 'B', color: COLORS[1], cpu: true, skill: 1 } });
  const inp = { x: 0, y: 0, a: false, b: false, sw: false, run: false };
  let h = null;
  if (human) { h = new Human(m.home, { poll: () => ({ ...inp }) }, 1); m.addHuman(h); }
  const free = () => { m.state = 'play'; m.out = null; m.restartTaker = null; m.ball.owner = null; for (const p of m.players) { p.mustPass = false; p.hasBall = false; } };
  free(); for (let i = 0; i < 90; i++) m.update(DT); free();
  const D = m[side], A = D.opponent;
  m.beginOut('corner', A, D.ownGoalX + D.dir * 0.5, top ? 0.5 : PITCH.width - 0.5);
  m.ball.reset(D.ownGoalX - D.dir * 1.5, top ? 15 : PITCH.width - 15); m.ball.dead = true;
  return { m, D, A, inp, h };
}
const inBox = (D, p) => Math.abs(p.x - D.ownGoalX) < 17 && Math.abs(p.y - CY) < 20.5;
const report = ({ m, D, A }) => {
  const at = A.players.filter(p => !p.isGK && p !== m.ball.owner && inBox(D, p)), df = D.players.filter(p => !p.isGK);
  const g = { x: D.ownGoalX, y: CY };
  return { att: at.length, def: df.filter(p => inBox(D, p)).length,
    marked: at.filter(a => df.some(q => dist(q, a) < 2 && dist(q, g) < dist(a, g) + 0.3)).length,
    own: new Set(at.map(a => df.reduce((x, y) => dist(x, a) < dist(y, a) ? x : y))).size };
};
const wait = (s, f) => { let t = 0; while (!f() && t < s) { s0(); t += DT; } function s0() { cur.update(DT); } return t; };
let cur;

let worst = 9, all = true, own = true, tMax = 0;
for (let i = 0; i < 16; i++) {
  const c = corner({ side: i % 2 ? 'home' : 'away', top: i % 4 < 2 }); cur = c.m;
  let t = wait(25, () => cur.restartKind === 'corner' && cur.ball.owner?.mustPass);
  t += wait(12, () => !cur.ball.owner?.mustPass || (cur.corner?.set));
  tMax = Math.max(tMax, t);
  const r = report(c); worst = Math.min(worst, r.def); all &&= r.att >= 4 && r.marked === r.att; own &&= r.own === r.att;
}
check(worst >= 6, `bajan a defender: al menos ${worst} jugadores de campo en el área`);
check(all && own, 'cada rival del área tiene su propio defensa, entre él y la portería');
check(tMax < 20, `y se saca sin esperas eternas (como mucho ${tMax.toFixed(1)} s desde que sale el balón)`);

// Saltando la pausa: ya colocados.
{
  const c = corner({ human: true }); cur = c.m; wait(1, () => false);
  c.inp.a = true; wait(2, () => cur.state === 'restart'); c.inp.a = false;
  const r = report(c), h = c.h.player;
  check(r.att >= 4 && r.marked === r.att, `si saltas la pausa, aparecen ya emparejados (${r.marked} de ${r.att})`);
  check(!h || inBox(c.D, h) || h.isGK || dist(h, { x: c.D.ownGoalX, y: CY }) < 40, 'el que llevas también');
}
// Tu jugador va solo si no tocas nada; si mueves, mandas tú.
{
  const c = corner({ human: true }); cur = c.m;
  wait(20, () => cur.ball.owner?.mustPass && cur.corner?.set);
  const p = c.h.player, d0 = dist(p, { x: c.D.ownGoalX, y: CY });
  c.inp.x = c.D.dir; wait(1, () => false);
  check(d0 < 36 && (p.x - c.D.ownGoalX) * c.D.dir > 0 && Math.hypot(p.vx, p.vy) > 2 || p !== c.h.player, `tu jugador baja solo (a ${d0.toFixed(0)} m de la portería) y te obedece al moverlo`);
}
// Tras el saque: quién llega primero, y cuántos acaban en gol.
{
  const N = 120; let first = 0, touched = 0, goals = 0, stuck = 0;
  for (let i = 0; i < N; i++) {
    const c = corner({ side: i % 2 ? 'home' : 'away', top: i % 4 < 2 }); cur = c.m;
    cur.update(DT); for (let k = 0; k < 30; k++) cur.update(DT); cur.skipOut();
    if (wait(20, () => cur.restartKind === 'corner' && !cur.ball.owner?.mustPass && cur.state === 'play') >= 20) { stuck++; continue; }
    const id = cur.ball.kickId, g = c.A.score;
    wait(4, () => cur.ball.kickId !== id || cur.ball.owner || cur.state !== 'play');
    const who = cur.ball.owner || cur.ball.lastTouch;
    if (who && cur.state === 'play') { touched++; if (who.team === c.D) first++; }
    wait(5, () => cur.state !== 'play'); if (c.A.score > g) goals++;
  }
  check(stuck === 0, 'ningún córner se queda atascado');
  check(first / touched > 0.65, `el primer balón es de la defensa el ${Math.round(first / touched * 100)} % de las veces`);
  check(goals / N < 0.12, `gol en el ${Math.round(goals / N * 100)} % de los córners`);
}
// Entrenamiento con pocos jugadores y campo pequeño: sin errores.
for (const tr of [{ mates: 2, rivals: 3, small: true }, { mates: 1, rivals: 1, small: false }]) {
  const c = corner({ human: true, side: 'away', training: tr }); cur = c.m; wait(20, () => false);
  check(cur.players.every(p => Number.isFinite(p.x)), `entrenamiento ${tr.mates + 1} contra ${tr.rivals}: sin errores`);
}
console.log(fails ? `${fails} fallos` : 'todo bien');
