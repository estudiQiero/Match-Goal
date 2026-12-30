// Motor del editor de sprites (sin interfaz): formato de sprite-data.js, colores y muñeco articulado.
// Lo usan app.js y tests/editor-sprites.mjs.

// La celda del juego es de 64×64, pero algún dibujo se sale: aquí se trabaja en 80×80, con 8 de margen.
export const CELL = 80, OFF = 8, GROUND = 61 + OFF, CX = 31.5 + OFF;
export const DIRS = ['S', 'SE', 'E', 'NE', 'N', 'NO', 'O', 'SO'];
export const MIRROR = { S: 'S', N: 'N', O: 'E', SO: 'SE', NO: 'NE', E: 'O', SE: 'SO', NE: 'NO' };

// ---------- Formato ----------
// En memoria cada fotograma es una celda de CELL×CELL con índices de paleta: { px, num, extra }.
// num (recuadro del dorsal) va en coordenadas de la celda. luz (opcional) son los retoques de luz: de -2 (más sombra) a 2
// (más luz) por píxel; en el archivo, [x, y, ancho, alto, cifras de 0 a 4]. El juego lo ignora. Los fotogramas no se modifican: se sustituyen.

export function parseArt(text) {
  const a = text.indexOf('PLAYER_ART'), i = text.indexOf('{', a), j = text.lastIndexOf('}');
  if (a < 0 || i < 0 || j < i) throw new Error('No es un sprite-data.js de Match Goal');
  const art = JSON.parse(text.slice(i, j + 1));
  if (!art.palette || !art.anims) throw new Error('Al archivo le falta la paleta o las animaciones');
  return { head: text.slice(0, i), tail: text.slice(j + 1), art };
}

export function decodeFrame(f) {
  const { x: x0, y: y0, w, h, data, num, luz: lz, ...extra } = f, x = x0 + OFF, y = y0 + OFF, px = new Uint8Array(CELL * CELL), bin = atob(data);
  if (x < 0 || y < 0 || x + w > CELL || y + h > CELL) throw new Error('Hay un fotograma que se sale de la celda');
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) px[(y + r) * CELL + x + c] = bin.charCodeAt(r * w + c);
  const out = { px, num: num ? [num[0] + x, num[1] + y, num[2], num[3]] : null, extra };
  if (lz) {
    out.luz = new Int8Array(CELL * CELL); const [a, b, c, , s] = lz;
    [...s].forEach((v, i) => { const X = x + a + i % c, Y = y + b + Math.floor(i / c); if (X >= 0 && Y >= 0 && X < CELL && Y < CELL) out.luz[Y * CELL + X] = Math.max(-2, Math.min(2, v - 2)) || 0; });
  }
  return out;
}

export function bounds(px) {
  let x0 = CELL, y0 = CELL, x1 = -1, y1 = -1;
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) if (px[y * CELL + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function encodeFrame(f) {
  const { x, y, w, h } = bounds(f.px) || { x: 32 + OFF, y: 60 + OFF, w: 1, h: 1 };
  let s = '';
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) s += String.fromCharCode(f.px[(y + r) * CELL + x + c]);
  const out = { x: x - OFF, y: y - OFF, w, h, data: btoa(s), ...f.extra };
  if (f.num) out.num = [f.num[0] - x, f.num[1] - y, f.num[2], f.num[3]];
  const lz = f.luz && f.luz.map((v, j) => f.px[j] ? v : 0), b = lz && bounds(lz);      // lo borrado no guarda retoque
  if (b) { let t = ''; for (let r = 0; r < b.h; r++) for (let c = 0; c < b.w; c++) t += lz[(b.y + r) * CELL + b.x + c] + 2; out.luz = [b.x - x, b.y - y, b.w, b.h, t]; }
  return out;
}

const mapFrames = (anims, fn) => Object.fromEntries(Object.entries(anims).map(([k, a]) =>
  [k, { ...a, frames: Object.fromEntries(Object.entries(a.frames).map(([d, l]) => [d, l.map(fn)])) }]));

// Personajes: doc.chars = [{ name, anims }] y doc.char es el elegido; doc.anims son siempre las suyas. El primero es el
// principal: en el archivo va en «anims», lo que lee el juego. Los demás van en «personajes», que el juego ignora; un
// fotograma igual a otro del principal se guarda como 'animación/dirección/número' para no repetirlo.
const withAnims = doc => Object.defineProperty(doc, 'anims', { get() { return this.chars[this.char].anims; }, set(a) { this.chars[this.char].anims = a; }, enumerable: false });
export function openDoc(text) {
  const { head, tail, art } = parseArt(text), { anims, personajes = [], principal = 'jugador', ...meta } = art, main = mapFrames(anims, decodeFrame);
  const get = f => { if (typeof f !== 'string') return decodeFrame(f); const [a, d, i] = f.split('/'), o = main[a]?.frames[d]?.[i]; if (!o) throw new Error('A un personaje le falta un fotograma'); return o; };
  return withAnims({ head, tail, meta, palette: art.palette.slice(), char: 0, chars: [{ name: principal, anims: main }, ...personajes.map(p => ({ name: p.nombre, anims: mapFrames(p.anims, get) }))] });
}
export function saveDoc(doc) {
  const [main, ...rest] = doc.chars, out = { ...doc.meta, palette: doc.palette, anims: mapFrames(main.anims, encodeFrame) };
  if (main.name !== 'jugador') out.principal = main.name;
  if (rest.length) {
    const seen = new Map(); for (const [a, v] of Object.entries(out.anims)) for (const [d, l] of Object.entries(v.frames)) l.forEach((f, i) => { const k = JSON.stringify(f); if (!seen.has(k)) seen.set(k, `${a}/${d}/${i}`); });
    out.personajes = rest.map(c => ({ nombre: c.name, anims: mapFrames(c.anims, f => { const e = encodeFrame(f); return seen.get(JSON.stringify(e)) || e; }) }));
  }
  return doc.head + JSON.stringify(out) + doc.tail;
}
export const copyAnims = anims => mapFrames(anims, f => f);
// Copia barata para deshacer: comparte los fotogramas.
export const cloneDoc = doc => withAnims({ ...doc, palette: doc.palette.slice(), chars: doc.chars.map(c => ({ name: c.name, anims: copyAnims(c.anims) })) });

export function mirrorFrame(f) {
  const turn = a => a.map((_, j) => a[j + CELL - 1 - 2 * (j % CELL)]), px = turn(f.px);
  return { px, ...(f.luz && { luz: turn(f.luz) }), num: f.num ? [CELL - f.num[0] - f.num[2], f.num[1], f.num[2], f.num[3]] : null, extra: f.extra };
}

// ---------- Colores ----------
export const hex2 = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
// Igual que shade() de www/js/sprites.js: el editor enseña lo mismo que el juego.
export function shade([r, g, b], k) {
  if (k <= 1) {
    const dark = (r + g + b) / 3 < 50, kk = dark ? 0.55 + 0.45 * k : k, lift = dark ? (1 - k) * -10 : 0;
    return [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v * kk + lift))));
  }
  const t = Math.min(1, (k - 1) * 2.5);
  return [r, g, b].map(v => Math.round(v + (255 - v) * t));
}
export const colours = (palette, kit) => palette.map(p => !p ? null : p.zone ? shade(hex2(kit[p.zone] || '#ff00ff'), p.k) : hex2(p.rgb));
// Colores técnicos del PNG: cada zona con un color distinto, para reconocerla al importar.
export const PNG_KIT = { shirt: '#e02828', shorts: '#28a0e0', socks: '#d028d8', trim: '#28d898', badge: '#f0d818', number: '#ffffff' };

// Los brillos (k > 1) se aclaran menos que en el juego: allí llegan a blanco y no se sabría de qué zona son.
export const pngColours = palette => palette.map(p => {
  if (!p?.zone) return p && hex2(p.rgb);
  const c = hex2(PNG_KIT[p.zone] || '#ff00ff'), t = Math.min(.7, p.k - 1);
  return c.map(v => Math.round(p.k <= 1 ? v * p.k : v + (255 - v) * t));
});

export function nearest(cols, r, g, b) {
  let best = 1, bd = Infinity;
  for (let i = 1; i < cols.length; i++) {
    const c = cols[i], d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2;
    if (d < bd) { bd = d; best = i; if (!d) break; }
  }
  return best;
}

// Cuántos píxeles usa cada color en todo el documento.
export function usage(doc) {
  const n = new Array(doc.palette.length).fill(0);
  for (const c of doc.chars) for (const a of Object.values(c.anims)) for (const l of Object.values(a.frames)) for (const f of l) for (const i of f.px) n[i]++;
  return n;
}

// ---------- Muñeco articulado ----------
// Ángulos en grados. En brazos y piernas, [adelante, afuera]: 0 cuelga; 90 adelante es horizontal.
// Los brazos giran con el tronco; las piernas, con el cuerpo entero (cuerpo y lado).
export const LIMBS = ['brazoD', 'anteD', 'brazoI', 'anteI', 'musloD', 'piernaD', 'musloI', 'piernaI'];
export const REST = {
  cuerpo: 0, lado: 0, tronco: 0, cabeza: 0, alto: 0,
  brazoD: [0, 6], anteD: [6, 2], brazoI: [0, 6], anteI: [6, 2],
  musloD: [0, 1], piernaD: [0, 0], musloI: [0, 1], piernaI: [0, 0], pieD: 0, pieI: 0,
};
const P = o => ({ ...structuredClone(REST), ...o });
export const newPose = P;

const L = { torso: 19.8, brazo: 8.5, ante: 8, muslo: 8.3, pierna: 7.7, pie: 3.2 };
const D2R = Math.PI / 180;
const TILT = 0.3;      // la cámara mira un poco desde arriba: lo lejano queda algo más alto

