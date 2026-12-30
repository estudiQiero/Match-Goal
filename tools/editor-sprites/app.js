// Interfaz del editor de sprites. El formato, los colores y el muñeco están en core.js.
import * as C from './core.js';
const $ = id => document.getElementById(id), N = C.CELL, Z = 10;
const USED = ['quieto', 'andar', 'correr', 'caida'];           // las que hoy dibuja www/js/render.js
const DRAFT = 'matchgoal-editor-sprites-v1';
const TOOLS = [['lapiz', 'Lápiz', 'b'], ['goma', 'Goma', 'e'], ['gotas', 'Cuentagotas', 'i'], ['relleno', 'Rellenar', 'g'], ['linea', 'Línea', 'l'], ['mover', 'Seleccionar', 'm'], ['dorsal', 'Dorsal', 'd']];
// Pinceles de luz: retocan cómo influye el sol, no los colores del dibujo. El número es lo que suma cada pasada (0 = quitar).
const LIGHT = [['luz', 'Más luz', 'u', 1], ['sombra', 'Más sombra', 's', -1], ['sinluz', 'Quitar retoque', 'q', 0]], isLight = () => LIGHT.some(t => t[0] === S.tool);

let doc, original = '', baseHash = '', local = false, downloads = null;
let S = { anim: 'quieto', dir: 'E', i: 0, mode: 'draw', tool: 'lapiz', size: 1, col: 1, onion: true, grid: true, playing: true, allCols: false, marks: true };
let rig = { poses: [structuredClone(C.REST)], i: 0, entre: 1, bucle: false, fps: 10 };
let undo = [], redo = [], sel = null, clip = null, repFrom = 0, stroke = null, heads = {}, dirty = true, edited = false;

const hash = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return h + ':' + t.length; };
let msgT; const say = (t, ms = 5000) => { $('msg').textContent = t; clearTimeout(msgT); msgT = setTimeout(() => $('msg').textContent = '', ms); };
// Diálogo propio: el del navegador no funciona dentro de Claude. Con texto inicial pide un nombre.
const ask = (t, val) => new Promise(ok => {
  const d = $('ask'); $('askT').textContent = t; $('askI').hidden = val === undefined; $('askI').value = val || ''; d.returnValue = '';
  d.onclose = () => ok(d.returnValue === 'ok' ? (val === undefined ? true : $('askI').value) : null); d.showModal();
});

// ---------- Estado ----------
const ROSE = ['NO', 'N', 'NE', 'O', '', 'E', 'SO', 'S', 'SE'];   // orden de brújula: nortes arriba, sures abajo
const MAC = window.webkit?.messageHandlers?.editor;   // solo existe dentro del programa de Mac
if (MAC) document.documentElement.classList.add('mac');
const list = () => doc.anims[S.anim]?.frames[S.dir];
const frame = () => list()?.[S.i];
const kit = () => { const shirt = $('k_shirt').value, shorts = $('k_shorts').value, light = C.hex2(shirt).reduce((a, b) => a + b) / 3 > 200;
  return { shirt, shorts, socks: $('k_socks').value, trim: light ? shorts : '#ffffff', badge: light ? shorts : '#f2c230', number: light ? '#22262e' : '#ffffff' }; };

const state = () => ({ doc: C.cloneDoc(doc), rig: structuredClone(rig), at: [S.anim, S.dir, S.i] });
function mark() { undo.push(state()); if (undo.length > 80) undo.shift(); redo = []; }
function restore(s) { doc = s.doc; rig = s.rig; [S.anim, S.dir, S.i] = s.at; sel = null; heads = {}; changed(); }
function changed() { dirty = edited = true; keep(); ui(); }
let keepT; function keep() {
  clearTimeout(keepT);
  keepT = setTimeout(() => { try { localStorage.setItem(DRAFT, JSON.stringify({ base: baseHash, text: C.saveDoc(doc), rig })); } catch { /* sin almacenamiento: no hay borrador */ } }, 600);
}
const blank = () => ({ px: new Uint8Array(N * N), num: null, extra: {} });
const setFrame = f => { list()[S.i] = f; dirty = true; };
const setPx = px => setFrame({ ...frame(), px });
function go(o) { drop(); Object.assign(S, o); const l = list(); S.i = Math.max(0, Math.min(S.i, (l?.length || 1) - 1)); ui(); }

// ---------- Pintado ----------
// Dorsal de muestra: el 10, con las cifras del juego.
const TEN = ['.#..##.', '##.#..#', '.#.#..#', '.#.#..#', '.#.#..#', '.#.#..#', '.#.#..#', '.#..##.'];
// Al correr, el juego tuerce y apaga el dorsal (paintRunNumber en www/js/sprites.js). Aquí, igual: number = { lean } en vez de true.
const numAt = dir => S.mode !== 'rig' && S.anim === 'correr' ? { lean: { NE: 1, NO: -1 }[dir] || 0 } : true;
function runNumber(f, k, cols, lean, put) {
  const [x, y, w, h] = f.num, gh = h >= 7 ? h : 8, ox = Math.round(x + w / 2 - 3.5), ink = C.hex2(k.number);
  for (let b = 0; b < gh; b++) for (let a = 0; a < 7; a++) {
    const j = (y + b) * N + ox + a + (lean && (b < gh / 2) === (lean > 0) ? 1 : 0), p = doc.palette[f.px[j]];
    if (TEN[Math.min(7, Math.floor(b * 8 / gh))][a] === '#' && p?.zone === 'shirt') put(j, cols[f.px[j]].map((v, i) => Math.round(v * .25 + ink[i] * Math.min(1, p.k + .08) * .75)));
  }
}
function paint(ctx, f, k, alpha = 255, number = false, tint = null) {
  const img = ctx.createImageData(N, N), cols = k === C.PNG_KIT ? C.pngColours(doc.palette) : C.colours(doc.palette, k);
  const put = (j, c) => { if (tint) c = tint(c, j); img.data.set([c[0], c[1], c[2], alpha], j * 4); };
  f.px.forEach((v, j) => { if (cols[v]) put(j, cols[v]); });
  if (number && f.num && number !== true) runNumber(f, k, cols, number.lean, put);
  else if (number && f.num) {
    const [x, y, w, h] = f.num, ow = Math.max(1, Math.round(7 * Math.min(1, Math.max(3, w) / 4))), ox = Math.round(x + w / 2 - ow / 2), gh = h >= 7 ? h : 8;
    for (let b = 0; b < gh; b++) for (let a = 0; a < ow; a++) {
      const j = (y + b) * N + ox + a;
      if (TEN[Math.min(7, Math.floor(b * 8 / gh))][Math.min(6, Math.floor((a + .5) * 7 / ow))] === '#' && doc.palette[f.px[j]]?.zone === 'shirt') put(j, C.hex2(k.number));
    }
  }
  const t = document.createElement('canvas'); t.width = t.height = N; t.getContext('2d').putImageData(img, 0, 0);
  return t;
}
const head = dir => heads[dir] ||= C.headOf(doc, dir);
const poseFrame = (p, dir = S.dir) => C.drawPose(p, dir, C.inks(doc.palette), head(dir));

const cv = $('cv'), g = cv.getContext('2d');
// ---------- Zoom ----------
// El lienzo tiene la resolución real de la pantalla y cada píxel del dibujo ocupa un número ENTERO de
// píxeles de pantalla (cell): así los cuadros salen todos iguales y las líneas de la rejilla, nítidas.
// V.z = aumento; (V.x, V.y) = píxel del dibujo que queda en la esquina superior izquierda.
const V = { z: 1, x: 0, y: 0, cell: 8, dpr: 1 }, ZMAX = 10;
const base = () => Math.max(1, Math.floor(Math.min(cv.width, cv.height) / N));
const limit = z => Math.max(1, Math.min(ZMAX, z));
function view(z, x, y) {
  V.z = limit(z); V.cell = Math.round(base() * V.z); dirty = true;
  // Si cabe entero, centrado; si no, sin pasarse de los bordes. Y siempre en un píxel de pantalla exacto.
  const fit = (v, size) => { const n = size / V.cell; return Math.round((n >= N ? (N - n) / 2 : Math.max(0, Math.min(N - n, v))) * V.cell) / V.cell; };
  V.x = fit(x, cv.width); V.y = fit(y, cv.height);
  $('zVal').textContent = Math.round(V.cell / base() * 100) + ' %'; $('zOut').disabled = $('zAll').disabled = V.z <= 1; $('zIn').disabled = V.z >= ZMAX;
}
// Aumenta dejando quieto el punto (px, py) del lienzo.
function zoom(z, px = cv.width / 2, py = cv.height / 2) { const x = V.x + px / V.cell, y = V.y + py / V.cell, c = Math.round(base() * limit(z)); view(z, x - px / c, y - py / c); }
function zoomFit() {
  const b = sel || C.bounds((S.mode === 'rig' ? poseFrame(rig.poses[rig.i]) : frame() || { px: [] }).px); if (!b) return;
  const z = limit(Math.min(cv.width / (b.w + 4), cv.height / (b.h + 4)) / base()), c = Math.round(base() * z);
  view(z, b.x + b.w / 2 - cv.width / c / 2, b.y + b.h / 2 - cv.height / c / 2);
}
function resize() {
  const d = window.devicePixelRatio || 1, r = cv.getBoundingClientRect(), w = Math.round(r.width * d), h = Math.round(r.height * d);
  if (!w || !h || w === cv.width && h === cv.height && d === V.dpr) return;
  const x = V.x + cv.width / V.cell / 2, y = V.y + cv.height / V.cell / 2;   // se conserva el centro
  cv.width = w; cv.height = h; V.dpr = d; const c = Math.round(base() * V.z); view(V.z, x - w / c / 2, y - h / c / 2);
}
new ResizeObserver(resize).observe(cv); addEventListener('resize', resize);

// ---------- Reglas y coordenadas ----------
// Columnas y filas de 0 a 79 desde la esquina superior izquierda (en sprite-data.js son 8 menos: OFF).
let hover = null, peek = false;
function setHover(e) {
  let c = null; if (e) { const [x, y] = at(e); c = [Math.floor(x), Math.floor(y)]; if (c[0] < 0 || c[1] < 0 || c[0] >= N || c[1] >= N) c = null; }
  if (String(c) === String(hover)) return; hover = c; peek = true;
  $('coord').textContent = c ? `Columna ${c[0]}, fila ${c[1]}` : 'Columna –, fila –';
}
function rulers() {
  const c = V.cell, d = V.dpr, step = (V.z > 1 ? [1, 2, 4, 8, 16] : [8, 16]).find(n => n * c >= 26 * d) || 16;
  for (const [id, axis] of [['rx', 0], ['ry', 1]]) {
    const el = $(id), box = el.getBoundingClientRect(), w = axis ? Math.round(box.width * d) : cv.width, h = axis ? cv.height : Math.round(box.height * d);
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
    const x = el.getContext('2d'), o = -Math.round((axis ? V.y : V.x) * c), T = axis ? w : h, len = axis ? h : w;
    x.fillStyle = '#0f2d1a'; x.fillRect(0, 0, w, h);
    x.font = `${Math.round(13 * d)}px "Atkinson Hyperlegible",system-ui,sans-serif`; x.textBaseline = 'middle'; x.textAlign = axis ? 'right' : 'center';
    const tick = (i, t) => axis ? x.fillRect(T - t, o + i * c, t, 1) : x.fillRect(o + i * c, T - t, 1, t);
    const text = i => { const m = o + i * c + c / 2; axis ? x.fillText(i, T - 7 * d, m + d) : x.fillText(i, m, T / 2 - d); };
    const cur = hover?.[axis];
    for (let i = 0; i <= N; i++) {
      const p = o + i * c; if (p < -c || p > len) continue;
      x.fillStyle = i % 8 ? '#5d8a63' : '#f1f5e6'; tick(i, Math.round((i % 8 ? 3 : 6) * d));
      // El número del cursor manda: se callan los que quedarían debajo.
      if (i < N && i % step === 0 && !(cur != null && Math.abs(i - cur) * c < (axis ? 16 : 24) * d)) { x.fillStyle = '#d5e4cf'; text(i); }
    }
    if (cur != null) {
      const m = o + cur * c + c / 2, half = Math.max(c / 2, (axis ? 9 : 12) * d);
      x.fillStyle = '#ffd23f'; axis ? x.fillRect(0, Math.round(m - half), w, Math.round(half * 2)) : x.fillRect(Math.round(m - half), 0, Math.round(half * 2), h);
      x.fillStyle = '#221a00'; text(cur);
    }
  }
}

