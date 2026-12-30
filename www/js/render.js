import { PITCH, PLAYER, WALLS, FIELD, RESTART } from './config.js';
import { WEAR_CELL, WEAR_PAD, WEAR_W, WEAR_H } from './match.js';
import { drawPixelText, pixelTextWidth } from './pixelfont.js';
import { TUNNEL, TUNNEL_BACK } from './tunnel.js';
// Final de una parte: segundos que la cámara se queda quieta, y que tarda en coger su velocidad hacia el túnel.
const CAM_HOLD = 2, CAM_EASE = 4;
import { FORMATIONS, MENTALITIES } from './tactics.js';
import { ZONES, teamAreas, coverage, cellRect } from './zones.js';
import { playerSprite, kitFor, pickDir, hasDir, dirFor, hasAnim, frameCount, SPRITE_H, ANIM_FPS } from './sprites.js';

// Tamaño del píxel del sprite en pantalla (px CSS por píxel del dibujo). ×2 = «pixel gordo».
// Se recalcula en resize() según la pantalla (ver pixelSize): 2 en un Mac, menos en un móvil,
// para que siempre se vea un trozo de campo parecido. Mientras se dibuja el marcador vale lo
// que diga hudPx (las letras no pueden encoger tanto).
let PIXEL = 2;
const MAX_PIXEL = 2;
// Pantalla de referencia: con ×2 caben a lo ancho unos 24 m de campo (720 px CSS por cada ×1)
// y la altura de un portátil (360 px CSS por cada ×1).
const REF_W = 720, REF_H = 360;

// Tamaño del píxel gordo para una pantalla de w × h px CSS con dpr píxeles físicos por px CSS:
// el mayor que deja ver el trozo de campo de referencia, sin pasar de MAX_PIXEL y ajustado a un
// número entero de píxeles físicos (así el pixel art sigue nítido, sin bordes borrosos).
// zoom: vista de la cámara. 1 = cercana (la de siempre); media, 3/4; lejana, la mitad: jugadores más
// pequeños, se ve más campo y más jugadores (más estrategia).
export const VIEWS = { lejana: 0.5, media: 0.75, cercana: 1 };
export function pixelSize(w, h, dpr, zoom = 1) {
  const want = Math.min(MAX_PIXEL, w / REF_W, h / REF_H) * zoom;
  const dev = Math.max(Math.max(1, Math.round(dpr)), Math.round(want * dpr));   // mínimo: 1 px CSS
  return dev / dpr;
}
// Las letras y paneles del marcador: como el campo, pero nunca menos de 1,5 px CSS.
export function hudSize(px, dpr) {
  return Math.max(px, Math.round(1.5 * dpr) / dpr);
}
// Por debajo de esta velocidad (m/s) el jugador anda; por encima, corre.
const WALK_MAX = 3.4;
const STRIDE = { andar: 1.5, correr: 2.4 };