// Bases como tres vectores [adelante, derecha, arriba] en coordenadas del mundo.
const rot = (deg, [a, b]) => { const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R); return [c * a + s * b, c * b - s * a]; };
function lean(M, fwd, side) {            // inclina la base hacia delante y hacia su derecha
  const mix = (u, v, d) => { const r = u.map((_, i) => rot(d, [u[i], v[i]])); return [r.map(q => q[0]), r.map(q => q[1])]; };
  let [f, r, u] = M;
  [u, f] = mix(u, f, fwd); [u, r] = mix(u, r, side);
  return [f, r, u];
}
const add = (p, v, k) => p.map((q, i) => q + v[i] * k);
const comb = (M, a, b, c) => M[0].map((_, i) => M[0][i] * a + M[1][i] * b + M[2][i] * c);

function limbVec(M, [f, o], out) {
  const cf = Math.cos(f * D2R), sf = Math.sin(f * D2R), co = Math.cos(o * D2R), so = Math.sin(o * D2R);
  return comb(M, co * sf, so * out, -co * cf);
}
// Ángulos de un vector del mundo, cerca de los que ya tenía (para no dar la vuelta al interpolar).
function vecAngles(M, v, out, prev) {
  const dot = m => m[0] * v[0] + m[1] * v[1] + m[2] * v[2];
  const a = dot(M[0]), b = dot(M[1]) * out, c = dot(M[2]);
  let f = Math.hypot(a, c) < 0.05 ? prev[0] : Math.atan2(a, -c) / D2R;
  f += Math.round((prev[0] - f) / 360) * 360;
  return [Math.round(f), Math.round(Math.asin(Math.max(-1, Math.min(1, b))) / D2R)];
}

const facing = dir => { const a = DIRS.indexOf(dir) * Math.PI / 4; return [Math.sin(a), Math.cos(a)]; };

// Esqueleto proyectado: cada punto es [x, y, profundidad] (más profundidad = más cerca de la cámara).
export function skeleton(pose, dir) {
  const [fx, fy] = facing(dir);
  const root = lean([[1, 0, 0], [0, 1, 0], [0, 0, 1]], pose.cuerpo, pose.lado);
  const chest = lean(root, pose.tronco, 0);
  const V = ([a, b, c]) => { const d = a * fy + b * fx; return [a * fx - b * fy, d * TILT - c, d]; };
  const o = [0, 0, 0], neck = add(o, chest[2], L.torso), W = { cadera: o, cuello: neck };
  const frames = { root, chest };
  for (const [s, out] of [['D', 1], ['I', -1]]) {
    const sh = add(add(o, chest[2], L.torso - 3.6), chest[1], 6.9 * out);
    // Al levantar el brazo sube también el hombro: con esta cabeza tan grande, si no, no asomaría la mano.
    const arm = limbVec(chest, pose['brazo' + s], out), raise = Math.max(0, arm.reduce((n, v, i) => n + v * chest[2][i], 0));
    W['hombro' + s] = add(sh, arm, 4 * raise);
    W['codo' + s] = add(W['hombro' + s], arm, L.brazo);
    W['mano' + s] = add(W['codo' + s], limbVec(chest, pose['ante' + s], out), L.ante);
    const hip = add(o, root[1], 3.4 * out);
    W['ingle' + s] = hip;
    W['rodilla' + s] = add(hip, limbVec(root, pose['muslo' + s], out), L.muslo);
    const shin = limbVec(root, pose['pierna' + s], out);
    W['tobillo' + s] = add(W['rodilla' + s], shin, L.pierna);
    const [sf, so] = pose['pierna' + s];
    W['punta' + s] = add(W['tobillo' + s], limbVec(root, [sf + 90 + pose['pie' + s], so * 0.3], out), L.pie);
  }
  const pts = Object.fromEntries(Object.entries(W).map(([k, p]) => [k, V(p)]));
  const up = V(chest[2]);
  // El punto más bajo pisa el suelo; «alto» lo levanta.
  const r = { tobillo: 1.8, punta: 1.7, rodilla: 2.1, mano: 1.6, codo: 1.8, cadera: 3.6, cuello: 1 };
  let low = 5.5 - chest[2][2] * (L.torso + 13);                 // la cabeza
  for (const [k, p] of Object.entries(W)) low = Math.max(low, (r[k.replace(/[DI]$/, '')] || 2) - p[2]);
  let dy = GROUND - pose.alto - low;
  dy -= Math.max(0, up[1] * (L.torso + 14) + 9 + dy - CELL + 1);
  // Y si tumbado no cabe en la celda, se desplaza lo justo.
  const headX = up[0] * (L.torso + 14);
  const xs = Object.values(pts).map(p => p[0]);
  const lo = Math.min(...xs, headX - (Math.abs(up[0]) > .5 ? 6 : 0)) - 2, hi = Math.max(...xs, headX + (Math.abs(up[0]) > .5 ? 6 : 0)) + 2;
  let dx = CX - 0.5;
  if (lo + dx < 1) dx = 1 - lo; else if (hi + dx > CELL - 1) dx = CELL - 1 - hi;
  for (const p of Object.values(pts)) { p[0] += dx; p[1] += dy; }
  return { pts, up, fx, fy, frames, chestV: V(chest[0]), rightV: V(chest[1]) };
}

// Arrastrar una articulación: gira el hueso hacia (x, y). Devuelve la pose nueva.
const BONE = { codo: ['brazo', 'hombro', 'chest'], mano: ['ante', 'codo', 'chest'], rodilla: ['muslo', 'ingle', 'root'], tobillo: ['pierna', 'rodilla', 'root'] };
export function dragJoint(pose, dir, joint, x, y) {
  const sk = skeleton(pose, dir), next = structuredClone(pose);
  const inPlane = (a, b) => Math.atan2(b[0] - a[0], a[1] - b[1]) / D2R;
  if (joint === 'cabeza' || joint === 'pecho') {
    // Solo se ve desde los lados: hacia donde mira. De frente, el pecho se ladea.
    const base = joint === 'cabeza' ? sk.pts.cuello : sk.pts.cadera;
    let want = inPlane(base, [x, y]) - Math.atan2(sk.up[0], -sk.up[1]) / D2R;
    want = ((want + 540) % 360) - 180;
    if (joint === 'cabeza') next.cabeza = Math.round(Math.max(-70, Math.min(70, want)) * (sk.fx < 0 ? -1 : 1));
    else if (Math.abs(sk.fx) > 0.5) next.tronco = Math.round(Math.max(-90, Math.min(120, pose.tronco + want * Math.sign(sk.fx))));
    else next.lado = Math.round(Math.max(-100, Math.min(100, pose.lado - want * Math.sign(sk.fy))));
    return next;
  }
  const s = joint.slice(-1), [bone, from, fr] = BONE[joint.slice(0, -1)], a = sk.pts[from + s], b = sk.pts[joint];
  const len = { brazo: L.brazo, ante: L.ante, muslo: L.muslo, pierna: L.pierna }[bone];
  y -= (b[2] - a[2]) * TILT;
  const dist = Math.hypot(x - a[0], y - a[1]);
  if (dist < 0.5) return next;
  let depth = (b[2] - a[2]) / len;
  if (Math.abs(sk.fx) < 0.9) { const q = Math.min(1, dist / len); depth = (depth < 0 ? -1 : 1) * Math.sqrt(1 - q * q); }
  const flat = Math.sqrt(Math.max(0, 1 - depth * depth)), sx = (x - a[0]) / dist * flat, sy = (y - a[1]) / dist * flat;
  const world = [sx * sk.fx + depth * sk.fy, -sx * sk.fy + depth * sk.fx, -sy];
  next[bone + s] = vecAngles(sk.frames[fr], world, s === 'D' ? 1 : -1, pose[bone + s]);
  return next;
}

// Índices de la paleta con los que se pinta el muñeco (los más parecidos que haya).
export function inks(palette) {
  const z = (zone, k) => palette.reduce((b, p, i) => p?.zone === zone && (b < 0 || Math.abs(p.k - k) < Math.abs(palette[b].k - k)) ? i : b, -1);
  const c = hex => { const t = hex2(hex); let b = -1, bd = 1e9; palette.forEach((p, i) => { if (!p?.rgb) return; const d = hex2(p.rgb).reduce((s, v, j) => s + (v - t[j]) ** 2, 0); if (d < bd) { bd = d; b = i; } }); return b; };
  return {
    skin: [c('#e6c8a5'), c('#d4ac89')], shirt: [z('shirt', 1), z('shirt', .84)], shorts: [z('shorts', 1), z('shorts', .87)],
    socks: [z('socks', 1), z('socks', .84)], trim: [z('trim', 1), z('trim', .86)], boot: [c('#2e2e2e'), c('#131e2a')],
    badge: [z('badge', 1), z('badge', .89)], fold: z('shirt', .59), foldShorts: z('shorts', .76),
  };
}

// La cabeza se recorta de un dibujo de pie (por defecto, el de «quieto» en esa dirección).
export function headOf(doc, dir, withBack = true) {
  const fr = doc.anims.quieto?.frames, src = fr?.[dir]?.[0] || (fr?.[MIRROR[dir]]?.[0] && mirrorFrame(fr[MIRROR[dir]][0]));
  if (!src) return null;
  const px = new Uint8Array(CELL * CELL);
  let n = 0, sx = 0, top = 0;
  // Primera fila con camiseta = base del cuello.
  for (let j = 0; j < px.length && !top; j++) if (doc.palette[src.px[j]]?.zone === 'shirt') top = Math.floor(j / CELL);
  for (let y = 0; y < top + 2; y++) for (let x = 0; x < CELL; x++) {
    const i = src.px[y * CELL + x];
    if (!i || doc.palette[i].zone) continue;
    px[y * CELL + x] = i;
    if (y >= top - 3 && y < top) { n++; sx += x; }
  }
  return { px, x: n ? sx / n : CX, y: top + 0.5, big: null, back: withBack ? headOf(doc, DIRS[(DIRS.indexOf(dir) + 4) % 8], false) : null };
}

