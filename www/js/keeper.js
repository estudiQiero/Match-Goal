// Portero. Vive bajo palos, mirando siempre al balón, y solo se tira cuando hay un disparo a puerta.
//  stance: 'calma'  balón lejos: de pie, tranquilo
//          'alerta' balón en su mitad: erguido, atento
//          'tenso'  un rival encara la portería o viene un tiro: rodillas flexionadas, brazos abiertos
// (El dibujo de cada postura se elige en render.js, si existe en los sprites.)
import { PITCH, PLAYER, KEEPER, FIELD, shotScale } from './config.js';
import { Ball } from './ball.js';

const CY = PITCH.width / 2;
const F = FIELD;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

// El portero en su área se impone a los jugadores de campo.
export const KEEPER_BOX = {
  looseSpeed: 9,      // un balón suelto en el área más lento que esto (m/s) es del portero…
  looseRange: 16,     // …si está a menos de esto de él
  fastRunner: 5.5,    // …salvo que un rival vaya a por él a más de esto (m/s) y llegue antes
  oneOnOne: 12,       // rival solo con balón en el área a menos de esto de la portería: va a por el balón
  approach: 12,       // rival solo a menos de esto fuera del área: le sale al paso…
  gap: 4,             // …quedándose a esto de él (y siempre dentro del área)
  maxOut: 9,          // y sin alejarse de la portería más de esto
  cover: 5,           // un defensa a menos de esto del rival, y entre él y la portería, le encara
};

const SIM = new Ball();        // balón de prueba para saber adónde va un tiro

// ¿Va el balón a puerta? Sigue su trayectoria con la física de verdad hasta la línea de gol.
// Devuelve { t, y, z, path } (t: segundos que faltan; path: [instante, x, y, z]) o null si no es un tiro
// a puerta: un pase que cruza por delante, uno que se queda corto o que sale fuera no cuentan.
export function goalThreat(team, match) {
  const b = match.ball, dir = team.dir, now = match.time;
  const c = team._threat ??= { at: -1, kick: null, hit: null };
  if (match.state !== 'play' || b.owner || b.attached || b.dead || b.held || b.inNet ||
      b.vx * dir > -2 || b.lastTouch === team.gk) { c.at = -1; c.hit = null; return null; }
  if (c.at < 0 || c.kick !== b.kickId || now - c.at >= 0.05) {
    c.at = now; c.kick = b.kickId; c.hit = null;
    SIM.reset(b.x, b.y);
    for (const k of ['z', 'vx', 'vy', 'vz', 'spin']) SIM[k] = b[k];
    const path = [], gx = team.ownGoalX, step = 1 / 60;
    for (let i = 1; i <= 60 * 2.2; i++) {
      const out = SIM.update(step);
      path.push([now + i * step, SIM.x, SIM.y, SIM.z]);
      if ((SIM.x - gx) * dir <= 0) {
        if (Math.abs(SIM.y - CY) < F.goalWidth / 2 + 0.35 && SIM.z < F.goalHeight + 0.3) c.hit = { at: now + i * step, y: SIM.y, z: SIM.z, path };
        break;
      }
      if (out || SIM.speed < 0.3) break;
    }
  }
  return c.hit && { ...c.hit, t: c.hit.at - now };
}

// Por dónde y cuándo pasará el tiro a la altura del portero: { t, y, z }.
export function threatAt(team, match, k, th) {
  const s = th.path.find(q => q[0] >= match.time && (q[1] - k.x) * team.dir <= 0.15) || th.path[th.path.length - 1];
  return { t: s[0] - match.time, y: s[2], z: s[3] };
}

// Estirada hacia donde va el tiro, con la fuerza justa para llegar a la vez que el balón.
export function diveAt(k, s) {
  const dy = s.y - k.y;
  k.diveFrom = Math.abs(dy);          // cuanto más lejos le va, más difícil
  k.dive(Math.sign(dy) || 1, clamp(Math.abs(dy) / Math.max(s.t, 0.15), 3, KEEPER.diveSpeed), s.z > 1.5);
}

export function keeperStance(team, match, k) {
  const b = match.ball, o = b.owner;
  const bd = dist(b.x, b.y, team.ownGoalX, CY);
  if (match.state !== 'play' && match.state !== 'restart') return 'calma';
  if (goalThreat(team, match)) return 'tenso';
  if (o && o.team !== team && bd < KEEPER.tenseDist * shotScale() && (o.mustPass || o.fx * team.dir < -0.2)) return 'tenso';
  return bd < KEEPER.alertDist * shotScale() ? 'alerta' : 'calma';
}