// Granitos del césped: posiciones fijas en el campo (y algo fuera), repartidas al azar con semilla.
// Números al azar repetibles (mulberry32). Con enteros de 32 bits: un generador
// que multiplique números grandes en coma flotante pierde precisión y se repite enseguida.
function seeded(a) {
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GRAIN = (() => {
  const rnd = seeded(12345);
  const out = [];
  // Misma densidad sea cual sea el tamaño del campo (~26 granitos por m²).
  // Tipos: 0 brizna oscura (2 px), 1 punto oscuro, 2 punto claro, 3 mata clara (2 px, punta más clara).
  const n = Math.round(26 * (PITCH.length + 12) * (PITCH.width + 12));
  for (let i = 0; i < n; i++) {
    const t = rnd();
    out.push([-6 + rnd() * (PITCH.length + 12), -6 + rnd() * (PITCH.width + 12),
      t < 0.35 ? 0 : t < 0.65 ? 1 : t < 0.85 ? 2 : 3, rnd()]);
  }
  // Agrupados por metro de x: así cada fotograma solo se miran los de la zona visible.
  const buckets = Array.from({ length: Math.ceil(PITCH.length + 12) + 1 }, () => []);
  for (const g of out) buckets[Math.floor(g[0] + 6)].push(g);
  return buckets;
})();


const L = PITCH.length, W = PITCH.width, CY = W / 2;
const HUMAN_COLORS = { 1: '#ffd23f', 2: '#4fd1ff' };
// Cansancio: colores de los puntos y combinación en cada nivel (0 fresco … 4 agotado).
const FATIGUE_COLORS = { g: '#3ddc84', o: '#ffa53f', r: '#ff4d4d' };
const FATIGUE_DOTS = ['ggg', 'ggo', 'ooo', 'oor', 'rrr'];
// Color del aro: verde (niveles 0-1), naranja (2-3) o rojo (4).
const RING_RGB = [[61, 220, 132], [255, 165, 63], [255, 77, 77]];
// Colores de las 8 rayitas del medidor de fuerza: de verde (flojo) a rojo (fuerte).
const METER_COLORS = ['#3ddc84', '#3ddc84', '#8fe05a', '#c8e04a', '#ffd23f', '#ffa53f', '#ff7043', '#ff4d4d'];
// Blanco de las líneas, algo apagado para que no destaque más que los jugadores.
// Desgaste de las líneas: ruido suave pegado al campo. En unos pocos tramos la cal está gastada:
// la línea se apaga y pierde píxeles sueltos.
const hash2 = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
// Fuerza de la cal en un punto según lo pisado (wear 0..1 del partido).
// El ruido hace que el desgaste sea irregular y que se coma píxeles sueltos.
function lineStrength(wx, wy, wear) {
  const n = valueNoise(wx / 1.3, wy / 1.3);
  const worn = Math.min(1, Math.max(0, wear * (0.5 + 0.9 * n) - 0.08));
  if (worn <= 0) return 0.95;
  const grain = hash2(Math.floor(wx * 9), Math.floor(wy * 9));   // píxeles comidos dentro del tramo
  return Math.max(0.1, 0.95 - worn * (0.3 + 0.6 * grain));
}

const BALL_GREYS = ['#ffffff', '#ebebe8', '#cfd0cf', '#a9abab'];
// Parches grises del balón: centros repartidos por la esfera (vértices de un tetraedro).
const BALL_PATCH_GREYS = ['#b9bbba', '#a5a7a6', '#8f9291', '#7a7d7c'];
const BALL_PATCHES = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(v => v.map(c => c / Math.sqrt(3)));
const LINE_RGB = [214, 226, 206];
// Líneas del campo de entrenamiento: amarillas, pintadas encima del campo grande.
const TRAIN_RGB = [246, 206, 52];
const MIN_DEPTH = 3;
// Metros de suelo que se ven por debajo de la banda cercana cuando la jugada está allí
// (espacio para los banquillos).
const BENCH_ZONE = 7.5;
// Y por detrás de la banda lejana, la franja de la grada (el público, más adelante).
const STAND_ZONE = 10;

// Fotogramas de la entrada. Llega corriendo, así que se saltan los dos primeros (de pie, parado).
// `down`: se lanza y se queda deslizando en el último. `up`: sigue un momento en el suelo y se levanta.
// De frente (S) el dibujo trae su propia forma de levantarse; en las demás se vuelve por donde se bajó.
const TACKLE = { down: [2, 3, 4, 5, 6], up: [7, 8, 8, 7, 5, 4, 3, 1, 0] };
const TACKLE_S = { down: [2, 3, 4], up: [4, 4, 4, 5, 5, 6, 7, 8] };
function tackleFrame(p, dir) {
  const seq = dir === 'S' ? TACKLE_S : TACKLE;
  if (p.state === 'slide') {
    const t = PLAYER.slideTime - p.stateT;
    return seq.down[Math.min(seq.down.length - 1, Math.max(0, Math.floor(t * (ANIM_FPS.entrada || 20))))];
  }
  const t = 1 - Math.max(0, p.stateT) / (p.getUpTime || 1);
  return seq.up[Math.min(seq.up.length - 1, Math.floor(t * seq.up.length))];
}

// Cámara en perspectiva: elevada, desde la banda cercana, mirando hacia la banda lejana.
// Las líneas convergen, los jugadores lejanos se ven más pequeños
// y las porterías se ven de lado, con la red.
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tilt = 0.6;        // inclinación hacia abajo (rad)
    this.tunnel = { slide: 0, doors: 0 };
    this.dist = 55;         // distancia de la cámara al punto que mira (m)
    this.view = 'lejana';   // 'lejana' | 'media' | 'cercana' (ver VIEWS); se cambia con setView
    this.camX = L / 2;
    this.camY = CY;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    this.dpr = dpr;
    PIXEL = this.px = pixelSize(this.w, this.h, dpr, VIEWS[this.view] ?? 1);
    this.hudPx = hudSize(this.px, dpr);
    // Píxeles por metro en el punto que mira la cámara: los que hacen que el jugador
    // (SPRITE_H píxeles de dibujo = PLAYER.height metros) se vea a PIXEL px por píxel.
    // En un Mac de 1440 px caben unos 24 m de campo.
    this.s0 = PIXEL * SPRITE_H / PLAYER.height;
    this.focal = this.s0 * this.dist;
    this.cy = this.h * 0.56;
    this.setupCam();
  }

  setView(view) {
    if (!(view in VIEWS) || view === this.view) return;
    this.view = view;
    this._camYCache?.clear();
    this.resize();
  }

  setupCam() {
    this.ct = Math.cos(this.tilt); this.st = Math.sin(this.tilt);
    this.cyW = this.camY + this.dist * this.ct;   // posición de la cámara (y)
    this.czW = this.dist * this.st;               // altura de la cámara
  }

  depth(y, z = 0) { return (this.cyW - y) * this.ct + (this.czW - z) * this.st; }

  // Proyección de un punto del mundo a la pantalla: [x, y, escala].
  P(x, y, z = 0) {
    const dy = this.cyW - y, dz = this.czW - z;
    const d = Math.max(0.5, dy * this.ct + dz * this.st);
    const up = dy * this.st - dz * this.ct;
    const k = this.focal / d;
    return [this.w / 2 + (x - this.camX) * k, this.cy - up * k, k];
  }

  // Mayor y de suelo que queda delante de la cámara.
  get nearY() { return Math.min(W + 6, this.cyW + (this.czW * this.st - MIN_DEPTH) / this.ct); }

  updateCamera(match, dt) {
    const b = match.ball;
    const lead = b.owner ? b.owner.vx * 0.5 : b.vx * 0.3;
    const k = Math.min(1, dt * 3.5);
    // Escena del túnel: la cámara sube a mirarlo (más arriba de lo normal, hasta ver la fachada).
    const ts = match.tunnelShow;
    // Mirando al túnel; al final de la salida (toCenter) la cámara baja despacio al centro del campo.
    const show = ts && !ts.done && !ts.cut && !ts.toCenter;
    const center = ts && !ts.cut && ts.toCenter;
    // Escena saltada (en negro): la cámara vuelve al balón de golpe.
    if (match.tunnelShow?.cut || match.outCut?.snap) { this.camX = b.x; this.camY = b.y; }
    const top = (this.hudBase ?? 30) + 4;
    const tunnelY = show ? this.camYToSee(TUNNEL_BACK - 3, top) : 0;
    // La salida del vestuario empieza ya mirando al túnel (viene de un menú, no hay nada que seguir).
    if (show && match.tunnelShow.mode === 'out' && !match.tunnelShow.camSet) {
      match.tunnelShow.camSet = true;
      this.camX = TUNNEL.x; this.camY = tunnelY;
    }
    const [tx, ty] = show ? [TUNNEL.x, tunnelY] : center ? [L / 2, CY] : [b.x + lead, b.y];
    let slow = show ? 0.5 : center ? 0.16 : 1;
    // Al pitar el final de una parte la cámara se queda quieta donde estaba (unos 2 s, mientras el
    // árbitro va a por el balón) y luego arranca despacio hacia el túnel, cogiendo velocidad poco a poco.
    if (show && ts.mode === 'in') slow = ts.t < CAM_HOLD ? 0 : 0.5 * Math.min(1, ((ts.t - CAM_HOLD) / CAM_EASE) ** 2);
    this.camX += (tx - this.camX) * k * slow;
    this.camY += (ty - this.camY) * k * slow * (show || center ? 1 : 0.8);
    // Si algo llegara a dar un valor inválido, la cámara vuelve al centro en vez de quedarse sin imagen.
    if (!Number.isFinite(this.camX)) this.camX = Number.isFinite(b.x) ? b.x : L / 2;
    if (!Number.isFinite(this.camY)) this.camY = Number.isFinite(b.y) ? b.y : CY;
    this.camX = Math.max(4, Math.min(L - 4, this.camX));
    // Hacia abajo, la cámara puede bajar hasta que se vea la banda cercana y, por debajo, unos metros
    // más (la zona de los banquillos). Depende del tamaño de la ventana, así que se calcula.
    const maxY = this.camYToSee(W + BENCH_ZONE, this.h - 4);
    // Hacia arriba, igual: hasta que se vea la banda lejana y, detrás, la franja de la grada
    // (el público), justo por debajo del marcador.
    // (solo el marcador cerrado: abrirlo no mueve la cámara)
    const minY = Math.min(maxY, show ? tunnelY : this.camYToSee(-STAND_ZONE, top));
    // Al acabar la escena del túnel la cámara vuelve bajando suave, no de golpe.
    if (this.camY < minY && !center) this.camY = Math.min(minY, this.camY + Math.max(0.02, (minY - this.camY) * Math.min(1, dt * 1.5)));
    this.camY = Math.min(maxY, this.camY);
    this.setupCam();
  }

  // camY con el que el punto del suelo de coordenada y queda a la altura screenY de la pantalla.
  // (Cuanto más grande camY, más arriba se ve ese punto: se busca por bisección.)
  camYToSee(y, screenY) {
    const key = `${y}|${screenY}|${this.w}|${this.h}|${this.px}`;
    this._camYCache ??= new Map();
    if (this._camYCache.has(key)) return this._camYCache.get(key);
    const ct = Math.cos(this.tilt), st = Math.sin(this.tilt);
    const syAt = camY => {
      const dy = camY + this.dist * ct - y, dz = this.dist * st;
      const d = Math.max(0.5, dy * ct + dz * st);
      return this.cy - (dy * st - dz * ct) * this.focal / d;
    };
    let lo = -40, hi = W + 80;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (syAt(mid) > screenY) lo = mid; else hi = mid;
    }
    if (this._camYCache.size > 20) this._camYCache.clear();
    this._camYCache.set(key, lo);
    return lo;
  }

  draw(match, humans) {
    // Ventana sin tamaño (minimizada, panel oculto…): no hay nada que dibujar.
    if (this.w < 1 || this.h < 1) return;
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.setupCam();
    const near = this.nearY;
    const ref = match.referee;
    const b = match.ball;
    // Sombras: se pintan en la capa de píxeles del campo (ver pixelShadows).
    const shadows = [];
    const people = [...match.players, ref, ...(match.linesmen || [])].filter(p => !p.hidden);
    for (const p of people) if (p.y < near && !this.tunnelDrop(p.x, p.y)) shadows.push([p.x, p.y, 0.42 * (1 - (p.z || 0) * 0.2), 0.30 - (p.z || 0) * 0.08]);
    // La del balón se hace algo más pequeña y clara cuanto más alto va, pero siempre se ve (es lo
    // que dice por dónde va un balón por el aire): nunca menos de un par de píxeles ni casi blanca.
    const carrier = match.tunnelShow?.carrier;        // el árbitro con el balón en la mano
    if (b.y < near && !carrier) shadows.push([b.x, b.y, 0.22 * Math.max(0.6, 1 - b.z * 0.08), Math.max(0.26, 0.34 - b.z * 0.02), true]);
    this.wearMap = match.wear;
    this.tunnel = match.tunnelShow || { slide: 0, doors: 0 };
    this.inShow = !!match.tunnelShow;
    this.drawPitch(shadows);
    if (this.devZones && !match.tunnelShow) this.zoneOverlay(match, humans);

    // Objetos ordenados por profundidad (más lejos primero).
    const items = [];
    // Porterías: las del campo en juego (en el de entrenamiento, en sus líneas amarillas).
    for (const g of [FIELD.x0, FIELD.x1]) {
      items.push({ y: CY - FIELD.goalWidth / 2 - 0.05, draw: () => this.goalBack(g) });
      items.push({ y: CY + FIELD.goalWidth / 2 + 0.05, draw: () => this.goalFront(g) });
    }
    for (const p of people) if (p.y < near) items.push({ y: p.y, draw: () => this.player(p) });
    // Túnel de vestuarios, detrás de la valla del medio campo.
    { const { back } = this.tunnelGeo();
      items.push({ y: back - 50, draw: () => this.tunnelBack() });
      items.push({ y: back, draw: () => this.tunnelFront() }); }
    // Vallas publicitarias: cada panel ordenado en profundidad con los jugadores.
    for (const panel of this.boardPanels()) if (panel.y < near) items.push({ y: panel.y, draw: () => this.boardPanel(panel) });
    if (carrier) { if (!carrier.hidden && carrier.y < near) items.push({ y: carrier.y + 0.01, draw: () => this.carriedBall(b, carrier) }); }
    else if (b.y < near) items.push({ y: b.y + 0.01, draw: () => this.ball(b) });
    // El aro del jugador que manejas va en el suelo, por debajo de todos los dibujos.
    const show = !match.tunnelShow;          // durante la escena del túnel, sin aros ni líneas
    for (const h of humans) if (show && h.player && !h.player.hidden && h.player.y < near) this.humanGround(h);
    items.sort((a, z) => a.y - z.y);
    for (const it of items) it.draw();

    for (const h of humans) { const line = show && h.previewLine?.(match); if (line) this.trajectoryLine(line); }
    for (const h of humans) if (show && h.player && !h.player.hidden && h.player.y < near) this.humanMarker(h);
    // Fundido a negro al saltar la escena del túnel o la pausa de un saque.
    const fade = match.tunnelShow?.fade || match.outCut?.fade || 0;
    if (fade > 0) { c.fillStyle = `rgba(0,0,0,${fade})`; c.fillRect(0, 0, this.w, this.h); }
    PIXEL = this.hudPx;            // flechas del borde y marcador, con su propio tamaño de píxel
    this.edgeDots(match);
    this.hud(match, humans);
    PIXEL = this.px;
  }

  // ---------- Campo ----------

  poly(pts, fill) {
    const c = this.ctx;
    c.beginPath();
    pts.forEach(([x, y, z], i) => {
      const [sx, sy] = this.P(x, y, z || 0);
      if (i) c.lineTo(sx, sy); else c.moveTo(sx, sy);
    });
    c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
  }

  // Línea en el suelo, recortada si pasa por detrás de la cámara.
  // No se traza aquí: se guarda y luego se pinta píxel a píxel (ver pixelLines).
  line(pts) {
    const near = this.nearY;
    for (let i = 0; i < pts.length - 1; i++) {
      let [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      if (y0 > near && y1 > near) continue;
      if (y0 > near) { const t = (near - y1) / (y0 - y1); x0 = x1 + (x0 - x1) * t; y0 = near; }
      if (y1 > near) { const t = (near - y0) / (y1 - y0); x1 = x0 + (x1 - x0) * t; y1 = near; }
      const a = this.P(x0, y0), b = this.P(x1, y1);
      // También se guardan los extremos en el campo: el desgaste va pegado al suelo, no a la pantalla.
      this.segs.push(a[0], a[1], b[0], b[1], (a[2] + b[2]) / 2, x0, y0, x1, y1);
    }
  }

  // Desgaste del partido en un punto del campo (interpolado entre celdas).
  wearAt(x, y) {
    const m = this.wearMap;
    if (!m) return 0;
    const fx = (x + WEAR_PAD) / WEAR_CELL - 0.5, fy = (y + WEAR_PAD) / WEAR_CELL - 0.5;
    const x0 = Math.max(0, Math.min(WEAR_W - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(WEAR_H - 2, Math.floor(fy)));
    const tx = Math.min(1, Math.max(0, fx - x0)), ty = Math.min(1, Math.max(0, fy - y0)), i = y0 * WEAR_W + x0;
    const a = m[i] + (m[i + 1] - m[i]) * tx, b = m[i + WEAR_W] + (m[i + WEAR_W + 1] - m[i + WEAR_W]) * tx;
    return a + (b - a) * ty;
  }

  // Pinta las líneas guardadas en la imagen de baja resolución, píxel a píxel (píxeles gordos),
  // con algunos tramos desgastados y un borde suave que las funde con el césped.
  pixelLines(img, rgb = LINE_RGB) {
    const d = img.data, w = img.width, h = img.height, [r, g, b] = rgb;
    const ink = new Float32Array(w * h);           // cuánta línea hay en cada píxel (0..1)
    const plot = (x, y, t, s) => {
      for (let yy = y; yy < y + t; yy++) for (let xx = x; xx < x + t; xx++) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (s > ink[j]) ink[j] = s;
      }
    };
    const S = this.segs;
    for (let n = 0; n < S.length; n += 9) {
      // Grosor real de la línea (12 cm) en píxeles gordos: 1 o 2.
      const t = Math.max(1, Math.min(2, Math.round(0.12 * S[n + 4] / PIXEL)));
      // Se recorta el tramo a la pantalla antes de pintarlo. (Antes se pintaba desde un extremo con
      // un tope de pasos: con la cámara cerca de la portería, la línea de fondo empieza miles de
      // píxeles por debajo de la pantalla y el tope se acababa antes de llegar a la parte visible.)
      const ax = S[n] / PIXEL - t / 2, ay = S[n + 1] / PIXEL - t / 2, bx = S[n + 2] / PIXEL - t / 2, by = S[n + 3] / PIXEL - t / 2;
      const cl = clipSegment(ax, ay, bx, by, -t - 1, -t - 1, w + 1, h + 1);
      if (!cl) continue;
      const [ta, tb] = cl;
      let x0 = Math.round(ax + (bx - ax) * ta), y0 = Math.round(ay + (by - ay) * ta);
      const x1 = Math.round(ax + (bx - ax) * tb), y1 = Math.round(ay + (by - ay) * tb);
      const W0x = S[n + 5], W0y = S[n + 6], W1x = S[n + 7], W1y = S[n + 8];
      const wx0 = W0x + (W1x - W0x) * ta, wy0 = W0y + (W1y - W0y) * ta;
      const wx1 = W0x + (W1x - W0x) * tb, wy1 = W0y + (W1y - W0y) * tb;
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      const steps = Math.max(1, Math.max(dx, -dy));
      let err = dx + dy;
      for (let k = 0; k <= steps + 1; k++) {
        const f = Math.min(1, k / steps), wx = wx0 + (wx1 - wx0) * f, wy = wy0 + (wy1 - wy0) * f;
        plot(x0, y0, t, lineStrength(wx, wy, this.wearAt(wx, wy)));
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }
    for (const [x, y, k] of this.dots) {
      const t = Math.max(2, Math.min(3, Math.round(0.3 * k / PIXEL)));
      plot(Math.round(x / PIXEL - t / 2), Math.round(y / PIXEL - t / 2), t, 0.95);
    }
    // Suavizado al estilo pixel art: solo en las esquinas de los escalones (el píxel de césped
    // que tiene línea a un lado Y arriba o abajo). Los tramos rectos quedan nítidos.
    const halo = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const j = y * w + x;
      if (ink[j] > 0) continue;
      const hor = Math.max(ink[j - 1], ink[j + 1]), ver = Math.max(ink[j - w], ink[j + w]);
      if (hor && ver) halo[j] = 0.42 * Math.min(hor, ver);
    }
    for (let j = 0; j < w * h; j++) {
      const a = Math.max(ink[j], halo[j]);
      if (a <= 0) continue;
      const i = j * 4;
      d[i] += (r - d[i]) * a; d[i + 1] += (g - d[i + 1]) * a; d[i + 2] += (b - d[i + 2]) * a;
    }
  }

  // Granitos del césped: puntos fijos en el campo (no en la pantalla), así no bailan con la cámara.
  grassGrain(img) {
    const d = img.data, w = img.width, h = img.height;
    const near = this.nearY, hit = new Uint8Array(w * h);
    // Franja de x visible: la más ancha es la del fondo del campo (allí cabe más campo en pantalla).
    const half = (this.w / 2) / this.P(this.camX, -6)[2] + 1;
    const b0 = Math.max(0, Math.floor(this.camX - half + 6)), b1 = Math.min(GRAIN.length - 1, Math.floor(this.camX + half + 6));
    for (let bi = b0; bi <= b1; bi++) for (const [gx, gy, kind, u] of GRAIN[bi]) {
      if (gy > near) continue;
      const [sx, sy, k] = this.P(gx, gy);
      // A lo lejos cada píxel cubre más césped: se descartan granitos para que la densidad
      // en pantalla sea la misma, y nunca caen dos en el mismo píxel.
      if (u > (k / this.s0) ** 2) continue;
      const x = Math.floor(sx / PIXEL), y = Math.floor(sy / PIXEL);
      if (x < 0 || y < 0 || x >= w || y >= h || hit[y * w + x]) continue;
      hit[y * w + x] = 1;
      const i = (y * w + x) * 4, f = kind === 0 ? 0.8 : kind === 1 ? 0.87 : kind === 2 ? 1.1 : 1.08;
      d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
      // Briznas de dos píxeles: la oscura se apaga hacia arriba; la mata clara tiene la punta más clara.
      if (y > 0 && (kind === 0 || kind === 3)) {
        const k = i - w * 4, g = kind === 0 ? 0.88 : 1.16;
        d[k] = Math.min(255, d[k] * g); d[k + 1] = Math.min(255, d[k + 1] * g); d[k + 2] = Math.min(255, d[k + 2] * g);
      }
    }
  }

  // Sombra en píxeles: elipse con tres escalones de intensidad, más oscura bajo los pies.
  pixelShadows(img, shadows) {
    const d = img.data, w = img.width, h = img.height;
    for (const [x, y, r, alpha, keep] of shadows) {
      const [sx, sy, k] = this.P(x, y);
      // keep (la del balón): un tamaño mínimo en píxeles y oscura por igual, para que no se pierda.
      const rx = Math.max(keep ? 1.6 : 0, r * k / PIXEL);
      const ry = Math.max(keep ? 1.1 : 0.8, Math.abs(this.P(x, y + r)[1] - this.P(x, y - r)[1]) / 2 / PIXEL);
      const cx = sx / PIXEL, cy = sy / PIXEL;
      for (let py = Math.floor(cy - ry); py <= Math.ceil(cy + ry); py++) {
        if (py < 0 || py >= h) continue;
        for (let px = Math.floor(cx - rx); px <= Math.ceil(cx + rx); px++) {
          if (px < 0 || px >= w) continue;
          const e = ((px + 0.5 - cx) / rx) ** 2 + ((py + 0.5 - cy) / ry) ** 2;
          if (e > 1) continue;
          const a = alpha * (e < 0.3 ? 1 : e < 0.65 ? (keep ? 0.85 : 0.62) : keep ? 0.55 : 0.3), i = (py * w + px) * 4, f = 1 - a;
          d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
        }
      }
    }
  }

  arc(cx, cy, r, a0, a1) {
    const pts = [];
    const n = 40;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    this.line(pts);
  }

  drawPitch(shadows = []) {
    // El césped y las líneas se pintan a la resolución del pixel art (1 píxel gordo = PIXEL px)
    // y luego se amplían sin suavizar, para que tengan el mismo estilo que los jugadores.
    const lw = Math.ceil(this.w / PIXEL), lh = Math.ceil(this.h / PIXEL);
    if (!this.low || this.low.width !== lw || this.low.height !== lh) {
      this.low = document.createElement('canvas');
      this.low.width = lw; this.low.height = lh;
      this.lowCtx = this.low.getContext('2d', { willReadFrequently: true });
    }
    const main = this.ctx, c = this.lowCtx;
    c.setTransform(1 / PIXEL, 0, 0, 1 / PIXEL, 0, 0);
    this.ctx = c;
    const near = this.nearY;
    c.fillStyle = '#2f7a35';
    c.fillRect(0, 0, this.w, this.h);

    // Franjas de césped.
    for (let i = -2; i < Math.ceil(L / 5.25) + 2; i++) {
      const x0 = i * 5.25, x1 = x0 + 5.25;
      this.poly([[x0, -4], [x1, -4], [x1, near], [x0, near]], i % 2 === 0 ? '#3a8f3f' : '#358539');
    }

    // Líneas: se recogen y se pintan píxel a píxel.
    this.segs = []; this.dots = [];
    this.fieldLines(PITCH, 0, 0);
    const img = c.getImageData(0, 0, lw, lh);
    this.grassGrain(img);
    this.pixelLines(img);
    // Campo de entrenamiento: sus líneas, en amarillo, encima del campo grande.
    if (FIELD.small) {
      this.segs = []; this.dots = [];
      this.fieldLines(FIELD, FIELD.x0, FIELD.y0);
      this.pixelLines(img, TRAIN_RGB);
    }
    this.pixelShadows(img, shadows);
    c.putImageData(img, 0, 0);

    this.ctx = main;
    main.imageSmoothingEnabled = false;
    main.drawImage(this.low, 0, 0, lw * PIXEL, lh * PIXEL);
    main.imageSmoothingEnabled = true;
  }

  // Las líneas de un campo (medidas m) con su esquina en (x0, y0): bandas, fondo, medio campo,
  // áreas, puntos de penalti con su semicírculo, círculo central y cuartos de círculo de los córners.
  fieldLines(m, x0, y0) {
    const x1 = x0 + m.length, y1 = y0 + m.width, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    this.line([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
    this.line([[cx, y0], [cx, y1]]);
    for (const [gx, d] of [[x0, 1], [x1, -1]]) {
      const bw = m.boxWidth / 2, sw = m.smallBoxWidth / 2;
      this.line([[gx, cy - bw], [gx + d * m.boxDepth, cy - bw], [gx + d * m.boxDepth, cy + bw], [gx, cy + bw]]);
      this.line([[gx, cy - sw], [gx + d * m.smallBoxDepth, cy - sw], [gx + d * m.smallBoxDepth, cy + sw], [gx, cy + sw]]);
      const px = gx + d * m.penaltySpot;
      this.dot(px, cy);
      const r = m.centerRadius, th = Math.acos(Math.min(1, (m.boxDepth - m.penaltySpot) / r));
      if (d > 0) this.arc(px, cy, r, -th, th);
      else this.arc(px, cy, r, Math.PI - th, Math.PI + th);
    }
    this.arc(cx, cy, m.centerRadius, 0, Math.PI * 2);
    this.dot(cx, cy);
    for (const [x, y, a0] of [[x0, y0, 0], [x1, y0, Math.PI / 2], [x1, y1, Math.PI], [x0, y1, -Math.PI / 2]]) {
      this.arc(x, y, 1, a0, a0 + Math.PI / 2);
    }
    // Marcas de distancia del córner: fuera del campo, a la distancia reglamentaria del cuarto de
    // círculo (9,15 m; en el campo de entreno, su radio del círculo central), en la línea de fondo y
    // en la banda, en ángulo recto con ellas. Indican hasta dónde pueden acercarse los defensores.
    const md = 1 + (m === PITCH ? RESTART.corner : m.centerRadius), off = 0.3, len = 0.6;
    for (const [x, sx] of [[x0, 1], [x1, -1]]) for (const [y, sy] of [[y0, 1], [y1, -1]]) {
      // En la línea de fondo (por fuera, hacia atrás) y en la banda (por fuera, hacia afuera).
      this.line([[x - sx * off, y + sy * md], [x - sx * (off + len), y + sy * md]]);
      this.line([[x + sx * md, y - sy * off], [x + sx * md, y - sy * (off + len)]]);
    }
  }

  dot(x, y) {
    if (y > this.nearY) return;
    this.dots.push(this.P(x, y));
  }

  groundEllipse(x, y, r, fill) {
    const c = this.ctx;
    const [sx, sy, k] = this.P(x, y);
    const ry = Math.abs(this.P(x, y + r)[1] - this.P(x, y - r)[1]) / 2;
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(sx, sy, r * k, Math.max(0.5, ry), 0, 0, Math.PI * 2);
    c.fill();
  }

  shadow(x, y, r, alpha) { this.groundEllipse(x, y, r, `rgba(0,0,0,${alpha})`); }

  // ---------- Vallas publicitarias ----------

  // Paneles alrededor del campo, separados de las líneas: [x0, y0, x1, y1] en el suelo, color y texto.
  boardPanels() {
    if (this._panels) return this._panels;
    const out = [], E = WALLS.end, F = WALLS.far, N = WALLS.near, P = 6;
    const ads = [['#1f3c88', 'MATCH GOAL', '#ffffff'], ['#c23b22', 'FUTBOL', '#ffffff'], ['#f2c230', 'MATCH GOAL', '#18181c'],
                 ['#18181c', 'GOAL', '#f2c230'], ['#2e8b57', 'MATCH GOAL', '#ffffff']];
    let n = 0;
    const add = (x0, y0, x1, y1) => { const [col, text, ink] = ads[n++ % ads.length]; out.push({ x0, y0, x1, y1, col, text, ink, y: (y0 + y1) / 2 }); };
    // Banda lejana: un panel centrado en el medio campo, el que tapa el túnel de vestuarios.
    const xs = [TUNNEL.x - TUNNEL.w / 2];
    while (xs[0] > -E + 0.01) xs.unshift(Math.max(-E, xs[0] - P));
    while (xs[xs.length - 1] < L + E - 0.01) xs.push(Math.min(L + E, xs[xs.length - 1] + P));
    for (let i = 0; i < xs.length - 1; i++) {
      add(xs[i], -F, xs[i + 1], -F);
      if (Math.abs((xs[i] + xs[i + 1]) / 2 - TUNNEL.x) < 0.01) Object.assign(out[out.length - 1], { tunnel: true, y: -F - 0.12 });
    }
    for (let x = -E; x < L + E - 0.01; x += P) { add(x, W + N, Math.min(x + P, L + E), W + N); }      // banda cercana
    for (const gx of [-E, L + E]) for (let y = -F; y < W + N - 0.01; y += P) add(gx, y, gx, Math.min(y + P, W + N));   // fondos
    this._panels = out;
    return out;
  }

  boardPanel(b) {
    // La valla del túnel se aparta deslizándose por detrás de la de al lado.
    if (b.tunnel && this.tunnel.slide > 0) {
      const d = TUNNEL.w * easeInOut(this.tunnel.slide);
      b = { ...b, x0: b.x0 + d, x1: b.x1 + d, tunnel: false };
    }
    const c = this.ctx, H = WALLS.height;
    const a = this.P(b.x0, b.y0, 0), bb = this.P(b.x1, b.y1, 0), ct = this.P(b.x1, b.y1, H), d = this.P(b.x0, b.y0, H);
    const minX = Math.min(a[0], bb[0]), maxX = Math.max(a[0], bb[0]);
    if (maxX < -50 || minX > this.w + 50) return;
    c.beginPath();
    c.moveTo(snap(a[0]), snap(a[1])); c.lineTo(snap(bb[0]), snap(bb[1]));
    c.lineTo(snap(ct[0]), snap(ct[1])); c.lineTo(snap(d[0]), snap(d[1]));
    c.closePath();
    c.fillStyle = b.col; c.fill();
    // Borde superior más claro y sombra en el suelo.
    c.fillStyle = 'rgba(255,255,255,0.25)';
    c.beginPath(); c.moveTo(snap(d[0]), snap(d[1])); c.lineTo(snap(ct[0]), snap(ct[1]));
    c.lineTo(snap(ct[0]), snap(ct[1]) + PIXEL); c.lineTo(snap(d[0]), snap(d[1]) + PIXEL); c.closePath(); c.fill();
    // Texto, si cabe (en los paneles que se ven de frente).
    const h = Math.abs(((a[1] + bb[1]) - (d[1] + ct[1])) / 2), w = maxX - minX;
    const px = Math.max(1, Math.floor(h * 0.55 / 7));
    if (b.text && w > pixelTextWidth(b.text) * px * 1.2 && h > 8) {
      drawPixelText(c, b.text, (a[0] + bb[0] + ct[0] + d[0]) / 4, (a[1] + bb[1] + ct[1] + d[1]) / 4, px, b.ink, false);
    }
  }

  // ---------- Túnel de vestuarios ----------
  // En el centro de la banda lejana, detrás de la valla: dos pilares y un dintel de hormigón,
  // dos puertas metálicas que se abren hacia dentro y una rampa que baja hacia la oscuridad.
  // this.tunnel = { slide: 0..1 (valla apartada), doors: 0..1 (puertas abiertas) }

  quad(pts, fill) {
    const c = this.ctx;
    c.beginPath();
    pts.forEach(([x, y, z], i) => { const [sx, sy] = this.P(x, y, z); if (i) c.lineTo(snap(sx), snap(sy)); else c.moveTo(snap(sx), snap(sy)); });
    c.closePath(); c.fillStyle = fill; c.fill();
  }

  // Geometría del túnel en el mundo.
  tunnelGeo() {
    const T = TUNNEL, y0 = -WALLS.far - 0.25;
    return { T, y0, back: y0 - T.depth, x0: T.x - T.w / 2, x1: T.x + T.w / 2, ix0: T.x - T.w / 2 + T.wall, ix1: T.x + T.w / 2 - T.wall };
  }

  // Profundidad de la rampa en un punto (0 fuera del túnel, negativa dentro): los jugadores bajan.
  tunnelDrop(x, y) {
    const { T, y0, ix0, ix1 } = this.tunnelGeo();
    if (y >= y0 || x < ix0 - 0.3 || x > ix1 + 0.3) return 0;
    return -T.drop * Math.min(1, (y0 - y) / T.depth);
  }

  // Luz que recibe un jugador en el túnel: 1 en el campo, baja por la rampa como su suelo y,
  // pasada la puerta, se apaga del todo en poco más de un metro.
  tunnelLight(x, y) {
    const { T, y0, back, ix0, ix1 } = this.tunnelGeo();
    if (y >= y0 || x < ix0 - 0.3 || x > ix1 + 0.3) return 1;
    const t = Math.min(1, (y0 - y) / T.depth);
    const ramp = 1 - 0.68 * Math.pow(t, 0.8);                 // al pie de la puerta, ~1/3 de luz
    return y >= back ? ramp : Math.max(0, ramp * (1 - (back - y) / 1.3));
  }

  // Lo de detrás: rampa, muros, el pasillo oscuro y las puertas (que se abren hacia dentro).
  tunnelBack() {
    const { T, y0, back, x0, x1, ix0, ix1 } = this.tunnelGeo(), Dp = T.drop;
    const a = this.P(T.x, y0)[0];
    if (a < -this.w || a > this.w * 2) return;
    const grey = v => `rgb(${v},${v + 2},${v + 5})`;
    const zf = y => -Dp * Math.min(1, (y0 - y) / T.depth);     // altura del suelo de la rampa
    // Remate de hormigón a ras de suelo alrededor de la rampa.
    this.quad([[x0, y0, 0], [x1, y0, 0], [x1, back, 0], [x0, back, 0]], '#a3a69e');
    // Rampa: baja y se oscurece hacia las puertas.
    const n = 12;
    for (let i = 0; i < n; i++) {
      const ya = y0 - T.depth * i / n, yb = y0 - T.depth * (i + 1) / n, k = Math.pow(1 - i / n, 1.3);
      this.quad([[ix0, ya, zf(ya)], [ix1, ya, zf(ya)], [ix1, yb, zf(yb)], [ix0, yb, zf(yb)]], grey(Math.round(30 + 100 * k)));
    }
    // Caras interiores de los muros (del suelo de la rampa hasta el borde).
    for (let i = 0; i < n; i++) {
      const ya = y0 - T.depth * i / n, yb = y0 - T.depth * (i + 1) / n, k = Math.pow(1 - i / n, 1.1);
      const col = grey(Math.round(60 + 110 * k));
      for (const x of [ix0, ix1]) this.quad([[x, ya, zf(ya)], [x, yb, zf(yb)], [x, yb, 0], [x, ya, 0]], col);
    }
    // Bordes de los muros, un poco más altos que el césped.
    for (const [px0, px1] of [[x0, ix0], [ix1, x1]]) {
      this.quad([[px0, y0, 0.25], [px1, y0, 0.25], [px1, back, 0.25], [px0, back, 0.25]], '#eef0ea');
      this.quad([[px0, y0, 0], [px1, y0, 0], [px1, y0, 0.25], [px0, y0, 0.25]], '#c7c9c1');
    }
    // El pasillo, a oscuras, y las dos hojas de la puerta con bisagra en el marco.
    const fl = -Dp, D = T.doorH;
    this.quad([[ix0, back, fl], [ix1, back, fl], [ix1, back, fl + D], [ix0, back, fl + D]], '#08090a');
    const ang = easeInOut(this.tunnel.doors) * 1.5, hw = (ix1 - ix0) / 2;
    for (const [hx, sg] of [[ix0, 1], [ix1, -1]]) {
      const fx = hx + sg * hw * Math.cos(ang), fy = back - hw * Math.sin(ang);
      const lit = 1 - easeInOut(this.tunnel.doors) * 0.6;
      const at = (t, z) => [hx + (fx - hx) * t, back + (fy - back) * t, fl + z];
      const sh = c => `rgb(${c.map(v => Math.round(v * lit)).join(',')})`;
      this.quad([at(0, 0), at(1, 0), at(1, D), at(0, D)], sh([60, 92, 80]));
      this.quad([at(0.08, 0.95), at(0.92, 0.95), at(0.92, 1.05), at(0.08, 1.05)], sh([160, 180, 170]));
      this.quad([at(0.3, 1.35), at(0.7, 1.35), at(0.7, 1.75), at(0.3, 1.75)], sh([27, 39, 35]));
    }
  }

  // Lo de delante: la fachada bajo la grada con el marco de la puerta y el rótulo. Tapa a los que ya han entrado.
  tunnelFront() {
    const { T, back, x0, x1, ix0, ix1 } = this.tunnelGeo(), fl = -T.drop, D = T.doorH, top = T.height;
    const a = this.P(T.x, back)[0];
    if (a < -this.w || a > this.w * 2) return;
    const m = 0.9;     // la fachada sobresale a los lados
    this.quad([[x0 - m, back, fl], [ix0, back, fl], [ix0, back, top], [x0 - m, back, top]], '#d8dad2');
    this.quad([[ix1, back, fl], [x1 + m, back, fl], [x1 + m, back, top], [ix1, back, top]], '#d8dad2');
    this.quad([[ix0, back, fl + D], [ix1, back, fl + D], [ix1, back, top], [ix0, back, top]], '#d8dad2');
    // Marco de la puerta y remate superior.
    this.quad([[ix0 - 0.15, back, fl], [ix0, back, fl], [ix0, back, fl + D + 0.15], [ix0 - 0.15, back, fl + D + 0.15]], '#7d8a84');
    this.quad([[ix1, back, fl], [ix1 + 0.15, back, fl], [ix1 + 0.15, back, fl + D + 0.15], [ix1, back, fl + D + 0.15]], '#7d8a84');
    this.quad([[ix0 - 0.15, back, fl + D], [ix1 + 0.15, back, fl + D], [ix1 + 0.15, back, fl + D + 0.15], [ix0 - 0.15, back, fl + D + 0.15]], '#7d8a84');
    this.quad([[x0 - m, back, top], [x1 + m, back, top], [x1 + m, back - 0.5, top], [x0 - m, back - 0.5, top]], '#f2f3ee');
    const l = this.P(T.x, back, (fl + D + 0.15 + top) / 2), hgt = Math.abs(this.P(T.x, back, top)[1] - this.P(T.x, back, fl + D + 0.15)[1]);
    const px = Math.max(1, Math.floor(hgt * 0.55 / 7));
    if (hgt > 7) drawPixelText(this.ctx, 'VESTUARIOS', l[0], l[1], px, '#2a3a34', false);
  }

  // ---------- Porterías ----------

  goalPts(gx) {
    const o = gx < L / 2 ? -1 : 1;
    return {
      y1: CY - FIELD.goalWidth / 2, y2: CY + FIELD.goalWidth / 2,
      H: FIELD.goalHeight, bx: gx + o * FIELD.goalDepth,
      P: (x, y, z) => this.P(x, y, z).slice(0, 2),
    };
  }

  goalVisible(gx) {
    const [sx] = this.P(gx, CY);
    return sx > -this.w * 0.5 && sx < this.w * 1.5;
  }

  netQuad(a, b, d, e) {
    const c = this.ctx;
    c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.lineTo(...d); c.lineTo(...e); c.closePath();
    c.fill(); c.stroke();
  }

  goalBack(gx) {
    if (!this.goalVisible(gx)) return;
    const c = this.ctx;
    const { y1, y2, H, P, bx } = this.goalPts(gx);
    const hb = H * 0.8;
    c.fillStyle = 'rgba(255,255,255,0.13)';
    c.strokeStyle = 'rgba(255,255,255,0.4)';
    c.lineWidth = 1;
    // Fondo, techo y lateral lejano de la red.
    this.netQuad(P(bx, y1, 0), P(bx, y2, 0), P(bx, y2, hb), P(bx, y1, hb));
    this.netQuad(P(gx, y1, H), P(gx, y2, H), P(bx, y2, hb), P(bx, y1, hb));
    this.netQuad(P(gx, y1, 0), P(bx, y1, 0), P(bx, y1, hb), P(gx, y1, H));
    // Malla.
    c.beginPath();
    for (let i = 1; i < 10; i++) {
      const y = y1 + (y2 - y1) * i / 10;
      c.moveTo(...P(bx, y, 0)); c.lineTo(...P(bx, y, hb)); c.lineTo(...P(gx, y, H));
    }
    for (let i = 1; i < 5; i++) {
      const z = hb * i / 5;
      c.moveTo(...P(gx, y1, z * H / hb)); c.lineTo(...P(bx, y1, z)); c.lineTo(...P(bx, y2, z));
    }
    for (let i = 1; i < 4; i++) {
      const x = gx + (bx - gx) * i / 4;
      const z = H + (hb - H) * i / 4;
      c.moveTo(...P(x, y1, 0)); c.lineTo(...P(x, y1, z)); c.lineTo(...P(x, y2, z));
    }
    c.stroke();
    this.post(gx, y1);
  }

  goalFront(gx) {
    if (!this.goalVisible(gx)) return;
    const c = this.ctx;
    const { y1, y2, H, P, bx } = this.goalPts(gx);
    const hb = H * 0.8;
    c.fillStyle = 'rgba(255,255,255,0.1)';
    c.strokeStyle = 'rgba(255,255,255,0.4)';
    c.lineWidth = 1;
    this.netQuad(P(gx, y2, 0), P(bx, y2, 0), P(bx, y2, hb), P(gx, y2, H));
    c.beginPath();
    for (let i = 1; i < 4; i++) {
      const x = gx + (bx - gx) * i / 4;
      c.moveTo(...P(x, y2, 0)); c.lineTo(...P(x, y2, H + (hb - H) * i / 4));
    }
    c.stroke();
    this.post(gx, y2);
    // Larguero.
    const k = this.P(gx, CY)[2];
    c.strokeStyle = '#f4f4f4';
    c.lineWidth = Math.max(2, k * 0.12);
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(...P(gx, y1, H)); c.lineTo(...P(gx, y2, H)); c.stroke();
  }

  post(gx, y) {
    const c = this.ctx;
    const a = this.P(gx, y, 0), b = this.P(gx, y, FIELD.goalHeight);
    c.strokeStyle = '#f4f4f4';
    c.lineWidth = Math.max(2, a[2] * 0.12);
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
  }

  // ---------- Jugadores ----------

  player(p) {
    const c = this.ctx;
    const [x, y, u] = this.P(p.x, p.y);
    const m = SPRITE_H * PIXEL;
    if (x < -m || x > this.w + m || y < -m || y > this.h + m * 2) return;

    // Animación según la velocidad: quieto, andar (si existe el dibujo) o correr.
    // Los pasos avanzan con la distancia recorrida, así los pies no patinan:
    // STRIDE = metros que avanza el jugador en un ciclo completo de la animación (dos pasos).
    const speed = Math.hypot(p.vx, p.vy);
    const moving = p.state === 'normal' && speed > 0.6;
    let anim = 'quieto', bob = 0;
    // Portero quieto: su postura según el peligro, en cuanto existan esos dibujos en los sprites.
    const pose = p.isGK && { alerta: 'portero-alerta', tenso: 'portero-tenso' }[p.stance];
    if (pose && !moving && hasAnim(pose)) anim = pose;
    if (moving && hasAnim('andar') && speed < WALK_MAX) anim = 'andar';
    else if (moving && hasAnim('correr')) anim = 'correr';
    else if (moving) bob = Math.floor(p.anim / 0.95) % 2;
    // Caída (y levantarse, que es la misma animación al revés).
    const falling = hasAnim('caida') && (p.state === 'fallen' || (p.state === 'getup' && p.getUpFrom === 'fallen'));
    // Entrada al rival (y levantarse después), con su dibujo en las 8 direcciones.
    const tackling = hasAnim('entrada') && (p.state === 'slide' || (p.state === 'getup' && p.getUpFrom === 'slide'));
    // Estirada: aún sin dibujo propio, se gira el de lado.
    const tilted = !falling && !tackling && (p.state === 'slide' || p.state === 'fallen' || p.state === 'dive' || p.state === 'getup');
    const face = p.fx >= 0 ? 1 : -1;
    let dir, mirror, frame;
    if (falling) {
      anim = 'caida';
      // Si falta la dirección exacta se usa la del mismo lado (de momento solo hay NO y su espejo).
      dir = dirFor(p.fx, p.fy); mirror = false;
      if (!hasDir(anim, dir)) ({ dir, mirror } = pickDir(anim, face * 0.7, -0.7));
      const n = frameCount(anim, dir);
      if (p.state === 'fallen') frame = Math.min(n - 1, Math.floor(((p.fallTime || 1) - p.stateT) * (ANIM_FPS.caida || 14)));
      else {
        // Levantarse: sigue tumbado un momento y luego la caída al revés.
        const t = 1 - Math.max(0, p.stateT) / (p.getUpTime || 1);
        frame = t < 0.3 ? n - 1 : Math.max(0, n - 1 - Math.floor((t - 0.3) / 0.7 * n));
      }
    } else if (tackling) {
      anim = 'entrada';
      ({ dir, mirror } = pickDir(anim, p.fx, p.fy));
      frame = tackleFrame(p, dir);
    } else {
      ({ dir, mirror } = tilted ? pickDir(anim, face, 0) : pickDir(anim, p.fx, p.fy));
      frame = !moving
        ? Math.floor(performance.now() / 1000 * (ANIM_FPS[anim] || 2) + (p.index || 0) * 0.37)
        : Math.floor(p.anim / 1.6 / STRIDE[anim] * frameCount(anim, dir));
    }
    const spr = playerSprite(p.kit || kitFor(p.team, p.isGK), anim, dir, frame, p.number);

    // Pies en el punto del suelo, ajustados a píxel entero para que el pixel art no se emborrone.
    // Saltando, el dibujo sube (a la escala de los sprites) y la sombra se queda en el suelo.
    const drop = this.tunnelDrop(p.x, p.y);
    const lift = Math.round(((p.z || 0) + drop) * this.s0 / PIXEL) * PIXEL;
    // En la rampa del vestuario le llega menos luz; pasada la puerta se funde con la oscuridad.
    const light = this.tunnelLight(p.x, p.y);
    const bx = Math.round(x), by = Math.round(y) - bob * PIXEL - lift;
    // Linier: la bandera en la mano derecha (por detrás del cuerpo si esa mano queda detrás).
    const flag = p.isLinesman ? flagPose(p, spr, mirror) : null;
    if (flag?.behind) drawFlag(c, bx, by, flag, light);
    c.save();
    c.translate(bx, by);
    if (falling || tackling) { /* dibujo propio */ }
    else if (p.state === 'slide') c.rotate(-face * 1.2);
    else if (p.state === 'fallen') c.rotate(face * 1.45);
    else if (p.state === 'dive') { c.translate(0, -0.5 * u); c.rotate((p.vy > 0 ? 1 : -1) * face * 1.3); }
    else if (p.state === 'getup') {
      // Levantándose (aún sin dibujo propio): sigue tumbado un rato y luego se va incorporando.
      const base = p.getUpFrom === 'slide' ? -face * 1.2 : face * (p.getUpFrom === 'dive' ? 1.3 : 1.45);
      const t = 1 - Math.max(0, p.stateT) / (p.getUpTime || 1);
      c.rotate(base * (t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45));
    }
    if (mirror) c.scale(-1, 1);
    c.imageSmoothingEnabled = false;
    // Todos los jugadores con el mismo tamaño de píxel, estén cerca o lejos.
    const base = flag?.img || spr.canvas;
    const img = light < 1 ? shaded(base, light) : base;
    if (light > 0) c.drawImage(img, -spr.ax * PIXEL, -spr.ay * PIXEL, spr.canvas.width * PIXEL, spr.canvas.height * PIXEL);
    c.restore();
    if (flag && !flag.behind) drawFlag(c, bx, by, flag, light);

    // Tarjeta (amarilla o roja) encima de la cabeza del jugador amonestado durante unos segundos.
    if (p.cardT > 0) {
      const cw = 4 * PIXEL, ch = 6 * PIXEL;
      const cx = Math.round(x) - cw / 2, cy = Math.round(y) - lift - (SPRITE_H + 12) * PIXEL;
      c.fillStyle = '#1b1b1b';
      c.fillRect(cx - PIXEL, cy - PIXEL, cw + 2 * PIXEL, ch + 2 * PIXEL);
      c.fillStyle = p.card === 'red' ? '#e8332a' : '#ffd23f';
      c.fillRect(cx, cy, cw, ch);
    }

    // Cansancio: tres puntos encima de la cabeza (el jugador que manejas lo lleva en el aro del suelo).
    if (p.stamina !== undefined && !p.human && !this.inShow && p.state !== 'slide' && p.state !== 'fallen' && p.state !== 'dive') {
      const dots = FATIGUE_DOTS[p.fatigueLevel];
      const S = 2, G = 1, w = (3 * S + 2 * G) * PIXEL;
      const bx = snap(x - w / 2), by = snap(y - lift - (SPRITE_H + 3 + S) * PIXEL);
      // (El portero no se cansa: no los lleva.)
      c.fillStyle = 'rgba(0,0,0,0.45)';
      if (!p.isGK) c.fillRect(bx - PIXEL, by - PIXEL, w + 2 * PIXEL, (S + 2) * PIXEL);
      for (let i = 0; i < 3 && !p.isGK; i++) {
        c.fillStyle = FATIGUE_COLORS[dots[i]];
        c.fillRect(bx + i * (S + G) * PIXEL, by, S * PIXEL, S * PIXEL);
      }
      // La base de la tarjeta, a ras de la del recuadro de los puntos.
      if (isBooked(p)) bookedCard(c, bx + w + 2 * PIXEL, by + (S + 1 - CARD_H) * PIXEL);
    }
  }

  // Balón en píxeles: blanco, sin contorno, con volumen en grises (luz de arriba a la izquierda).
  // Balón en la mano de alguien (el árbitro al entrar y salir del vestuario): a la altura de la cadera,
  // a su lado, y con la misma luz que él junto al túnel.
  carriedBall(b, e) {
    const light = this.tunnelLight(e.x, e.y);
    if (light < 0.45) return;                        // a oscuras dentro del pasillo, no se ve
    const [x, y] = this.P(e.x, e.y);
    const lift = Math.round(this.tunnelDrop(e.x, e.y) * this.s0 / PIXEL) * PIXEL;
    const side = Math.abs(e.fx) > 0.7 ? e.fx * 4 : e.fy < 0 ? 6 : -6;   // mano derecha (o delante, de perfil)
    const at = [x + side * PIXEL, y - lift - SPRITE_H * 0.42 * PIXEL, this.P(e.x, e.y)[2]];
    this.ctx.globalAlpha = Math.min(1, (light - 0.45) / 0.3);
    this.ball(b, at);
    this.ctx.globalAlpha = 1;
  }

  ball(b, at = null) {
    const c = this.ctx;
    const [x, y, k] = at || this.P(b.x, b.y, b.z);
    if (!Number.isFinite(x + y + k)) return;
    const r = Math.min(30, Math.max(2.2, k * 0.16 / PIXEL));   // radio en píxeles gordos (más grande que el real, estilo arcade)
    const cx = Math.round(x / PIXEL), cy = Math.round(y / PIXEL - r);
    const n = Math.ceil(r);
    // Dirección en la que rueda, vista en pantalla (se recuerda la última si se para).
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0.3) { const dx = b.vx, dy = b.vy * this.st, l = Math.hypot(dx, dy) || 1; this.ballDir = [dx / l, dy / l]; }
    const [ux, uy] = this.ballDir || [1, 0];
    const cr = Math.cos(b.rot), sr = Math.sin(b.rot);
    for (let py = -n; py <= n; py++) for (let px = -n; px <= n; px++) {
      const qx = px / r, qy = py / r;
      const e = qx * qx + qy * qy;
      if (e > 0.94) continue;                               // sin píxeles sueltos en los extremos
      // Luz: más clara arriba a la izquierda, más oscura abajo a la derecha y en el borde.
      const lit = -0.55 * qx - 0.75 * qy + 0.35 * (1 - e);
      const shade = lit > 0.35 ? 0 : lit > -0.05 ? 1 : lit > -0.45 ? 2 : 3;
      // Punto de la esfera bajo este píxel, girado hacia atrás lo que ha rodado el balón:
      // si cae cerca de un parche, el píxel es gris.
      const qz = Math.sqrt(Math.max(0, 1 - e));
      const a = qx * ux + qy * uy, w = -qx * uy + qy * ux;   // a lo largo del movimiento / de lado
      const a2 = a * cr - qz * sr, z2 = a * sr + qz * cr;
      let patch = false;
      for (const [pa, pw, pz] of BALL_PATCHES) if (a2 * pa + w * pw + z2 * pz > 0.86) { patch = true; break; }
      c.fillStyle = (patch ? BALL_PATCH_GREYS : BALL_GREYS)[shade];
      c.fillRect((cx + px) * PIXEL, (cy + py) * PIXEL, PIXEL, PIXEL);
    }
  }

  // Aro del jugador que manejas, en el suelo. Dentro, su cansancio: verde, naranja o rojo
  // translúcido, en degradado de oscuro a claro, girando hacia donde corre (más rápido cuanto más corre).
  humanGround(h) {
    const c = this.ctx, p = h.player;
    const [x, y, u] = this.P(p.x, p.y);
    const R = 0.45;                                       // radio del aro en metros
    const rx = R * u, ry = Math.max(PIXEL * 1.5, Math.abs(this.P(p.x, p.y + R)[1] - this.P(p.x, p.y - R)[1]) / 2);
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - (h.ringT ?? now)); h.ringT = now;
    const sp = Math.hypot(p.vx, p.vy);
    h.ringRot = (h.ringRot || 0) + (p.fx >= 0 ? 1 : -1) * (1 + sp * 0.5) * dt;
    const [r, g, b] = RING_RGB[Math.min(2, Math.floor((p.fatigueLevel + 1) / 2))];
    const RX = rx / PIXEL, RY = ry / PIXEL, ox = x / PIXEL, oy = y / PIXEL;
    for (let j = Math.floor(oy - RY); j <= Math.ceil(oy + RY); j++) {
      for (let i = Math.floor(ox - RX); i <= Math.ceil(ox + RX); i++) {
        const qx = (i + 0.5 - ox) / RX, qy = (j + 0.5 - oy) / RY;
        if (qx * qx + qy * qy > 1) continue;
        // Degradado por ángulo en 4 escalones (pixel art), del tono oscuro al claro.
        let t = (Math.atan2(qy, qx) - h.ringRot) / (Math.PI * 2);
        t -= Math.floor(t);
        const k = 0.5 + 0.5 * (Math.floor(t * 4) / 3);
        c.fillStyle = `rgba(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)},0.5)`;
        c.fillRect(i * PIXEL, j * PIXEL, PIXEL, PIXEL);
      }
    }
    pixelEllipseRing(c, x, y, rx, ry, HUMAN_COLORS[h.id]);

  }

  // Línea de trayectoria del golpeo, punteada y en píxeles gordos, con los trazos avanzando hacia
  // delante. Amarilla en un pase o golpeo normal y roja si es un chut a puerta. En el alto, el arco en el
  // aire y su sombra en el suelo (así se lee la altura y dónde cae); en el raso, a ras de césped.
  // Los trazos se miden en metros del campo, así se ven más cortos a lo lejos (perspectiva).
  trajectoryLine({ pts, type, alpha, shot }) {
    const c = this.ctx, near = this.nearY;
    const P = pts.filter(q => q[1] < near);
    if (P.length < 2) return;
    const DASH = 0.55, GAP = 0.5, SPEED = 5;              // m de trazo, m de hueco, m/s de avance
    const period = DASH + GAP;
    const phase = (performance.now() / 1000 * SPEED) % period;
    const trace = (ground, color, w) => {
      c.fillStyle = color;
      let prev = null, dist = 0;
      for (const [x, y, z] of P) {
        const [sx, sy] = this.P(x, y, ground ? 0 : z);
        if (!Number.isFinite(sx + sy)) { prev = null; continue; }
        if (prev) {
          const segLen = Math.hypot(x - prev[2], y - prev[3], ground ? 0 : z - prev[4]);
          // Como mucho unos cientos de píxeles por tramo: un punto disparatado no puede colgar el dibujo.
          const n = Math.min(800, Math.max(1, Math.ceil(Math.max(Math.abs(sx - prev[0]), Math.abs(sy - prev[1])) / PIXEL)));
          for (let i = 1; i <= n; i++) {
            const t = i / n;
            // ¿Este punto cae en un trazo o en un hueco? (el patrón avanza con el tiempo)
            const along = dist + segLen * t - phase;
            if (((along % period) + period) % period > DASH) continue;
            c.fillRect(snap(prev[0] + (sx - prev[0]) * t), snap(prev[1] + (sy - prev[1]) * t), w * PIXEL, w * PIXEL);
          }
          dist += segLen;
        }
        prev = [sx, sy, x, y, z];
      }
    };
    const [r, g, b] = shot ? [255, 59, 48] : [255, 210, 63];
    const col = a => `rgba(${r},${g},${b},${(a * alpha).toFixed(3)})`;
    const airborne = P.some(q => q[2] > 0.3);
    if (type === 'loft' || airborne) trace(true, `rgba(0,0,0,${(0.3 * alpha).toFixed(3)})`, 1);   // sombra en el suelo
    trace(false, col(0.65), 2);
    // Cruz donde se para o cae.
    const [ex, ey] = this.P(P[P.length - 1][0], P[P.length - 1][1], 0);
    c.fillStyle = col(0.65);
    for (const [dx, dy] of [[0, 0], [-1, -1], [1, 1], [-1, 1], [1, -1], [-2, -2], [2, 2], [-2, 2], [2, -2]]) {
      c.fillRect(snap(ex) + dx * PIXEL, snap(ey) + dy * PIXEL, PIXEL, PIXEL);
    }
  }

  // Encima de la cabeza del jugador que manejas: el medidor de fuerza.
  humanMarker(h) {
    const c = this.ctx, p = h.player;
    const [x, y] = this.P(p.x, p.y);

    // Tu portero: un punto verde gordo encima de la cabeza, para que se vea que ahora lo llevas tú.
    // (En el suelo o estirándose, el punto baja con él.) El medidor, solo si tiene el balón.
    let up = 0;
    if (p.isGK) {
      const low = p.state === 'dive' || p.state === 'getup' || p.state === 'fallen';
      const z = Math.round((p.z || 0) * this.s0 / PIXEL) * PIXEL;
      edgedDisc(c, x, y - z - ((low ? SPRITE_H * 0.55 : SPRITE_H) + 8) * PIXEL, 9, KEEPER_DOT, KEEPER_DOT_EDGE);
      if (!p.hasBall) return;
      up = 12;
    }

    // Medidor: 8 rayitas verticales que se encienden de izquierda a derecha (flojo → fuerte).
    // En automático va y viene solo; manteniendo el botón lo cargas tú y se subraya en blanco.
    const m = h.meter;
    const N = 8, TW = 1, GAP = 1, TH = 7;                 // en píxeles de dibujo
    const w = (N * TW + (N - 1) * GAP) * PIXEL;
    const lift = Math.round((p.z || 0) * this.s0 / PIXEL) * PIXEL;
    const bx = snap(x - w / 2), by = snap(y - lift - (SPRITE_H + 4 + TH + up) * PIXEL);
    let lit = Math.round(m.value * N);
    if (m.value > 0.02) lit = Math.max(1, lit);
    for (let i = 0; i < N; i++) {
      c.fillStyle = i < lit ? METER_COLORS[i] : 'rgba(0,0,0,0.35)';
      c.fillRect(bx + i * (TW + GAP) * PIXEL, by, TW * PIXEL, TH * PIXEL);
    }
    if (m.manual) {
      c.fillStyle = '#ffffff';
      c.fillRect(bx, by + (TH + 1) * PIXEL, w, PIXEL);
    }

    // Amonestado: su tarjeta, pegada a la derecha del medidor y centrada con él.
    const booked = isBooked(p);
    if (booked) bookedCard(c, bx + w + PIXEL, by + Math.floor((TH - CARD_H) / 2) * PIXEL);

    // En posición de chutar a puerta (cerca y encarando la portería): un círculo rojo de píxeles,
    // como la línea del chut, a la derecha del medidor (y de la tarjeta, si la lleva). Se apaga en
    // cuanto sale del ángulo o de la
    // distancia de tiro (o sigue encendido mientras espera un chut ya pulsado).
    if (h.canShoot || h.press?.shot || h.queued?.shot) {
      const S = 5;                                        // diámetro en píxeles de dibujo (centrado con el medidor)
      const cx = bx + w + (2 + (booked ? CARD_W + 1 : 0)) * PIXEL + (S * PIXEL) / 2, cy = by + (TH * PIXEL) / 2;
      edgedDisc(c, cx, cy, S, 'rgb(255,59,48)', 'rgb(22,62,26)');
    }
  }

  // ---------- Indicadores en los bordes ----------

  // Jugadores fuera de cámara: un triángulo de píxeles gordos del color de la camiseta en el borde
  // de la pantalla por el que quedan fuera (izquierda, derecha, arriba o abajo), apuntando hacia
  // donde mira el jugador. En los laterales va a su altura en pantalla; arriba y abajo, a su x.
  // Cuanto más cerca está el jugador de entrar en pantalla, más se separa el triángulo del borde
  // (hacia dentro) y algo más grande se hace. Cuando el jugador empieza a asomar, el triángulo
  // se desliza hacia él y se desvanece hasta fundirse con el sprite.
  // ---------- Ayudas de desarrollo ----------

  // Zonas de responsabilidad: cada jugador de campo cubre un bloque de casillas, pintado en el color
  // de su equipo y semitransparente (donde se solapan, se ve más intenso). Las casillas con más de
  // dos jugadores llevan borde rojo. Un punto marca el sitio de cada uno en la formación.
  zoneOverlay(match, humans) {
    const mine = humans.find(h => h.player)?.player.team || match.home;
    const team = this.devZones === 'rival' ? mine.opponent : mine;
    if (!team) return;
    const c = this.ctx, near = this.nearY - 0.05;
    const areas = teamAreas(team, match);
    const rect = (r, fill) => {
      const y0 = Math.min(r.y0, near), y1 = Math.min(r.y1, near);
      if (y1 <= y0) return false;
      this.poly([[r.x0, y0], [r.x1, y0], [r.x1, y1], [r.x0, y1]], fill);
      return true;
    };
    c.save();
    c.globalAlpha = 0.2;
    for (const a of areas) rect(cellRect(a.c0, a.r0, a.c1, a.r1), team.color.shirt);
    // Rejilla y casillas con demasiados jugadores.
    c.globalAlpha = 1;
    c.lineWidth = Math.max(1, this.px * 0.5);
    const n = coverage(areas);
    for (let r = 0; r < ZONES.rows; r++) for (let col = 0; col < ZONES.cols; col++) {
      if (!rect(cellRect(col, r, col, r))) continue;
      c.strokeStyle = n[r][col] > 2 ? 'rgba(255,60,60,0.9)' : 'rgba(255,255,255,0.35)';
      c.stroke();
    }
    // Sitio de cada jugador en la formación.
    for (const a of areas) {
      if (a.home.y > near) continue;
      const [sx, sy, k] = this.P(a.home.x, a.home.y);
      // Con el número del jugador que ocupa ese sitio (el dorsal).
      const s = Math.max(5, k * 0.5);
      c.fillStyle = team.color.shirt; c.strokeStyle = '#fff';
      c.fillRect(sx - s / 2, sy - s / 2, s, s); c.strokeRect(sx - s / 2, sy - s / 2, s, s);
      c.fillStyle = '#fff';
      c.font = `${Math.max(5, Math.round(s * 0.6))}px 'Pixel Code', monospace`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(a.player.number), sx, sy + 0.5);
    }
    c.restore();
  }

  // Radar: referencia de a quién puedes pasar entre los que no se ven.
  //  - Tu equipo: hasta 3 flechas con dorsal, para los compañeros más cercanos a ti (la primera, grande).
  //    Cada compañero que ya se ve en pantalla quita una, empezando por la grande; con 3 a la vista,
  //    solo puntos. El resto de compañeros, puntos pequeños.
  //  - El rival: solo puntos, y grande el del más cercano a ti.
  // Con dos personas en equipos distintos, los dos equipos llevan flechas. Sin nadie jugando,
  // «tu equipo» es el que tiene (o tuvo el último) el balón.
  // Rellena d.role: 'big' | 'small' (flechas), 'near' | 'dot' (puntos) o 'me' (el jugador que manejas).
  radarRoles(match, dots, seen) {
    const mem = this.radar ??= { arrows: new Set(), near: new Set(), team: null };
    const humans = match.humans || [];
    if (match.ball.owner) mem.team = match.ball.owner.team;
    const mine = new Set(humans.map(h => h.team));
    if (!mine.size) mine.add(mem.team || match.home);
    const STICKY = 2;                             // metros de ventaja del que ya estaba elegido, para que no parpadee
    const arrows = new Set(), near = new Set();
    for (const team of [match.home, match.away]) {
      const own = mine.has(team);
      // Desde quién se mide: tu jugador; sin nadie jugando, el que lleva el balón.
      const h = humans.filter(x => x.player && x.team === team);
      const me = (h.find(x => x.player === match.ball.owner) || h[0])?.player;
      const ref = me || (!own && humans.find(x => x.player)?.player) || match.ball.owner || match.ball;
      const prev = own ? mem.arrows : mem.near;
      const dist = d => Math.hypot(d.p.x - ref.x, d.p.y - ref.y) - (prev.has(d.p) ? STICKY : 0);
      const list = [];
      for (const d of dots) {
        if (d.p.team !== team) continue;
        d.role = d.p.human ? 'me' : 'dot';
        // El que ya asoma cuenta como visible: su indicador se queda como estaba mientras se funde.
        if (!d.p.human && d.p !== ref && !seen.has(d.p)) list.push(d);
      }
      list.sort((a, z) => dist(a) - dist(z));
      if (own) {
        let visible = 0;
        for (const p of seen) if (p.team === team && p !== ref && !p.human) visible++;
        const roles = ['big', 'small', 'small'].slice(visible);
        roles.forEach((role, i) => { if (list[i]) { list[i].role = role; arrows.add(list[i].p); } });
      } else if (list[0]) { list[0].role = 'near'; near.add(list[0].p); }
    }
    mem.arrows = arrows; mem.near = near;
  }

  edgeDots(match) {
    const c = this.ctx;
    const APPROACH = 25;                          // metros fuera de pantalla a los que el indicador empieza a acercarse
    // Tamaño en píxeles de dibujo y separación mínima del borde (0 pegado, 1 lo más adentro) de cada tipo.
    const SIZE = { big: 16, small: 10, me: 10, near: 8, dot: 4 };
    const IN = { big: 0.7, small: 0.4, me: 0.4, near: 0.2, dot: 0 };
    const LABEL = 9 * PIXEL;                      // alto que ocupa el dorsal con su hueco
    const EDGE = 4 * PIXEL, INSET = 34 * PIXEL;   // separación del borde: lejos / a punto de entrar (hacia tu jugador)
    const GROW = 0.7;                             // curva: < 1 hace crecer antes a las de distancia media
    const dots = [];
    const seen = new Set(), wasSeen = this.radarSeen;   // jugadores que ya se ven en pantalla
    for (const p of match.players) {
      if (p.hidden || this.inShow) continue;            // en la escena del túnel, sin flechas
      const [sx, sy, k] = this.P(p.x, Math.min(p.y, this.nearY), PLAYER.height / 2);
      const hw = 0.5 * k, hh = 0.5 * PLAYER.height * k;   // medio ancho y medio alto del sprite
      // Px que le faltan al sprite para empezar a asomar por cada borde (negativo: ya asoma),
      // y cuánto mide el sprite en esa dirección (para el desvanecido).
      const sides = [
        ['L', -(sx + hw), 2 * hw], ['R', sx - hw - this.w, 2 * hw],
        ['T', -(sy + hh), 2 * hh], ['B', sy - hh - this.h, 2 * hh],
      ];
      // El borde por el que más fuera está; si el sprite ya está entero dentro, no hay triángulo.
      let [side, off, span] = sides[0];
      for (const s of sides) if (s[1] / s[2] > off / span) [side, off, span] = s;
      // Se da por visible con medio cuerpo dentro (y deja de estarlo cuando apenas asoma).
      if (off <= -span * (wasSeen?.has(p) ? 0.2 : 0.5)) seen.add(p);
      if (off <= -span) continue;
      const t = off > 0 ? Math.max(0, Math.min(1, 1 - off / k / APPROACH)) : 1;   // 0 lejos, 1 a punto de entrar
      const fade = off > 0 ? 0 : Math.min(1, -off / span);                         // 0 → 1 mientras asoma
      dots.push({ p, side, sx, sy, t, fade });
    }
    this.radarSeen = seen;
    this.radarRoles(match, dots, seen);
    dots.sort((a, z) => SIZE[a.role] - SIZE[z.role]);   // los grandes encima
    // Los cambios de tamaño son graduales.
    const now = performance.now(), ease = 1 - Math.exp(-Math.min(100, now - (this.radarT ?? now)) / 90);
    this.radarT = now;
    const sizes = this.radarN ??= new WeakMap();
    const hud = this.hudBox;
    // 1) Tamaño y sitio de cada flecha junto a su borde.
    for (const d of dots) {
      const g = Math.pow(d.t, GROW);
      const was = sizes.get(d.p) || { n: SIZE[d.role], in: IN[d.role] };
      const cur = { n: was.n + (SIZE[d.role] - was.n) * ease, in: was.in + (IN[d.role] - was.in) * ease };
      sizes.set(d.p, cur);
      d.arrow = d.role === 'big' || d.role === 'small' || d.role === 'me';
      d.label = d.role === 'big' || d.role === 'small' ? String(d.p.number) : '';
      d.n = Math.round(cur.n);
      d.r = d.n * PIXEL / 2;
      const inset = EDGE + (INSET - EDGE) * Math.max(g, cur.in);
      if (d.side === 'L') { d.ex = inset + d.r; d.ey = d.sy; }
      else if (d.side === 'R') { d.ex = this.w - inset - d.r; d.ey = d.sy; }
      else if (d.side === 'B') { d.ex = d.sx; d.ey = this.h - inset - d.r; }
      else { d.ex = d.sx; d.ey = inset + d.r; }
    }
    // 2) Si dos flechas del mismo borde se pisan, se separan a lo largo del borde
    //    (con un hueco de un píxel gordo entre sus contornos), para que se vea cada una.
    const SEP = 3 * PIXEL;                        // contorno de las dos + hueco
    const clampAlong = d => {
      const vertical = d.side === 'L' || d.side === 'R';
      const lim = (vertical ? this.h : this.w) - EDGE - d.r;
      if (vertical) d.ey = Math.max(EDGE + d.r, Math.min(lim, d.ey));
      else d.ex = Math.max(EDGE + d.r, Math.min(lim, d.ex));
    };
    for (const d of dots) clampAlong(d);
    for (let it = 0; it < 6; it++) {
      let moved = false;
      for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) {
        const a = dots[i], z = dots[j];
        if (a.side !== z.side) continue;
        const needX = a.r + z.r + SEP, needY = needX + (a.label || z.label ? LABEL : 0);
        if (Math.abs(a.ex - z.ex) >= needX || Math.abs(a.ey - z.ey) >= needY) continue;
        const vertical = a.side === 'L' || a.side === 'R';
        const ka = vertical ? 'ey' : 'ex';
        const gap = (vertical ? needY : needX) - Math.abs(a[ka] - z[ka]);
        const dir = a[ka] < z[ka] || (a[ka] === z[ka] && i < j) ? -1 : 1;
        a[ka] += dir * gap / 2; z[ka] -= dir * gap / 2;
        clampAlong(a); clampAlong(z);
        moved = true;
      }
      if (!moved) break;
    }
    // Arriba, la que cae bajo el marcador se coloca por debajo de él.
    for (const d of dots) if (d.side === 'T' && hud && d.ex + d.r > hud.x0 && d.ex - d.r < hud.x1) d.ey += hud.bottom;
    // 3) Dibujo: contorno del color de la camiseta más claro, para que resalte del césped.
    for (const { p, sx, sy, fade, n, r, ex, ey, arrow, label } of dots) {
      // Al asomar, se desliza hacia el jugador.
      const x = snap(ex + (sx - ex) * fade - r);
      const y = snap(ey + (sy - ey) * fade - r);
      c.globalAlpha = 1 - fade;
      // Dirección en pantalla hacia la que mira (la profundidad se ve acortada por la inclinación).
      const dx = p.fx, dy = p.fy * this.st;
      const shirt = p.team.color.shirt;
      if (!arrow) {
        pixelDisc(c, x, y, n, lighten(shirt, 0.5), 1);
        pixelDisc(c, x, y, n, shirt, 0);
        continue;
      }
      if (p.human) pixelTriangle(c, x, y, n, dx, dy, HUMAN_COLORS[p.human.id] || '#ffd23f', 2, true);
      pixelTriangle(c, x, y, n, dx, dy, lighten(shirt, 0.5), 1, true);
      pixelTriangle(c, x, y, n, dx, dy, shirt, 0);
      if (!label) continue;
      // Dorsal encima de la flecha (debajo si arriba no cabe o lo taparía el marcador).
      const lx = x + r, above = y - 6 * PIXEL;
      const top = hud && lx + 7 * PIXEL > hud.x0 && lx - 7 * PIXEL < hud.x1 ? hud.bottom : 0;
      const ly = above - 5 * PIXEL >= top ? above : y + 2 * r + 6 * PIXEL;
      for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) drawPixelText(c, label, lx + ox * PIXEL, ly + oy * PIXEL, PIXEL, '#16341a', false, 'pixel');
      drawPixelText(c, label, lx, ly, PIXEL, '#fff', false, 'pixel');
    }
    c.globalAlpha = 1;
  }

  // ---------- Marcador ----------

  // Marcador pequeño arriba a la derecha: color y 3 letras de cada equipo, resultado y minuto en amarillo.
  // Al tocarlo se abren debajo las estrategias (formación y mentalidad); las de tu equipo se cambian
  // con un desplegable sin parar el partido. Las zonas que se pueden tocar quedan en this.hudHits.
  hud(match, humans) {
    const c = this.ctx;
    const s = 2;                                                // tamaño de píxel de las letras
    const Y = '#ffd23f';
    const W = t => pixelTextWidth(t) * s;
    const m = 7 * PIXEL, pad = 4 * s, gap = 3 * s, sw = 3 * s, rowH = 11 * s;
    const [h, a] = [match.home, match.away];
    const ab = t => t.name.slice(0, 3).toUpperCase();
    const ui = this.board ??= { open: false, drop: null, t: 0 };
    const now = performance.now();
    if (ui.open && now - ui.t > BOARD_IDLE) { ui.open = false; ui.drop = null; }   // se cierra solo
    const hits = this.hudHits = [];
    const mine = new Set(humans.map(x => x.team));

    // Ancho: el mayor entre el marcador y el panel de estrategias (los dos iguales, alineados a la derecha).
    const min = match.training ? 'ENTRENO' : `${match.minute}'`;
    const parts = [[ab(h), '#fff'], [`${h.score}-${a.score}`, Y], [ab(a), '#fff']];
    const boardW = sw + gap + W(parts[0][0]) + gap * 2 + W(parts[1][0]) + gap * 2 + W(parts[2][0]) + gap + sw + gap * 3 + W(min);
    const fW = Math.max(...Object.keys(FORMATIONS).map(W)), mW = Math.max(...Object.values(MENTALITIES).map(v => W(v.label.toUpperCase())));
    const arrow = 7 * s;
    const tacW = sw + gap * 2 + fW + arrow + gap * 2 + mW + arrow;
    const w = snap(Math.max(boardW, tacW) + pad * 2);
    const x0 = snap(this.w - m - w), y0 = m;

    // Marcador.
    pixelPanel(c, x0, y0, w, rowH, 'rgba(10,14,20,0.8)');
    const cy = y0 + rowH / 2;
    let x = snap(x0 + (w - boardW) / 2);
    c.fillStyle = h.color.shirt; c.fillRect(x, snap(cy - 3.5 * s), sw, 7 * s); x += sw + gap;
    parts.forEach(([t, col], i) => { drawPixelText(c, t, x + W(t) / 2, cy, s, col, false); x += W(t) + (i < 2 ? gap * 2 : gap); });
    c.fillStyle = a.color.shirt; c.fillRect(x, snap(cy - 3.5 * s), sw, 7 * s); x += sw + gap * 3;
    drawPixelText(c, min, x + W(min) / 2, cy, s, Y, false);
    hits.push({ x: x0, y: y0, w, h: rowH, act: 'board' });
    this.hudBase = y0 + rowH;
    let bottom = y0 + rowH;

    if (ui.open) {
      const py0 = bottom + 2 * PIXEL, ph = rowH * 2 + 2 * s;
      pixelPanel(c, x0, py0, w, ph, 'rgba(10,14,20,0.8)');
      hits.push({ x: x0, y: py0, w, h: ph, act: 'panel' });
      let dropBox = null;
      [h, a].forEach((t, i) => {
        const edit = mine.has(t);
        const ry = py0 + s + i * rowH, rcy = ry + rowH / 2, col = edit ? '#fff' : 'rgba(255,255,255,0.45)';
        if (edit) { c.fillStyle = 'rgba(255,210,63,0.16)'; c.fillRect(x0 + PIXEL, ry, w - 2 * PIXEL, rowH); }
        let x = x0 + pad;
        c.fillStyle = t.color.shirt; c.fillRect(x, snap(rcy - 3.5 * s), sw, 7 * s); x += sw + gap * 2;
        const fields = [
          ['formation', t.formation, fW, Object.keys(FORMATIONS).map(k => [k, k])],
          ['mentality', t.tactic.label.toUpperCase(), mW, Object.entries(MENTALITIES).map(([k, v]) => [k, v.label.toUpperCase()])],
        ];
        for (const [key, label, fw, opts] of fields) {
          drawPixelText(c, label, x + W(label) / 2, rcy, s, col, false);
          if (edit) {
            triangleDown(c, x + W(label) + 2 * s, snap(rcy - 1.5 * s), s, Y);
            hits.push({ x: x - gap, y: ry, w: fw + arrow + gap * 2, h: rowH, act: 'drop', team: t, key });
            if (ui.drop && ui.drop.team === t && ui.drop.key === key) dropBox = { x, team: t, key, opts, fw, cur: key === 'formation' ? t.formation : t.mentality };
          }
          x += fw + arrow + gap * 2;
        }
      });
      bottom = py0 + ph;
      if (dropBox) {
        // Desplegable abierto, bajo el panel, con la opción actual en amarillo.
        const { opts, fw, team, key, cur } = dropBox;
        const dw = snap(fw + pad * 2), dh = opts.length * rowH + 2 * s;
        const dx = snap(Math.min(dropBox.x - pad, this.w - m - dw)), dy = snap(bottom + 2 * PIXEL);
        pixelPanel(c, dx, dy, dw, dh, 'rgba(10,14,20,0.92)');
        opts.forEach(([value, label], k) => {
          const oy = dy + s + k * rowH, sel = value === cur;
          if (sel) { c.fillStyle = Y; c.fillRect(dx + PIXEL, oy, dw - 2 * PIXEL, rowH); }
          drawPixelText(c, label, dx + pad + W(label) / 2, oy + rowH / 2, s, sel ? '#10161e' : '#fff', false);
          hits.push({ x: dx, y: oy, w: dw, h: rowH, act: 'pick', team, key, value });
        });
        bottom = dy + dh;
      }
    }
    // Zona que ocupa el marcador: los triángulos de arriba se ponen por debajo (ver edgeDots).
    this.hudBox = { x0, x1: this.w, bottom };

    // Te toca sacar: el nombre del saque, fijo hasta que golpees (si no, parece que el juego se ha
    // parado). Sin instrucciones debajo: taparían el medidor de fuerza de quien saca.
    const taker = humans.find(h => h.mustTakeRestart);
    if (taker && match.messageT <= 0 && match.state !== 'goal') {
      const title = match.restartName || 'Saque';
      const px0 = Math.min(PIXEL * 3, Math.floor(this.w * 0.92 / pixelTextWidth(title)));
      drawPixelText(c, title, this.w / 2, this.h * 0.3, px0, '#f4f4ec');
    }

    if (match.messageT > 0) {
      // Mensajes en letras de píxeles gordos, sin contorno. Se encogen si no caben.
      const goal = match.state === 'goal';
      const fit = px => Math.min(px, Math.floor(this.w * 0.92 / pixelTextWidth(match.message)));
      const px = fit(goal ? PIXEL * 6 : PIXEL * 3);
      drawPixelText(c, match.message, this.w / 2, this.h * 0.3, px, goal ? '#ffd23f' : '#f4f4ec');
    }
    // Escena del túnel, o balón parado: se puede saltar.
    const tunnel = match.tunnelShow && !match.tunnelShow.done && match.tunnelShow.skipT == null;
    if ((tunnel || match.canSkipOut) && match.humans.length) {
      const t = tunnel ? 'Pulsa espacio o toca para saltar' : 'Pulsa un botón para saltar';
      const px = Math.min(PIXEL * 1.5, Math.floor(this.w * 0.92 / pixelTextWidth(t, 'pixel')));
      drawPixelText(c, t, this.w / 2, this.h - 12 * px, px, 'rgba(244,244,236,0.8)', true, 'pixel');
    }
  }

  // Toque o clic en (x, y) px CSS. Devuelve true si era del marcador (y entonces no hace nada más),
  // y como mucho un cambio para el equipo: { team, key, value }.
  hudTap(x, y) {
    const ui = this.board ??= { open: false, drop: null, t: 0 };
    const hit = [...(this.hudHits || [])].reverse().find(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    ui.t = performance.now();
    if (!hit) {
      if (!ui.open) return { used: false };
      ui.open = false; ui.drop = null;                 // tocar fuera lo cierra todo
      return { used: true };
    }
    if (hit.act === 'board') { ui.open = !ui.open; ui.drop = null; }
    else if (hit.act === 'drop') ui.drop = ui.drop && ui.drop.team === hit.team && ui.drop.key === hit.key ? null : { team: hit.team, key: hit.key };
    else if (hit.act === 'pick') { ui.drop = null; return { used: true, change: { team: hit.team, key: hit.key, value: hit.value } }; }
    else ui.drop = null;                               // en el panel, fuera de un desplegable
    return { used: true };
  }

  // ¿Hay algo que tocar en (x, y)? (para poner el cursor de mano en el Mac)
  hudHover(x, y) {
    return (this.hudHits || []).some(r => r.act !== 'panel' && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  }
}

// Segundos sin tocar el panel de estrategias antes de que se cierre solo (en ms).
const BOARD_IDLE = 6000;

// Flechita de desplegable (▼) de 5 píxeles de ancho, de tamaño s.
function triangleDown(c, x, y, s, color) {
  c.fillStyle = color;
  for (let i = 0; i < 3; i++) c.fillRect(x + i * s, y + i * s, (5 - 2 * i) * s, s);
}

// Ajusta una coordenada de pantalla a la rejilla de píxeles gordos.
const snap = v => Math.round(v / PIXEL) * PIXEL;

// Tarjeta amarilla pequeña del jugador amonestado, a la derecha de sus marcadores (fuerza o
// cansancio) todo el partido. No sale mientras se enseña la grande encima de la cabeza.
// Disco de píxeles de diámetro d (5 o 7) con borde: ancho de cada fila.
const DISC_ROWS = { 5: [3, 5, 5, 5, 3], 7: [3, 5, 7, 7, 7, 5, 3], 9: [5, 7, 9, 9, 9, 9, 9, 7, 5], 11: [5, 7, 9, 11, 11, 11, 11, 11, 9, 7, 5] };
function edgedDisc(c, x, y, d, fill, edge) {
  for (const [n, color] of [[d + 2, edge], [d, fill]]) {
    c.fillStyle = color;
    DISC_ROWS[n].forEach((w, j) => c.fillRect(snap(x - (w * PIXEL) / 2), snap(y - (n * PIXEL) / 2) + j * PIXEL, w * PIXEL, PIXEL));
  }
}
const KEEPER_DOT = '#3ddc84', KEEPER_DOT_EDGE = 'rgb(10,48,22)';

const CARD_W = 4, CARD_H = 5;                             // con el contorno, en píxeles de dibujo
const isBooked = p => p.yellows === 1 && !(p.cardT > 0);
function bookedCard(c, x, y) {
  c.fillStyle = '#1b1b1b';
  c.fillRect(x, y, CARD_W * PIXEL, CARD_H * PIXEL);
  c.fillStyle = '#ffd23f';
  c.fillRect(x + PIXEL, y + PIXEL, (CARD_W - 2) * PIXEL, (CARD_H - 2) * PIXEL);
}

// ---------- Bandera del linier ----------
// La lleva siempre en la mano derecha: bajada, junto a la pierna; levantada (fuera de juego, falta o
// balón fuera por la banda), con el brazo estirado por encima de la cabeza. En pantalla, la mano
// derecha queda a la izquierda si mira a la cámara y a la derecha si está de espaldas; de perfil,
// delante o detrás del cuerpo.
const FLAG_A = '#ffd23f', FLAG_B = '#e8432e', FLAG_POLE = '#d9d9d9', CUFF = '#f2f2f2';
const armless = new WeakMap();      // sprite → { [lado]: copia sin el brazo derecho colgando, skin }

function flagPose(p, spr, mirror) {
  const W = spr.canvas.width, up = p.flagT > 0;
  const rx = -p.fy, ry = p.fx;                    // hacia dónde queda su mano derecha (x pantalla, hacia la cámara)
  const front = Math.abs(rx) >= 0.5 && W >= 18;   // de frente o de espaldas: la mano a un lado
  const side = front ? Math.sign(rx) : 0;
  // Columna (en píxeles de dibujo, desde el centro) donde empieza el brazo de 3 de ancho.
  // De perfil, el brazo levantado va justo por detrás de la cabeza (si no, le tapa la cara).
  const fs = Math.sign(p.fx || 1);
  const armX = front ? (side < 0 ? -spr.ax : W - spr.ax - 3) : up ? (fs > 0 ? -7 : 4) : -1 + fs;
  let cache = armless.get(spr.canvas);
  if (!cache) cache = { skin: skinOf(spr.canvas) }, armless.set(spr.canvas, cache);
  let img = null;
  if (up && front) {
    // Sin el antebrazo que cuelga (filas 26–37 del dibujo): ahora está levantado.
    const key = side * (mirror ? -1 : 1);
    img = cache[key];
    if (!img) {
      img = document.createElement('canvas');
      img.width = W; img.height = spr.canvas.height;
      const g = img.getContext('2d');
      g.drawImage(spr.canvas, 0, 0);
      const x0 = key < 0 ? 0 : W - 4;
      g.clearRect(x0, 26, 4, 12);
      cache[key] = img;
    }
  }
  return { up, side, armX, out: side || -Math.sign(p.fx || 1), behind: !front && ry < 0, img, skin: cache.skin };
}

// Color de piel del dibujo: el tono claro y cálido más repetido (cara, brazos).
function skinOf(cv) {
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, n = new Map();
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (d[i + 3] && r > 180 && g > 130 && b > 90 && r > g && g > b) { const k = `rgb(${r},${g},${b})`; n.set(k, (n.get(k) || 0) + 1); }
  }
  let best = '#e8b796', bn = 0;
  for (const [k, v] of n) if (v > bn) { best = k; bn = v; }
  return best;
}