function render() {
  rulers();
  const c = V.cell, ox = -Math.round(V.x * c), oy = -Math.round(V.y * c), u = V.dpr * Z / c;   // u = 1 px CSS
  g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = false; g.clearRect(0, 0, cv.width, cv.height);
  g.setTransform(c / Z, 0, 0, c / Z, ox, oy);
  const put = (f, a, num) => g.drawImage(paint(g, f, kit(), a, num), 0, 0, 800, 800);
  g.fillStyle = '#5b9a49'; g.fillRect(0, C.GROUND * Z, 800, 800);
  g.fillStyle = '#f1f5e6'; g.fillRect(0, C.GROUND * Z, 800, 2 * u); g.fillRect(39.5 * Z, C.GROUND * Z, 10, 10);
  if (S.mode === 'rig') {
    const p = rig.poses[rig.i];
    if (S.onion && rig.poses[rig.i - 1]) put(poseFrame(rig.poses[rig.i - 1]), 60);
    put(poseFrame(p), 255, true);
    for (const [k, [x, y]] of Object.entries(handles())) {
      g.beginPath(); g.arc(x * Z, y * Z, (S.joint === k ? 13 : 10) * u, 0, 7); g.fillStyle = S.joint === k ? '#fff' : '#ffd23f'; g.fill(); g.lineWidth = 3 * u; g.strokeStyle = '#221a00'; g.stroke();
    }
    return;
  }
  const l = list(); if (!l) return;
  if (S.onion && S.i) put(l[S.i - 1], 60);
  if (S.mode === 'parts') partRender(put, u);
  else if (isLight()) {
    g.drawImage(litPic(frame(), sunVol(frame(), S.dir), S.dir), 0, 0, 800, 800);
  } else put(frame(), 255, S.tool === 'dorsal' && numAt(S.dir));
  if (S.grid) {                                                   // líneas de 1 píxel de pantalla justo
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath();
    for (let i = 0; i <= N; i++) { g.rect(ox + i * c, oy, 1, N * c); g.rect(ox, oy + i * c, N * c, 1); }
    g.fillStyle = 'rgba(0,0,0,.3)'; g.fill();                   // un solo trazado: los cruces no se oscurecen
    g.beginPath();                                               // bloques de 8, igual de finos pero más marcados
    for (let i = 0; i <= N; i += 8) { g.rect(ox + i * c, oy, 1, N * c); g.rect(ox, oy + i * c, N * c, 1); }
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fill();
    const w = Math.max(2, Math.round(2 * V.dpr)), a = C.OFF * c, s = (N - 2 * C.OFF) * c;   // borde de la celda del juego (64×64); fuera queda el margen
    g.fillStyle = 'rgba(241,245,230,.75)';
    for (const [x, y, p, q] of [[-w, -w, s + 2 * w, w], [-w, s, s + 2 * w, w], [-w, 0, w, s], [s, 0, w, s]]) g.fillRect(ox + a + x, oy + a + y, p, q);
    g.restore();
  }
  if (isLight() && S.marks && frame().luz) frame().luz.forEach((v, j) => {   // un punto por píxel retocado; más grande si son dos pasos
    if (!v || !frame().px[j]) return; const s = Math.abs(v) > 1 ? 4.4 : 2.6, x = (j % N + .5) * Z - s / 2, y = (Math.floor(j / N) + .5) * Z - s / 2;
    g.fillStyle = '#15171c'; g.fillRect(x - .7, y - .7, s + 1.4, s + 1.4); g.fillStyle = v > 0 ? '#ffd23f' : '#6fa8ff'; g.fillRect(x, y, s, s);
  });
  const box = (b, c) => { g.setLineDash([8 * u, 6 * u]); g.lineWidth = 3 * u; g.strokeStyle = c; g.strokeRect(b.x * Z, b.y * Z, b.w * Z, b.h * Z); g.setLineDash([]); };
  if (sel) box(sel, '#fff');
  if (S.tool === 'dorsal' && frame().num) { const [x, y, w, h] = frame().num; box({ x, y, w, h }, '#ffd23f'); }
}
// ---------- Muñeco sobre el dibujo ----------
// Mueve las partes del dibujo abierto. Siempre se parte del dibujo original (base), así que girar varias veces no lo estropea.
// La ficha { cut, turn } va ligada a los píxeles: al deshacer vuelve también la postura. Si se retoca a lápiz, se busca de nuevo.
const PART_ANIMS = ['andar'], cuts = new WeakMap();
const setPart = (cut, turn) => { const o = Object.values(turn).some(([d, s]) => d || s !== 1) ? C.posed(cut, turn) : cut.base; cuts.set(o.px, { cut, turn, luz: o.luz, num: o.num }); setFrame(o); };
function part() {
  const f = frame(); let p = cuts.get(f.px);
  if (!p || p.luz !== f.luz || p.num !== f.num) { const k = cls(); p = { cut: C.cutParts(f, S.dir, C.fitJoints(f, S.dir, k), k, C.inks(doc.palette)), turn: {}, luz: f.luz, num: f.num }; cuts.set(f.px, p); }
  return p;
}
const partTurned = () => Object.values(part().turn).some(([d, s]) => d || s !== 1);
function partHandles() { const { cut, turn } = part(); if (!S.fix) { const N = C.jointsAt(cut, turn); return Object.fromEntries(C.PART_HANDLES.map(k => [k, N[k]])); } return cut.J; }
function partDrag(k, x, y) {
  const { cut, turn } = stroke.part;
  if (!S.fix) { const t = C.movePart(cut, turn, k, x, y); setPart(cut, t); stroke.part = part(); return; }
  stroke.J = { ...(stroke.J || cut.J), [k]: [x, y, cut.J[k][2]] }; dirty = true;
}
function partDrop() {                                               // al soltar un punto recolocado se vuelve a repartir el dibujo
  if (!stroke.J) return; const { cut, turn } = stroke.part, b = { ...cut.base, px: cut.base.px.slice() }; setPart(C.cutParts(b, S.dir, stroke.J, cls(), C.inks(doc.palette)), turn);
}
function partRender(put, u) {
  const p = part(), J = S.fix ? stroke?.J || p.cut.J : C.jointsAt(p.cut, p.turn); put(S.fix ? p.cut.base : frame(), 255, false);
  g.lineCap = 'round';
  for (const s of ['I', 'D']) for (const c of [['cuello', 'hombro', 'codo', 'mano'], ['cadera', 'ingle', 'rodilla', 'tobillo', 'punta']]) {
    g.beginPath(); c.forEach((k, i) => { const q = J[i ? k + s : k]; g[i ? 'lineTo' : 'moveTo'](q[0] * Z, q[1] * Z); }); g.lineWidth = 2 * u; g.strokeStyle = s === 'D' ? '#ffd23f99' : '#8fd0ff99'; g.stroke();
  }
  g.beginPath(); g.moveTo(J.cadera[0] * Z, J.cadera[1] * Z); g.lineTo(J.cuello[0] * Z, J.cuello[1] * Z); if (!S.fix) g.lineTo(J.cabeza[0] * Z, J.cabeza[1] * Z); g.strokeStyle = '#ffffff99'; g.stroke();
  for (const [k, q] of Object.entries(S.fix ? J : partHandles())) {
    g.beginPath(); g.arc(q[0] * Z, q[1] * Z, (S.joint === k ? 10 : 7) * u, 0, 7); g.fillStyle = S.joint === k ? '#fff' : /D$/.test(k) ? '#ffd23f' : /I$/.test(k) ? '#8fd0ff' : '#f1f5e6'; g.fill(); g.lineWidth = 2.5 * u; g.strokeStyle = '#221a00'; g.stroke();
  }
}
function handles() {
  if (S.mode === 'parts') return partHandles();
  const { pts, up } = C.skeleton(rig.poses[rig.i], S.dir), o = {};
  for (const k of ['codoD', 'manoD', 'codoI', 'manoI', 'rodillaD', 'tobilloD', 'rodillaI', 'tobilloI']) o[k] = pts[k];
  o.pecho = pts.cuello; o.cabeza = [pts.cuello[0] + up[0] * 15, pts.cuello[1] + up[1] * 15];
  return o;
}
// Bucle: vista previa y repintado cuando algo cambia.
const pc = $('prev').getContext('2d'); let clock = 0, last = 0, seqCache = null, shown = 0;
function loop(t) {
  if (S.playing) clock += (t - last) / 1000; last = t;
  if (dirty) { dirty = peek = false; seqCache = null; render(); } else if (peek) { peek = false; rulers(); }
  if (!seqCache) seqCache = (S.mode === 'rig' ? C.expand(rig).map(p => poseFrame(p)) : list() || []).map(f => paint(pc, f, kit(), 255, numAt(S.dir)));
  const n = seqCache.length, fps = S.mode === 'rig' ? rig.fps : doc.anims[S.anim].fps;
  shown = S.playing ? Math.floor(clock * fps) % n : Math.min(S.mode === 'rig' ? rig.i * (rig.entre + 1) : S.i, n - 1);
  pc.clearRect(0, 0, 80, 80); if (n) pc.drawImage(seqCache[shown], 0, 0);
  sunLoop(t);
  requestAnimationFrame(loop);
}

