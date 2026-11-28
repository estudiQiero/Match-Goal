// Campo de entrenamiento (fútbol 7, dentro del grande): porterías, bandas y saques en sus líneas,
// sin linieres ni fuera de juego, y partidos de entrenamiento que se juegan sin atascos.
globalThis.window = {};
const { Match } = await import('../www/js/match.js');
const { Human } = await import('../www/js/human.js');
const { COLORS, FIELD, PITCH, TRAINING_PITCH } = await import('../www/js/config.js');
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'OK    ' : 'FALLO ') + msg); if (!ok) fails++; };
const DT = 1 / 120;
const CY = PITCH.width / 2;

const make = (mates, rivals, small = true) => new Match({ halfMinutes: 1, training: { mates, rivals, small },
  home: { name: 'A', color: COLORS[0], cpu: false, skill: 1, formation: '4-4-2' },
  away: { name: 'B', color: COLORS[1], cpu: true, skill: 1, formation: '4-3-3' } });

// 1) Medidas: centrado en el estadio, con porterías de fútbol 7.
{
  const m = make(0, 0);
  check(FIELD.small && FIELD.length === TRAINING_PITCH.length && FIELD.width === TRAINING_PITCH.width,
    `campo de ${FIELD.length} × ${FIELD.width} m`);
  check(Math.abs((FIELD.x0 + FIELD.x1) / 2 - PITCH.length / 2) < 1e-9 && Math.abs((FIELD.y0 + FIELD.y1) / 2 - CY) < 1e-9,
    `centrado en el estadio (x ${FIELD.x0}–${FIELD.x1}, y ${FIELD.y0}–${FIELD.y1})`);
  check(m.home.ownGoalX === FIELD.x0 || m.home.ownGoalX === FIELD.x1, 'las porterías están en sus líneas de fondo');
  check(m.linesmen.length === 0, 'sin linieres');
  const big = make(0, 0, false);
  check(!FIELD.small && FIELD.x0 === 0 && FIELD.x1 === PITCH.length, 'con «campo grande» vuelve a ser el de siempre');
  // El partido de fondo del menú (campo grande) repone el campo al actualizarse.
  make(0, 0, true); big.update(DT);
  check(!FIELD.small, 'cada partido repone su campo al actualizarse');
}

// 2) Gol en la portería pequeña; fuera por encima de ella (es de 2 m), saque de puerta.
{
  const m = make(0, 0);
  m.state = 'play'; m.restartTaker = null;
  for (const p of m.players) p.hasBall = false;
  const b = m.ball;
  b.reset(FIELD.x1 - 3, CY); b.kick(15, 0, 0, 0);
  let ev = null;
  for (let i = 0; i < 120 && !ev; i++) ev = b.update(DT);
  check(ev?.type === 'goal', `chut raso a la portería pequeña: gol (${ev?.type})`);
  b.reset(FIELD.x1 - 3, CY); b.inNet = null; b.z = 2.3; b.vz = 0; b.kick(15, 0, 0.5, 0);
  ev = null;
  for (let i = 0; i < 120 && !ev; i++) ev = b.update(DT);
  check(ev?.type === 'byline', `por encima del larguero (2 m): línea de fondo, no gol (${ev?.type})`);
  b.reset(PITCH.length / 2, FIELD.y1 - 1); b.inNet = null; b.kick(0, 10, 0, 0);
  ev = null;
  for (let i = 0; i < 120 && !ev; i++) ev = b.update(DT);
  check(ev?.type === 'throw', `cruza la banda amarilla: saque de banda (${ev?.type})`);
  b.lastTouch = m.away.players[1] || m.home.players[1];
  m.state = 'play';
  m.handleEvent({ type: 'throw' });
  check(m.out && Math.abs(m.out.y - FIELD.y1) < 1e-9, `el saque de banda es en la línea amarilla (y = ${m.out?.y})`);
}

// 3) Partidos de entrenamiento en el campo pequeño: sin errores, sin balón perdido fuera, con goles.
for (const [mates, rivals] of [[0, 0], [1, 0], [0, 2], [2, 3]]) {
  const m = make(mates, rivals);
  const keys = { x: 0, y: 0, a: false, b: false };
  const h = new Human(m.home, { poll: () => keys }, 1);
  m.addHuman(h);
  let error = null, nan = false, goals = 0, prev = m.state, farOut = 0, restarts = 0;
  try {
    for (let i = 0; i < 240 / DT; i++) {
      const p = h.player;
      if (p) {
        const tx = p.hasBall ? p.team.oppGoalX : m.ball.x, ty = p.hasBall ? CY : m.ball.y;
        const dx = tx - p.x, dy = ty - p.y, l = Math.hypot(dx, dy) || 1;
        keys.x = dx / l; keys.y = dy / l;
        keys.a = p.hasBall && (p.mustPass || Math.abs(p.x - p.team.oppGoalX) < 15) && (i % 90) < 3;
      }
      m.update(DT);
      if (m.state === 'goal' && prev !== 'goal') goals++;
      if (m.state === 'restart' && prev !== 'restart') restarts++;
      prev = m.state;
      if (!Number.isFinite(m.ball.x + m.ball.y)) nan = true;
      // Jugadores de campo muy lejos del campo pequeño durante el juego (atascados fuera).
      if (m.state === 'play') for (const q of m.players) {
        if (q.x < FIELD.x0 - 8 || q.x > FIELD.x1 + 8 || q.y < FIELD.y0 - 8 || q.y > FIELD.y1 + 8) farOut++;
      }
    }
  } catch (e) { error = e; }
  const label = mates >= 2 ? '3 contra 3' : mates ? 'con 1 compañero' : rivals ? `contra ${rivals}` : 'solo';
  check(!error && !nan, `${label}: 4 minutos sin errores${error ? ' — ' + error.message : ''}`);
  check(farOut < 120 * 5, `${label}: nadie se queda lejos del campo de entreno (${(farOut / 120).toFixed(1)} s·jugador)`);
  check(goals > 0, `${label}: hay goles (${goals}, ${m.home.score}-${m.away.score}; ${restarts} saques)`);
}

console.log(fails ? `${fails} fallos` : 'todo bien');
process.exit(fails ? 1 : 0);
