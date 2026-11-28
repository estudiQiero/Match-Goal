// Efectos de sonido sintetizados con Web Audio (sin archivos).

let ctx = null;
let enabled = true;
let master = null;     // todo pasa por aquí: volumen general → compresor → altavoces
let meter = null;      // analizador para comprobar que sale sonido (sfx.level)

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 1.0;
    // El compresor sube lo flojo y evita que los golpes fuertes distorsionen.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4;
    comp.attack.value = 0.003; comp.release.value = 0.15;
    master.connect(comp).connect(ctx.destination);
    meter = ctx.createAnalyser();
    meter.fftSize = 2048;
    comp.connect(meter);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

// El navegador solo deja sonar el audio después de una tecla, un clic o un toque, y lo puede
// suspender en cualquier momento (el Mac se duerme, cambias de pestaña, Safari…). Cada vez que
// el jugador pulsa algo, se crea o se reanuda el audio, así nunca se queda el juego mudo.
// Safari es el más estricto: solo despierta el audio dentro de ciertos eventos (clic, tecla, toque
// terminado…) y conviene que algo suene en ese mismo instante. Por eso se escuchan varios eventos y
// en cada uno se reproduce un sonido vacío de una muestra.
function unlockNow() {
  const c = ac();
  if (!c) return;
  try {
    const b = c.createBuffer(1, 1, c.sampleRate);
    const src = c.createBufferSource();
    src.buffer = b; src.connect(c.destination); src.start(0);
  } catch { /* nada */ }
}
if (typeof window !== 'undefined' && window.addEventListener) {
  const wake = () => { if (enabled && (!ctx || ctx.state !== 'running')) unlockNow(); };
  for (const ev of ['pointerdown', 'mousedown', 'click', 'keydown', 'keyup', 'touchstart', 'touchend']) {
    window.addEventListener(ev, wake, { capture: true, passive: true });
  }
  document.addEventListener?.('visibilitychange', () => { if (!document.hidden && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); });
}

function noise(dur) {
  const c = ac();
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  return src;
}

function env(node, t0, a, peak, dur) {
  const c = ac();
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  node.connect(g).connect(master);
  return g;
}

export const sfx = {
  setEnabled(v) { enabled = v; },
  unlock() { unlockNow(); },
  // ¿Ya existe el audio? (Safari: no conviene crearlo antes de que la persona pulse algo.)
  get created() { return !!ctx; },
  // ¿Puede sonar ya? (El navegador no deja hasta que la persona pulsa algo.)
  get running() { return ctx?.state === 'running'; },
  // Para depurar: estado del audio ('running', 'suspended'…) y si está activado.
  get status() { return { state: ctx?.state || 'sin crear', enabled, rate: ctx?.sampleRate }; },
  // Nivel de pico de lo que está sonando ahora mismo (0 = silencio, 1 = máximo).
  level() {
    if (!meter) return 0;
    const d = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(d);
    let m = 0;
    for (const v of d) m = Math.max(m, Math.abs(v));
    return m;
  },

  // Golpeo: un «toc» de cuero que se oye bien en los altavoces de un portátil (frecuencias medias)
  // y un poco de cuerpo grave debajo. Más fuerte cuanto más fuerte el golpeo.
  kick(strength = 0.6) {
    if (!enabled || !ac()) return;
    const c = ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(320, t);
    o.frequency.exponentialRampToValueAtTime(110, t + 0.09);
    env(o, t, 0.003, 0.9 * strength, 0.12);
    o.start(t); o.stop(t + 0.13);
    const n = noise(0.06);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.9;
    n.connect(f);
    env(f, t, 0.001, 0.9 * strength, 0.05);
    n.start(t);
  },

  post() {
    if (!enabled || !ac()) return;
    const c = ctx, t = c.currentTime;
    for (const fr of [620, 1240, 1860]) {
      const o = c.createOscillator();
      o.frequency.value = fr;
      env(o, t, 0.002, 0.3, 0.5);
      o.start(t); o.stop(t + 0.5);
    }
  },

  catch() {
    if (!enabled || !ac()) return;
    const c = ctx, t = c.currentTime;
    const n = noise(0.08);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900;
    n.connect(f);
    env(f, t, 0.003, 0.9, 0.09);
    n.start(t);
  },

  // Silbato del árbitro. at: segundos desde ahora (para encadenar varios).
  whistle(dur = 0.4, at = 0) {
    if (!enabled || !ac()) return;
    const c = ctx, t = c.currentTime + at;
    const o = c.createOscillator();
    o.frequency.value = 2400;
    const lfo = c.createOscillator();
    lfo.frequency.value = 28;
    const lg = c.createGain(); lg.gain.value = 120;
    lfo.connect(lg).connect(o.frequency);
    env(o, t, 0.02, 0.35, dur);
    o.start(t); lfo.start(t); o.stop(t + dur); lfo.stop(t + dur);
  },

  // Al abrir el juego: tres pitidos como al final de un partido (el último más largo) y, después,
  // el rugido del público durante unos 5 segundos, que se va apagando.
  intro() {
    if (!enabled || !ac()) return;
    this.whistle(0.28, 0);
    this.whistle(0.28, 0.55);
    this.whistle(1.0, 1.1);
    this.crowd(5, 2.0);
  },

  // Público rugiendo: ruido filtrado en dos bandas (voces graves y agudas) con una ola lenta de
  // volumen; sube rápido, se mantiene un poco y se va apagando hasta el final.
  crowd(dur = 5, at = 0) {
    if (!enabled || !ac()) return;
    const c = ctx, t = c.currentTime + at;
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.8, t + 0.5);
    out.gain.setValueAtTime(0.8, t + 1.2);
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // Ola: un nodo intermedio cuyo volumen sube y baja un poco, como un estadio (va antes del
    // de la curva general, así el final se apaga del todo).
    const wave = c.createGain(); wave.gain.value = 0.85;
    wave.connect(out);
    out.connect(master);
    for (const [fr, q, v] of [[450, 0.7, 0.9], [1300, 1.1, 0.5]]) {
      const n = noise(dur + 0.1);
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fr; f.Q.value = q;
      const g = c.createGain(); g.gain.value = v;
      n.connect(f).connect(g).connect(wave);
      n.start(t); n.stop(t + dur + 0.1);
    }
    const lfo = c.createOscillator(); lfo.frequency.value = 0.7;
    const lg = c.createGain(); lg.gain.value = 0.15;
    lfo.connect(lg).connect(wave.gain);
    lfo.start(t); lfo.stop(t + dur);
  },

  // Clic de los botones del menú: un «tic» corto y seco.
  click() {
    if (!enabled || !ac()) return;
    const c = ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(1400, t);
    o.frequency.exponentialRampToValueAtTime(700, t + 0.03);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3500;
    o.connect(f);
    env(f, t, 0.001, 0.25, 0.04);
    o.start(t); o.stop(t + 0.05);
  },

  goal() {
    if (!enabled || !ac()) return;
    const c = ctx, t = c.currentTime;
    const n = noise(3);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.6;
    n.connect(f);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.7, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
    f.connect(g).connect(master);
    n.start(t);
  },
};