function drawFlag(c, bx, by, f, light) {
  if (light <= 0) return;
  const P = PIXEL, px = (dx, dy, w, h, col) => { c.fillStyle = col; c.fillRect(bx + dx * P, by + dy * P, w * P, h * P); };
  const a = f.armX, mid = a + 1;
  // Tela de cuadros: w × h píxeles, desde la columna x0 hacia fuera (dir), con cuadros de 2.
  const cloth = (x0, dir, top, w, h) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x0 + dir * i, top + j, 1, 1, ((i >> 1) + (j >> 1)) & 1 ? FLAG_A : FLAG_B);
  };
  c.save();
  if (light < 1) c.globalAlpha = light;
  if (f.up) {
    // Brazo estirado hacia arriba: manga, puño blanco, brazo y mano; encima, el palo y la tela.
    px(a, -37, 3, 3, '#161616');
    px(a, -38, 3, 1, CUFF);
    px(a, -50, 3, 12, f.skin);
    px(mid, -66, 1, 16, FLAG_POLE);
    px(a, -52, 3, 3, f.skin);
    cloth(mid + f.out, f.out, -66, 8, 6);
  } else {
    // Bajada, junto a la pierna: el palo hacia abajo y la tela recogida junto a la mano.
    px(mid, -21, 1, 15, FLAG_POLE);
    px(a, -21, 3, 2, f.skin);
    cloth(mid + f.out, f.out, -18, 3, 5);
  }
  c.restore();
}
// Copia oscurecida de un dibujo (luz 0..1), en 12 escalones para poder guardarlas.
const shadeCache = new WeakMap();
function shaded(src, light) {
  const step = Math.max(0, Math.min(12, Math.round(light * 12)));
  let m = shadeCache.get(src);
  if (!m) shadeCache.set(src, m = new Map());
  let cv = m.get(step);
  if (!cv) {
    cv = document.createElement('canvas'); cv.width = src.width; cv.height = src.height;
    const g = cv.getContext('2d');
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = `rgba(6,7,9,${1 - step / 12})`;      // negro algo azulado, como la sombra del pasillo
    g.fillRect(0, 0, cv.width, cv.height);
    m.set(step, cv);
  }
  return cv;
}
const easeInOut = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