// ---------- Luz (prueba) ----------
// Las 8 vistas del dibujo elegido, aplanadas al vuelo, con un sol fijo. «quieto» usa el volumen a medida; las demás, el que vale para cualquier postura. Los fotogramas no se modifican, así que el volumen se guarda por fotograma.
const sun = { x: .57, y: -.68, tones: 3, view: 'luz', spin: true, k: 0, m: 0, t: 0 }, vols = new WeakMap();
const PART_COL = ['#000000', '#f0c8a0', '#ff7800', '#c81e1e', '#3c78ff', '#1c3aa0', '#ffffff', '#ffd23c', '#8c6e14', '#e63ce6', '#6e1e6e'].map(C.hex2);
let sunOld = true, sunPics = [], sunShade = [], sunW = 0, clsNow = null;
function shadePic(alpha) {
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = N;
  const im = x.createImageData(N, N); alpha.forEach((a, j) => { if (a) im.data.set([10, 30, 20, Math.round(a * 255)], j * 4); }); x.putImageData(im, 0, 0); return c;
}
const cls = () => clsNow ||= C.classes(doc);                        // se rehace al cambiar el dibujo (ui)
// Volumen de un fotograma. Se guarda por sus píxeles: retocar la luz no obliga a recalcularlo.
function sunVol(f, d) { let v = vols.get(f.px); if (!v) vols.set(f.px, v = S.anim === 'quieto' ? C.volume(f, d, cls()) : C.inflate(f, cls())); return v; }
const litPic = (f, v, d) => { const l = C.lightLevels(v, sun, sun.tones, f.luz); return paint(pc, C.flatten(f, cls()), kit(), 255, numAt(d), (c, j) => C.lit(c, l[j], v.z[j])); };
const thumb = (c, p) => { const x = c.getContext('2d'); x.clearRect(0, 0, 52, 68); if (p) x.drawImage(p, -14, -7); };
// El mismo fotograma en otra dirección; si no está dibujada, su espejo.
const sunFrame = d => { const q = doc.anims[S.anim].frames, at = l => l?.length ? l[Math.min(S.i, l.length - 1)] : null, m = at(q[C.MIRROR[d]]); return at(q[d]) || (m && C.mirrorFrame(m)); };
const sunNext = k => { for (let i = 1; i <= 8; i++) if (sunPics[(k + i) % 8]) return (k + i) % 8; return k; };   // salta las vistas sin dibujo
function sunPaint() {
  const k = kit();
  sunShade = []; sunPics = C.DIRS.map((d, i) => {
    const f = sunFrame(d); if (!f) return null;
    const v = sunVol(f, d);
    if (sun.view === 'ori') return paint(pc, f, k, 255, numAt(d));
    if (sun.view === 'vol') return paint(pc, f, k, 255, false, (c, j) => { const s = .45 + .55 * v.nz[j]; return PART_COL[v.part[j]].map(q => q * s); });
    sunShade[i] = shadePic(C.groundShadow(v, sun));
    return litPic(f, v, d);
  });
  if (!sunPics[sun.k]) sun.k = sunNext(sun.k); if (!sunPics[sun.m]) sun.m = sunNext(sun.m);
  $('sunWhat').textContent = S.anim + (list()?.length > 1 ? `, dibujo ${S.i + 1}` : '');
  const T = $('turn');
  if (!T.children.length) ROSE.forEach(d => { if (!d) return T.append(Object.assign(document.createElement('canvas'), { id: 'mini', width: 52, height: 68 })); const i = C.DIRS.indexOf(d), b = btn('', () => { sun.spin = false; sun.k = i; sunUi(); }), c = document.createElement('canvas'); c.width = 52; c.height = 68; b.append(c, d); b.setAttribute('aria-label', 'Vista ' + d); T.append(b); });
  sunPics.forEach((p, i) => { const b = T.children[ROSE.indexOf(C.DIRS[i])]; b.disabled = !p; thumb(b.firstChild, p); }); thumb($('mini'), sunPics[sun.m]);
  sunUi();
}
function sunUi() {
  $('tones').textContent = sun.tones + ' tonos'; $('tones').disabled = sun.view !== 'luz'; $('spin').textContent = sun.spin ? 'Parar el giro' : 'Girar';
  for (const [id, v] of [['vLuz', 'luz'], ['vVol', 'vol'], ['vOri', 'ori']]) $(id).setAttribute('aria-pressed', sun.view === v);
  $('turn').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.textContent === C.DIRS[sun.k])); sunW = 0;                 // obliga a repintar
}
const sunZoom = w => Math.max(1, Math.floor(w * .74 / 57));
function sunLoop(t) {
  if (!$('light').open) return;
  if (sunOld) { sunOld = false; sunPaint(); }
  // El del centro de la brújula gira siempre; el grande lo acompaña si está puesto «Girar».
  if (t - sun.t > 650) { sun.t = t; sun.m = sunNext(sun.m); thumb($('mini'), sunPics[sun.m]); if (sun.spin) { sun.k = sun.m; sunUi(); } }
  const c = $('sun'), w = Math.round(c.clientWidth * (window.devicePixelRatio || 1)); if (!w || w === sunW) return;
  sunW = c.width = c.height = w; const x = c.getContext('2d'), R = w * .42, m = w / 2, z = sunZoom(w);
  x.imageSmoothingEnabled = false; x.strokeStyle = '#f1f5e666'; x.lineWidth = w / 150; x.beginPath(); x.arc(m, m, R, 0, 7); x.stroke();
  for (const p of [sunShade[sun.k], sunPics[sun.k]]) if (p) x.drawImage(p, Math.round(m - 40 * z), Math.round(m - 41 * z), 80 * z, 80 * z);
  if (sun.view !== 'luz') return;
  const a = m + sun.x * R, b = m + sun.y * R, r = w * .042;
  x.strokeStyle = '#221a00'; x.fillStyle = '#ffd23f'; x.lineWidth = w / 120;
  for (const [col, lw] of [['#221a00', w / 50], ['#ffd23f', w / 100]]) { x.strokeStyle = col; x.lineWidth = lw; x.beginPath(); for (let i = 0; i < 8; i++) { const c = Math.cos(i * Math.PI / 4), s = Math.sin(i * Math.PI / 4); x.moveTo(a + c * r * 1.3, b + s * r * 1.3); x.lineTo(a + c * r * 1.75, b + s * r * 1.75); } x.stroke(); }
  x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); x.strokeStyle = '#221a00'; x.lineWidth = w / 150; x.stroke();
}
function sunAt(x, y) { const r = Math.max(1, Math.hypot(x, y)); sun.x = x / r; sun.y = y / r; sun.view = 'luz'; sunOld = true; if (isLight()) dirty = true; }
const sunMove = e => { const r = $('sun').getBoundingClientRect(); sunAt(((e.clientX - r.left) / r.width - .5) / .42, ((e.clientY - r.top) / r.height - .5) / .42); };
$('sun').onpointerdown = e => { if (e.button) return; try { $('sun').setPointerCapture(e.pointerId); } catch { /* puntero ya soltado */ } sun.drag = true; sunMove(e); };
$('sun').onpointermove = e => { if (sun.drag) sunMove(e); };
$('sun').onpointerup = $('sun').onpointercancel = () => { sun.drag = false; };
$('sun').onkeydown = e => { const a = { ArrowLeft: [-.1, 0], ArrowRight: [.1, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key]; if (a) { e.preventDefault(); e.stopPropagation(); sunAt(sun.x + a[0], sun.y + a[1]); } };
$('tones').onclick = () => { sun.tones = 5 - sun.tones; sunOld = dirty = true; };
$('spin').onclick = () => { sun.spin = !sun.spin; sunUi(); };
for (const [id, v] of [['vLuz', 'luz'], ['vVol', 'vol'], ['vOri', 'ori']]) $(id).onclick = () => { sun.view = v; sunOld = true; };

// ---------- Iconos ----------
// Iconos de las herramientas: pixel art de 16×16 con la paleta de www/js/icons.js ('.' = vacío).
const PAL = {
  k: '#15171c', w: '#f4f4ec', g: '#9aa3ad', G: '#5d6670', y: '#ffd23f', Y: '#b8901a',
  r: '#e8432e', R: '#9c2a1d', b: '#3d7bea', B: '#22468c', s: '#f1c9a5',
};
const ICONS = {
  lapiz: [
    '...........kk...', '..........krrk..', '.........krrrrk.', '........kggrrrk.', '.......kyyggrk..', '......kyyyygk...',
    '.....kyyyyYk....', '....kyyyyYk.....', '...kyyyyYk......', '..kwyyyYk.......', '..kwwyYk........', '.kwwwwk.........',
    '.kkwwk..........', '.kkkk...........', '.kk.............', '................'],
  goma: [
    '................', '.........kk.....', '........krrk....', '.......krrrrk...', '......krrrrrrk..', '.....krrrrrrrrk.',
    '....kwrrrrrrrRk.', '...kwwwrrrrrRk..', '..kwwwwwrrrRk...', '.kwwwwwwwrRk....', '.kgwwwwwwgk.....', '..kgwwwwgk......',
    '...kgwwgk.......', '....kkkk........', '.kkkkkkkkkkkkkk.', '................'],
  gotas: [
    '...........kkk..', '..........krrrk.', '.........krrrrrk', '......kk.krrrrrk', '......kkkkrrrrk.', '.......kGkkrrk..',
    '......kwgGkkk...', '.....kwwwgkkk...', '....kwwwgk.kk...', '...kwwwgk.......', '..kbbbbk........', '..kbbbk.........',
    '.kbbbk..........', '.kkkk...........', 'kbk.............', '.k..............'],
  relleno: [
    '.....kk.........', '....k..k........', '....k.kk........', '....kkwgk.......', '....kwwggk......', '...kwkwwggkk....',
    '..kwwkwwwggkk...', '.kbbbbbbbbbbbk..', '.kbbbbbbbbbkbbk.', '..kwwwwwggk.kbk.', '...kwwwggk..kbk.', '....kwggk..kbbbk',
    '.....kgk...kbbbk', '......k....kbbbk', '............kkk.', '................'],
  linea: [
    '................', '...........kkkk.', '...........kyyk.', '...........kyyk.', '..........wkkkk.', '.........ww.....',
    '........ww......', '.......ww.......', '......ww........', '.....ww.........', '.kkkkw..........', '.kyyk...........',
    '.kyyk...........', '.kkkk...........', '................', '................'],
  mover: [
    'ww.www.www.ww...', 'w...........w...', '................', 'w...........w...', 'w...........w...', 'w....kk.....w...',
    '.....kwk........', 'w....kwwk...w...', 'w....kwwwk..w...', 'w....kwwwwk.....', '.....kwwwwwk....', 'w....kwwwwwwk...',
    'ww.wwkwwwkkkk...', '.....kwkwwk.....', '.....kk.kwwk....', '.........kk.....'],
  dorsal: [
    '................', '...kkk....kkk...', '..krrkkkkkkrrk..', '.krrrrwwwwrrrrk.', 'krrrrrrwwrrrrrrk', 'krrrrrrrrrrrrrrk',
    '.krkrrwrwwwrkrk.', '..kkrwwrwrwrkk..', '...krrwrwrwrk...', '...krrwrwrwrk...', '...krrwrwrwrk...', '...krrwrwwwrk...',
    '...krrrrrrrrk...', '...kRRRRRRRRk...', '...kkkkkkkkkk...', '................'],
};
ICONS.luz = [
    '.......kk.......', '.......yy.......', '..k....yy....k..', '...yy......yy...', '...yykkkkkkyy...', '....kyyyyyyk....',
    '....kywwyyyk....', 'kyy.kywyyyyk.yyk', 'kyy.kyyyyyYk.yyk', '....kyyyyyYk....', '....kyyyYYYk....', '...yykkkkkkyy...',
    '...yy......yy...', '..k....yy....k..', '.......yy.......', '.......kk.......'];
ICONS.sombra = [
    '................', '.....kkkk.......', '...kkbbk........', '..kbbbk.........', '..kbbk..........', '.kbbbk..........',
    '.kbbbk..........', '.kbbbbk.........', '.kbbbbbk.....k..', '.kBbbbbbkkkkkbk.', '..kBbbbbbbbbbk..', '..kBBbbbbbbbBk..',
    '...kkBBBBBBkk...', '.....kkkkkk.....', '................', '................'];
ICONS.sinluz = [
    '.......kk.......', '.......yy.....rr', '..k....yy....rrr', '...yy......yrrr.', '...yykkkkkkrrr..', '....kyyyyyrrr...',
    '....kywwyrrr....', 'kyy.kywyrrrk.yyk', 'kyy.kyyrrrYk.yyk', '....kyrrryYk....', '....krrryYYk....', '...yrrrkkkkyy...',
    '...rrr.....yy...', '..rrr..yy....k..', '.rrr...yy.......', '.rr....kk.......'];
ICONS.duplicar = [
    '................', '..kkkkkkkkk.....', '..kgggggggk.....', '..kgggggggk.....', '..kggkkkkkkkkk..', '..kggkwwwwwwwk..',
    '..kggkwwwbwwwk..', '..kggkwwwbwwwk..', '..kggkwbbbbbwk..', '..kkkkwwwbwwwk..', '.....kwwwbwwwk..', '.....kwwwwwwwk..',
    '.....kgggggggk..', '.....kkkkkkkkk..', '................', '................'];
ICONS.borrar = [
    '................', '......kkkk......', '..kkkkrrrrkkkk..', '..krrrrrrrrrrk..', '..kkkkkkkkkkkk..', '...krRrRRrRrk...',
    '...krRrRRrRrk...', '...krRrRRrRrk...', '...krRrRRrRrk...', '...krRrRRrRrk...', '...krRrRRrRrk...', '...krRrRRrRrk...',
    '...krRrRRrRrk...', '...kRRRRRRRRk...', '...kkkkkkkkkk...', '................'];
ICONS.antes = [
    '................', '.......kkkkkkkk.', '.......kwwwwwwk.', '.......kwwwwwwk.', '....k..kwwwwwwk.', '...kk..kwwwwwwk.',
    '..kykkkkkkwwwwk.', '.kyyyyyyykwwwwk.', 'kyyyyyyyykwwwwk.', '.kYYYYYYYkwwwwk.', '..kYkkkkkkwwwwk.', '...kk..kwwwwwwk.',
    '....k..kwwwwwwk.', '.......kggggggk.', '.......kkkkkkkk.', '................'];
ICONS.despues = [
    '................', '.kkkkkkkk.......', '.kwwwwwwk.......', '.kwwwwwwk.......', '.kwwwwwwk..k....', '.kwwwwwwk..kk...',
    '.kwwwwkkkkkkyk..', '.kwwwwkyyyyyyyk.', '.kwwwwkyyyyyyyyk', '.kwwwwkYYYYYYYk.', '.kwwwwkkkkkkYk..', '.kwwwwwwk..kk...',
    '.kwwwwwwk..k....', '.kggggggk.......', '.kkkkkkkk.......', '................'];
ICONS.subir = [
    '................', '.......kk.......', '......kyyk......', '.....kyyyyk.....', '....kyyyyyyk....', '...kyyyyyyyyk...',
    '..kyyyyyyyyyyk..', '..kkkkyyyykkkk..', '.....kyyyyk.....', '.....kyyyyk.....', '.....kyyyyk.....', '.....kyyyyk.....',
    '.....kyyyyk.....', '.....kYYYYk.....', '.....kkkkkk.....', '................'];
ICONS.bajar = [
    '................', '.....kkkkkk.....', '.....kyyyyk.....', '.....kyyyyk.....', '.....kyyyyk.....', '.....kyyyyk.....',
    '.....kyyyyk.....', '.....kyyyyk.....', '..kkkkyyyykkkk..', '..kyyyyyyyyyyk..', '...kyyyyyyyyk...', '....kyyyyyyk....',
    '.....kyyyyk.....', '......kyyk......', '.......kk.......', '................'];
ICONS.nueva = [
    '................', '..kkkkkkkkk.....', '..kwwwwwwwkk....', '..kwwwwwwwkgk...', '..kwwwwwwwkkkk..', '..kwwwwwwwwwwk..',
    '..kwwwwbbwwwwk..', '..kwwwwbbwwwwk..', '..kwwbbbbbbwwk..', '..kwwbbbbbbwwk..', '..kwwwwbbwwwwk..', '..kwwwwbbwwwwk..',
    '..kwwwwwwwwwwk..', '..kggggggggggk..', '..kkkkkkkkkkkk..', '................'];
function icon(name) {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = c.height = 16; c.className = 'ico'; c.setAttribute('aria-hidden', 'true');
  ICONS[name].forEach((row, j) => [...row].forEach((p, i) => { if (PAL[p]) { x.fillStyle = PAL[p]; x.fillRect(i, j, 1, 1); } }));
  return c;
}

for (const [id, k, n] of [['aUp', 'subir', 'Subir la animación elegida'], ['aDown', 'bajar', 'Bajar la animación elegida'], ['aNew', 'nueva', 'Nueva animación'], ['aDel', 'borrar', 'Borrar la animación elegida'], ['cName', 'lapiz', 'Cambiar el nombre del personaje'], ['cDel', 'borrar', 'Borrar el personaje elegido']]) { const b = $(id); b.className = 'tool'; b.dataset.tip = n; b.setAttribute('aria-label', n); b.replaceChildren(icon(k)); }

// ---------- Interfaz ----------
const btn = (txt, fn, on, title) => { const b = document.createElement('button'); b.textContent = txt; if (on !== undefined) b.setAttribute('aria-pressed', !!on); if (title) b.dataset.tip = title; b.onclick = fn; return b; };
function ui() {
  dirty = sunOld = true; clsNow = null;
  if (S.mode === 'parts' && (!PART_ANIMS.includes(S.anim) || !frame()?.px.some(v => v))) S.mode = 'draw';
  const partOn = S.mode === 'parts'; if (!partOn) S.fix = false;
  if (S.mode !== 'draw') { S.tool = 'lapiz'; sel = null; }
  const rigOn = S.mode === 'rig', l = list();
  $('undo').disabled = !undo.length; $('kitBack').disabled = KIT.every(k => $('k_' + k).value === $('k_' + k).defaultValue); $('redo').disabled = !redo.length;
  $('save').textContent = local ? 'Guardar en el juego' : 'Descargar sprite-data.js';
  $('mDraw').setAttribute('aria-pressed', S.mode === 'draw'); $('mPart').setAttribute('aria-pressed', partOn); $('mRig').setAttribute('aria-pressed', rigOn);
  $('panelDraw').hidden = S.mode !== 'draw'; $('panelRig').hidden = !rigOn;
  const cb = (c, i) => { const on = i === doc.char, b = btn(c.name, () => { if (on) { S.fold = !S.fold; ui(); } else goChar(i); }); b.className = 'char'; b.dataset.char = i; b.setAttribute('aria-expanded', on && !S.fold); if (on) b.setAttribute('aria-current', 'true');
    b.append(Object.assign(document.createElement('small'), { textContent: Object.keys(c.anims).length + ' anim.', style: 'color:inherit' })); return b; };
  const cs = doc.chars.map(cb); $('charsA').replaceChildren(...cs.slice(0, doc.char + 1)); $('charsB').replaceChildren(...cs.slice(doc.char + 1));
  $('anims').hidden = $('animBar').hidden = !!S.fold; $('cDel').disabled = !doc.char;
  $('anims').replaceChildren(...Object.keys(doc.anims).map(k => {
    const b = btn(k, () => go({ anim: k, i: 0, mode: S.mode === 'parts' ? 'parts' : 'draw', dir: doc.anims[k].frames[S.dir] ? S.dir : Object.keys(doc.anims[k].frames)[0] || S.dir }), !rigOn && k === S.anim);
    b.append(Object.assign(document.createElement('small'), { textContent: Object.keys(doc.anims[k].frames).length + ' dir.', style: 'color:inherit' }));
    b.draggable = true; b.dataset.anim = k; if (k !== 'quieto') b.dataset.tip = 'Doble clic para cambiar el nombre'; return b; }));
  const ks = Object.keys(doc.anims), at = ks.indexOf(S.anim); $('aUp').disabled = at < 1; $('aDown').disabled = at === ks.length - 1;
  $('aDel').disabled = S.anim === 'quieto';
  $('compass').replaceChildren(...ROSE.map(d => {
    if (!d) return document.createElement('span');
    const b = btn(d, () => go({ dir: d }), d === S.dir); if (!rigOn && !doc.anims[S.anim].frames[d]) b.className = 'none'; return b; }));
  const m = C.MIRROR[S.dir], can = m !== S.dir && doc.anims[S.anim].frames[m];
  $('mirror').hidden = rigOn || !can; $('mirror').textContent = `Copiar ${m} en espejo`;
  $('where').textContent = rigOn ? `Pose ${rig.i + 1} de ${rig.poses.length}, vista ${S.dir}` : `${S.anim}, ${S.dir}` + (l ? `, dibujo ${S.i + 1} de ${l.length}` : '');
  const T = $('tools'); T.replaceChildren();
  if (partOn) {
    const b = btn('Volver a como estaba', () => { mark(); setPart(part().cut, {}); changed(); }); b.disabled = !partTurned();
    T.append(btn('Recolocar puntos', () => { S.fix = !S.fix; S.joint = null; ui(); }, !!S.fix, 'Si un punto no está en su sitio, colócalo sin mover el dibujo'), b); if (!MAC) T.append(btn('Rejilla', () => { S.grid = !S.grid; ui(); }, S.grid));
  }
  if (S.mode === 'draw') {
    [...TOOLS, ...LIGHT].forEach(([k, n, key]) => {
      if (k === 'luz') T.append(Object.assign(document.createElement('span'), { className: 'sep' }));
      const b = btn('', () => { const kb = b.matches(':focus-visible'); drop(); S.tool = k; ui(); if (kb) $('t_' + k).focus(); }, S.tool === k, n);
      b.id = 't_' + k; b.className = 'tool'; b.dataset.key = key.toUpperCase(); b.setAttribute('aria-label', n); b.append(icon(k)); T.append(b);
    });
    if (S.tool === 'lapiz' || S.tool === 'goma' || isLight()) T.append(btn(`Grosor ${S.size}`, () => { S.size = S.size % 4 + 1; ui(); }));
    if (S.tool === 'mover') T.append(btn('Voltear', () => flip(true)), btn('Invertir', () => flip(false)), btn('Seleccionar todo', selectAll), btn('Copiar', copy), btn('Pegar', paste));
    if (S.tool === 'dorsal' && frame()?.num) T.append(btn('Quitar dorsal', () => { mark(); setFrame({ ...frame(), num: null }); changed(); }));
    if (isLight()) {
      T.append(btn('Marcas', () => { S.marks = !S.marks; ui(); }, S.marks, 'Punto amarillo: más luz. Azul: más sombra'));
      const b = btn('Quitar todos', () => { mark(); const { luz, ...f } = frame(); setFrame(f); changed(); }); b.disabled = !frame()?.luz?.some(v => v); T.append(b);
    }
    if (!MAC) T.append(btn('Rejilla', () => { S.grid = !S.grid; ui(); }, S.grid));
  }
  if (!MAC) T.append(btn('Papel cebolla', () => { S.onion = !S.onion; ui(); }, S.onion, 'Ver debajo el dibujo anterior'));
  const items = rigOn ? rig.poses.map(p => poseFrame(p)) : l || [], cur = rigOn ? rig.i : S.i;
  $('strip').replaceChildren(...items.map((f, i) => { const b = btn('', () => { if (rigOn) { rig.i = i; ui(); } else go({ i }); }, i === cur); b.append(paint(g, f, kit(), 255, numAt(S.dir)), Object.assign(document.createElement('b'), { textContent: i + 1 })); b.setAttribute('aria-label', (rigOn ? 'Pose ' : 'Dibujo ') + (i + 1)); return b; }));
  const arr = rigOn ? rig.poses : l, idx = i => { if (rigOn) rig.i = i; else S.i = i; }, dup = x => rigOn ? structuredClone(x) : { ...x };
  const F = $('fr'); F.replaceChildren();
  if (!l && !rigOn) {
    F.append(btn('Empezar en blanco', () => { mark(); doc.anims[S.anim].frames[S.dir] = [blank()]; S.i = 0; changed(); }),
      btn('Partir de «quieto»', () => { mark(); const q = doc.anims.quieto.frames[S.dir]; doc.anims[S.anim].frames[S.dir] = q ? q.map(dup) : [poseFrame(C.REST)]; S.i = 0; changed(); }));
  } else {
    const it = rigOn ? 'esta pose' : 'este dibujo', ib = (k, n, fn) => { const b = btn('', () => { const kb = b.matches(':focus-visible'); fn(); if (kb) $('f_' + k)?.focus(); }, undefined, n); b.id = 'f_' + k; b.className = 'tool'; b.setAttribute('aria-label', n); b.append(icon(k)); return b; };
    F.append(ib('duplicar', `Duplicar ${it}`, () => { mark(); arr.splice(cur + 1, 0, dup(arr[cur])); idx(cur + 1); changed(); }));
    if (!rigOn) F.append(ib('nueva', 'Dibujo vacío', () => { mark(); arr.splice(cur + 1, 0, blank()); idx(cur + 1); S.mode = 'draw'; changed(); say('Dibujo vacío añadido. Mientras siga vacío, el jugador desaparece un instante en la animación.', 6000); }));
    F.append(ib('borrar', `Borrar ${it}`, () => { mark(); arr.splice(cur, 1); if (!arr.length) { if (rigOn) arr.push(structuredClone(C.REST)); else delete doc.anims[S.anim].frames[S.dir]; } idx(Math.max(0, Math.min(cur, arr.length - 1))); changed(); }));
    const mv = d => { mark(); const [x] = arr.splice(cur, 1); arr.splice(cur + d, 0, x); idx(cur + d); changed(); };
    const a = ib('antes', `Mover ${it} un puesto antes`, () => mv(-1)), b = ib('despues', `Mover ${it} un puesto después`, () => mv(1)); a.disabled = !cur; b.disabled = cur === arr.length - 1; F.append(a, b);
    if (rigOn) F.append(btn('Cambiar derecha e izquierda', () => { mark(); rig.poses[rig.i] = C.swapSides(rig.poses[rig.i]); changed(); }));
  }
  $('tip').textContent = rigOn ? 'Los fotogramas se generan aparte: al pulsar «Generar» pasan a ser dibujos normales que puedes retocar con el lápiz.'
    : partOn ? (S.fix ? 'Arrastra cada punto a su sitio en el cuerpo. El dibujo no se mueve: solo le dices dónde está cada articulación.' : 'Arrastra un punto y se mueve esa parte del dibujo. Amarillo: su derecha. Azul: su izquierda.')
    : !l ? 'Esta dirección no tiene dibujos. El juego usa la opuesta en espejo o la primera que encuentre.'
    : isLight() ? 'Pinta sobre el jugador iluminado: cada pasada aclara u oscurece un tono, hasta dos. El retoque se suma a la luz del sol, así que cambia con él. Con dos pasadas queda siempre en luz o siempre en sombra.'
    : S.tool === 'dorsal' ? 'Arrastra un recuadro en la espalda: el juego pinta ahí el número, solo sobre la camiseta.'
    : S.tool === 'mover' ? 'Arrastra para seleccionar; después arrastra dentro para mover. También valen las flechas y Supr.' : '';
  $('play').textContent = S.playing ? 'Pausa' : 'Reproducir';
  if (document.activeElement !== $('fps')) $('fps').value = rigOn ? rig.fps : doc.anims[S.anim].fps;
  if (rigOn) rigUi(); else if (!partOn) palette();
  tell();
}
function palette() {
  const n = C.usage(doc), cols = C.colours(doc.palette, kit()), box = $('pal'); box.replaceChildren();
  const groups = { 'Piel, pelo y botas': [], Camiseta: [], Pantalón: [], Medias: [], Ribetes: [], Escudo: [] }, name = { shirt: 'Camiseta', shorts: 'Pantalón', socks: 'Medias', trim: 'Ribetes', badge: 'Escudo' };
  doc.palette.forEach((p, i) => { if (p && (S.allCols || n[i] > 60 || i === S.col || i >= doc.fresh)) groups[name[p.zone] || 'Piel, pelo y botas'].push(i); });
  for (const [k, l] of Object.entries(groups)) {
    const w = document.createElement('div'); w.className = 'sw';
    l.sort((a, b) => cols[b].reduce((s, v) => s + v) - cols[a].reduce((s, v) => s + v));
    l.forEach(i => { const b = btn('', () => { S.col = i; if (S.tool !== 'relleno' && S.tool !== 'linea') S.tool = 'lapiz'; ui(); }, i === S.col, `${n[i]} píxeles`); b.style.background = `rgb(${cols[i]})`; b.dataset.i = i; b.setAttribute('aria-label', `${k}, color ${i}`); w.append(b); });
    box.append(Object.assign(document.createElement('h3'), { textContent: k }), w);
  }
  $('palAll').textContent = S.allCols ? 'Solo los principales' : `Ver los ${doc.palette.length - 1}`;
  $('repPick').style.borderColor = repFrom ? `rgb(${cols[repFrom]})` : ''; $('repGo').disabled = !repFrom || repFrom === S.col;
}
const SL = [['cuerpo', 'Cuerpo entero', -110, 110], ['lado', 'Caer de lado', -110, 110], ['tronco', 'Tronco', -90, 120], ['cabeza', 'Cabeza', -70, 70], ['alto', 'Altura del salto', 0, 14]];
for (const [k, n] of [['brazo', 'Brazo'], ['ante', 'Antebrazo'], ['muslo', 'Muslo'], ['pierna', 'Pierna'], ['pie', 'Pie']]) for (const s of ['D', 'I']) {
  const side = s === 'D' ? ' dcho.' : ' izdo.';
  SL.push([k + s, n + side, -180, 270]); if (k !== 'pie') SL.push([k + s, n + side + ' afuera', -60, 100, 1]);
}
function rigUi() {
  const p = rig.poses[rig.i];
  if (!$('slides').children.length) SL.forEach(([k, n, lo, hi, ax], j) => {
    const w = document.createElement('label'), r = Object.assign(document.createElement('input'), { type: 'range', min: lo, max: hi, id: 'sl' + j }), o = document.createElement('span');
    let fresh = true; r.onpointerdown = r.onkeydown = () => { fresh = true; };
    r.oninput = () => { if (fresh) { mark(); fresh = false; } const q = rig.poses[rig.i] = structuredClone(rig.poses[rig.i]); if (Array.isArray(q[k])) q[k][ax || 0] = +r.value; else q[k] = +r.value; changed(); };
    w.append(n, r, o); $('slides').append(w);
  });
  SL.forEach(([k, , , , ax], j) => { const v = Math.round(Array.isArray(p[k]) ? p[k][ax || 0] : p[k]), r = $('sl' + j); r.value = v; r.nextSibling.textContent = v + (k === 'alto' ? ' px' : '°'); });
  $('between').value = rig.entre; $('loop').checked = rig.bucle;
  const nm = $('gName').value.trim(), have = doc.anims[nm], n = C.expand(rig).length;
  $('gen').textContent = `Generar ${n} fotograma${n > 1 ? 's' : ''}`;
  $('genNote').textContent = (have ? `«${nm}» ya existe: se sustituyen las direcciones elegidas (se puede deshacer). ` : '') + (USED.includes(nm) ? '' : 'El juego aún no usa una animación con este nombre: habrá que enlazarla en render.js.');
}

// ---------- Bocadillos ----------
// Un solo bocadillo para todo lo que lleve data-tip: con el ratón, con el teclado y, al tocar, un momento.
const bub = $('bubble'); let bubT;
function bubble(el) {
  clearTimeout(bubT); if (!el) { bub.hidden = true; return; }
  bub.replaceChildren(el.dataset.tip); if (el.dataset.key) bub.append(Object.assign(document.createElement('kbd'), { textContent: el.dataset.key }));
  bub.hidden = false;
  const r = el.getBoundingClientRect(), w = bub.offsetWidth, h = bub.offsetHeight, mid = r.left + r.width / 2, up = r.top > h + 14;
  const x = Math.round(Math.max(8, Math.min(document.documentElement.clientWidth - w - 8, mid - w / 2)));
  bub.style.left = x + 'px'; bub.style.top = Math.round(up ? r.top - h - 12 : r.bottom + 12) + 'px';
  bub.className = up ? '' : 'below'; bub.style.setProperty('--x', Math.round(mid - x) + 'px');
}
const tipOf = e => e.target.closest?.('[data-tip]');
document.addEventListener('pointerover', e => { if (e.pointerType !== 'touch') bubble(tipOf(e)); });
document.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return bubble(null); const t = tipOf(e); bubble(t); if (t) bubT = setTimeout(() => bubble(null), 1200); });
document.addEventListener('focusin', e => { const t = tipOf(e); if (t?.matches(':focus-visible')) bubble(t); });
document.addEventListener('focusout', () => bubble(null));
document.addEventListener('pointerleave', () => bubble(null)); addEventListener('scroll', () => bubble(null), true);

