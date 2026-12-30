// Saltar con un botón las pausas de banda, córner, puerta y falta.
globalThis.window = {};
const { Match } = await import('../www/js/match.js');
const { Human } = await import('../www/js/human.js');
const { COLORS, PITCH } = await import('../www/js/config.js');
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'OK    ' : 'FALLO ') + msg); if (!ok) fails++; };
const DT = 1 / 120, L = PITCH.length, W = PITCH.width;

function setup() {
  const m = new Match({ halfMinutes: 30,
    home: { name: 'A', color: COLORS[0], cpu: false, skill: 1 },
    away: { name: 'B', color: COLORS[1], cpu: true, skill: 1 } });
  const inp = { x: 0, y: 0, a: false, b: false, sw: false, run: false };
  const h = new Human(m.home, { poll: () => ({ ...inp }) }, 1);
  m.addHuman(h);
  m.state = 'play'; m.restartTaker = null;
  for (const p of m.players) { p.mustPass = false; p.hasBall = false; }
  m.ball.owner = null;
  return { m, inp, h };
}
const run = (m, s) => { for (let i = 0; i < s / DT; i++) m.update(DT); };
const until = (m, f, s) => { let t = 0; while (!f() && t < s) { m.update(DT); t += DT; } return t; };

const kinds = {
  banda: [m => { m.ball.reset(40, W - 1); m.ball.kick(0, 6, 0); m.ball.lastTouch = m.away.players[6]; }, 'throw'],
  córner: [m => { const x = m.away.ownGoalX, d = m.away.dir; m.ball.reset(x + d * 2, 12); m.ball.kick(-d * 8, 0, 0); m.ball.lastTouch = m.away.players[3]; }, 'corner'],
  'saque de puerta': [m => { const x = m.home.ownGoalX, d = m.home.dir; m.ball.reset(x + d * 2, 12); m.ball.kick(-d * 8, 0, 0); m.ball.lastTouch = m.away.players[6]; }, 'goalkick'],
  falta: [m => { m.ball.reset(50, 30); m.startFreekick(m.home, 60, 20, 'Falta'); }, 'freekick'],
  penalti: [m => { m.ball.reset(50, 30); m.startFreekick(m.home, m.away.ownGoalX + m.away.dir * 11, W / 2, 'Penalti', true); }, 'penalty'],
  'falta del rival': [m => { m.ball.reset(20, 30); m.startFreekick(m.away, 60, 20, 'Falta'); }, 'freekick'],
};
for (const [name, [go, kind]] of Object.entries(kinds)) for (const btn of ['a', 'b', 'sw']) {
  const { m, inp } = setup();
  go(m);
  until(m, () => m.state === 'out', 3);
  run(m, 0.5);
  const was = m.state;
  inp[btn] = true;
  let ms = 0;
  const ff = m.fastForwardOut.bind(m);
  m.fastForwardOut = () => { const t0 = performance.now(); ff(); ms = performance.now() - t0; };
  const t = until(m, () => m.state === 'restart', 3);
  const taker = m.restartTaker;
  // Con el botón todavía pulsado (y soltándolo y machacándolo en negro) no se saca sin querer.
  run(m, 0.05); inp[btn] = false; run(m, 0.05); inp[btn] = true; run(m, 0.03); inp[btn] = false;
  run(m, 0.15);
  const safe = m.ball.owner === taker;
  check(was === 'out' && t < 0.3 && m.restartKind === kind && safe && !m.outCut,
    `${name} (${btn}): listo en ${t.toFixed(2)} s, sin sacar solo (salto: ${ms.toFixed(0)} ms)`);
  if (taker.team === m.home && btn === 'a' && !taker.isGK) {
    run(m, 0.3); inp.a = true; run(m, 0.05); inp.a = false; run(m, 0.3);
    check(m.ball.owner !== taker, '   y al pulsar después, saca');
  }
}
// Un botón que ya venía pulsado, o pulsado nada más pitar, no salta.
{
  const { m, inp } = setup();
  inp.a = true; kinds.falta[0](m); run(m, 1);
  check(m.state === 'out' && !m.outCut, 'mantener el botón desde antes no salta');
  const s = setup(); kinds.falta[0](s.m); run(s.m, 0.1); s.inp.a = true; run(s.m, 0.5);
  check(s.m.state === 'out' && !s.m.outCut, 'pulsar justo al pitar no salta');
}
// Tarjeta: sigue viéndose tras el salto.
{
  const { m, inp } = setup();
  kinds.falta[0](m); m.caution(m.away.players[4], null, 'falta'); run(m, 0.5); inp.a = true; until(m, () => m.state === 'restart', 3);
  check(m.away.players[4].cardT > 1.5 && m.messageT > 1, 'la tarjeta y su aviso se siguen viendo al volver');
}
console.log(fails ? `${fails} fallos` : 'todo bien');