// Panel con las esquinas recortadas un píxel gordo (el «redondeado» del pixel art).
function pixelPanel(c, x, y, w, h, color) {
  c.fillStyle = color;
  c.fillRect(x + PIXEL, y, w - 2 * PIXEL, PIXEL);
  c.fillRect(x, y + PIXEL, w, h - 2 * PIXEL);
  c.fillRect(x + PIXEL, y + h - PIXEL, w - 2 * PIXEL, PIXEL);
}

// Elipse hueca de un píxel gordo de grosor, centrada en (cx, cy) con radios rx, ry en px de pantalla.
function pixelEllipseRing(c, cx, cy, rx, ry, color) {
  const RX = rx / PIXEL, RY = ry / PIXEL, ox = cx / PIXEL, oy = cy / PIXEL;
  const inside = (i, j, a, b) => ((i + 0.5 - ox) / a) ** 2 + ((j + 0.5 - oy) / b) ** 2 <= 1;
  c.fillStyle = color;
  for (let j = Math.floor(oy - RY - 1); j <= Math.ceil(oy + RY + 1); j++)
    for (let i = Math.floor(ox - RX - 1); i <= Math.ceil(ox + RX + 1); i++)
      if (inside(i, j, RX + 0.5, RY + 0.5) && !inside(i, j, Math.max(0.1, RX - 0.5), Math.max(0.1, RY - 0.5)))
        c.fillRect(i * PIXEL, j * PIXEL, PIXEL, PIXEL);
}