// ---------- Dibujar ----------
// Posición en píxeles del lienzo, y en píxeles del dibujo.
const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; };
const at = e => { const [a, b] = pos(e); return [V.x + a / V.cell, V.y + b / V.cell]; };
function lineOn(px, x0, y0, x1, y1, col, size) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1), o = Math.floor((size - 1) / 2);
  for (let i = 0; i <= n; i++) { const x = Math.round(x0 + (x1 - x0) * i / n) - o, y = Math.round(y0 + (y1 - y0) * i / n) - o;
    for (let b = 0; b < size; b++) for (let a = 0; a < size; a++) if (x + a >= 0 && x + a < N && y + b >= 0 && y + b < N) px[(y + b) * N + x + a] = col; }
}
function fill(px, x, y, col) {
  const from = px[y * N + x]; if (from === col) return; const st = [[x, y]];
  while (st.length) { const [a, b] = st.pop(); if (a < 0 || b < 0 || a >= N || b >= N || px[b * N + a] !== from) continue; px[b * N + a] = col; st.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]); }
}
const rect = (a, b) => { const c = v => Math.max(0, Math.min(N - 1, v)), x = c(Math.min(a[0], b[0])), y = c(Math.min(a[1], b[1])); return { x, y, w: c(Math.max(a[0], b[0])) - x + 1, h: c(Math.max(a[1], b[1])) - y + 1 }; };
// Selección: al moverla se levanta del dibujo (base = lo que queda debajo).
function lift() {
  if (!sel || sel.px) return; const f = frame(); sel.base = f.px.slice(); sel.px = new Uint8Array(sel.w * sel.h);
  for (let y = 0; y < sel.h; y++) for (let x = 0; x < sel.w; x++) { const j = (sel.y + y) * N + sel.x + x; sel.px[y * sel.w + x] = f.px[j]; sel.base[j] = 0; }
  if (f.luz) { sel.lbase = f.luz.slice(); sel.luz = new Int8Array(sel.w * sel.h); for (let i = 0; i < sel.luz.length; i++) { const j = (sel.y + Math.floor(i / sel.w)) * N + sel.x + i % sel.w; sel.luz[i] = f.luz[j]; sel.lbase[j] = 0; } }
}
function settle() { const px = sel.base.slice(), lz = sel.lbase?.slice(); for (let y = 0; y < sel.h; y++) for (let x = 0; x < sel.w; x++) { const v = sel.px[y * sel.w + x], a = sel.x + x, b = sel.y + y; if (v && a >= 0 && b >= 0 && a < N && b < N) { px[b * N + a] = v; if (lz) lz[b * N + a] = sel.luz[y * sel.w + x]; } } setFrame({ ...frame(), px, ...(lz && { luz: lz }) }); }
function drop() { sel = null; dirty = true; }
function whole() { if (!sel) { const b = frame() && C.bounds(frame().px); if (b) sel = b; } return !!sel; }
function selectAll() {
  if (S.mode === 'rig') return; if (!frame()) return say('Aquí no hay ningún dibujo.');
  if (S.mode !== 'draw') go({ mode: 'draw' }); drop(); if (!whole()) return say('Este dibujo está vacío.'); S.tool = 'mover'; ui();
}
function flip(h) { if (!frame() || !whole()) return; mark(); lift(); const w = sel.w, turn = p => p?.map((_, i) => h ? p[i + w - 1 - 2 * (i % w)] : p[(sel.h - 1 - Math.floor(i / w)) * w + i % w]); sel.px = turn(sel.px); sel.luz = turn(sel.luz); settle(); changed(); }
function copy() { if (!frame() || !whole()) return; const f = frame().px, px = new Uint8Array(sel.w * sel.h); for (let y = 0; y < sel.h; y++) for (let x = 0; x < sel.w; x++) px[y * sel.w + x] = f[(sel.y + y) * N + sel.x + x] ?? 0; const { luz, num } = frame(), inside = num && num[0] >= sel.x && num[1] >= sel.y && num[0] + num[2] <= sel.x + sel.w && num[1] + num[3] <= sel.y + sel.h;
  clip = { x: sel.x, y: sel.y, w: sel.w, h: sel.h, px, luz: luz && Int8Array.from(px, (_, i) => luz[(sel.y + Math.floor(i / sel.w)) * N + sel.x + i % sel.w] || 0), num: inside ? num : null }; dirty = true; say('Copiado. Puedes pegarlo en cualquier otro dibujo.'); }
