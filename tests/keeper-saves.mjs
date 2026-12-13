// Portero: porcentaje de paradas según el tiro, y quién se queda los balones sueltos del área.
// Objetivo: tiro flojo a puerta dentro del área → para ~90 %; raso a media fuerza → ~70 %;
// balón suelto y lento en el área → del portero, salvo que un delantero llegue lanzado.
globalThis.window = {};
const { Match } = await import('../www/js/match.js');
const { COLORS, PITCH } = await import('../www/js/config.js');
const { FIELD: F } = await import('../www/js/config.js');
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'OK    ' : 'FALLO ') + msg); if (!ok) fails++; };
const DT = 1 / 120, CY = PITCH.width / 2;
const rnd = (a, b) => a + Math.random() * (b - a);

// Partido con solo el portero visitante pensando; el resto, quieto y lejos.
function setup() {
  const m = new Match({ halfMinutes: 30,
    home: { name: 'A', color: COLORS[0], cpu: true, skill: 1 },
    away: { name: 'B', color: COLORS[1], cpu: true, skill: 1 } });
  m.state = 'play'; m.restartTaker = null;
  for (const p of m.players) { p.mustPass = false; p.hasBall = false; if (!p.isGK) p.place(p.x, -40); }
  const k = m.away.gk;
  m.home.updateAI = () => {};
  m.away.updateAI = (match, dt) => m.away.keeperAI(match, k, dt);
  return { m, k, gx: m.away.ownGoalX, d: m.away.dir, att: m.home.players[9] };
}

// Tiro desde dentro del área a un punto de la portería, a esa velocidad (m/s) y ese vz.
// Devuelve 'save' (lo toca el portero), 'goal' u 'out'.
function shot(speed, vz = 0) {
  const { m, k, gx, d, att } = setup();
  const dx = rnd(7, F.boxDepth - 1), y = CY + rnd(-1, 1) * Math.min(F.boxWidth / 2 - 4, dx * 0.9);
  att.place(gx + d * dx, y);
  m.ball.reset(att.x - d * 0.5, y);
  m.giveBall(att);
  for (let i = 0; i < 1 / DT; i++) m.update(DT);          // el portero se coloca
  const b = m.ball;
  att.hasBall = false; b.owner = null;
  const ty = CY + rnd(-1, 1) * (F.goalWidth / 2 - 0.4);
  const ex = gx - b.x, ey = ty - b.y, l = Math.hypot(ex, ey);
  b.kick(ex / l * speed, ey / l * speed, vz);
  b.lastTouch = att; att.kickCD = 1;
  for (let i = 0; i < 3 / DT; i++) {
    m.update(DT);
    if (b.lastTouch === k || b.owner === k) return 'save';
    if (m.state === 'goal') return 'goal';
    if (m.state !== 'play') return 'out';
  }
  return 'out';
}

function rate(speed, vz, n = 300) {
  let save = 0, goal = 0;
  for (let i = 0; i < n; i++) {
    const r = shot(typeof speed === 'function' ? speed() : speed, vz);
    if (r === 'save') save++; else if (r === 'goal') goal++;
  }
  return Math.round(save / Math.max(1, save + goal) * 100);
}

const slow = rate(() => rnd(6, 11), 0);
check(slow >= 82 && slow <= 97, `tiro flojo a puerta en el área: para el ${slow} % (objetivo ~90)`);
const mid = rate(() => rnd(13, 19), 0);
check(mid >= 60 && mid <= 80, `tiro raso a media fuerza: para el ${mid} % (objetivo ~70)`);
const hard = rate(() => rnd(25, 31), 0);
check(hard < mid, `tiro raso fuerte: para menos (${hard} %)`);

// Balón suelto y lento en el área, con un delantero que va a por él andando o lanzado.
function loose(attSpeed) {
  const { m, k, gx, d, att } = setup();
  const b = m.ball;
  b.reset(gx + d * rnd(6, 11), CY + rnd(-5, 5));
  b.kick(rnd(-1.5, 1.5), rnd(-1.5, 1.5), 0);
  b.lastTouch = att;
  // El delantero, a la misma distancia del balón que el portero, corre hacia él.
  const dk = Math.hypot(k.x - b.x, k.y - b.y), a = rnd(-1, 1);
  att.place(b.x + d * Math.cos(a) * dk, b.y + Math.sin(a) * dk);
  att.vx = (b.x - att.x) / dk * attSpeed; att.vy = (b.y - att.y) / dk * attSpeed;
  for (let i = 0; i < 3 / DT; i++) {
    att.moveTo(b.x, b.y, attSpeed > 6 ? 1 : 0.45, 0);
    att.sprinting = attSpeed > 6;
    m.update(DT);
    if (b.owner === k) return 'gk';
    if (b.owner === att) return 'att';
  }
  return 'none';
}
let gk = 0;
for (let i = 0; i < 100; i++) if (loose(3) === 'gk') gk++;
check(gk >= 85, `balón suelto lento, delantero sin prisa: es del portero (${gk} de 100)`);
let gkFast = 0;
for (let i = 0; i < 100; i++) if (loose(8) === 'gk') gkFast++;
check(gkFast < gk, `si el delantero va lanzado, a veces llega él (${gkFast} de 100 para el portero)`);

// Delantero que llega solo con el balón desde 30 m: el portero le sale al paso sin dejar el área.
// Con un defensa encarándole (entre él y la portería), el portero se queda cerca de su línea.
function approach(withDefender) {
  const { m, k, gx, d, att } = setup();
  const def = m.away.players[2];
  att.place(gx + d * 30, CY + 4);
  m.ball.reset(att.x - d * 0.5, att.y);
  m.giveBall(att);
  let maxOut = 0, leftBox = false;
  for (let i = 0; i < 4 / DT; i++) {
    // El delantero conduce despacio hacia el punto de penalti; el defensa, si lo hay, le encara.
    att.moveTo(gx + d * 11, CY, 0.5, 0);
    if (withDefender) def.place(att.x - d * 2.5, att.y);
    m.update(DT);
    if (m.ball.owner !== att) break;
    const out = (k.x - gx) * d;
    maxOut = Math.max(maxOut, out);
    if (out > F.boxDepth + 0.5) leftBox = true;
  }
  return { maxOut, leftBox };
}
const alone = approach(false), covered = approach(true);
check(alone.maxOut > 6 && !alone.leftBox, `delantero solo: el portero sale a encararle hasta ${alone.maxOut.toFixed(1)} m sin salir del área`);
check(covered.maxOut < 4.6, `con un defensa encarándole, el portero no sale (${covered.maxOut.toFixed(1)} m)`);

console.log(fails ? `${fails} fallos` : 'todo bien');
