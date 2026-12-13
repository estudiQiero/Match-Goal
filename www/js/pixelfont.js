// Letras de píxeles gordos (5×7, mayúsculas) para los mensajes del partido: «Saque de banda», «¡GOOOL!»…
// Sin contorno: solo una sombra muy tenue de un píxel hacia abajo para que se lean sobre el césped.
const G = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
  J: ['..###', '...#.', '...#.', '...#.', '#..#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  1: ['.#', '##', '.#', '.#', '.#', '.#', '.#'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  '!': ['#', '#', '#', '#', '#', '.', '#'],
  '¡': ['#', '.', '#', '#', '#', '#', '#'],
  '.': ['.', '.', '.', '.', '.', '.', '#'],
  ',': ['..', '..', '..', '..', '..', '.#', '#.'],
  "'": ['#', '#', '.', '.', '.', '.', '.'],
  '-': ['....', '....', '....', '####', '....', '....', '....'],
  ':': ['.', '#', '.', '.', '.', '#', '.'],
  '·': ['.', '.', '.', '#', '.', '.', '.'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  '¿': ['..#..', '.....', '..#..', '.#...', '#....', '#...#', '.###.'],
};
// Tildes: letra base + marca encima (dos filas por encima de la letra).
const ACCENT = { 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ú': 'U', 'Ü': 'U', 'Ñ': 'N' };
const MARK = {
  acute: ['...#.', '..#..'],
  tilde: ['.##.#', '#.##.'],
  dier: ['.#.#.', '.....'],
};
const markFor = ch => ch === 'Ñ' ? MARK.tilde : ch === 'Ü' ? MARK.dier : MARK.acute;

const SPACE = 3, GAP = 1;
const glyphWidth = ch => ch === ' ' ? SPACE : (G[ACCENT[ch] || ch] || G['?'])[0].length;

// Letra del partido: 'bitcount' (Bitcount Prop Single Light, la que se usa; main.js la elige al
// arrancar) o 'pixel' (estas letras de 5×7, que se quedan para poder combinarlas). Mientras Bitcount
// carga, se usan las de 5×7.
// Con Bitcount, las medidas siguen en «píxeles de letra»: la altura de las mayúsculas = 7 px.
const BITCOUNT = '"Bitcount Prop Single"';
const LIGHT = 300;                                  // grosor Light
let mode = 'pixel';
let capK = 0;                 // tamaño de fuente (en px de letra) para que las mayúsculas midan 7
let mctx = null;              // contexto para medir textos
export function setTextFont(name) {
  mode = name === 'bitcount' ? 'bitcount' : 'pixel';
  if (mode !== 'bitcount' || capK || typeof document === 'undefined') return;
  document.fonts.load(`${LIGHT} 70px ${BITCOUNT}`).then(() => {
    mctx = document.createElement('canvas').getContext('2d');
    mctx.font = `${LIGHT} 100px ${BITCOUNT}`;
    const cap = mctx.measureText('H').actualBoundingBoxAscent || 70;
    capK = 7 * 100 / cap;
  });
}
// font: 'pixel' o 'bitcount' para forzar una letra en un texto (si no, la elegida con setTextFont).
const useBitcount = font => (font || mode) === 'bitcount' && capK > 0;

// Ancho del texto en píxeles de letra.
export function pixelTextWidth(text, font) {
  const s = text.toUpperCase();
  if (useBitcount(font)) { mctx.font = `${LIGHT} ${capK * 10}px ${BITCOUNT}`; return mctx.measureText(s).width / 10; }
  let w = 0;
  for (let i = 0; i < s.length; i++) w += glyphWidth(s[i]) + (i < s.length - 1 ? GAP : 0);
  return w;
}

// Dibuja el texto centrado en (cx, cy) con píxeles de tamaño px (en px de pantalla).
export function drawPixelText(c, text, cx, cy, px, color, shadow = true, font) {
  const s = text.toUpperCase();
  px = Math.max(1, Math.round(px));
  if (useBitcount(font)) {
    c.font = `${LIGHT} ${capK * px}px ${BITCOUNT}`;
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    const base = Math.round(cy + 3.5 * px);
    if (shadow) { c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillText(s, Math.round(cx), base + px); }
    c.fillStyle = color; c.fillText(s, Math.round(cx), base);
    return;
  }
  const w = pixelTextWidth(s, 'pixel') * px;
  let x = Math.round(cx - w / 2);
  const y = Math.round(cy - 3.5 * px);
  const cells = [];
  for (const ch of s) {
    if (ch === ' ') { x += (SPACE + GAP) * px; continue; }
    const base = ACCENT[ch] || ch, g = G[base] || G['?'];
    g.forEach((row, r) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') cells.push([x + i * px, y + r * px]); });
    if (ACCENT[ch]) {
      const m = markFor(ch), off = Math.floor((g[0].length - 5) / 2);
      m.forEach((row, r) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') cells.push([x + (i + off) * px, y + (r - 3) * px]); });
    }
    x += (g[0].length + GAP) * px;
  }
  // Sombra tenue de un píxel hacia abajo (no es contorno).
  if (shadow) {
    c.fillStyle = 'rgba(0,0,0,0.22)';
    for (const [a, b] of cells) c.fillRect(a, b + px, px, px);
  }
  c.fillStyle = color;
  for (const [a, b] of cells) c.fillRect(a, b, px, px);
}