function paste() { if (!clip) return say('Primero selecciona y copia algo.'); if (!frame()) return; mark(); S.tool = 'mover'; const { num, ...c } = clip, lz = frame().luz;
  sel = { ...c, base: frame().px, ...((c.luz || lz) && { luz: c.luz || new Int8Array(c.px.length), lbase: lz || new Int8Array(N * N) }) }; settle(); if (num && !frame().num) setFrame({ ...frame(), num }); changed(); }
function nudge(dx, dy) { if (!frame() || !whole()) return; mark(); lift(); sel.x += dx; sel.y += dy; settle(); changed(); }

// Dos dedos: zoom y desplazamiento. Lo que hubiera empezado a hacer el primero se anula.
const fingers = new Map(); let pinch = null, pan = null, space = false;
const pair = () => { const [a, b] = [...fingers.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) }; };
function cancelStroke() { if (stroke && undo.length > stroke.undo) restore(undo.pop()); stroke = null; }

cv.onpointerdown = e => {
  document.activeElement?.blur?.();                                // para que la barra espaciadora no pulse el último botón
  setHover(e);
  if (e.pointerType === 'touch') {
    fingers.set(e.pointerId, pos(e));
    if (fingers.size === 2) { cancelStroke(); const p = pair(); pinch = { d: p.d, z: V.z, x: V.x + p.x / V.cell, y: V.y + p.y / V.cell }; }
    if (fingers.size > 1) return;
  }
  if (stroke || pinch) return;
  if (space || e.button === 1) { e.preventDefault(); cv.setPointerCapture(e.pointerId); pan = { f: pos(e), x: V.x, y: V.y }; cv.style.cursor = 'grabbing'; return; }
  if (e.button) return;
  const undoAt = undo.length; press(e); if (stroke) stroke.undo = Math.min(undoAt, 79);
};
function press(e) {
  e.preventDefault(); const [x, y] = at(e), c = [Math.floor(x), Math.floor(y)];
  try { cv.setPointerCapture(e.pointerId); } catch { /* puntero ya soltado */ }
  if (S.mode === 'rig' || S.mode === 'parts' && frame()) {
    let best = null, bd = Math.max(1.5, 4.5 / V.z); for (const [k, p] of Object.entries(handles())) { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = k; } }
    S.joint = best; dirty = true; if (best) { mark(); stroke = { joint: best, ...(S.mode === 'parts' && { part: part() }) }; } return;
  }
  if (!frame() || c[0] < 0 || c[1] < 0 || c[0] >= N || c[1] >= N) return;
  const v = frame().px[c[1] * N + c[0]];
  if (S.tool === 'gotas' || e.altKey) { if (v) { S.col = v; S.tool = 'lapiz'; ui(); } return; }
  if (S.tool === 'relleno') { mark(); const px = frame().px.slice(); fill(px, ...c, S.col); setPx(px); stroke = { done: true }; return; }
  stroke = { from: c, last: c, base: frame().px };
  if (S.tool === 'mover') { stroke.move = sel && c[0] >= sel.x && c[1] >= sel.y && c[0] < sel.x + sel.w && c[1] < sel.y + sel.h && { x: sel.x, y: sel.y }; if (!stroke.move) sel = null; else { mark(); lift(); } dirty = true; return; }
  if (isLight()) stroke.touch = new Uint8Array(N * N);
  mark(); if (S.tool !== 'dorsal') drag(c);
}
function drag(c) {
  if (stroke.touch) {                                              // un trazo cuenta una sola vez por píxel
    const by = LIGHT.find(t => t[0] === S.tool)[3], old = stroke.luz ||= frame().luz || new Int8Array(N * N);
    lineOn(stroke.touch, ...stroke.last, ...c, 1, S.size); stroke.last = c;
    setFrame({ ...frame(), luz: old.map((v, j) => !stroke.touch[j] || !frame().px[j] ? v : by ? Math.max(-2, Math.min(2, v + by)) : 0) }); sunOld = true; return;
  }
  if (S.tool === 'dorsal') { const r = rect(stroke.from, c); if (r.w > 1 && r.h > 1) setFrame({ ...frame(), num: [r.x, r.y, r.w, r.h] }); return; }
  if (S.tool === 'mover') { if (stroke.move) { sel.x = stroke.move.x + c[0] - stroke.from[0]; sel.y = stroke.move.y + c[1] - stroke.from[1]; settle(); } else sel = rect(stroke.from, c); dirty = true; return; }
  const px = (S.tool === 'linea' ? stroke.base : frame().px).slice(), a = S.tool === 'linea' ? stroke.from : stroke.last;
  lineOn(px, ...a, ...c, S.tool === 'goma' ? 0 : S.col, S.tool === 'linea' ? 1 : S.size); stroke.last = c; setPx(px);
}
cv.onpointermove = e => {
  setHover(e);
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, pos(e));
  if (pinch) { if (fingers.size === 2) { const p = pair(), z = limit(pinch.z * p.d / pinch.d), c = Math.round(base() * z); view(z, pinch.x - p.x / c, pinch.y - p.y / c); } return; }
  if (pan) { const f = pos(e); return view(V.z, pan.x - (f[0] - pan.f[0]) / V.cell, pan.y - (f[1] - pan.f[1]) / V.cell); }
  if (!stroke || stroke.done) return; const [x, y] = at(e);
  if (stroke.part) return partDrag(stroke.joint, x, y);
  if (stroke.joint) { rig.poses[rig.i] = C.dragJoint(rig.poses[rig.i], S.dir, stroke.joint, x, y); dirty = true; return; }
  drag([Math.floor(x), Math.floor(y)]);
};
cv.onpointerup = cv.onpointercancel = e => {
  fingers.delete(e.pointerId); if (pinch) { if (!fingers.size) pinch = null; return; }
  if (pan) { pan = null; cv.style.cursor = space ? 'grab' : ''; return; }
  if (!stroke) return; if (stroke.part) partDrop(); stroke = null; changed();
};
cv.onpointerleave = () => setHover(null);
// Rueda: con Cmd o Ctrl (o pellizcando en el trackpad) aumenta; sin tecla, desplaza si hay zoom.
cv.addEventListener('wheel', e => {
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); const d = Math.max(-40, Math.min(40, e.deltaY * (e.deltaMode ? 16 : 1))); zoom(V.z * Math.exp(-d * .01), ...pos(e)); }
  else if (V.z > 1) { e.preventDefault(); const k = V.dpr / V.cell * (e.deltaMode ? 16 : 1); view(V.z, V.x + e.deltaX * k, V.y + e.deltaY * k); }
  setHover(e);
}, { passive: false });
// Safari avisa del pellizco del trackpad con sus propios eventos.
let gz = 1; cv.addEventListener('gesturestart', e => { e.preventDefault(); gz = V.z; });
cv.addEventListener('gesturechange', e => { e.preventDefault(); if (!fingers.size) zoom(gz * e.scale, ...pos(e)); });
$('zIn').onclick = () => zoom(V.z * 1.5); $('zOut').onclick = () => zoom(V.z / 1.5); $('zAll').onclick = () => view(1, 0, 0); $('zFit').onclick = zoomFit;