// Gira píxeles sin emborronar: amplía ×8 con Scale2x y toma la muestra del centro de cada píxel.
function scale2x(s, w) {
  const h = s.length / w, d = new Uint8Array(s.length * 4), at = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : s[y * w + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = at(x, y), a = at(x, y - 1), b = at(x + 1, y), c = at(x - 1, y), e = at(x, y + 1), j = y * 2 * w * 2 + x * 2;
    d[j] = c === a && c !== e && a !== b ? a : p; d[j + 1] = a === b && a !== c && b !== e ? b : p;
    d[j + w * 2] = e === c && e !== b && c !== a ? c : p; d[j + w * 2 + 1] = b === e && b !== a && e !== c ? e : p;
  }
  return d;
}
export const enlarge = px => scale2x(scale2x(scale2x(px, CELL), CELL * 2), CELL * 4);
// Copia de px girada deg alrededor de (cx, cy) y llevada a (tx, ty), pintada sobre out.
export function stamp(out, big, cx, cy, tx, ty, deg) {
  const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const dx = x + .5 - tx, dy = y + .5 - ty, sx = Math.floor((c * dx + s * dy + cx) * 8), sy = Math.floor((c * dy - s * dx + cy) * 8);
    if (sx < 0 || sy < 0 || sx >= CELL * 8 || sy >= CELL * 8) continue;
    const i = big[sy * CELL * 8 + sx];
    if (i) out[y * CELL + x] = i;
  }
}

export function drawPose(pose, dir, ink, head) {
  const sk = skeleton(pose, dir), { pts: p, up, fx, fy } = sk, px = new Uint8Array(CELL * CELL), parts = [];
  // Un hueso: mat(t) da [color, radio] a t píxeles del origen (medidos en el hueso real, no proyectado).
  const bone = (a, b, len, mat, far, bias = 0) => parts.push({ z: (a[2] + b[2]) / 2 + bias, draw(old) {
    const vx = b[0] - a[0], vy = b[1] - a[1], q = vx * vx + vy * vy;
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1]) - 4)); y < Math.min(CELL, Math.max(a[1], b[1]) + 4); y++)
      for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0]) - 4)); x < Math.min(CELL, Math.max(a[0], b[0]) + 4); x++) {
        const qx = x + .5 - a[0], qy = y + .5 - a[1], t = q < .01 ? 1 : Math.max(0, Math.min(1, (qx * vx + qy * vy) / q));
        const nx = qx - t * vx, ny = qy - t * vy, [m, r] = mat(t * len);
        if (nx * nx + ny * ny > r * r) continue;
        px[y * CELL + x] = m[far || (nx * .85 + ny * .5) / r > .28 ? 1 : 0];
      }
    // Pliegue oscuro donde la manga o el pantalón tapan algo del mismo color.
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL - 1; x++) {
      const j = y * CELL + x;
      if (px[j] === old[j] || px[j + 1] !== old[j + 1]) continue;
      if (ink.shirt.includes(px[j]) && ink.shirt.includes(old[j + 1])) px[j + 1] = ink.fold;
      else if (ink.shorts.includes(px[j]) && ink.shorts.includes(old[j + 1])) px[j + 1] = ink.foldShorts;
    }
  } });
  const mid = p.cadera[2];
  for (const s of ['D', 'I']) {
    const farArm = p['hombro' + s][2] < mid - 3, farLeg = p['ingle' + s][2] < mid - 1.7;
    bone(p['ingle' + s], p['rodilla' + s], L.muslo, t => t < 3.6 ? [ink.shorts, 2.9] : t < 6 ? [ink.skin, 2.05] : t < 7.2 ? [ink.trim, 2.1] : [ink.socks, 2.1], farLeg);
    bone(p['rodilla' + s], p['tobillo' + s], L.pierna, t => t < L.pierna - 1 ? [ink.socks, 2.1] : [ink.boot, 2.4], farLeg, -.2);
    bone(p['tobillo' + s], p['punta' + s], L.pie, () => [ink.boot, 1.85], farLeg, .1);
    bone(p['hombro' + s], p['codo' + s], L.brazo, t => t < 6 ? [ink.shirt, 2.35] : t < 7.1 ? [ink.trim, 2.1] : [ink.skin, 1.75], farArm);
    bone(p['codo' + s], p['mano' + s], L.ante, () => [ink.skin, 1.75], farArm, .2);
  }
  // Tronco: anchura según el giro. El hueso va de la cadera al cuello.
  const front = Math.abs(fy), hw = Math.hypot(6 * fy, 4.1 * fx), a = p.cadera, b = p.cuello;
  parts.push({ z: mid, draw() {
    const vx = b[0] - a[0], vy = b[1] - a[1], q = Math.max(1, Math.hypot(vx, vy)), end = Math.hypot(vx, vy) < 1, ux = end ? 0 : vx / q, uy = end ? -1 : vy / q;
    // Tumbado hacia la cámara el tronco se ve acortado: nunca más fino que el pecho.
    const short = q < 9, lim = short ? 6 : q;
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const qx = x + .5 - a[0], qy = y + .5 - a[1], t = qx * ux + qy * uy, n = qx * -uy + qy * ux;
      if (t < -2.6 || t > lim) continue;
      const w = t > lim - 1 ? hw * .55 : t > lim - 2.2 ? hw * .8 : hw;
      if (Math.abs(n) > w) continue;
      const m = t * (short ? 2 : L.torso / q) < 3.2 ? ink.shorts : ink.shirt, light = (n * -uy * .85 + n * ux * .5) / hw;
      px[y * CELL + x] = m[light > (front > .9 ? .62 : .3) ? 1 : 0];
    }
    // Escudo en el pecho izquierdo, si se ve por delante.
    if (fy > .5 && sk.chestV[2] > .4 && !short) {
      const c = [a[0] + vx * .72 - sk.rightV[0] * 3 + sk.chestV[0] * 2, a[1] + vy * .72 - sk.rightV[1] * 3];
      for (let j = 0; j < 9; j++) { const x = Math.round(c[0] - 1.5) + j % 3, y = Math.round(c[1] - 1.5) + (j / 3 | 0), k = y * CELL + x; if (ink.shirt.includes(px[k])) px[k] = ink.badge[j % 3 === 2 && front < .9 ? 1 : 0]; }
    }
  } });
  // Boca abajo y hacia la cámara se le ve la nuca.
  if (up[1] > .25 && sk.frames.chest[0][2] < -.5 && head?.back) head = head.back;
  if (head) parts.push({ z: p.cuello[2] + (up[2] < -.5 ? -2 : 2), draw() {
    head.big ||= enlarge(head.px);
    const flat = Math.hypot(up[0], up[1]) < .25 ? 0 : Math.atan2(up[0], -up[1]) / D2R;
    const ang = flat + pose.cabeza * (fx < -.1 ? -1 : 1) * (Math.abs(fx) < .1 ? 0 : 1);
    const still = Math.abs(ang) < 4;                             // casi recta: se copia tal cual, sin girar
    const tx = head.x + (still ? Math.round(p.cuello[0] - head.x) : p.cuello[0] - head.x);
    const ty = head.y + (still ? Math.round(p.cuello[1] - head.y) : p.cuello[1] - head.y);
    stamp(px, head.big, head.x, head.y, tx, ty, still ? 0 : ang);
  } });
  parts.sort((m, n) => m.z - n.z);
  for (const q of parts) q.draw(px.slice());
  // Dorsal en la espalda, si el tronco está bastante recto.
  let num = null;
  if (fy < -.5 && sk.chestV[2] < -.4 && Math.abs(Math.atan2(up[0], -up[1])) < .7 && Math.hypot(up[0], up[1]) > .7) {
    const w = front > .9 ? 4 : 5, q = .56;
    num = [Math.round(a[0] + (b[0] - a[0]) * q - w / 2), Math.round(a[1] + (b[1] - a[1]) * q - 4), w, 8];
  }
  return { px, num, extra: {} };
}

// ---------- Secuencias ----------
export function mixPose(a, b, t) {
  const m = (u, v) => Array.isArray(u) ? u.map((q, i) => q + (v[i] - q) * t) : u + (v - u) * t;
  return Object.fromEntries(Object.keys(REST).map(k => [k, m(a[k], b[k])]));
}
// seq = { poses, entre: fotogramas intermedios entre dos poses, bucle }
export function expand(seq) {
  const out = [], n = seq.poses.length;
  seq.poses.forEach((p, i) => {
    out.push(p);
    const q = seq.poses[i + 1] || (seq.bucle && n > 1 ? seq.poses[0] : null);
    if (q) for (let j = 1; j <= seq.entre; j++) out.push(mixPose(p, q, j / (seq.entre + 1)));
  });
  return out;
}

// Cambia derecha por izquierda (para dar el otro paso, o chutar con la zurda).
export function swapSides(p) {
  const o = structuredClone(p);
  for (const k of ['brazo', 'ante', 'muslo', 'pierna', 'pie']) { o[k + 'D'] = structuredClone(p[k + 'I']); o[k + 'I'] = structuredClone(p[k + 'D']); }
  o.lado = -p.lado;
  return o;
}

const step = P({ tronco: 24, cabeza: -10, brazoD: [-48, 8], anteD: [30, 0], brazoI: [38, 8], anteI: [105, 0], musloD: [58, 0], piernaD: [-12, 0], musloI: [-30, 0], piernaI: [-82, 0], pieI: -20, alto: 1 });
const pass = P({ tronco: 22, cabeza: -10, brazoD: [-8, 8], anteD: [75, 0], brazoI: [-4, 8], anteI: [80, 0], musloD: [6, 0], piernaD: [-14, 0], musloI: [22, 0], piernaI: [-88, 0], pieI: -20 });
const walk = P({ brazoD: [-26, 5], anteD: [-10, 0], brazoI: [24, 5], anteI: [42, 0], musloD: [26, 0], piernaD: [14, 0], musloI: [-20, 0], piernaI: [-34, 0] });
const mid = P({ brazoD: [0, 5], anteD: [10, 0], brazoI: [0, 5], anteI: [10, 0], musloD: [0, 0], piernaD: [0, 0], musloI: [18, 0], piernaI: [-26, 0] });