// Triángulo de píxeles gordos dentro de un cuadrado de n píxeles de dibujo con esquina en (x, y),
// con la punta hacia (dx, dy). grow > 0 lo engorda esos píxeles (para contornos).
// Con hollow, solo el aro exterior de un píxel (para contornos que no se vean a través al desvanecerse).
function pixelTriangle(c, x, y, n, dx, dy, color, grow, hollow = false) {
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l, uy = dy / l, vx = -uy, vy = ux;
  const r = n / 2, cx = n / 2, cy = n / 2;
  // Vértices: punta y dos de la base (base algo más estrecha que el alto).
  const A = [cx + ux * r, cy + uy * r];
  const B = [cx - ux * r * 0.7 + vx * r * 0.85, cy - uy * r * 0.7 + vy * r * 0.85];
  const C = [cx - ux * r * 0.7 - vx * r * 0.85, cy - uy * r * 0.7 - vy * r * 0.85];
  const edge = (P, Q, px, py) => ((Q[0] - P[0]) * (py - P[1]) - (Q[1] - P[1]) * (px - P[0])) /
    Math.hypot(Q[0] - P[0], Q[1] - P[1]);
  const sgn = Math.sign(edge(A, B, C[0], C[1])) || 1;
  c.fillStyle = color;
  for (let j = -grow; j < n + grow; j++) for (let i = -grow; i < n + grow; i++) {
    const px = i + 0.5, py = j + 0.5;
    const inTri = g => sgn * edge(A, B, px, py) >= -g && sgn * edge(B, C, px, py) >= -g && sgn * edge(C, A, px, py) >= -g;
    if (inTri(grow) && !(hollow && inTri(grow - 1))) {
      c.fillRect(x + i * PIXEL, y + j * PIXEL, PIXEL, PIXEL);
    }
  }
}

