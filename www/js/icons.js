// Iconos del menú en pixel art (16 × 16) y marco pixelado de los paneles.
// Cada icono es una rejilla de caracteres: cada carácter es un píxel de un color de PAL ('.' = vacío).
// Las filas más cortas de 16 se centran solas.

const PAL = {
  k: '#15171c', w: '#f4f4ec', g: '#9aa3ad', G: '#5d6670', y: '#ffd23f', Y: '#b8901a',
  r: '#e8432e', R: '#9c2a1d', b: '#3d7bea', B: '#22468c', s: '#f1c9a5', o: '#f28a2e', e: '#3ddc84',
};

const ICONS = {
  // Balón redondo: círculo y parches calculados (pentágono central y cinco en el borde), con
  // sombra abajo a la derecha.
  ball: [
    '................',
    '....kkkkkkkk....',
    '...kkkwwwwkkk...',
    '..kkkkwwwwkkkk..',
    '.kwwwwwwwwwwwwk.',
    '.kwwwwwkkwwwwwk.',
    '.kwwwwkkkkwwwwk.',
    '.kwwwwkkkkwwwwk.',
    '.kkwwwkkkkwwwkk.',
    '.kkkwwkkkkwwkkk.',
    '.kkwwwwwwwwggkk.',
    '.kkwwwwwwwgggkk.',
    '..kwwwwkkggggk..',
    '...kwwkkkkggk...',
    '....kkkkkkkk....',
    '................',
  ],
  pad: [
    '', '', '', 'kkkk..kkkk', 'kggggkkggggk', 'kggkggggggrggk', 'kgkkkggggrgrgk', 'kggkggggggrggk',
    'kgggggkkgggggk', 'kggggk..kggggk', 'kgggk....kgggk', 'kkk......kkk',
  ],
  shirt: [
    '', 'kkk..kkk', 'kkrrrkkrrrkk', 'krrrrrwwrrrrrk', 'krrrrrrrrrrrrk', 'kkkrrrrrrrrkkk',
    'krrrrrrrrk', 'krrwwwwrrk', 'krrwrrrrrk', 'krrwwwrrrk', 'krrrrwrrrk', 'krrwwwrrrk',
    'krrrrrrrrk', 'kkkkkkkkkk',
  ],
  'sound-on': [
    '................', '......k.........', '.....kk.....k...', '....kgk...k..k..', 'kkkkggk....k..k.',
    'kggggggk.k..k.k.', 'kggggggk..k.k.k.', 'kggggggk..k.k.k.', 'kggggggk.k..k.k.', 'kkkkggk....k..k.',
    '....kgk...k..k..', '.....kk.....k...', '......k.........',
  ],
  'sound-off': [
    '................', '......k.........', '.....kk.........', '....kgk.........', 'kkkkggk..r...r..',
    'kggggggk.rr.rr..', 'kggggggk..rrr...', 'kggggggk..rrr...', 'kggggggk.rr.rr..', 'kkkkggk..r...r..',
    '....kgk.........', '.....kk.........', '......k.........',
  ],
  // Televisor antiguo: con líneas de barrido (activadas) o con la pantalla lisa (desactivadas).
  'tv-on': [
    '................', '....k.....k.....', '.....k...k......', '......k.k.......', 'kkkkkkkkkkkkkk..',
    'kbbbbbbbbbbbkGk.', 'kBBBBBBBBBBBkgk.', 'kbbbbbbbbbbbkGk.', 'kBBBBBBBBBBBkgk.', 'kbbbbbbbbbbbkGk.',
    'kBBBBBBBBBBBkgk.', 'kbbbbbbbbbbbkGk.', 'kkkkkkkkkkkkkkk.', '..kk.......kk...',
  ],
  'tv-off': [
    '................', '....k.....k.....', '.....k...k......', '......k.k.......', 'kkkkkkkkkkkkkk..',
    'kbbbbbbbbbbbkGk.', 'kbbbbbbbbbbbkgk.', 'kbbbbbbbbbbbkGk.', 'kbbbbbbbbbbbkgk.', 'kbbbbbbbbbbbkGk.',
    'kbbbbbbbbbbbkgk.', 'kbbbbbbbbbbbkGk.', 'kkkkkkkkkkkkkkk.', '..kk.......kk...',
  ],
  'vs-cpu': [
    '................', '..kkkk..kkkkkkk.', '.kssssk.kbbbbbk.', '.kssssk.kbwbwbk.', '..kssk..kbbbbbk.',
    '.krrrrk.kbwwwbk.', 'krrrrrrkkbbbbbk.', 'krkrrkrk.kkkkk..', 'krkrrkrk...kk...', '..krrk....kkkk..',
    '..kwwk..........', '..kwwk..........', '..k..k..........', '..k..k..........',
  ],
  'two-players': [
    '................', '..kkkk....kkkk..', '.kssssk..kssssk.', '.kssssk..kssssk.', '..kssk....kssk..',
    '.krrrrk..kbbbbk.', 'krrrrrrkkbbbbbbk', 'krkrrkrkkbkbbkbk', 'krkrrkrkkbkbbkbk', '..krrk....kbbk..',
    '..kwwk....kwwk..', '..kwwk....kwwk..', '..k..k....k..k..', '..k..k....k..k..',
  ],
  'cpu-cpu': [
    '................', 'kkkkkkk..kkkkkkk', 'kbbbbbk..krrrrrk', 'kbwbwbk..krwrwrk', 'kbbbbbk..krrrrrk',
    'kbwwwbk..krwwwrk', 'kbbbbbk..krrrrrk', 'kkkkkkk..kkkkkkk', '...kk......kk...', '..kkkk....kkkk..',
    '', '......y..y......', '.......yy.......', '.......yy.......', '......y..y......',
  ],
  cone: [
    '', 'kk', 'kook', 'kwwk', 'kwwwwk', 'kooook', 'kooooook', 'kwwwwwwk', 'kwwwwwwwwk', 'koooooooook',
    'koooooooooook', 'kkkkkkkkkkkkkk', 'kGGGGGGGGGGGGGGk', 'kkkkkkkkkkkkkkkk',
  ],
  keyboard: [
    '', '', '', 'kkkkkkkkkkkkkkkk', 'kggggggggggggggk', 'kgwgwgwgwgwgwggk', 'kggggggggggggggk',
    'kggwgwgwgwgwgwgk', 'kggggggggggggggk', 'kgwgwwwwwwwwgwgk', 'kggggggggggggggk', 'kkkkkkkkkkkkkkkk',
  ],
  'arrow-left': [
    '................',
    '................',
    '......k.........',
    '.....kk.........',
    '....kwk.........',
    '...kwwkkkkkkkkk.',
    '..kwwwwwwwwwwwk.',
    '.kwwwwwwwwwwwwk.',
    '..kwwwwwwwwwwwk.',
    '...kwwkkkkkkkkk.',
    '....kwk.........',
    '.....kk.........',
    '......k.........',
  ],
  'radio-off': [
    '',
    '',
    '',
    '...gggg...',
    '.gg....gg.',
    '.g......g.',
    'g........g',
    'g........g',
    'g........g',
    'g........g',
    '.g......g.',
    '.gg....gg.',
    '...gggg...',
  ],
  'radio-on': [
    '',
    '',
    '',
    '...wwww...',
    '.ww....ww.',
    '.w......w.',
    'w...yy...w',
    'w..yyyy..w',
    'w..yyyy..w',
    'w...yy...w',
    '.w......w.',
    '.ww....ww.',
    '...wwww...',
  ],
  pause: [
    '',
    '',
    '..kkkkk..kkkkk..',
    '..kwwwk..kwwwk..',
    '..kwwwk..kwwwk..',
    '..kwwwk..kwwwk..',
    '..kwwwk..kwwwk..',
    '..kwwwk..kwwwk..',
    '..kwwwk..kwwwk..',
    '..kwwwk..kwwwk..',
    '..kwwwk..kwwwk..',
    '..kwwwk..kwwwk..',
    '..kwwwk..kwwwk..',
    '..kkkkk..kkkkk..',
  ],
  // Móvil en vertical con un campo en la pantalla (el aviso de «Gira el móvil» lo gira con CSS).
  rotate: [
    'kkkkkkkkkk',
    'kGGGkkGGGk',
    'kGGGGGGGGk',
    'kGeeeeeeGk',
    'kGeeeeeeGk',
    'kGeeeeeeGk',
    'kGeewweeGk',
    'kGwwwwwwGk',
    'kGeewweeGk',
    'kGeeeeeeGk',
    'kGeeeeeeGk',
    'kGeeeeeeGk',
    'kGGGGGGGGk',
    'kGGGkkGGGk',
    'kGGGGGGGGk',
    'kkkkkkkkkk',
  ],
  joystick: [
    '', 'kkk', 'krrrk', 'krrrrrk', 'krrrk', 'kkk', 'kgk', 'kgk', 'kgk', 'kgk..kk',
    'kkkkkkkkkkkkkk', 'kGGGGGGkGGGGrGk', 'kGGGGGGGGGGGGk', 'kkkkkkkkkkkkkk',
  ],
};