export const PRESETS = {
  chut: { fps: 12, entre: 1, bucle: false, poses: [
    P({ tronco: 10, brazoI: [30, 30], anteI: [45, 25], brazoD: [-30, 25], anteD: [-20, 15], musloD: [-45, 0], piernaD: [-105, 0], musloI: [12, 0], piernaI: [-6, 0], pieD: -25 }),
    P({ tronco: 4, brazoI: [10, 45], anteI: [20, 45], brazoD: [-15, 35], anteD: [-5, 30], musloD: [18, 0], piernaD: [-22, 0], musloI: [6, 0], piernaI: [-8, 0], pieD: -35 }),
    P({ tronco: -14, cabeza: 14, brazoI: [-35, 45], anteI: [-20, 40], brazoD: [35, 30], anteD: [50, 25], musloD: [78, 0], piernaD: [76, 0], musloI: [-6, 0], piernaI: [-10, 0], pieD: -30 }),
    P({ tronco: 2, brazoI: [-10, 20], anteI: [10, 15], brazoD: [10, 20], anteD: [25, 15], musloD: [32, 0], piernaD: [6, 0], musloI: [-6, 0], piernaI: [-14, 0] }) ] },
  entrada: { fps: 14, entre: 1, bucle: false, poses: [
    P({ tronco: 14, brazoD: [-35, 15], anteD: [20, 0], brazoI: [30, 15], anteI: [70, 0], musloD: [50, 0], piernaD: [0, 0], musloI: [20, 0], piernaI: [-60, 0] }),
    P({ cuerpo: -38, tronco: 24, cabeza: 10, brazoD: [-40, 25], anteD: [-25, 15], brazoI: [35, 25], anteI: [60, 15], musloD: [62, 0], piernaD: [38, 0], musloI: [40, 0], piernaI: [-50, 0] }),
    P({ cuerpo: -66, tronco: 14, cabeza: 30, brazoD: [-55, 20], anteD: [-30, 10], brazoI: [45, 35], anteI: [65, 25], musloD: [32, 0], piernaD: [28, 0], musloI: [48, 0], piernaI: [-42, 0], pieD: -10 }) ] },
  estirada: { fps: 14, entre: 1, bucle: false, poses: [
    P({ tronco: 18, brazoD: [40, 10], anteD: [80, 0], brazoI: [40, 10], anteI: [80, 0], musloD: [45, 4], piernaD: [-40, 0], musloI: [45, 4], piernaI: [-40, 0] }),
    P({ cuerpo: 42, tronco: 6, cabeza: -12, alto: 3, brazoD: [120, 8], anteD: [140, 0], brazoI: [135, 8], anteI: [155, 0], musloD: [15, 2], piernaD: [-10, 0], musloI: [-15, 2], piernaI: [-50, 0], pieD: -30, pieI: -40 }),
    P({ cuerpo: 80, tronco: 2, cabeza: -28, alto: 7, brazoD: [150, 5], anteD: [170, 0], brazoI: [172, 5], anteI: [184, 0], musloD: [4, 2], piernaD: [-6, 0], musloI: [-12, 2], piernaI: [-35, 0], pieD: -50, pieI: -50 }),
    P({ cuerpo: 90, tronco: 0, cabeza: -18, brazoD: [150, 5], anteD: [175, 0], brazoI: [170, 5], anteI: [184, 0], musloD: [2, 2], piernaD: [-4, 0], musloI: [-6, 2], piernaI: [-14, 0], pieD: -55, pieI: -55 }) ] },
  cabezazo: { fps: 12, entre: 1, bucle: false, poses: [
    P({ tronco: 16, brazoD: [-40, 12], anteD: [-20, 0], brazoI: [-40, 12], anteI: [-20, 0], musloD: [48, 2], piernaD: [-42, 0], musloI: [48, 2], piernaI: [-42, 0] }),
    P({ tronco: -20, cabeza: -18, brazoD: [45, 35], anteD: [85, 15], brazoI: [45, 35], anteI: [85, 15], musloD: [-8, 2], piernaD: [-60, 0], musloI: [-14, 2], piernaI: [-72, 0], pieD: -30, pieI: -30 }),
    P({ tronco: 26, cabeza: 24, brazoD: [-20, 40], anteD: [15, 30], brazoI: [-20, 40], anteI: [15, 30], musloD: [22, 2], piernaD: [0, 0], musloI: [14, 2], piernaI: [-12, 0], pieD: -25, pieI: -25 }) ] },
  saque: { fps: 10, entre: 1, bucle: false, poses: [
    P({ tronco: -14, cabeza: 0, brazoD: [195, 6], anteD: [245, -8], brazoI: [195, 6], anteI: [245, -8], musloD: [14, 2], piernaD: [0, 0], musloI: [-16, 2], piernaI: [-22, 0] }),
    P({ tronco: 0, brazoD: [170, 5], anteD: [180, -6], brazoI: [170, 5], anteI: [180, -6], musloD: [10, 2], piernaD: [-2, 0], musloI: [-14, 2], piernaI: [-24, 0] }),
    P({ tronco: 18, cabeza: 4, brazoD: [110, 8], anteD: [98, -4], brazoI: [110, 8], anteI: [98, -4], musloD: [12, 2], piernaD: [-4, 0], musloI: [-18, 2], piernaI: [-36, 0] }) ] },
  caida: { fps: 14, entre: 2, bucle: false, poses: [
    P({ tronco: 20, brazoD: [-30, 10], anteD: [40, 0], brazoI: [35, 10], anteI: [80, 0], musloD: [30, 0], piernaD: [-20, 0], musloI: [-25, 0], piernaI: [-70, 0] }),
    P({ cuerpo: 42, tronco: 14, cabeza: -10, brazoD: [70, 20], anteD: [95, 5], brazoI: [80, 20], anteI: [100, 5], musloD: [10, 0], piernaD: [-60, 0], musloI: [-20, 0], piernaI: [-70, 0], pieD: -30, pieI: -30 }),
    P({ cuerpo: 90, tronco: 0, cabeza: -18, brazoD: [115, 25], anteD: [165, -10], brazoI: [120, 25], anteI: [165, -10], musloD: [0, 4], piernaD: [-6, 0], musloI: [-4, 4], piernaI: [-14, 0], pieD: -60, pieI: -60 }) ] },
  celebrar: { fps: 8, entre: 1, bucle: true, poses: [
    P({ brazoD: [165, 28], anteD: [175, 12], brazoI: [165, 28], anteI: [175, 12], musloD: [18, 4], piernaD: [-22, 0], musloI: [18, 4], piernaI: [-22, 0] }),
    P({ alto: 6, tronco: -6, brazoD: [170, 40], anteD: [178, 24], brazoI: [170, 40], anteI: [178, 24], musloD: [0, 8], piernaD: [-30, 0], musloI: [0, 8], piernaI: [-46, 0], pieD: -25, pieI: -25 }) ] },
  correr: { fps: 10, entre: 0, bucle: true, poses: [pass, step, swapSides(pass), swapSides(step)] },
  andar: { fps: 8, entre: 1, bucle: true, poses: [walk, mid, swapSides(walk), swapSides(mid)] },
};

// ---------- Aplanar ----------
// Clase de cada color: la zona de la equipación o piel, pelo, bota, boca y ojo.
const TINTS = { piel: ['#e6c8a5', '#d4ac89', '#caa17d', '#ebdac0'], pelo: ['#ac7037', '#915a2b', '#b87e43', '#996738'], bota: ['#2e2e2e', '#131e2a'], boca: ['#a97c5a', '#907051', '#8a5e3e'], ojo: ['#3f63d0', '#3452ad', '#ffffff', '#bbbac0'], badge: ['#e2943f'] };
const ANCHORS = Object.entries(TINTS).flatMap(([k, l]) => l.map(h => [k, hex2(h)]));
// kind[i] = clase del color i; main[clase] = el color con el que se queda (el más usado; en la equipación, el tono base).
export function classes(doc) {
  const n = usage(doc), main = {};
  const kind = doc.palette.map(p => {
    if (!p) return null; if (p.zone) return p.zone;
    const c = hex2(p.rgb); let best, bd = Infinity;
    for (const [k, a] of ANCHORS) { const d = a.reduce((s, v, i) => s + (v - c[i]) ** 2, 0); if (d < bd) { bd = d; best = k; } }
    return best;
  });
  const cost = i => doc.palette[i].zone ? Math.abs(doc.palette[i].k - 1) * 1e9 - n[i] : kind[i] === 'badge' ? 1e12 : -n[i];
  kind.forEach((k, i) => { if (k && (main[k] === undefined || cost(i) < cost(main[k]))) main[k] = i; });
  // Pliegues: tonos muy oscuros de camiseta y pantalón, que en los dibujos separan el brazo del cuerpo.
  const fold = doc.palette.map(p => ['shirt', 'shorts'].includes(p?.zone) && p.k < .78);
  return { kind, main, fold };
}
// Clase de cada píxel. Ojos y boca solo valen en la cabeza (pelo cerca); fuera de ella son restos del dibujo original.
export function zoneMap(px, { kind }) {
  const z = Array.from(px, i => kind[i]), out = z.slice();
  z.forEach((k, j) => {
    if (k !== 'ojo' && k !== 'boca') return;
    const x = j % CELL, y = Math.floor(j / CELL), near = {}; let hair = false;
    for (let b = -7; b <= 7; b++) for (let a = -7; a <= 7; a++) {
      const c = x + a, d = y + b; if (c < 0 || d < 0 || c >= CELL || d >= CELL) continue;
      const q = z[d * CELL + c]; if (q === 'pelo') hair = true;
      if (Math.abs(a) < 3 && Math.abs(b) < 3 && q && q !== 'ojo' && q !== 'boca') near[q] = (near[q] || 0) + 1;
    }
    if (!hair) out[j] = Object.keys(near).sort((a, b) => near[b] - near[a])[0] || 'piel';
  });
  return out;
}
// Cada zona con un solo color. Los ojos y la boca se respetan.
export function flatten(f, cl) {
  const z = zoneMap(f.px, cl);
  return { ...f, px: f.px.map((v, j) => !v || z[j] === 'ojo' || z[j] === 'boca' ? v : cl.main[z[j]]) };
}

