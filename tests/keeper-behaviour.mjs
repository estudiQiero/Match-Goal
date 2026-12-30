// Portero: que se comporte con cabeza. Bajo palos y mirando al balón; no se tira sin disparo; no sigue al
// árbitro; tu portero solo se tira cuando lo controlas; no se cansa; puede salir con el balón, cada vez peor.
globalThis.window = {};
const { Match } = await import('../www/js/match.js');
const { Human } = await import('../www/js/human.js');
const { goalThreat } = await import('../www/js/keeper.js');
const { COLORS, PITCH, FIELD: F } = await import('../www/js/config.js');
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'OK    ' : 'FALLO ') + msg); if (!ok) fails++; };
const DT = 1 / 120, L = PITCH.length, CY = PITCH.width / 2;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function make(human = false) {
  const m = new Match({ halfMinutes: 4,
    home: { name: 'A', color: COLORS[0], cpu: !human, skill: 1 },
    away: { name: 'B', color: COLORS[1], cpu: true, skill: 1 } });
  const inp = { x: 0, y: 0, a: false, b: false, sw: false, run: false };
  let h = null;
  if (human) { h = new Human(m.home, { poll: () => ({ ...inp }) }, 1); m.addHuman(h); }
  return { m, inp, h };
}
const playing = m => { m.state = 'play'; m.restartTaker = null; m.ball.owner = null; for (const p of m.players) { p.mustPass = false; p.hasBall = false; } };