// ---------- Botones ----------
const back = () => { if (undo.length && !stroke) { redo.push(state()); restore(undo.pop()); } }, fwd = () => { if (redo.length && !stroke) { undo.push(state()); restore(redo.pop()); } };
$('undo').onclick = back; $('redo').onclick = fwd;
$('mDraw').onclick = () => go({ mode: 'draw' }); $('mRig').onclick = () => go({ mode: 'rig' });
$('mPart').onclick = () => { if (!PART_ANIMS.includes(S.anim)) return say('De momento, «Muñeco» funciona solo en «andar».'); if (!list()) return say('Esta dirección no tiene dibujos.'); if (!frame().px.some(v => v)) return say('Este dibujo está vacío: no hay partes que mover.'); go({ mode: 'parts', joint: null }); };

$('play').onclick = () => { S.playing = !S.playing; ui(); };
$('fps').onchange = () => { const v = Math.max(1, Math.min(30, +$('fps').value || 10)); mark(); if (S.mode === 'rig') rig.fps = v; else doc.anims[S.anim].fps = v; $('fps').blur(); changed(); };
const KIT = ['shirt', 'shorts', 'socks'];
for (const k of KIT) $('k_' + k).oninput = ui;
// Cuentagotas de la equipación: se pulsa el de la prenda y luego cualquier color de la página.
// Sobre el jugador se copia el color de la prenda, no el tono de sombra que tenga ese píxel.
let picking = null;
function pickFor(k) {
  picking = k; document.body.classList.toggle('picking', !!k); KIT.forEach(q => $('p_' + q).setAttribute('aria-pressed', q === k));
  if (k) say('Toca el color que quieres copiar: otra prenda, el jugador o la paleta. Esc para cancelar.', 1e7); else say('', 0);
}
function colourAt(e) {
  const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''), ofIndex = i => { const p = i && doc.palette[i]; return p ? (p.zone ? kit()[p.zone] : p.rgb) : null; };
  const el = e.target, r = el.getBoundingClientRect(), inp = el.type === 'color' ? el : el.closest('label')?.querySelector('input[type=color]');
  if (inp) return inp.value;
  const sw = el.closest('#pal .sw button'); if (sw) return ofIndex(+sw.dataset.i);
  const from = (f, x, y) => { x = Math.floor(x); y = Math.floor(y); return f && x >= 0 && y >= 0 && x < N && y < N ? ofIndex(f.px[y * N + x]) : null; };
  const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
  if (el === cv) return from(S.mode === 'rig' ? poseFrame(rig.poses[rig.i]) : frame(), ...at(e));
  if (el.id === 'prev') return from(S.mode === 'rig' ? poseFrame(C.expand(rig)[shown]) : list()?.[shown], u * N, v * N);
  if (el.id === 'sun') { const w = el.width, z = sunZoom(w), d = C.DIRS[sun.k], f = sunFrame(d); return f && from(f, (u * w - Math.round(w / 2 - 40 * z)) / z, (v * w - Math.round(w / 2 - 41 * z)) / z); }
  return undefined;                                                 // no es un sitio del que copiar
}
KIT.forEach(k => { $('p_' + k).append(icon('gotas')); $('p_' + k).setAttribute('aria-pressed', false); $('p_' + k).onclick = () => pickFor(picking === k ? null : k); });
// Se atrapa antes que nadie: ni se dibuja en el lienzo, ni se mueve el sol, ni se abre el selector de color.
for (const type of ['pointerdown', 'click']) document.addEventListener(type, e => {
  if (!picking || e.target.closest?.('.drop')) return;
  const c = colourAt(e); if (c === undefined) { if (type === 'click') pickFor(null); return; }
  e.preventDefault(); e.stopPropagation(); if (type !== 'click') return;
  if (!c) return say('Ahí no hay color. Toca una prenda, el jugador o la paleta.', 1e7);
  const k = picking; $('k_' + k).value = c; pickFor(null); ui(); say(`Copiado ${c}.`);
}, true);
document.addEventListener('keydown', e => { if (picking && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pickFor(null); } }, true);
$('kitBack').onclick = () => { for (const k of KIT) $('k_' + k).value = $('k_' + k).defaultValue; ui(); };
$('mirror').onclick = async () => { if (list() && !await ask(`Se sustituyen los dibujos de ${S.dir} por los de ${C.MIRROR[S.dir]} en espejo. Se puede deshacer.`)) return; mark(); doc.anims[S.anim].frames[S.dir] = doc.anims[S.anim].frames[C.MIRROR[S.dir]].map(C.mirrorFrame); S.i = 0; changed(); };
const clean = t => t.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
$('aNew').onclick = async () => { const k = clean(await ask('Nombre de la animación nueva (una palabra, sin acentos)', 'chut') || ''); if (!k) return; if (Object.hasOwn(doc.anims, k)) return say(`«${k}» ya existe.`); mark(); doc.anims[k] = { fps: 10, frames: { [S.dir]: [{ ...(doc.anims.quieto.frames[S.dir]?.[0] || poseFrame(C.REST)) }] } }; go({ anim: k, i: 0, mode: 'draw' }); changed(); };
// Orden de la lista: con los botones o arrastrando. Va en el archivo; al juego le da igual, busca cada animación por su nombre.
function moveAnim(k, to) {
  const ks = Object.keys(doc.anims), i = ks.indexOf(k); to = Math.max(0, Math.min(ks.length - 1, to)); if (i < 0 || i === to) return;
  mark(); ks.splice(i, 1); ks.splice(to, 0, k); doc.anims = Object.fromEntries(ks.map(n => [n, doc.anims[n]])); changed();
}
const stepAnim = n => { drop(); moveAnim(S.anim, Object.keys(doc.anims).indexOf(S.anim) + n); };
$('aUp').onclick = () => stepAnim(-1); $('aDown').onclick = () => stepAnim(1);
let dragAnim = null, dropTo = -1;
const dropAt = e => { const l = [...$('anims').children], b = e.target.closest?.('[data-anim]'); if (!b) return -1; const r = b.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2, i = l.indexOf(b), from = l.findIndex(x => x.dataset.anim === dragAnim); return i + after - (from < i + after ? 1 : 0); };
const dropLine = e => $('anims').querySelectorAll('button').forEach(b => { const r = b.getBoundingClientRect(), on = e && b.contains(e.target); b.classList.toggle('over', !!on && e.clientY <= r.top + r.height / 2); b.classList.toggle('under', !!on && e.clientY > r.top + r.height / 2); });
$('anims').ondragstart = e => { const b = e.target.closest('[data-anim]'); if (!b) return; drop(); dragAnim = b.dataset.anim; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragAnim); };
$('anims').ondragover = e => { if (!dragAnim) return; e.preventDefault(); const to = dropAt(e); if (to >= 0) { dropTo = to; dropLine(e); } };   // en el hueco entre dos vale la última marca
$('anims').ondragleave = e => { if (!$('anims').contains(e.relatedTarget)) { dropLine(); dropTo = -1; } };
$('anims').ondrop = e => { if (!dragAnim) return; e.preventDefault(); dropLine(); if (dropTo >= 0) moveAnim(dragAnim, dropTo); dragAnim = null; dropTo = -1; };
$('anims').ondragend = () => { dragAnim = null; dropLine(); };
// Cambiar el nombre: doble clic en la animación. El primer clic rehace la lista, así que se mira la cuenta de clics y no «dblclick».
const IN_GAME = ['andar', 'correr', 'caida', 'entrada'];
async function renameAnim(k) {
  if (k === 'quieto') return say('«quieto» no puede cambiar de nombre: el editor y el juego la necesitan.');
  const used = !doc.char && IN_GAME.includes(k) ? ` Ojo: el juego busca «${k}» por su nombre; si lo cambias, dejará de usarla en los partidos.` : '';
  const v = await ask(`Nombre nuevo para «${k}» (una palabra, sin acentos).${used}`, k), n = clean(v || ''); if (!n || n === k || !Object.hasOwn(doc.anims, k)) return;
  if (Object.hasOwn(doc.anims, n)) return say(`«${n}» ya existe.`);
  drop(); mark(); doc.anims = Object.fromEntries(Object.entries(doc.anims).map(([q, a]) => [q === k ? n : q, a])); if (S.anim === k) S.anim = n; changed(); say(`«${k}» ahora se llama «${n}».`);
}
$('anims').addEventListener('click', e => { const b = e.target.closest('[data-anim]'); if (b && e.detail === 2) { e.stopPropagation(); renameAnim(b.dataset.anim); } }, true);