// ---------- Volumen ----------
// De un jugador DE PIE saca a qué parte pertenece cada píxel, hacia dónde mira su superficie (nx, ny, nz: derecha,
// abajo, hacia la cámara) y a qué profundidad está (h, en píxeles). Se calcula del propio dibujo, así que sirve
// aunque esté aplanado o retocado. Para otras posturas habrá que usar el esqueleto del muñeco.
export const PARTS = ['', 'cabeza', 'cuello', 'torso', 'brazo', 'brazo lejano', 'pantalón', 'pierna', 'pierna lejana', 'bota', 'bota lejana'];
const FAR = [5, 8, 10];
export function volume(f, dir, cl) {
  const z = zoneMap(f.px, cl), M = CELL * CELL, part = new Uint8Array(M), nx = new Float32Array(M), ny = new Float32Array(M), nz = new Float32Array(M), h = new Float32Array(M).fill(-99);
  const [fx, fy] = facing(dir), all = [...z.keys()].filter(j => z[j]), X = j => j % CELL, Y = j => Math.floor(j / CELL);
  const ext = l => l.reduce((b, j) => [Math.min(b[0], X(j)), Math.max(b[1], X(j)), Math.min(b[2], Y(j)), Math.max(b[3], Y(j))], [99, -1, 99, -1]);
  const of = (...k) => all.filter(j => k.includes(z[j]));
  const shirt = of('shirt', 'badge'), shorts = of('shorts');
  const vol = { part, nx, ny, nz, h, z }; if (!shirt.length || !shorts.length) return vol;
  const [, , top, hem] = ext(shirt), [, , belt, knee] = ext(shorts), waist = Math.min(hem, belt);
  // Grupos de píxeles contiguos dentro de una lista.
  const groups = l => { const left = new Set(l), out = []; for (const s of l) { if (!left.delete(s)) continue; const g = [s]; for (const j of g) for (const q of [j - 1, j + 1, j - CELL, j + CELL]) if (left.delete(q)) g.push(q); out.push(g); } return out; };
  const runs = l => { const rows = {}; for (const j of l) (rows[Y(j)] ||= []).push(X(j)); return Object.entries(rows).flatMap(([y, xs]) => { xs.sort((a, b) => a - b); const o = []; for (const x of xs) { const r = o.at(-1); if (r && x === r[1] + 1) r[1] = x; else o.push([x, x, +y]); } return o; }); };
  // Superficie de cilindro entre x0 y x1, con radio de fondo d y centro a profundidad c; ty inclina hacia arriba (-) o abajo (+).
  const tube = (j, p, x0, x1, d, c, ty = 0) => {
    const r = (x1 - x0 + 1) / 2, u = Math.max(-.98, Math.min(.98, (X(j) + .5 - (x0 + x1 + 1) / 2) / r)), q = Math.sqrt(1 - u * u);
    const a = u / r, b = q / d, m = Math.hypot(a, b), k = Math.sqrt(1 - ty * ty);
    part[j] = p; nx[j] = a / m * k; nz[j] = b / m * k; ny[j] = ty; h[j] = c + d * q;
  };

  // Cabeza: un huevo. El cuello son las últimas filas estrechas, justo encima de la camiseta.
  const above = all.filter(j => ['piel', 'pelo', 'ojo', 'boca'].includes(z[j]) && Y(j) < top + 3 && !shirt.some(s => Y(s) < Y(j) - 3));
  const width = y => above.filter(j => Y(j) === y).length;
  let chin = top; while (chin > top - 5 && width(chin - 1) < 7) chin--;
  const skull = above.filter(j => Y(j) < chin), [hx0, hx1, hy0, hy1] = ext(skull), rx = (hx1 - hx0 + 1) / 2, ry = (hy1 - hy0 + 1) / 2;
  for (const j of above) {
    if (Y(j) >= chin) { const r = runs(above.filter(q => Y(q) === Y(j))).find(r => X(j) >= r[0] && X(j) <= r[1]); tube(j, 2, r[0], r[1], 2.5, 0); continue; }
    const u = (X(j) + .5 - hx0 - rx) / rx, v = (Y(j) + .5 - hy0 - ry) / ry, m = Math.max(1, Math.hypot(u, v)), soft = z[j] === 'pelo' ? 1 : .72, a = u / m * soft, b = v / m * soft * (soft < 1 ? .7 : 1);   // la cara, más plana que el pelo
    part[j] = 1; nx[j] = a; ny[j] = b; nz[j] = Math.sqrt(Math.max(0, 1 - a * a - b * b)); h[j] = 6.5 * nz[j] + (z[j] === 'pelo' ? 1.2 : 0);
  }
  const free = l => l.filter(j => !part[j]);

  // Brazos: del puño de la manga hacia abajo es brazo; hacia arriba, manga hasta el hombro.
  const cuffs = groups(of('trim').filter(j => Y(j) < waist)), body = ext(shorts.filter(j => Y(j) <= belt + 3)), lower = free(of('piel')).filter(j => Y(j) <= knee - 1);
  for (const g of cuffs) {
    let [a0, a1, , ay] = ext(g); const mid = (a0 + a1) / 2, bodyMid = (body[0] + body[1]) / 2, s = mid < bodyMid ? -1 : 1;
    // El hombro lejano queda al lado hacia el que gira el cuerpo, y en parte lo tapa el tronco.
    const far = Math.abs(fx) > .5 && cuffs.length > 1 && s === Math.sign(fx) * (fy >= 0 ? 1 : -1), p = far ? 5 : 4, c = far ? -4 : Math.abs(fx) > .5 ? 4 : 0;
    const hand = lower.filter(j => X(j) >= a0 - 3 && X(j) <= a1 + 3 && Y(j) > ay), sleeve = shirt.filter(j => Y(j) <= ay && Y(j) >= top + 2 && (s < 0 ? X(j) <= a1 : X(j) >= a0) && (cuffs.length > 1 || X(j) >= a0 && X(j) <= a1));
    if (a1 - a0 < 3) s < 0 ? a1 = a0 + 3 : a0 = a1 - 3;               // la parte tapada
    const y0 = Math.min(...sleeve.map(Y), ay);
    for (const j of [...g, ...sleeve]) { const t = Y(j) - y0; tube(j, p, Math.min(a0, X(j)), Math.max(a1, X(j)), 2.2, c, t < 3 ? -[.75, .5, .25][t] : 0); }
    for (const r of runs(hand)) for (let x = r[0]; x <= r[1]; x++) tube(r[2] * CELL + x, p, Math.min(r[0], r[1] - 2), Math.max(r[1], r[0] + 2), 1.8, c);
  }
  // Tronco: más ancho que hondo; de perfil, al revés. Lo que tapa el brazo se completa con el ancho del pantalón.
  const deep = Math.hypot(4.1 * fy, 6 * fx), trunk = free(of('shirt', 'badge', 'trim')).filter(j => Y(j) <= hem);
  for (const r of runs(trunk)) for (let x = r[0]; x <= r[1]; x++) { const t = r[2] - top; tube(r[2] * CELL + x, 3, Math.min(r[0], body[0]), Math.max(r[1], body[1]), deep, 0, t < 3 ? -[.7, .45, .2][t] : hem - r[2] < 3 ? [.55, .4, .25][hem - r[2]] : 0); }   // abajo, la tela se mete hacia el pantalón
  // Pantalón: una pieza arriba y, donde se abre, una pernera por pierna.
  const hips = [...shorts, ...free(of('trim', 'piel')).filter(j => Y(j) <= knee - 4)];
  for (const r of runs(hips)) for (let x = r[0]; x <= r[1]; x++) tube(r[2] * CELL + x, 6, r[0], r[1], r[1] - r[0] > 7 ? deep * .95 : 3.2, 0);
  // Piernas: si se juntan de perfil, la cercana ocupa 4 píxeles por el lado del talón.
  const legs = free(of('piel', 'trim', 'socks')), feet = free(of('bota')), side = fx < 0 ? -1 : 1, near = l => Math.max(...l.map(Y));
  const shoes = groups(feet), sole = feet.length ? near(feet) : 0;
  const farLeg = (x0, x1) => { if (Math.abs(fx) < .5) return false; const g = shoes.find(g => { const e = ext(g); return e[0] <= x1 && e[1] >= x0; }); return !!g && shoes.length > 1 && near(g) < sole - 1; };
  let heel = null;
  for (const r of runs(legs)) {
    const wide = r[1] - r[0] > 4;
    if (wide) heel = side > 0 ? [r[0], r[0] + 3] : [r[1] - 3, r[1]];
    for (let x = r[0]; x <= r[1]; x++) {
      const j = r[2] * CELL + x;
      if (wide && (x < heel[0] || x > heel[1])) tube(j, 8, side > 0 ? r[1] - 3 : r[0], side > 0 ? r[1] : r[0] + 3, 2, -3);
      else if (wide) tube(j, 7, heel[0], heel[1], 2, 1);
      else { const q = farLeg(r[0], r[1]); tube(j, q ? 8 : 7, r[0], r[1], 2, q ? -3 : 1); }
    }
  }
  // Botas: medio huevo apoyado en el suelo. Si se tocan, la lejana es la que no llega a la suela.
  const bottom = x => Math.max(...feet.filter(j => X(j) === x).map(Y));
  for (const g of shoes) {
    const e = ext(g), joined = shoes.length === 1 && Math.abs(fx) > .5;
    const isFar = j => joined ? bottom(X(j)) < sole || Y(j) < sole - 2 && heel && (X(j) < heel[0] || X(j) > heel[1]) : farLeg(e[0], e[1]);
    for (const q of [true, false]) { const l = g.filter(j => !!isFar(j) === q); if (!l.length) continue; const [x0, x1, y0, y1] = ext(l); for (const j of l) tube(j, q ? 10 : 9, x0, x1, 2.4, q ? -3 : 1.5, -.75 * (1 - (Y(j) - y0) / Math.max(1, y1 - y0))); }
  }
  for (const j of free(all)) tube(j, 3, X(j) - 1, X(j) + 1, 2, 0);
  return vol;
}