const SIZE = 16;
const rows = name => (ICONS[name] || []).map(r => {
  if (r.length >= SIZE) return r.slice(0, SIZE);
  const left = Math.floor((SIZE - r.length) / 2);
  return '.'.repeat(left) + r + '.'.repeat(SIZE - r.length - left);
});

// Dibuja el icono en un <canvas> (16 × 16 píxeles; el CSS lo amplía sin suavizar).
export function drawIcon(canvas, name) {
  canvas.width = SIZE; canvas.height = SIZE;
  const c = canvas.getContext('2d');
  c.clearRect(0, 0, SIZE, SIZE);
  rows(name).forEach((r, y) => {
    for (let x = 0; x < SIZE; x++) {
      const col = PAL[r[x]];
      if (!col) continue;
      c.fillStyle = col;
      c.fillRect(x, y, 1, 1);
    }
  });
}

// Marco pixelado de los paneles: borde marrón con las esquinas redondeadas a base de píxeles y,
// por dentro, una línea amarilla que sigue la misma curva (clara arriba y a la izquierda, más oscura
// abajo y a la derecha). Devuelve un data URL para usar como border-image: se corta en 9 trozos de
// S píxeles. Lo que queda dentro de la línea amarilla se pinta del color del panel (PANEL), para que
// la curva interior no deje huecos.
export const FRAME_SLICE = 6;
const PANEL = 'rgba(12, 18, 26, 0.92)';
export function frameImage() {
  const S = FRAME_SLICE, N = S * 2 + 1;
  const cv = document.createElement('canvas');
  cv.width = N; cv.height = N;
  const c = cv.getContext('2d');
  // ¿Está (x, y) dentro de un rectángulo de esquinas redondeadas (radio r), metido «inset» píxeles?
  const inside = (x, y, inset, r) => {
    const x0 = inset, y0 = inset, x1 = N - 1 - inset, y1 = N - 1 - inset;
    if (x < x0 || y < y0 || x > x1 || y > y1) return false;
    const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x;
    const cy = y < y0 + r ? y0 + r : y > y1 - r ? y1 - r : y;
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r + 0.5;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!inside(x, y, 0, 4)) continue;
    let col;
    if (!inside(x, y, 1, 3)) col = '#3a2c04';                  // contorno exterior oscuro
    else if (!inside(x, y, 4, 2)) col = '#5c4508';              // marrón
    else if (inside(x, y, 5, 1)) col = PANEL;                   // dentro de la línea: fondo del panel
    else if (x + y < N - 1) col = '#fff0a0';                    // línea amarilla, arriba / izquierda: luz
    else if (x + y === N - 1) col = '#ffd23f';                  // esquinas: tono medio
    else col = '#c98f12';                                       // abajo / derecha: sombra
    c.fillStyle = col;
    c.fillRect(x, y, 1, 1);
  }
  return cv.toDataURL();
}