// Su sitio: un arco delante de la línea de gol, siempre entre el balón y la portería. Con el balón
// lejos, casi en la línea y centrado; al acercarse, un paso adelante; si viene de lado, tapa su palo.
function station(team, b) {
  const gx = team.ownGoalX, dir = team.dir;
  const bd = dist(b.x, b.y, gx, CY);
  const a = Math.atan2(b.y - CY, Math.max(0.5, (b.x - gx) * dir));
  const depth = clamp(1.2 + (45 - bd) / 25, 1.2, 2.2);
  return { x: gx + dir * Math.max(0.5, depth * Math.cos(a)), y: CY + (F.goalWidth / 2 - 0.9) * Math.sin(a) };
}

// Va hacia un punto con pasos cortos, sin dejar de mirar al balón. No corrige cada centímetro: hasta que
// su sitio no queda a más de `slack` no se mueve, y entonces va hasta él y se planta.
function stepTo(k, x, y, pace, slack) {
  const dx = x - k.x, dy = y - k.y, d = Math.hypot(dx, dy);
  if (k.planted && d < slack) { k.mx = k.my = 0; return; }
  if (d < 0.12) { k.planted = true; k.mx = k.my = 0; return; }
  k.planted = false;
  // Muy lejos de su sitio (ha salido y vuelve): corre de frente, como cualquiera.
  if (d > 7) { k.look = null; pace = 1; }
  const f = pace * Math.min(1, d / 0.7);
  k.mx = dx / d * f; k.my = dy / d * f;
}

// Corre a por el balón a toda velocidad.
function rush(k, x, y) {
  const dx = x - k.x, dy = y - k.y, d = Math.hypot(dx, dy) || 1;
  k.planted = false;
  k.mx = dx / d; k.my = dy / d;
  k.sprinting = true;
}

// El punto más cercano dentro del área propia (no sale de ella al encarar).
function keepInBox(team, x, y) {
  const d = clamp((x - team.ownGoalX) * team.dir, 0.5, F.boxDepth - 0.6);
  return { x: team.ownGoalX + team.dir * d, y: clamp(y, CY - F.boxWidth / 2 + 0.6, CY + F.boxWidth / 2 - 0.6) };
}

// ¿Llega el rival con balón sin ningún defensa cerca entre él y la portería? Con memoria: un defensa que
// entra y sale un instante no hace que el portero salga y vuelva sin parar.
function facingAlone(team, match, k, dt) {
  const o = match.ball.owner;
  const alone = !!o && o.team === team.opponent && !o.mustPass && team.strikerAlone(o);
  k.aloneT = clamp((k.aloneT || 0) + (alone ? dt : -dt * 0.6), 0, 0.4);
  if (k.aloneT >= 0.2) k.facing = true;
  if (k.aloneT <= 0 || !o || o.team === team) { k.facing = false; }
  return k.facing;
}

// ¿Sale a por un balón suelto? Flojo y en su área, y ningún rival lanzado llega antes. Si es un pase entre
// los suyos y un compañero lo tiene más a mano, se lo deja.
function claimsLoose(team, match, k) {
  const ball = match.ball;
  const inBox = team.progress(ball.x) < F.boxDepth / F.length && Math.abs(ball.y - CY) < F.boxWidth / 2;
  if (ball.owner || !inBox || ball.z >= 1.5 || ball.speed >= KEEPER_BOX.looseSpeed) return false;
  const myD = dist(k.x, k.y, ball.x, ball.y);
  if (myD >= KEEPER_BOX.looseRange) return false;
  if (ball.lastTouch?.team === team && ball.lastTouch !== k &&
      team.players.some(q => q !== k && q.state === 'normal' && dist(q.x, q.y, ball.x, ball.y) < myD - 1)) return false;
  const myT = myD / (PLAYER.speed * 1.1);
  return !team.opponent.players.some(o => {
    if (o.state !== 'normal') return false;
    const od = dist(o.x, o.y, ball.x, ball.y), ov = Math.hypot(o.vx, o.vy);
    const toward = od > 0.01 ? ((ball.x - o.x) * o.vx + (ball.y - o.y) * o.vy) / (od * (ov || 1)) : 1;
    return ov > KEEPER_BOX.fastRunner && toward > 0.8 && od / ov < myT - 0.15;
  });
}