// Volumen en CUALQUIER postura: reparte los píxeles en partes por su color y sus vecinos, e infla cada parte como un globo
// (z² cumple ∇²z² = -2: un brazo sale cilíndrico y una cabeza, redonda). Donde una parte tapa a otra, solo se redondea la de delante.
const RANK = { 1: 4, 3: 1, 4: 5, 6: 2, 7: 3, 9: 3 }, JOINED = new Set(['3-6', '6-7', '7-9']), PUFF = { 1: .85, 3: .75, 4: 1, 6: .8, 7: 1, 9: .9 };
export function inflate(f, cl) {
  const z = zoneMap(f.px, cl), M = CELL * CELL, part = new Uint8Array(M), nx = new Float32Array(M), ny = new Float32Array(M), nz = new Float32Array(M), h = new Float32Array(M).fill(-99);
  const all = [...z.keys()].filter(j => z[j]), around = j => [j % CELL < CELL - 1 ? j + 1 : -1, j % CELL ? j - 1 : -1, j + CELL < M ? j + CELL : -1, j - CELL];
  const groups = ok => { const seen = new Set(), out = []; for (const s of all) { if (seen.has(s) || !ok(s)) continue; seen.add(s); const g = [s]; for (const j of g) for (const q of around(j)) if (q >= 0 && z[q] && !seen.has(q) && ok(q)) { seen.add(q); g.push(q); } out.push(g); } return out; };
  const touches = (g, ok) => g.reduce((n, j) => n + around(j).some(q => q >= 0 && z[q] && ok(q)), 0);
  for (const j of all) part[j] = { shirt: 3, badge: 3, shorts: 6, socks: 7, bota: 9 }[z[j]] || 0;
  // Cabeza: el pelo, y la cara unida a él y cerca.
  const hair = groups(j => z[j] === 'pelo').filter(g => g.length > 7).flat(), far = j => hair.reduce((d, q) => Math.min(d, Math.max(Math.abs(q % CELL - j % CELL), Math.abs(Math.floor(q / CELL) - Math.floor(j / CELL)))), 99);
  for (const j of all) if (z[j] === 'pelo' && far(j) < 4 || z[j] === 'ojo' || z[j] === 'boca') part[j] = 1;
  const skin = j => !part[j] && (z[j] === 'piel' || z[j] === 'pelo');
  for (const g of groups(skin)) if (touches(g, q => part[q] === 1) > 2) for (const j of g) if (far(j) < 10) part[j] = 1;
  // Ribetes: junto a la media, pierna; si no, puño de la manga. Piel suelta: pierna si toca la media, brazo si toca el puño.
  for (const g of groups(j => z[j] === 'trim')) { const p = touches(g, q => z[q] === 'socks') ? 7 : 4; for (const j of g) part[j] = p; }
  for (const g of groups(skin)) { const leg = touches(g, q => part[q] === 7), arm = touches(g, q => part[q] === 4), p = leg > arm || !arm && touches(g, q => part[q] === 6) && !touches(g, q => part[q] === 3) ? 7 : 4; for (const j of g) part[j] = p; }
  // Lado de cada píxel: 0 = sigue (misma parte), 1 = no cuenta (sigue por detrás o por la articulación), 2 = borde.
  const side = (j, q) => {
    if (q < 0 || !part[q]) return 2; const a = part[j], b = part[q]; if (a === b) return 0;
    if (JOINED.has(Math.min(a, b) + '-' + Math.max(a, b)) || (a === 3 && z[q] === 'trim' && b === 4) || (b === 3 && z[j] === 'trim' && a === 4)) return 1;
    return RANK[a] > RANK[b] ? 2 : 1;
  };
  const near = all.map(j => around(j).map(q => [q, side(j, q)])), v = new Float32Array(M);
  for (let n = 0; n < 90; n++) all.forEach((j, i) => {
    let sum = 2, k = cl.fold[f.px[j]] ? 3 : 0; for (const [q, s] of near[i]) if (!s) { sum += v[q]; k++; } else if (s === 2) k += 2;
    if (k) v[j] = Math.max(0, Math.min(60, v[j] + 1.6 * (sum / k - v[j])));
  });
  all.forEach((j, i) => {
    const [r, l, d, u] = near[i].map(([q, s]) => !s ? v[q] : s === 1 ? v[j] : -v[j]), k = PUFF[part[j]] * (part[j] === 1 && z[j] !== 'pelo' ? .75 : 1) / 4;
    const a = (l - r) * k, b = (u - d) * k, c = Math.sqrt(v[j]) + .05, m = Math.hypot(a, b, c);
    nx[j] = a / m; ny[j] = b / m; nz[j] = c / m;
    h[j] = PUFF[part[j]] * Math.sqrt(v[j]) + (part[j] === 4 ? 2 : z[j] === 'pelo' ? 1.2 : 0);
  });
  return { part, nx, ny, nz, h, z, free: true };
}

// ---------- Luz ----------
// El sol está donde se ve en la vista previa: x a la derecha (-1 a 1), y hacia abajo (-1 arriba, alto; 1 abajo, a ras de suelo).
// Siempre queda algo por delante del jugador, para que la cara y el cuerpo reciban luz. Vector: derecha, abajo, hacia la cámara.
export function sunVector({ x, y }) {
  const up = .1 + .4 * (1 - y), front = .75, m = Math.hypot(x, up, front);
  return [x / m, -up / m, front / m];
}
// Tono de cada píxel: 0 = luz, 1 = medio, 2 = sombra. Con dos tonos, solo 0 y 2.
// luz = retoques a mano: cada paso aclara u oscurece un tono respecto a lo que daría el sol en ese momento.
export function lightLevels(v, sun, tones = 3, luz = null) {
  const [lx, ly, lz] = sunVector(sun), out = new Uint8Array(CELL * CELL), flat = Math.hypot(lx, ly);
  for (let j = 0; j < out.length; j++) {
    if (!v.part[j]) continue;
    let d = v.nx[j] * lx + v.ny[j] * ly + v.nz[j] * lz, hid = false;
    const x = j % CELL, y = Math.floor(j / CELL);
    // ¿Algo más saliente se interpone entre el píxel y el sol? (flequillo, barbilla, brazos, pantalón)
    if (flat > .05) for (let s = 1; s <= 7 && !hid; s++) {
      const a = Math.round(x + lx / flat * s), b = Math.round(y + ly / flat * s); if (a < 0 || b < 0 || a >= CELL || b >= CELL) break;
      const q = b * CELL + a; hid = v.part[q] && v.h[q] > v.h[j] + s * lz / flat + 1.1;
    }
    if (FAR.includes(v.part[j])) d -= .18;
    out[j] = tones === 2 ? (hid || d < .36 ? 2 : 0) : hid ? 2 : d > .48 ? 0 : d > .18 ? 1 : 2;
  }
  // Un píxel suelto de otro tono es ruido: se iguala a sus vecinos de la misma zona.
  const fix = out.slice();
  for (let j = CELL; j < out.length - CELL; j++) {
    if (!v.part[j]) continue;
    const n = [j - 1, j + 1, j - CELL, j + CELL].filter(q => v.z[q] === v.z[j]).map(q => out[q]);
    if (n.length > 2 && !n.includes(out[j])) fix[j] = n.sort()[n.length >> 1];
  }
  if (luz) for (let j = 0; j < fix.length; j++) if (luz[j] && v.part[j]) fix[j] = Math.max(0, Math.min(2, fix[j] - luz[j] * (tones === 2 ? 2 : 1)));
  return fix;
}
// Sombra en el suelo: una mancha sencilla que nace en los pies, hacia el lado contrario al sol, y se desvanece.
// Devuelve la opacidad (0 a 1) de cada píxel de la celda.
export function groundShadow(v, sun) {
  const out = new Float32Array(CELL * CELL), [lx, ly, lz] = sunVector(sun), side = Math.hypot(lx, lz), flat = .34;
  let x0 = CELL, x1 = -1, y0 = CELL, y1 = -1, top = CELL, tall = 1;   // las suelas
  if (v.free) {                                                       // en movimiento: lo que toca el suelo, sea bota, rodilla o cuerpo
    v.part.forEach((q, j) => { if (q) { y1 = Math.max(y1, Math.floor(j / CELL)); top = Math.min(top, Math.floor(j / CELL)); } }); y0 = y1 - 3; tall = Math.min(1, (y1 - top + 1) / 55);
    v.part.forEach((q, j) => { if (q && Math.floor(j / CELL) > y1 - 6) { x0 = Math.min(x0, j % CELL); x1 = Math.max(x1, j % CELL); } });
  } else   for (const p of [9, 10]) { let low = -1; v.part.forEach((q, j) => { if (q !== p) return; low = Math.max(low, Math.floor(j / CELL)); x0 = Math.min(x0, j % CELL); x1 = Math.max(x1, j % CELL); }); if (low >= 0) { y0 = Math.min(y0, low); y1 = Math.max(y1, low); } }
  if (x1 < 0) return out;
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, wide = (x1 - x0 + 1) / 2 + 1, long = (10 + 20 * Math.tanh(side / -ly / 1.3)) * tall, thin = Math.max(1, wide / 9), dx = -lx / side, dy = lz / side;
  for (let j = 0; j < out.length; j++) {
    const a = j % CELL + .5 - cx, b = (cy - Math.floor(j / CELL) - .5) / flat;       // en el plano del suelo: derecha y fondo
    const t = Math.max(0, Math.min(1, (a * dx + b * dy) / long)), r = wide * (1 - .35 * t), d = Math.hypot(a - dx * long * t, (b - dy * long * t) * thin) / r;
    if (d < 1) out[j] = .5 * (1 - t) ** 1.1 * Math.min(1, (1 - d) / .45);
  }
  return out;
}
// Color de una zona en cada tono. La tela usa el mismo oscurecido que el juego; la piel y el pelo se vuelven algo más cálidos.
export function lit(rgb, level, zone) {
  if (!level || zone === 'ojo') return rgb;
  const k = level === 1 ? .84 : .7;
  return ['piel', 'pelo', 'boca'].includes(zone) ? [k + .06, k, k - .03].map((q, i) => Math.round(rgb[i] * q)) : shade(rgb, k);
}

