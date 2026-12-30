// Distancia reglamentaria en córners y saques de banda: hasta que quien saca golpea, los rivales de
// la IA se quedan fuera de la distancia y nadie le puede quitar el balón. Si un jugador (el tuyo) se
// queda dentro, el árbitro le saca amarilla; con la segunda, expulsado.
globalThis.window = {};
const { Match } = await import('../www/js/match.js');
const { Human } = await import('../www/js/human.js');
const { COLORS, FIELD, PITCH, RESTART } = await import('../www/js/config.js');
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'OK    ' : 'FALLO ') + msg); if (!ok) fails++; };
const DT = 1 / 120;
const CY = PITCH.width / 2;

// Partido en el que el equipo local lo maneja una persona que no pulsa nada (así el saque espera).
function setup() {
  const m = new Match({ halfMinutes: 30,
    home: { name: 'A', color: COLORS[0], cpu: false, skill: 1 },
    away: { name: 'B', color: COLORS[1], cpu: true, skill: 1 } });
  const keys = { x: 0, y: 0, a: false, b: false };
  const h = new Human(m.home, { poll: () => keys }, 1);
  m.addHuman(h);
  m.state = 'play'; m.restartTaker = null;
  for (const p of m.players) { p.hasBall = false; p.mustPass = false; }
  return { m, h, keys };
}

// Espera a que el saque esté preparado (quien saca, con el balón en su sitio).
function untilReady(m, maxT = 25) {
  for (let i = 0; i < maxT / DT; i++) {
    m.update(DT);
    if (m.state !== 'out' && m.ball.owner?.mustPass) return true;
  }
  return false;
}

for (const kind of ['corner', 'throw']) {
  const { m } = setup();
  const b = m.ball;
  // Córner o banda a favor del equipo local, con muchos rivales cerca del punto del saque.
  if (kind === 'corner') {
    const gx = m.home.oppGoalX;
    b.reset(gx + Math.sign(gx - 50) * 1, 20); b.lastTouch = m.away.players[3];
    m.handleEvent({ type: 'byline', side: gx > 50 ? 'right' : 'left' });
  } else {
    b.reset(60, -1); b.lastTouch = m.away.players[3];
    m.handleEvent({ type: 'throw' });
  }
  const o = m.out;
  for (const p of m.away.players) if (!p.isGK) p.place(o.x + (Math.random() - 0.5) * 6, o.y + Math.sign(CY - o.y) * (1 + Math.random() * 4));
  const ready = untilReady(m);
  const taker = b.owner;
  check(ready && taker?.team === m.home, `${kind}: el saque se prepara (saca el equipo local)`);
  const r = kind === 'throw' ? RESTART.throw : RESTART.corner;
  // Tú (quien saca) tardas 3,5 s en sacar (a los 4 s el jugador sacaría solo).
  let kept = true, minD = 99, cards = 0;
  for (let i = 0; i < 3.5 / DT; i++) {
    m.update(DT);
    if (b.owner !== taker) kept = false;
    if (i * DT > 2) for (const p of m.away.players) minD = Math.min(minD, Math.hypot(p.x - b.x, p.y - b.y));
  }
  for (const p of m.away.players) if (p.yellows) cards++;
  check(kept, `${kind}: nadie le quita el balón a quien saca en 3,5 s`);
  check(minD > r - 0.5, `${kind}: los rivales de la IA se quedan a la distancia (${minD.toFixed(1)} m, mínimo ${r})`);
  check(cards === 0, `${kind}: ninguna tarjeta para la IA (${cards})`);
}

// Tu jugador (defensor) se queda dentro de la distancia en un córner rival: amarilla; luego, roja.
// (Dos jugadores: el local saca y no pulsa; el visitante eres tú, defendiendo, y te quedas dentro.)
{
  const m = new Match({ halfMinutes: 30,
    home: { name: 'A', color: COLORS[0], cpu: false, skill: 1 },
    away: { name: 'B', color: COLORS[1], cpu: false, skill: 1 } });
  const k1 = { x: 0, y: 0, a: false, b: false }, k2 = { x: 0, y: 0, a: false, b: false };
  m.addHuman(new Human(m.home, { poll: () => k1 }, 1));
  const h = new Human(m.away, { poll: () => k2 }, 2);
  m.addHuman(h);
  const b = m.ball, gx = m.home.oppGoalX;
  const n0 = m.away.players.length;
  let first = null;
  for (let round = 0; round < 2; round++) {
    m.state = 'play'; m.restartTaker = null;
    for (const p of m.players) { p.hasBall = false; p.mustPass = false; }
    b.reset(gx + Math.sign(gx - 50), 20); b.owner = null; b.inNet = null; b.lastTouch = m.away.players[2];
    m.handleEvent({ type: 'byline', side: gx > 50 ? 'right' : 'left' });
    untilReady(m);
    first ??= h.player;
    if (h.player !== first) h.setPlayer(first);
    first.place(b.x + (gx > 50 ? -2 : 2), b.y + 2);
    // Hay que quedarse a propósito: si sueltas la dirección, en un córner tu jugador se va solo a marcar.
    for (let i = 0; i < 3.5 / DT && first.yellows !== round + 1; i++) { k2.x = i % 20 < 10 ? 0.5 : -0.5; m.update(DT); }
    k2.x = 0;
    if (round === 0) check(first.yellows === 1 && first.card === 'yellow', `te quedas dentro 2,5 s: tarjeta amarilla (${first.yellows || 0})`);
  }
  check(first.yellows === 2 && first.card === 'red' && !m.away.players.includes(first) && m.away.players.length === n0 - 1,
    `segunda vez: roja, expulsado y tu equipo con uno menos (${m.away.players.length} de ${n0})`);
  check(h.player && h.player !== first, 'pasas a manejar a otro jugador');
}

console.log(fails ? `${fails} fallos` : 'todo bien');
process.exit(fails ? 1 : 0);