// Círculo relleno de n píxeles gordos de diámetro con la esquina en (x, y); grow lo agranda por cada lado.
function pixelDisc(c, x, y, n, color, grow) {
  const r = n / 2 + grow;
  c.fillStyle = color;
  for (let j = -grow; j < n + grow; j++) {
    const dy = j + 0.5 - n / 2, half = Math.sqrt(Math.max(0, r * r - dy * dy));
    const i0 = Math.round(n / 2 - half), i1 = Math.round(n / 2 + half);
    if (i1 > i0) c.fillRect(x + i0 * PIXEL, y + j * PIXEL, (i1 - i0) * PIXEL, PIXEL);
  }
}

// Color mezclado con blanco (f = 0 igual, 1 blanco). Para el contorno claro de las flechas del radar.
const lightCache = new Map();
function lighten(hex, f) {
  const key = hex + f;
  let v = lightCache.get(key);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    const ch = sh => Math.round(((n >> sh) & 255) + (255 - ((n >> sh) & 255)) * f);
    v = `rgb(${ch(16)},${ch(8)},${ch(0)})`;
    lightCache.set(key, v);
  }
  return v;
}

// Recorta el segmento (ax, ay)-(bx, by) al rectángulo [x0, x1] × [y0, y1] (Liang-Barsky).
// Devuelve [t0, t1] (0..1 sobre el segmento) o null si queda fuera.
function clipSegment(ax, ay, bx, by, x0, y0, x1, y1) {
  if (![ax, ay, bx, by].every(Number.isFinite)) return null;
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
    else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [t0, t1];
}