// ---------- Muñeco sobre el dibujo ----------
// Encuentra las articulaciones en un dibujo y mueve cada parte con sus propios píxeles.
// 1. fitJoints busca la postura del esqueleto cuyas zonas (camiseta, piel, medias…) caen mejor encima del dibujo.
// 2. cutParts reparte los píxeles entre los huesos y rellena lo que una parte tapa de otra.
// 3. movePart/posed giran los huesos. Sin giros, el dibujo sale idéntico.
const ZONES = ['', 'shirt', 'shorts', 'socks', 'trim', 'piel', 'bota'], WEIGHT = [0, 1, 1, 1.3, 1.6, 1.4, 1.6];
// Hueso: [parte, de, a, grosor a t píxeles de su origen → [zona, radio]]
const LIMB = [
  ['muslo', 'ingle', 'rodilla', t => t < 3.6 ? [2, 2.9] : t < 6 ? [5, 2.05] : t < 7.2 ? [4, 2.1] : [3, 2.1]],
  ['pierna', 'rodilla', 'tobillo', t => t < 6.7 ? [3, 2.1] : [6, 2.4]], ['pie', 'tobillo', 'punta', () => [6, 1.85]],
  ['brazo', 'hombro', 'codo', t => t < 6 ? [1, 2.35] : t < 7.1 ? [4, 2.1] : [5, 1.75]], ['ante', 'codo', 'mano', () => [5, 1.75]],
];
const BONES = ['D', 'I'].flatMap(s => LIMB.map(([k, a, b, mat]) => ({ id: k + s, k, a: a + s, b: b + s, mat, len: L[k] })));
const depthOf = (b, p) => (p[b.a][2] + p[b.b][2]) / 2 + ({ pierna: -.2, pie: .1, ante: .2 }[b.k] || 0);
// Punto más cercano del hueso: [distancia, t de 0 a 1]
const near = (a, b, x, y) => { const vx = b[0] - a[0], vy = b[1] - a[1], q = vx * vx + vy * vy, t = q < .01 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / q)); return [Math.hypot(x - a[0] - t * vx, y - a[1] - t * vy), t]; };
const spine = (p, x, y) => { const a = p.cadera, b = p.cuello, q = Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1])), ux = (b[0] - a[0]) / q, uy = (b[1] - a[1]) / q; return [(x - a[0]) * ux + (y - a[1]) * uy, Math.abs((x - a[0]) * -uy + (y - a[1]) * ux), q]; };
const trunkHalf = dir => { const [fx, fy] = facing(dir); return Math.hypot(6 * fy, 4.1 * fx); };
function eachNear(a, b, r, fn) {
  for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1]) - r)); y < Math.min(CELL, Math.max(a[1], b[1]) + r); y++)
    for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0]) - r)); x < Math.min(CELL, Math.max(a[0], b[0]) + r); x++) { const [d, t] = near(a, b, x + .5, y + .5); fn(y * CELL + x, d, t); }
}
function inTrunk(p, hw, fn) {
  const [ax, ay] = p.cadera, [bx, by] = p.cuello;
  for (let y = Math.max(0, Math.floor(Math.min(ay, by) - 7)); y < Math.min(CELL, Math.max(ay, by) + 7); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - 8)); x < Math.min(CELL, Math.max(ax, bx) + 8); x++) {
    const [t, n, q] = spine(p, x + .5, y + .5); if (t < -2.6 || t > q || n > (t > q - 1 ? hw * .55 : t > q - 2.2 ? hw * .8 : hw)) continue; fn(y * CELL + x, t * L.torso / q < 3.2 ? 2 : 1);
  }
}
// Zonas del esqueleto en una postura, sin cabeza.
function zonesOf(p, hw, out) {
  out.fill(0); const parts = BONES.map(b => [depthOf(b, p), b]); parts.push([p.cadera[2], null]); parts.sort((a, b) => a[0] - b[0]);
  for (const [, b] of parts) if (!b) inTrunk(p, hw, (j, z) => { out[j] = z; }); else eachNear(p[b.a], p[b.b], 3, (j, d, t) => { const [z, r] = b.mat(t * b.len); if (d <= r) out[j] = z; });
  return out;
}
function farFrom(lab, z) {               // distancia de cada píxel a la zona z, hasta 9
  const D = new Float32Array(lab.length).fill(9);
  lab.forEach((v, j) => { if (v === z) D[j] = 0; });
  for (let j = 0; j < D.length; j++) { if (j % CELL) D[j] = Math.min(D[j], D[j - 1] + 1); if (j >= CELL) D[j] = Math.min(D[j], D[j - CELL] + 1); }
  for (let j = D.length - 1; j >= 0; j--) { if (j % CELL < CELL - 1) D[j] = Math.min(D[j], D[j + 1] + 1); if (j < D.length - CELL) D[j] = Math.min(D[j], D[j + CELL] + 1); }
  return D;
}
export function fitJoints(f, dir, cl) {
  const v = inflate(f, cl), lab = Uint8Array.from(v.z, (z, j) => !z || v.part[j] === 1 ? 0 : z === 'badge' ? 1 : Math.max(0, ZONES.indexOf(z))), D = ZONES.map((_, k) => k ? farFrom(lab, k) : null);
  const R = new Uint8Array(CELL * CELL), hw = trunkHalf(dir), own = [...lab.keys()].filter(j => lab[j]);
  // Las posturas raras cuestan: rodillas y codos solo doblan hacia su lado.
  const odd = p => { let s = Math.max(0, Math.abs(p.tronco) - 14) * 4; for (const e of ['D', 'I']) { const m = p['muslo' + e], q = p['pierna' + e], b = p['brazo' + e], a = p['ante' + e];
    s += Math.max(0, q[0] - m[0] - 4) * 2 + Math.max(0, b[0] - a[0] - 4) * 2 + Math.max(0, a[0] - b[0] - 80) * 2 + (Math.abs(m[1]) + Math.abs(q[1])) * .8 + Math.abs(p['pie' + e]) * .3 + Math.max(0, Math.abs(m[0]) - 45) * 2; } return s; };
  const at = (Z, [dx, dy]) => { let s = 0; for (let j = 0; j < Z.length; j++) if (Z[j]) { const k = j + dx + dy * CELL; if (k >= 0 && k < Z.length) s += D[Z[j]][k] * WEIGHT[Z[j]] * .6; } for (const j of own) if (Z[j - dx - dy * CELL] !== lab[j]) s += WEIGHT[lab[j]]; return s; };
  const cost = (p, o) => odd(p) + at(zonesOf(skeleton(p, dir).pts, hw, R), o);
  const slide = (p, [cx, cy]) => { zonesOf(skeleton(p, dir).pts, hw, R); let c = 1e9, o; for (let dx = -2; dx < 3; dx++) for (let dy = -1; dy < 2; dy++) { const q = at(R, [cx + dx, cy + dy]); if (q < c) { c = q; o = [cx + dx, cy + dy]; } } return [o, c + odd(p)]; };
  const starts = [];
  for (const [a, b, c, e] of [[0, 0, 0, 0], [28, 14, -22, -36], [-22, -36, 28, 14], [2, -4, 8, -55], [8, -55, 2, -4], [24, -20, -8, -14], [-8, -14, 24, -20], [14, 4, -14, -50], [-14, -50, 14, 4]]) for (const w of [-1, 1]) {
    const p = P({ musloD: [a, 1], piernaD: [b, 0], musloI: [c, 1], piernaI: [e, 0], brazoD: [-18 * w, 6], anteD: [-8 * w + 14, 2], brazoI: [18 * w, 6], anteI: [8 * w + 14, 2] }), [o, k] = slide(p, [0, -1]); starts.push({ p, o, c: k });
  }
  const knobs = [['tronco'], ...LIMBS.flatMap(k => [[k, 0], [k, 1]]), ['pieD'], ['pieI']]; let best = null;
  for (let { p, o, c } of starts.sort((a, b) => a.c - b.c).slice(0, 4)) {
    for (const step of [16, 8, 4, 2]) for (let r = 0; r < 3; r++) {
      let any = false;
      for (const [k, a] of knobs) for (const g of [step, -step]) { const m = structuredClone(p); if (a === undefined) m[k] += g; else m[k][a] += a ? g / 2 : g; if (a === 1 && (m[k][1] < -20 || m[k][1] > 45)) continue; const q = cost(m, o); if (q < c) { p = m; c = q; any = true; } }
      const [o2, q] = slide(p, o); if (q < c) { o = o2; c = q; } if (!any) break;
    }
    if (!best || c < best.c) best = { p, o, c };
  }
  return Object.fromEntries(Object.entries(skeleton(best.p, dir).pts).map(([k, p]) => [k, [p[0] + best.o[0], p[1] + best.o[1], p[2]]]));
}