// ---------- Personajes ----------
// Cada uno tiene sus propias animaciones: asignar una es darle una copia, así que retocarla no cambia la del otro.
function goChar(i, anim) {
  const a = doc.chars[i]?.anims; if (!a) return; drop(); doc.char = i; heads = {}; S.fold = false;
  const k = Object.hasOwn(a, anim ?? S.anim) ? anim ?? S.anim : 'quieto';
  go({ anim: k, i: k === S.anim ? S.i : 0, mode: 'draw', dir: a[k].frames[S.dir] ? S.dir : Object.keys(a[k].frames)[0] || S.dir });
}
async function charName(title, now, skip = -1) {
  const n = (await ask(title, now) || '').trim().replace(/\s+/g, ' ').slice(0, 24); if (!n) return null;
  if (doc.chars.some((c, i) => i !== skip && c.name.toLowerCase() === n.toLowerCase())) { say(`Ya hay un personaje que se llama «${n}».`); return null; }
  return n;
}
$('cNew').onclick = async () => {
  const n = await charName('Nombre del personaje nuevo', 'portero'); if (!n) return;
  const from = doc.char; mark(); doc.chars.push({ name: n, anims: C.copyAnims({ quieto: doc.anims.quieto }) }); goChar(doc.chars.length - 1, 'quieto'); changed();
  await assign(from); say(`«${n}» creado con ${Object.keys(doc.anims).length} animaciones.`);
};
$('cName').onclick = async () => { const i = doc.char, n = await charName('Nombre del personaje', doc.chars[i].name, i); if (!n || n === doc.chars[i].name) return; mark(); doc.chars[i].name = n; changed(); };
$('cDel').onclick = async () => { const i = doc.char; if (!i || !await ask(`Borrar el personaje «${doc.chars[i].name}» con todas sus animaciones. Se puede deshacer.`)) return; mark(); doc.chars.splice(i, 1); goChar(0); changed(); };
$('cSet').onclick = () => assign();
// Lista de animaciones de los demás personajes para dárselas al elegido. pre: personaje del que salen todas marcadas.
function assign(pre = -1) {
  const me = doc.chars[doc.char], box = $('giveL'), d = $('give'); box.replaceChildren();
  if (doc.chars.length < 2) { say('Crea antes otro personaje: las animaciones se pasan de uno a otro.'); return Promise.resolve(); }
  $('giveT').textContent = `Animaciones para «${me.name}»`;
  doc.chars.forEach((c, i) => {
    if (i === doc.char) return; box.append(Object.assign(document.createElement('h3'), { textContent: `De ${c.name}` }));
    for (const k of Object.keys(c.anims)) {
      const l = document.createElement('label'), q = Object.assign(document.createElement('input'), { type: 'checkbox' }), has = Object.hasOwn(me.anims, k); q.dataset.from = i; q.dataset.k = k; q.checked = i === pre && !has;
      l.append(q, k); if (has) l.append(Object.assign(document.createElement('small'), { textContent: 'cambia la que ya tiene' })); box.append(l);
    }
  });
  d.returnValue = '';
  return new Promise(ok => { d.onclose = () => {
    const on = d.returnValue === 'ok' ? [...box.querySelectorAll('input:checked')] : [];
    if (on.length) { mark(); let last; for (const q of on) { last = q.dataset.k; doc.anims[last] = C.copyAnims({ [last]: doc.chars[q.dataset.from].anims[last] })[last]; } heads = {}; if (pre < 0) go({ anim: last, i: 0, mode: 'draw', dir: doc.anims[last].frames[S.dir] ? S.dir : Object.keys(doc.anims[last].frames)[0] || S.dir }); changed(); say(on.length === 1 ? `«${me.name}» ya tiene «${last}».` : `«${me.name}» tiene ${on.length} animaciones más.`); }
    ok(); }; d.showModal(); });
}
$('aDel').onclick = async () => { if (!await ask(`Borrar la animación «${S.anim}» entera. Se puede deshacer.`)) return; mark(); delete doc.anims[S.anim]; go({ anim: 'quieto', i: 0 }); changed(); };
$('palAll').onclick = () => { S.allCols = !S.allCols; ui(); };
$('addCol').onclick = () => { if (doc.palette.length > 255) return say('La paleta está llena (255 colores).'); mark(); doc.palette.push({ rgb: $('newCol').value }); S.col = doc.palette.length - 1; S.tool = 'lapiz'; changed(); };
$('repPick').onclick = () => { repFrom = S.col; ui(); say('Anotado. Ahora elige el color bueno y pulsa «Sustituir».'); };
$('repGo').onclick = () => {
  mark(); const w = $('repWhere').value; let n = 0;
  const fix = f => { if (!f.px.includes(repFrom)) return f; return { ...f, px: f.px.map(v => v === repFrom ? (n++, S.col) : v) }; };
  if (w === 'f') { if (frame()) setFrame(fix(frame())); } else for (const [k, a] of Object.entries(doc.anims)) if (w === 't' || k === S.anim) for (const d in a.frames) a.frames[d] = a.frames[d].map(fix);
  repFrom = 0; heads = {}; changed(); say(`${n} píxeles cambiados.`);
};
$('flat').onclick = () => {
  mark(); const w = $('flatWhere').value, cl = C.classes(doc); let n = 0;
  const fix = f => { const r = C.flatten(f, cl), d = r.px.reduce((s, v, j) => s + (v !== f.px[j]), 0); n += d; return d ? r : f; };
  if (w === 'f') { if (frame()) setFrame(fix(frame())); } else for (const [k, a] of Object.entries(doc.anims)) if (w === 't' || k === S.anim) for (const d in a.frames) a.frames[d] = a.frames[d].map(fix);
  if (!n) { undo.pop(); ui(); return say('Ya estaba plano.'); }
  drop(); heads = {}; changed(); say(`Aplanado: ${n} píxeles cambiados. Se puede deshacer.`);
};
const LABEL = { chut: 'Chut', entrada: 'Entrada', estirada: 'Estirada del portero', cabezazo: 'Cabezazo', saque: 'Saque de banda', caida: 'Caída', celebrar: 'Celebración', correr: 'Correr', andar: 'Andar' };
$('preset').append(...Object.keys(C.PRESETS).map(k => new Option(LABEL[k], k)));
$('load').onclick = () => { mark(); const k = $('preset').value; rig = { ...structuredClone(C.PRESETS[k]), i: 0 }; $('gName').value = k; changed(); };
$('between').onchange = () => { mark(); rig.entre = Math.max(0, Math.min(6, Math.round(+$('between').value) || 0)); changed(); };
$('loop').onchange = () => { mark(); rig.bucle = $('loop').checked; changed(); };
$('gName').oninput = rigUi;
$('gen').onclick = () => {
  const k = clean($('gName').value), w = $('gDirs').value; if (!k) return say('Ponle un nombre a la animación.');
  const poses = C.expand(rig), have = doc.anims[k]?.frames || {}, dirs = w === '1' ? [S.dir] : C.DIRS.filter(d => w === '8' || !have[d]);
  if (!dirs.length) return say('No falta ninguna dirección.');
  mark(); const out = Object.fromEntries(dirs.map(d => [d, poses.map(p => poseFrame(p, d))]));   // antes de tocar nada: la cabeza sale de «quieto»
  const a = doc.anims[k] ||= { fps: rig.fps, frames: {} }; Object.assign(a.frames, out); if (w === '8') a.fps = rig.fps;
  heads = {}; go({ anim: k, i: 0, mode: 'draw', dir: a.frames[S.dir] ? S.dir : dirs[0] }); changed(); say(`${dirs.length * poses.length} dibujos creados en «${k}». Repásalos y retoca lo que haga falta.`);
};

