// Zonas del campo y área de responsabilidad de cada jugador.
//
// El campo en juego se divide en una rejilla de COLS × ROWS casillas (12 × 8 en el campo grande:
// casillas de unos 8,75 × 8,5 m). Cada jugador de campo se encarga de un bloque de 2 × 2 casillas
// alrededor de su sitio en la formación (el que le toca según dónde está el balón).
// De momento solo se usa para verlo en pantalla (botón DEV); la IA aún no lo usa.
import { FIELD as F } from './config.js';

export const ZONES = { cols: 12, rows: 8 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const cellW = () => F.length / ZONES.cols;
const cellH = () => F.width / ZONES.rows;

// Casilla (columna, fila) de un punto del campo.
export function cellOf(x, y) {
  return {
    c: clamp(Math.floor((x - F.x0) / cellW()), 0, ZONES.cols - 1),
    r: clamp(Math.floor((y - F.y0) / cellH()), 0, ZONES.rows - 1),
  };
}

// Rectángulo del campo (en metros) que ocupan las casillas c0..c1 × r0..r1.
export function cellRect(c0, r0, c1, r1) {
  return { x0: F.x0 + c0 * cellW(), x1: F.x0 + (c1 + 1) * cellW(), y0: F.y0 + r0 * cellH(), y1: F.y0 + (r1 + 1) * cellH() };
}

// Bloque de 2 × 2 casillas cuyo centro (una esquina de la rejilla) queda más cerca de la posición.
export function areaAround(x, y) {
  const c = clamp(Math.round((x - F.x0) / cellW()), 1, ZONES.cols - 1);
  const r = clamp(Math.round((y - F.y0) / cellH()), 1, ZONES.rows - 1);
  return { c0: c - 1, c1: c, r0: r - 1, r1: r };
}

// Área de cada jugador de campo de un equipo, según su sitio en la formación ahora mismo.
export function teamAreas(team, match) {
  const ball = match.ball, owner = ball.owner;
  const inPossession = owner ? owner.team === team : ball.lastTouch?.team === team;
  return team.players.filter(p => !p.isGK && !p.hidden).map(p => {
    const h = team.homePos(p, ball, inPossession);
    return { player: p, home: h, ...areaAround(h.x, h.y) };
  });
}

// Cuántos jugadores cubren cada casilla (para ver solapes).
export function coverage(areas) {
  const n = Array.from({ length: ZONES.rows }, () => new Array(ZONES.cols).fill(0));
  for (const a of areas) for (let r = a.r0; r <= a.r1; r++) for (let c = a.c0; c <= a.c1; c++) n[r][c]++;
  return n;
}