export function cutParts(f, dir, J, cl, ink) {
  const v = inflate(f, cl), hw = trunkHalf(dir), M = CELL * CELL, mid = J.cadera[2], owner = new Array(M).fill(null), dep = Object.fromEntries(BONES.map(b => [b.id, depthOf(b, J)]));
  const list = [...BONES.map(b => ({ ...b, z: dep[b.id] })), { id: 'cadera', a: 'cadera', b: 'cadera', z: mid - .02 }, { id: 'tronco', a: 'cadera', b: 'cuello', z: mid }, { id: 'cabeza', a: 'cuello', b: 'cuello', z: mid + 1.5 }].sort((a, b) => a.z - b.z);
  const nearest = (j, kinds, ok = () => true) => { let id = null, m = 1e9; for (const b of BONES) { if (!kinds.includes(b.k)) continue; const [d, t] = near(J[b.a], J[b.b], j % CELL + .5, Math.floor(j / CELL) + .5), s = d - .04 * dep[b.id]; if (s < m && ok(b, d, t)) { m = s; id = b.id; } } return id; };
  for (let j = 0; j < M; j++) {
    const z = v.z[j]; if (!z) continue; const n = spine(J, j % CELL + .5, Math.floor(j / CELL) + .5)[1];
    owner[j] = v.part[j] === 1 ? 'cabeza'
      : z === 'shirt' || z === 'badge' ? (z === 'shirt' && nearest(j, ['brazo'], (b, d, t) => d < 2.7 && t < .95 && (dep[b.id] > mid + 1.5 || n > hw - 1.2))) || 'tronco'
      : z === 'shorts' ? nearest(j, ['muslo'], (b, d, t) => d < 3.2 && t * b.len > 1.8) || 'cadera'
      : z === 'socks' ? nearest(j, ['pierna']) : z === 'bota' ? nearest(j, ['pie']) : z === 'trim' ? nearest(j, ['brazo', 'muslo', 'pierna']) : nearest(j, ['brazo', 'ante', 'muslo', 'pierna']);
  }
  // Los grupitos sueltos se van con la parte que los rodea; si no tocan nada, con la cabeza o el tronco.
  for (const b of list) {
    const seen = new Set(), sets = [], ring = j => [j - 1, j + 1, j - CELL, j + CELL, j - CELL - 1, j - CELL + 1, j + CELL - 1, j + CELL + 1];
    for (let s = 0; s < M; s++) if (owner[s] === b.id && !seen.has(s)) { seen.add(s); const g = [s]; for (const j of g) for (const q of ring(j)) if (owner[q] === b.id && !seen.has(q)) { seen.add(q); g.push(q); } sets.push(g); }
    const most = Math.max(0, ...sets.map(g => g.length));
    for (const g of sets) if (g.length < 5 && g.length < most) {
      const n = {}; for (const j of g) for (const q of ring(j)) if (owner[q] && owner[q] !== b.id) n[owner[q]] = (n[owner[q]] || 0) + 1;
      const to = Object.keys(n).sort((p, q) => n[q] - n[p])[0] || (Math.floor(g[0] / CELL) < J.cuello[1] + 4 ? 'cabeza' : 'tronco'); for (const j of g) owner[j] = to;
    }
  }
  const order = Object.fromEntries(list.map((b, i) => [b.id, i])), tone = z => ink[{ 1: 'shirt', 2: 'shorts', 3: 'socks', 4: 'trim', 5: 'skin', 6: 'boot' }[z]];
  const joins = { cadera: ['tronco', 'musloD', 'musloI'], tronco: ['cadera', 'brazoD', 'brazoI'], cabeza: ['tronco'], ...Object.fromEntries(['D', 'I'].flatMap(s => [['brazo' + s, ['tronco', 'ante' + s]], ['ante' + s, ['brazo' + s]], ['muslo' + s, ['cadera', 'pierna' + s]], ['pierna' + s, ['muslo' + s, 'pie' + s]], ['pie' + s, ['pierna' + s]]])) };
  for (const b of list) {
    const px = b.px = new Uint8Array(M), hide = (j, z) => { if (owner[j] && order[owner[j]] > order[b.id] && owner[j] !== 'cabeza') px[j] = tone(z)[z !== 1 && z !== 2 && b.z < mid - 1.5 ? 1 : 0]; };
    // Lo que tapa otra parte de delante se completa con el color que toca.
    if (b.mat) eachNear(J[b.a], J[b.b], 3, (j, d, t) => { const [z, r] = b.mat(t * b.len); if (d <= r) hide(j, z); });
    else if (b.id === 'tronco' || b.id === 'cadera') inTrunk(J, hw, (j, z) => { if ((z === 2) === (b.id === 'cadera')) hide(j, z); });
    for (let j = 0; j < M; j++) {
      if (owner[j] === b.id) { px[j] = f.px[j]; continue; }
      // Alrededor de cada articulación las dos partes comparten píxeles, para que al girar no se abra un corte.
      if (owner[j] && joins[b.id].includes(owner[j]) && b.id !== 'cabeza' && [J[b.a], J[b.b]].some(p => Math.hypot(j % CELL + .5 - p[0], Math.floor(j / CELL) + .5 - p[1]) < 2.1)) px[j] = f.px[j];
    }
  }
  return { base: f, J, list, flat: Math.abs(facing(dir)[0]) < .1 };
}

const turned = (v, d, s = 1) => { const c = Math.cos(d * D2R) * s, n = Math.sin(d * D2R) * s; return [v[0] * c - v[1] * n, v[0] * n + v[1] * c]; };
// Articulaciones después de los giros: turn = { parte: [grados, largo] }
export function jointsAt({ J }, turn) {
  const N = { cadera: J.cadera, ingleD: J.ingleD, ingleI: J.ingleI }, from = (a, b, k) => { const [d, s] = turn[k] || [0, 1], v = turned([J[b][0] - J[a][0], J[b][1] - J[a][1]], d, s); N[b] = [N[a][0] + v[0], N[a][1] + v[1], J[b][2]]; };
  for (const b of ['cuello', 'hombroD', 'hombroI']) from('cadera', b, 'tronco');
  for (const b of BONES.filter(b => b.k === 'brazo' || b.k === 'muslo')) from(b.a, b.b, b.id);
  for (const b of BONES.filter(b => b.k === 'ante' || b.k === 'pierna')) from(b.a, b.b, b.id);
  for (const b of BONES.filter(b => b.k === 'pie')) from(b.a, b.b, b.id);
  const up = turned([J.cuello[0] - J.cadera[0], J.cuello[1] - J.cadera[1]], 0), q = Math.hypot(...up) || 1, h = turned([up[0] / q * 13, up[1] / q * 13], (turn.cabeza || [0])[0]); N.cabeza = [N.cuello[0] + h[0], N.cuello[1] + h[1], 0];
  return N;
}
const HANDLE = { cabeza: 'cabeza', cuello: 'tronco', codo: 'brazo', mano: 'ante', rodilla: 'muslo', tobillo: 'pierna', punta: 'pie' };
export const PART_HANDLES = ['cabeza', 'cuello', ...['D', 'I'].flatMap(s => ['codo', 'mano', 'rodilla', 'tobillo', 'punta'].map(k => k + s))];
// Arrastrar un punto hasta (x, y): gira su hueso. De frente y de espaldas también lo acorta, como si viniera hacia la cámara.
export function movePart(cut, turn, joint, x, y) {
  const s = /[DI]$/.test(joint) ? joint.slice(-1) : '', id = HANDLE[s ? joint.slice(0, -1) : joint] + s, N = jointsAt(cut, turn), R = jointsAt(cut, {}), b = BONES.find(b => b.id === id), a = b ? b.a : id === 'cabeza' ? 'cuello' : 'cadera';
  const v = [x - N[a][0], y - N[a][1]], r = [R[joint][0] - R[a][0], R[joint][1] - R[a][1]], len = Math.hypot(...r); if (Math.hypot(...v) < 1 || len < .5) return turn;
  let d = (Math.atan2(v[1], v[0]) - Math.atan2(r[1], r[0])) / D2R; d = ((d + 540) % 360) - 180;
  const lim = id === 'cabeza' ? 45 : id === 'tronco' ? 60 : 180, k = cut.flat && b && b.k !== 'pie' ? Math.max(.4, Math.min(1, Math.hypot(...v) / len)) : 1;
  return { ...turn, [id]: [Math.round(Math.max(-lim, Math.min(lim, d))), Math.round(k * 20) / 20] };
}
export function posed(cut, turn) {
  const { base, J, list } = cut, N = jointsAt(cut, turn), px = new Uint8Array(CELL * CELL), luz = base.luz ? new Int8Array(CELL * CELL) : null;
  for (const b of list) {
    const [d, s] = turn[b.id] || [0, 1], A = J[b.a], B = N[b.a], v = [J[b.b][0] - A[0], J[b.b][1] - A[1]], q = Math.hypot(...v) || 1, ux = v[0] / q, uy = v[1] / q;
    const still = !d && s === 1, dx = Math.round(B[0] - A[0]), dy = Math.round(B[1] - A[1]);
    if (still) { for (let j = 0; j < px.length; j++) if (b.px[j]) { const x = j % CELL + dx, y = Math.floor(j / CELL) + dy; if (x < 0 || y < 0 || x >= CELL || y >= CELL) continue; px[y * CELL + x] = b.px[j]; if (luz) luz[y * CELL + x] = base.luz[j]; } continue; }
    const e = b.box ||= bounds(b.px); if (!e) continue;
    const w = e.w + 2, h = e.h + 2, x0 = e.x - 1, y0 = e.y - 1;
    if (!b.big) { const m = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = b.px[(y + y0) * CELL + x + x0] || 0; b.big = scale2x(scale2x(scale2x(m, w), w * 2), w * 4); }
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      let [p, r] = turned([x + .5 - B[0], y + .5 - B[1]], -d); if (s !== 1) { const t = p * ux + r * uy, k = t / s - t; p += k * ux; r += k * uy; }
      const sx = p + A[0] - x0, sy = r + A[1] - y0; if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const i = b.big[Math.floor(sy * 8) * w * 8 + Math.floor(sx * 8)]; if (!i) continue;
      px[y * CELL + x] = i; if (luz) luz[y * CELL + x] = base.luz[(Math.floor(sy) + y0) * CELL + Math.floor(sx) + x0] || 0;
    }
  }
  let num = base.num; if (num && turn.tronco?.[0]) { const c = [num[0] + num[2] / 2 - J.cadera[0], num[1] + num[3] / 2 - J.cadera[1]], m = turned(c, turn.tronco[0]); num = [num[0] + Math.round(m[0] - c[0]), num[1] + Math.round(m[1] - c[1]), num[2], num[3]]; }
  return { ...base, px, num, ...(luz && { luz }) };
}