// noDive: es el portero de un equipo que maneja una persona. Se coloca solo, pero no se tira: eso lo
// decide quien juega, cuando lo controla.
export function keeperAI(team, match, k, dt, noDive = false) {
  const ball = match.ball, gx = team.ownGoalX, dir = team.dir;
  k.sprinting = false;
  k.look = null;
  k.stance = keeperStance(team, match, k);

  if (ball.owner === k) {
    // Mira al campo y saca tras un momento (con el balón en los pies, enseguida).
    k.holdT = (k.holdT || 0) + dt;
    k.mx = k.my = 0;
    k.look = { x: k.x + dir * 20, y: CY + (k.y - CY) * 0.5 };
    if (k.holdT > (k.atFeet ? 0.3 : 1.2)) {
      k.holdT = 0;
      const hands = match.inHands(k);
      const pass = team.bestPass(match, k, 99);
      if (pass && Math.random() < 0.6) k.passTo(ball, pass.x, pass.y, pass.lofted);
      else k.passTo(ball, team.xFromProgress(0.6), CY + (Math.random() - 0.5) * Math.min(36, F.width * 0.7), true);
      if (hands) ball.z = 1;
      match.onKick(k, 'loft');
    }
    return;
  }

  k.look = ball;
  const calm = k.stance === 'calma', tense = k.stance === 'tenso';
  const pace = calm ? 0.35 : tense ? 0.8 : 0.55, slack = calm ? 0.9 : tense ? 0.25 : 0.5;

  // Balón parado (lo lleva el árbitro, han ido a por él, van a sacar): a su sitio, sin perseguir nada.
  if (match.state !== 'play' || ball.dead || ball.held || ball.owner?.mustPass) {
    k.facing = false; k.aloneT = 0;
    if (match.restartKind === 'penalty' && ball.owner?.mustPass && ball.owner.team !== team) return stepTo(k, gx + dir * 0.3, CY, 0.5, 0.2);
    // Mientras el balón está fuera o en manos del árbitro espera centrado; al ir a sacar, se coloca.
    const s = ball.owner?.mustPass && match.restartKind !== 'corner' ? station(team, ball) : { x: gx + dir * 1.2, y: CY };
    return stepTo(k, s.x, s.y, Math.max(0.5, pace), slack);
  }

  // Tiro a puerta. Tarda un instante en leerlo; luego va de lado hacia donde pasará y solo se tira si de
  // pie no llega, y en el último momento: ni antes de tiempo ni si el balón no va a puerta.
  const th = goalThreat(team, match);
  if (th && (ball.speed > 6 || th.t < 0.8)) {
    if (ball.age < KEEPER.react / k.skill) { k.mx = k.my = 0; return; }
    const s = threatAt(team, match, k, th), dy = s.y - k.y;
    if (!noDive && Math.abs(dy) > KEEPER.standSave && s.t < KEEPER.diveLead) return diveAt(k, s);
    k.planted = false;
    k.mx = 0; k.my = Math.abs(dy) < 0.1 ? 0 : clamp(dy / 0.5, -1, 1) * (noDive ? KEEPER.sideStepHuman : KEEPER.sideStep);
    return;
  }

  if (claimsLoose(team, match, k)) return rush(k, ball.x, ball.y);

  // Un rival se acerca solo: le sale al paso por la línea entre el balón y la portería, sin salir del
  // área. Ya cerca, va a por el balón (uno contra uno). Con defensas encarándole, se queda en su sitio.
  if (facingAlone(team, match, k, dt)) {
    const od = dist(ball.x, ball.y, gx, CY);
    const inBox = team.progress(ball.x) < F.boxDepth / F.length && Math.abs(ball.y - CY) < F.boxWidth / 2;
    if (inBox && od < KEEPER_BOX.oneOnOne) {
      const p = keepInBox(team, ball.x, ball.y);
      return rush(k, p.x, p.y);
    }
    if (od < F.boxDepth + KEEPER_BOX.approach) {
      const out = clamp(od - KEEPER_BOX.gap, 1, KEEPER_BOX.maxOut * shotScale());
      const p = keepInBox(team, gx + (ball.x - gx) / od * out, CY + (ball.y - CY) / od * out);
      return stepTo(k, p.x, p.y, 1, 0.25);
    }
  }
  const s = station(team, ball);
  stepTo(k, s.x, s.y, pace, slack);
}