// Caja de pixel art para botones, campos y recuadros: contorno, relieve (luz arriba y a la
// izquierda, sombra abajo y a la derecha) y relleno, con las esquinas redondeadas a escalones de
// píxel. Devuelve un data URL de 9 × 9 píxeles para border-image (se corta en trozos de 4).
// Un color null no se pinta (por ejemplo, fill: null deja el centro transparente).
export function pixelBox({ line, light = null, shade = null, fill = null }) {
  const N = 9;
  const cv = document.createElement('canvas');
  cv.width = N; cv.height = N;
  const c = cv.getContext('2d');
  const inside = (x, y, inset, r) => {
    const x0 = inset, y0 = inset, x1 = N - 1 - inset, y1 = N - 1 - inset;
    if (x < x0 || y < y0 || x > x1 || y > y1) return false;
    const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x;
    const cy = y < y0 + r ? y0 + r : y > y1 - r ? y1 - r : y;
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r + 0.5;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!inside(x, y, 0, 3)) continue;
    let col;
    if (!inside(x, y, 1, 2)) col = line;
    else if (!inside(x, y, 2, 1) && light && shade) col = x + y < N - 1 ? light : x + y > N - 1 ? shade : fill;
    else col = fill;
    if (!col) continue;
    c.fillStyle = col;
    c.fillRect(x, y, 1, 1);
  }
  return cv.toDataURL();
}

// Flecha pixelada hacia abajo para los desplegables (5 × 3).
export function pixelArrow(color) {
  const cv = document.createElement('canvas');
  cv.width = 5; cv.height = 3;
  const c = cv.getContext('2d');
  c.fillStyle = color;
  c.fillRect(0, 0, 5, 1); c.fillRect(1, 1, 3, 1); c.fillRect(2, 2, 1, 1);
  return cv.toDataURL();
}