// 1) Partidos completos entre CPU.
{
  let dives = 0, blind = 0, home = 0, look = 0, n = 0, far = 0, tired = 0, goals = 0, shots = 0, turns = 0;
  for (let g = 0; g < 3; g++) {
    const { m } = make(); const was = new Map(), dir = new Map();
    let t = 0;
    while (m.state !== 'end' && t < 900) {
      if (m.state === 'interval') m.startSecondHalf();
      const threat = new Map(m.teams.map(t => [t, !!goalThreat(t, m)]));
      m.update(1 / 60); t += 1 / 60;
      for (const tm of m.teams) {
        const k = tm.gk, b = m.ball;
        if (!k?.isGK) continue;
        if (k.state === 'dive' && was.get(k) !== 'dive') { dives++; if (!threat.get(tm)) blind++; }
        was.set(k, k.state);
        if (k.stamina < 1) tired++;
        if (m.state !== 'play' || k.state !== 'normal' || b.owner === k) continue;
        n++;
        const dg = Math.hypot(k.x - tm.ownGoalX, k.y - CY);
        if (dg < 4.5) home++;
        if (dg > 17) far++;
        const d = dist(k, b) || 1;
        if (((b.x - k.x) * k.fx + (b.y - k.y) * k.fy) / d > 0.8) look++;
        const s = Math.hypot(k.vx, k.vy) > 0.8 ? Math.sign(k.vy) : 0;
        if (s && dir.get(k) && s !== dir.get(k)) turns++;
        if (s) dir.set(k, s);
      }
    }
    goals += m.home.score + m.away.score; shots += m.stats.shots[0] + m.stats.shots[1];
  }
  check(blind === 0, `ninguna estirada sin tiro a puerta (${dives} estiradas en 3 partidos)`);
  check(home / n > 0.85, `bajo palos el ${Math.round(home / n * 100)} % del tiempo de juego`);
  check(look / n > 0.93, `mirando al balón el ${Math.round(look / n * 100)} %`);
  check(tired === 0, 'no se cansa');
  console.log(`      ${goals} goles, ${shots} tiros, cambios de sentido: ${(turns / (n / 3600)).toFixed(1)} por minuto y portero`);
}
// 2) Falta con el balón en manos del árbitro cerca de la portería: vuelve a su sitio y no le sigue.
{
  const { m } = make(); playing(m);
  const k = m.home.gk, gx = m.home.ownGoalX, d = m.home.dir;
  k.place(gx + d * 9, CY + 6);
  m.ball.reset(gx + d * 12, CY + 9);
  m.referee.place(gx + d * 20, CY + 12);
  m.startFreekick(m.home, gx + d * 14, CY - 10, 'Falta');
  let worst = 0, held = 0, t = 0;
  while (m.state === 'out' && t < 20) { m.update(DT); t += DT; if (m.ball.held) { held++; if (t > 5) worst = Math.max(worst, Math.hypot(k.x - gx, k.y - CY)); } }
  check(held > 0 && worst < 2.5, `con el balón en manos del árbitro, a su sitio (a ${worst.toFixed(1)} m del centro de la portería)`);
}
// 3) Pase que cruza por delante de la portería, o que va fuera: no se tira.
{
  let dived = 0;
  for (const [x, y, vx, vy] of [[12, 8, -3, 22], [25, 12, -24, 2], [20, 30, -8, 0]]) {
    const { m } = make(); playing(m);
    for (const p of m.players) if (!p.isGK) p.place(p.x, -40);
    m.away.updateAI = () => {}; const k = m.home.gk; m.home.updateAI = (mm, dt) => m.home.keeperAI(mm, k, dt);
    k.place(1.5, CY); m.ball.reset(x, y); m.ball.kick(vx, vy, 0); m.ball.lastTouch = m.away.players[9];
    for (let i = 0; i < 2 / DT; i++) { m.update(DT); if (k.state === 'dive') { dived++; break; } }
  }
  check(dived === 0, 'pases cruzados, tiros fuera y balones que no llegan: no se tira');
}
// 4) Tu portero: te pasa el control con el tiro, no se tira solo y sí cuando pulsas.
function humanShot(press, speed = 20) {
  const { m, inp, h } = make(true); playing(m);
  for (const p of m.players) if (!p.isGK) p.place(p.x, -40);
  m.away.updateAI = () => {}; const all = m.home.updateAI.bind(m.home);
  m.home.updateAI = (mm, dt) => { if (!m.home.gk.human) m.home.keeperAI(mm, m.home.gk, dt); };
  const k = m.home.gk, gx = m.home.ownGoalX, d = m.home.dir, b = m.ball;
  k.place(gx + d * 1.8, CY);
  const y = CY + (Math.random() < 0.5 ? -1 : 1) * 2.8;
  b.reset(gx + d * 16, CY); const l = Math.hypot(16, y - CY);
  b.kick(-d * 16 / l * speed, (y - CY) / l * speed, 0); b.lastTouch = m.away.players[9];
  let ctrl = false, dived = false, res = 'out';
  for (let i = 0; i < 2 / DT; i++) {
    const th = goalThreat(m.home, m);
    if (press && th && th.t < 0.42) { inp[press] = true; } else inp.a = inp.b = false;
    m.update(DT);
    if (h.player === k) ctrl = true;
    if (k.state === 'dive') dived = true;
    if (b.lastTouch === k) { res = 'save'; break; }
    if (m.state !== 'play') { res = m.state === 'goal' ? 'goal' : 'out'; break; }
  }
  return { ctrl, dived, res };
}
{
  const N = 60, no = Array.from({ length: N }, () => humanShot(null)), yes = Array.from({ length: N }, () => humanShot('a'));
  const sv = a => Math.round(a.filter(r => r.res === 'save').length / N * 100);
  check(no.every(r => r.ctrl) && no.every(r => !r.dived), `tiro a puerta: pasas a manejar al portero y no se tira solo (para el ${sv(no)} % quieto)`);
  check(yes.every(r => r.dived) && sv(yes) > sv(no) + 20, `al pulsar se tira hacia el balón (para el ${sv(yes)} %)`);
}
// 4b) Portero en automático: nunca lo llevas tú, y se tira, saca y despeja él solo.
{
  let mine = 0, dives = 0, t = 0, held = 0, hold = 0;
  for (let g = 0; g < 3; g++) {
    const { m, inp, h } = make(true); m.home.autoKeeper = true; let was = '';
    while (m.state !== 'end' && t < 900 * (g + 1)) {
      if (m.state === 'interval') m.startSecondHalf();
      inp.sw = Math.random() < 0.02; inp.x = Math.random() < 0.5 ? 1 : 0; inp.a = Math.random() < 0.05;
      m.update(1 / 60); t += 1 / 60;
      const k = m.home.gk;
      if (h.player === k) mine++;
      if (k.state === 'dive' && was !== 'dive') dives++;
      was = k.state;
      hold = m.ball.owner === k && m.state === 'play' ? hold + 1 / 60 : 0; held = Math.max(held, hold);
    }
  }
  check(mine === 0 && dives > 0 && held < 4, `en automático lo lleva la CPU: nunca lo manejas, se tira (${dives}) y saca solo (como mucho ${held.toFixed(1)} s con el balón)`);
}
// 5) Con «cambiar» lo coges si es el más cercano al balón (sin contar al que llevas); otra vez, lo dejas.
{
  const go = (bx, mateX) => {
    const { m, inp, h } = make(true); playing(m);
    m.away.updateAI = () => {}; m.home.updateAI = () => {};
    const gx = m.home.ownGoalX, d = m.home.dir;
    m.home.players.forEach((p, i) => p.isGK ? p.place(gx + d * 1.5, CY) : p.place(gx + d * (60 + i), CY));
    m.home.players[4].place(gx + d * (bx + 1), CY + 6);          // el que llevas, junto al balón
    m.home.players[3].place(gx + d * mateX, CY + 4);             // otro compañero
    m.ball.reset(gx + d * bx, CY + 5); h.setPlayer(m.home.players[4]);
    const tap = b => { inp[b] = true; m.update(DT); inp[b] = false; for (let i = 0; i < 5; i++) m.update(DT); };
    m.update(DT); tap('sw'); const on = h.player === m.home.gk;
    tap('a'); const calm = m.home.gk.state === 'normal';
    tap('sw'); return { on, calm, off: h.player !== m.home.gk };
  };
  const near = go(12, 45), far = go(20, 24);
  check(near.on && near.off, '«cambiar» con el portero como el más cercano al balón: lo coges, y otra vez lo dejas');
  check(!far.on, 'si hay otro compañero más cerca del balón, «cambiar» te da ese');
  check(near.calm, 'sin tiro ni rival cerca, raso no lo tira al suelo');
}
// 6) Sale conduciendo: puede marcar, y cuanto más lejos, más balones pierde.
{
  let goals = 0, hands = true, feet = true, s0 = 1, s1 = 1;
  for (let n = 0; n < 20; n++) {
    const { m, inp, h } = make(true); playing(m);
    for (const p of m.players) if (!p.isGK) p.place(p.x, -40);
    m.away.updateAI = () => {}; m.home.updateAI = () => {}; m.away.gk.place(m.away.ownGoalX, 8);
    const k = m.home.gk, d = m.home.dir, gx = m.home.oppGoalX;
    k.place(m.home.ownGoalX + d * 10, CY); m.ball.reset(k.x + d * 0.3, CY); m.giveBall(k);
    hands &&= m.inHands(k); s0 = k.touchSkill;
    let t = 0, onFeet = false;
    while (t < 40 && m.state === 'play') {
      const to = m.ball.owner === k ? { x: gx, y: CY } : m.ball, l = Math.hypot(to.x - k.x, to.y - k.y) || 1;
      inp.x = (to.x - k.x) / l; inp.y = (to.y - k.y) / l;
      inp.a = Math.abs(gx - k.x) < 14 && h.canShoot && h.autoMeter > 0.6 && !inp.a;
      m.update(DT); t += DT;
      if (m.ball.owner === k && k.atFeet) onFeet = true;
      s1 = Math.min(s1, k.touchSkill);
    }
    feet &&= onFeet;
    if (m.state === 'goal') goals++;
  }
  check(hands && feet && s1 < s0 * 0.6, `en su área la lleva en las manos; fuera, con los pies y cada vez peor (habilidad ${s0.toFixed(2)} → ${s1.toFixed(2)})`);
  check(goals >= 8, `puede cruzar el campo y marcar (${goals} de 20 sin nadie delante)`);
  // Robos: un rival pegado a él, cerca y lejos de su portería.
  const lost = x => { let sum = 0; for (let i = 0; i < 60; i++) {
    const { m } = make(true); playing(m); m.away.updateAI = () => {}; m.home.updateAI = () => {}; m.humans = [];
    for (const p of m.players) p.place(p.x, -40);
    const k = m.home.gk; k.place(x, CY); m.ball.reset(x + 0.4, CY); m.giveBall(k); const r = m.away.players[4]; r.place(x + 0.9, CY);
    let t = 0; while (m.ball.owner === k && t < 5) { m.update(DT); t += DT; } sum += t; } return sum / 60; };
  const a = lost(19), b = lost(75);
  check(b < a, `con un rival encima le dura ${a.toFixed(2)} s cerca del área y ${b.toFixed(2)} s lejos`);
}
console.log(fails ? `${fails} fallos` : 'todo bien');