// ---------- Archivos ----------
async function download(name, blob) {
  if (downloads) { try { await downloads.save({ filename: name, data: blob }); return true; } catch { say('No se ha descargado.'); return false; } }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); return true;
}
$('save').onclick = async () => {
  const text = C.saveDoc(doc);
  if (local) {
    try { const r = await fetch('guardar', { method: 'PUT', body: text }); if (!r.ok) throw new Error(await r.text()); original = text; baseHash = hash(text); edited = C.saveDoc(doc) !== text; keep(); tell(); say('Guardado en www/js/sprite-data.js. Recarga el juego para verlo.'); }
    catch (e) { say(e.message || 'No se ha podido guardar.', 9000); }
  } else if (await download('sprite-data.js', new Blob([text], { type: 'text/javascript' }))) say('Ponlo en www/js/ en lugar del que hay.');
};
$('open').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const t = await f.text(), d = C.openDoc(t); if (!d.anims.quieto) throw new Error('Falta la animación «quieto»'); const first = !doc; start(t); undo = []; redo = []; changed(); if (first) requestAnimationFrame(loop); say(`Abierto ${f.name}.`); } catch (x) { say('No se ha podido abrir: ' + x.message, 8000); } };
$('pngOut').onclick = () => {
  const fr = doc.anims[S.anim].frames, ds = C.DIRS.filter(d => fr[d]); if (!ds.length) return;
  const c = document.createElement('canvas'); c.width = N * Math.max(...ds.map(d => fr[d].length)); c.height = N * ds.length; const x = c.getContext('2d');
  ds.forEach((d, j) => fr[d].forEach((f, i) => x.drawImage(paint(x, f, C.PNG_KIT), i * N, j * N)));
  c.toBlob(b => download(`${S.anim}-${ds.join('_')}.png`, b));
};
$('pngIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let im; try { im = await createImageBitmap(f, { colorSpaceConversion: 'none' }); } catch { return say('No se puede leer ese PNG.'); }
  // El nombre del archivo dice la animación (estirada-E.png). Si no existe, se crea.
  const own = f.name.match(/^([a-z0-9][a-z0-9-]*)-(?:[NSEO]+_?)+(?: ?\(\d+\))?\.png$/)?.[1], fresh = own && !Object.hasOwn(doc.anims, own), name = own || S.anim;
  if (fresh && !await ask(`Crear la animación «${own}» con este PNG. Se puede deshacer.`)) return;
  const fr = fresh ? {} : doc.anims[name].frames, ds = C.DIRS.filter(d => fr[d]), named = f.name.replace(/\.png$/i, '').split('-').pop().split('_').filter(d => C.DIRS.includes(d)), rows = im.height / N;
  const to = named.length === rows ? named : ds.length === rows ? ds : rows === 1 ? [S.dir] : null;
  if (im.width % N || im.height % N || !to || im.width > N * 40) return say(`El PNG debe tener celdas de ${N}×${N} y una fila por dirección.`, 8000);
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
  const cols = C.pngColours(doc.palette); mark(); if (fresh) doc.anims[name] = { fps: 10, frames: fr };
  to.forEach((d, j) => { const old = fr[d] || [], out = [];
    for (let i = 0; i < im.width / N; i++) { const q = x.getImageData(i * N, j * N, N, N).data, px = new Uint8Array(N * N); for (let k = 0; k < px.length; k++) if (q[k * 4 + 3] > 127) px[k] = C.nearest(cols, q[k * 4], q[k * 4 + 1], q[k * 4 + 2]);
      if (px.some(v => v)) out.push({ px, num: old[i]?.num || null, extra: old[i]?.extra || {}, ...(old[i]?.luz && { luz: old[i].luz }) }); }
    if (out.length) fr[d] = out; });
  heads = {}; go({ anim: name, i: 0, dir: to[0], mode: 'draw' }); changed(); say(`PNG incorporado en «${name}».`);
};
addEventListener('keydown', e => {
  if (!doc || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'color' && e.target.type !== 'checkbox' || $('ask').open || $('give').open) return;
  const k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey;
  if (cmd && k === 'z') { e.preventDefault(); return e.shiftKey ? fwd() : back(); } if (cmd && k === 'y') { e.preventDefault(); return fwd(); }
  if (!cmd && (k === '+' || k === '-')) { e.preventDefault(); return zoom(k === '+' ? V.z * 1.5 : V.z / 1.5); }
  if (!cmd && k === '0') return view(1, 0, 0);
  if (k === ' ' && !/BUTTON|SUMMARY/.test(e.target.tagName)) { e.preventDefault(); space = true; if (!pan) cv.style.cursor = 'grab'; return; }
  if (cmd && k === 'a') { e.preventDefault(); return selectAll(); }
  if (S.mode === 'rig') return;
  if (S.mode === 'parts' && (cmd || !k.startsWith('arrow'))) return;
  if (cmd && k === 'c') { return copy(); } if (cmd && k === 'v') { e.preventDefault(); return paste(); } if (cmd) return;
  const ar = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (ar && e.target.type !== 'range') { if (S.tool === 'mover') { e.preventDefault(); return nudge(...ar); } if (ar[0] && list()) { e.preventDefault(); return go({ i: (S.i + ar[0] + list().length) % list().length }); } }
  if ((k === 'delete' || k === 'backspace') && sel) { e.preventDefault(); mark(); lift(); setPx(sel.base); drop(); return changed(); }
  if (k === 'escape') return drop();
  const t = [...TOOLS, ...LIGHT].find(t => t[2] === k); if (t) { drop(); S.tool = t[0]; ui(); }
});

addEventListener('keyup', e => { if (e.key === ' ') { space = false; if (!pan) cv.style.cursor = ''; } });
addEventListener('blur', () => { space = false; cv.style.cursor = ''; });

// ---------- Menús del programa de Mac (mac/main.swift) ----------
const press1 = id => () => $(id)?.click();
const MENU = {
  guardar: press1('save'), descargarPng: press1('pngOut'), deshacer: back, rehacer: fwd,
  todo: selectAll, copiar: () => { if (S.mode === 'draw') copy(); }, pegar: () => { if (S.mode === 'draw') paste(); },
  animNueva: press1('aNew'), animNombre: () => renameAnim(S.anim), animBorrar: press1('aDel'), animSubir: press1('aUp'), animBajar: press1('aDown'), reproducir: press1('play'), espejo: press1('mirror'),
  dibujoVacio: press1('f_nueva'), duplicar: press1('f_duplicar'), borrar: press1('f_borrar'), antes: press1('f_antes'), despues: press1('f_despues'),
  personaje: (i, a) => goChar(+i, a), persNuevo: press1('cNew'), persAsignar: press1('cSet'), persNombre: press1('cName'), persBorrar: press1('cDel'),
  dibujar: press1('mDraw'), muneco: press1('mPart'), crear: press1('mRig'),
  rejilla: () => { S.grid = !S.grid; ui(); }, cebolla: () => { S.onion = !S.onion; ui(); },
  acercar: press1('zIn'), alejar: press1('zOut'), ajustar: press1('zFit'), verTodo: press1('zAll'),
};
// Devuelve falso si se está escribiendo en una casilla: entonces copiar, pegar y deshacer son los del texto.
window.editorMenu = (k, ...args) => {
  const a = document.activeElement;
  if (['deshacer', 'rehacer', 'copiar', 'pegar', 'todo'].includes(k) && /INPUT|TEXTAREA/.test(a?.tagName) && !/range|color|checkbox|file/.test(a.type)) return false;
  if (doc && !$('ask').open && !$('give').open) MENU[k]?.(...args); return true;
};
// Dice al programa qué opciones valen ahora y cuáles llevan marca.
function tell() {
  if (!MAC || !doc) return;
  const has = id => !!$(id) && !$(id).disabled && !$(id).hidden, on = {}, draw = S.mode === 'draw';
  for (const [k, id] of Object.entries({ animBorrar: 'aDel', animSubir: 'aUp', animBajar: 'aDown', espejo: 'mirror', dibujoVacio: 'f_nueva', duplicar: 'f_duplicar', borrar: 'f_borrar', antes: 'f_antes', despues: 'f_despues' })) on[k] = has(id);
  Object.assign(on, { deshacer: undo.length > 0, rehacer: redo.length > 0, todo: S.mode !== 'rig', animNombre: S.anim !== 'quieto', persBorrar: doc.char > 0, persAsignar: doc.chars.length > 1 });
  MAC.postMessage({ on, check: { dibujar: draw, muneco: S.mode === 'parts', crear: S.mode === 'rig', rejilla: S.grid, cebolla: S.onion }, playing: S.playing, edited, chars: doc.chars.map(c => ({ name: c.name, anims: Object.keys(c.anims) })), char: doc.char, anim: S.anim });
}

// ---------- Arranque ----------
function start(text) { doc = C.openDoc(text); edited = false; doc.fresh = doc.palette.length; original = text; baseHash = hash(text); heads = {}; sel = null; S.anim = 'quieto'; S.i = 0; S.col = C.inks(doc.palette).shirt[0]; }
(async () => {
  window.claude?.use?.('downloads').then(d => { downloads = d; }).catch(() => {});
  local = await fetch('local').then(r => r.ok && r.json()).then(j => !!j?.local).catch(() => false);
  let text; try { const r = await fetch('sprite-data.js'); if (!r.ok) throw 0; text = await r.text(); start(text); } catch { return say('No encuentro sprite-data.js. Ábrelo con «Abrir archivo».', 1e7); }
  let d; try { d = JSON.parse(localStorage.getItem(DRAFT)); } catch { /* sin borrador */ }
  rig = { ...structuredClone(C.PRESETS.chut), i: 2 }; $('gName').value = 'chut';
  if (d?.text && d.base === baseHash) { try { if (d.text !== text) { const o = C.openDoc(d.text); mark(); doc = Object.assign(o, { fresh: doc.fresh }); edited = true; say('He recuperado tu borrador. «Deshacer» vuelve al archivo original.', 8000); } if (d.rig?.poses?.length) rig = d.rig; } catch { /* borrador dañado: se ignora */ } }
  else if (d?.text) say('Hay un borrador de otra versión del archivo; no se ha aplicado y se borrará al hacer cambios.', 9000);
  resize(); view(1, 0, 0); ui(); requestAnimationFrame(t => { last = t; loop(t); });
})();
