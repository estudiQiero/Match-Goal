import { COLORS } from './config.js';
import { FORMATIONS, MENTALITIES, PASSING } from './tactics.js';
import { Match } from './match.js';
import { Human } from './human.js';
import { Renderer } from './render.js';
import { makeInput, setupTouch, schemeLabel, KEY_ACTIONS, getKeys, setKeys, resetKeys, keyLabel, rememberLabel, getPadMap, setPadMap, resetPadMap, connectedPads, padPressed, mutePads } from './input.js';
import { pollPadNav } from './padnav.js';
import { sfx } from './sound.js';
import { goalLogAll, goalLogCount, goalLogClear } from './goallog.js';
import { drawIcon, frameImage, pixelBox, pixelArrow } from './icons.js';
import { setTextFont } from './pixelfont.js';

const $ = s => document.querySelector(s);
const canvas = $('#game');
const renderer = new Renderer(canvas);
const hasTouch = setupTouch($('#touch'));

let match = null;
let paused = true;
let last = performance.now();

// ---------- Menú ----------

const DEFAULTS = {
  mode: '1p',
  halfMinutes: 3,
  difficulty: 'normal',
  sound: true,
  screenFx: 'scanlines',
  view: 'lejana',
  dev: 'off',
  pace: 'pausado',
  keeper: 'manual',            // tu portero: 'manual' (lo llevas tú) o 'auto' (la CPU)
  home: { name: 'Rojos', color: 0, formation: '4-4-2', mentality: 'equilibrada', passing: 'mixto' },
  away: { name: 'Azules', color: 1, formation: '4-3-3', mentality: 'equilibrada', passing: 'mixto' },
};

function loadPrefs() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('matchgoal-prefs') || '{}') }; }
  catch { return structuredClone(DEFAULTS); }
}
function savePrefs(p) {
  try { localStorage.setItem('matchgoal-prefs', JSON.stringify(p)); } catch { /* sin almacenamiento */ }
}

const prefs = loadPrefs();

function options(sel, entries, value) {
  sel.innerHTML = entries.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  sel.value = value;
}

function fillTeamForm(side) {
  const f = document.querySelector(`[data-team="${side}"]`);
  const t = prefs[side];
  f.querySelector('[name=name]').value = t.name;
  options(f.querySelector('[name=color]'), COLORS.map((c, i) => [i, c.name]), t.color);
  options(f.querySelector('[name=formation]'), Object.keys(FORMATIONS).map(k => [k, k]), t.formation);
  options(f.querySelector('[name=mentality]'), Object.entries(MENTALITIES).map(([k, v]) => [k, v.label]), t.mentality);
  options(f.querySelector('[name=passing]'), Object.entries(PASSING).map(([k, v]) => [k, v.label]), t.passing);
}

function readTeamForm(side) {
  const f = document.querySelector(`[data-team="${side}"]`);
  return {
    name: f.querySelector('[name=name]').value.trim().slice(0, 14) || (side === 'home' ? 'Local' : 'Visitante'),
    color: +f.querySelector('[name=color]').value,
    formation: f.querySelector('[name=formation]').value,
    mentality: f.querySelector('[name=mentality]').value,
    passing: f.querySelector('[name=passing]').value,
  };
}

fillTeamForm('home');
fillTeamForm('away');
$('#mode').value = prefs.mode;
$('#training').value = prefs.training || '0-0';
if (!$('#training').value) $('#training').value = '0-0';   // opción guardada que ya no existe
$('#training-field').value = prefs.trainingField === 'small' ? 'small' : 'big';
$('#half').value = prefs.halfMinutes;
$('#difficulty').value = prefs.difficulty;
$('#pace').value = prefs.pace;
$('#keeper').value = prefs.keeper === 'auto' ? 'auto' : 'manual';
$('#keeper').addEventListener('change', () => { prefs.keeper = $('#keeper').value; savePrefs(prefs); });
// Efecto de pantalla: líneas de barrido por encima de todo, sin tocar el dibujo del juego
function applyScreenFx() {
  const fx = prefs.screenFx;
  document.body.classList.toggle('scanlines', fx === 'scanlines');
  document.body.classList.toggle('scanlines-fine', fx === 'fine');
  // Un píxel real de la pantalla (en retina, medio píxel CSS): grosor de las scanlines finas.
  document.body.style.setProperty('--dp', `${1 / Math.max(1, Math.round(devicePixelRatio || 1))}px`);
  // Botón del menú principal: normales → finas → desactivadas (lo mismo que Opciones → Pantalla).
  const tile = $('#scanlines-tile');
  const icon = tile.querySelector('canvas');
  icon.dataset.icon = fx === 'off' ? 'tv-off' : 'tv-on';
  drawIcon(icon, icon.dataset.icon);
  tile.classList.toggle('selected', fx !== 'off');
  $('#scanlines-summary').textContent = fx === 'scanlines' ? 'Normales' : fx === 'fine' ? 'Finas' : 'Desactivadas';
  $('#screen-fx').value = fx;
}
const FX_ORDER = ['scanlines', 'fine', 'off'];
$('#scanlines-tile').addEventListener('click', () => {
  prefs.screenFx = FX_ORDER[(FX_ORDER.indexOf(prefs.screenFx) + 1) % FX_ORDER.length];
  savePrefs(prefs);
  applyScreenFx();
});
$('#screen-fx').value = prefs.screenFx;
$('#screen-fx').addEventListener('change', () => {
  prefs.screenFx = $('#screen-fx').value;
  savePrefs(prefs);
  applyScreenFx();
});
applyScreenFx();

// Vista: lejana (más campo y más jugadores), media o cercana. En Opciones, en la pausa y con la tecla V.
function applyView() {
  renderer.setView(prefs.view);
  $('#view').value = prefs.view;
  $('#view-btn').textContent = `Vista: ${prefs.view}`;
}
function setView(v) { prefs.view = v; savePrefs(prefs); applyView(); }
const VIEW_ORDER = ['lejana', 'media', 'cercana'];
const nextView = () => VIEW_ORDER[(VIEW_ORDER.indexOf(prefs.view) + 1) % VIEW_ORDER.length];
$('#view').addEventListener('change', () => setView($('#view').value));
$('#view-btn').addEventListener('click', () => setView(nextView()));
window.addEventListener('keydown', e => {
  if (e.code !== 'KeyV' || e.repeat || !match) return;
  // (Si la V es una tecla de control de alguien, no cambia la vista.)
  if (['p1', 'p2'].some(k => Object.values(getKeys(k)).flat().includes('KeyV'))) return;
  setView(nextView());
});
applyView();
// Modo desarrollo: muestra en el partido el botón DEV, que va pasando por las ayudas de color
// (zonas de mi equipo → zonas del rival → nada).
const DEV_STEPS = [[null, 'DEV'], ['mine', 'ZONAS'], ['rival', 'RIVAL']];
let devStep = 0;
function applyDev() {
  document.body.classList.toggle('dev', prefs.dev === 'on');
  if (prefs.dev !== 'on') devStep = 0;
  renderer.devZones = DEV_STEPS[devStep][0];
  $('#dev-btn').textContent = DEV_STEPS[devStep][1];
  $('#dev-btn').classList.toggle('on', devStep > 0);
}
$('#dev-mode').value = prefs.dev;
$('#dev-mode').addEventListener('change', () => {
  prefs.dev = $('#dev-mode').value;
  savePrefs(prefs);
  applyDev();
});
// Registro de goles (se guarda en este navegador): descargar como JSON o borrar.
function updateGoalLogButtons() {
  const n = goalLogCount();
  $('#goallog-dl').textContent = `Descargar goles (${n})`;
  $('#goallog-dl').disabled = $('#goallog-clear').disabled = n === 0;
}
$('#goallog-dl').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(goalLogAll(), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `goles-match-goal-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#goallog-clear').addEventListener('click', () => { goalLogClear(); updateGoalLogButtons(); });
$('#dev-btn').addEventListener('click', e => { devStep = (devStep + 1) % DEV_STEPS.length; applyDev(); e.currentTarget.blur(); });
applyDev();
// Marcador y textos del partido con Bitcount Prop Single; los menús, con Pixel Code (en el CSS).
setTextFont('bitcount');
$('#sound').checked = prefs.sound;

function updateHelp() {
  const mode = $('#mode').value;
  const lines = [];
  if (mode === '1p' || mode === 'training') lines.push(`<b>Tú</b>: ${schemeLabel('solo')}`);
  if (mode === 'training') lines.push('Entrenamiento sin tiempo, siempre con los dos porteros. <b>Esc</b> para salir.');
  if (mode === '2p') {
    lines.push(`<b>Jugador 1</b>: ${schemeLabel('p1')}`);
    lines.push(`<b>Jugador 2</b>: ${schemeLabel('p2')}`);
  }
  if (mode !== 'cpu') {
    lines.push('Con el balón: <b>pulsación seca</b> = golpeo con la fuerza que marca el medidor de encima de la cabeza · <b>mantener</b> = cargas tú la fuerza en 2 s y golpeas al soltar (si te pasas, baja y acabas dando un toque corto).');
    lines.push('El balón no va pegado al pie: lo conduces a toques. Si giras de golpe se te puede quedar atrás.');
    lines.push('Sin balón: <b>raso</b> = entrada si tienes un rival cerca, o acelerón si no · <b>cambiar</b> = otro jugador. Con un balón alto cerca, raso o alto: salto y cabezazo.');
    lines.push('<b>Esc</b> = pausa y tácticas.');
  }
  $('#help').innerHTML = lines.map(l => `<p>${l}</p>`).join('');
}
// El modo entrenamiento elige con quién entrenas y no tiene duración.
function updateModeBoxes() {
  const training = $('#mode').value === 'training';
  $('#training-box').hidden = !training;
  $('#half-box').hidden = training;
}
$('#mode').addEventListener('change', () => { updateHelp(); updateModeBoxes(); });
updateHelp();
updateModeBoxes();

// ---------- Menú: pantallas con botones de icono ----------

const MODE_NAMES = { '1p': '1 jugador vs. CPU', '2p': '2 jugadores', cpu: 'CPU vs. CPU', training: 'Entrenamiento' };
// Marcos y botones en pixel art (imágenes pequeñas que el CSS amplía sin suavizar).
{
  const root = document.documentElement.style;
  const url = u => `url(${u})`;
  root.setProperty('--frame', url(frameImage()));
  const tile = { line: '#0a0f15', light: '#33475e', shade: '#111a24', fill: '#1c2836' };
  root.setProperty('--px-btn', url(pixelBox(tile)));
  root.setProperty('--px-btn-hover', url(pixelBox({ line: '#fff0a0', light: '#3f5672', shade: '#16212d', fill: '#233245' })));
  root.setProperty('--px-btn-press', url(pixelBox({ ...tile, light: tile.shade, shade: tile.light })));
  root.setProperty('--px-btn-sel', url(pixelBox({ line: '#ffd23f', light: '#4f6a35', shade: '#18220f', fill: '#2c3a22' })));
  root.setProperty('--px-primary', url(pixelBox({ line: '#6e5410', light: '#fff0a0', shade: '#b8901a', fill: '#ffd23f' })));
  root.setProperty('--px-primary-hover', url(pixelBox({ line: '#6e5410', light: '#fff7c8', shade: '#c99f22', fill: '#ffe066' })));
  root.setProperty('--px-primary-press', url(pixelBox({ line: '#6e5410', light: '#b8901a', shade: '#fff0a0', fill: '#f2c52f' })));
  root.setProperty('--px-box', url(pixelBox({ line: '#2a3b4e' })));
  root.setProperty('--px-field', url(pixelBox({ line: '#2f4256', light: '#111a24', shade: '#2a3a4c', fill: '#1b2633' })));
  root.setProperty('--px-arrow', url(pixelArrow('#9aa6b5')));
}
document.querySelectorAll('canvas[data-icon]').forEach(c => drawIcon(c, c.dataset.icon));

function showView(name) {
  document.querySelectorAll('#menu .view').forEach(v => { v.hidden = v.id !== `view-${name}`; });
  $('#back').hidden = name === 'home';
}
document.querySelectorAll('#menu [data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
$('#back').addEventListener('click', () => showView('home'));

function refreshMode() {
  const mode = $('#mode').value;
  document.querySelectorAll('#menu [data-mode]').forEach(b => b.classList.toggle('selected', b.dataset.mode === mode));
  $('#mode-summary').textContent = MODE_NAMES[mode];
}
document.querySelectorAll('#menu [data-mode]').forEach(b => b.addEventListener('click', () => {
  $('#mode').value = b.dataset.mode;
  $('#mode').dispatchEvent(new Event('change'));
  prefs.mode = b.dataset.mode;
  savePrefs(prefs);
}));
$('#mode').addEventListener('change', refreshMode);
refreshMode();

function refreshSound() {
  const on = $('#sound').checked;
  const tile = $('#sound-tile');
  drawIcon(tile.querySelector('canvas'), on ? 'sound-on' : 'sound-off');
  tile.classList.toggle('selected', on);
  $('#sound-summary').textContent = on ? 'Activado' : 'Desactivado';
}
$('#sound-tile').addEventListener('click', () => {
  $('#sound').checked = !$('#sound').checked;
  prefs.sound = $('#sound').checked;
  savePrefs(prefs);
  sfx.setEnabled(prefs.sound);
  // Al activarlo, un pitido de prueba: así se sabe al momento si se oye.
  if (prefs.sound) { sfx.unlock(); sfx.whistle(0.3); }
  refreshSound();
});
refreshSound();

function showControls(which) {
  $('#ctl-keyboard').hidden = which !== 'keyboard';
  $('#ctl-pad').hidden = which !== 'pad';
  document.querySelectorAll('#menu [data-ctl]').forEach(b => b.classList.toggle('selected', b.dataset.ctl === which));
}
document.querySelectorAll('#menu [data-ctl]').forEach(b => b.addEventListener('click', () => showControls(b.dataset.ctl)));
showControls('keyboard');

// Entrenamiento: botones de selección única (círculo pixelado que se rellena con un punto amarillo),
// creados a partir de las opciones de un select oculto: con quién entrenas y en qué campo.
const radioGroups = [...document.querySelectorAll('#training-box .radios')].map(box => {
  const sel = document.getElementById(box.dataset.select);
  [...sel.options].forEach(o => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'radio';
    b.setAttribute('role', 'radio');
    b.dataset.value = o.value;
    b.innerHTML = `<canvas></canvas><span>${o.textContent}</span>`;
    b.addEventListener('click', () => {
      sel.value = o.value;
      prefs.training = $('#training').value;
      prefs.trainingField = $('#training-field').value;
      savePrefs(prefs);
      refreshTraining();
    });
    box.appendChild(b);
  });
  return { box, sel };
});
function refreshTraining() {
  for (const { box, sel } of radioGroups) {
    box.querySelectorAll('.radio').forEach(b => {
      const on = b.dataset.value === sel.value;
      b.setAttribute('aria-checked', on);
      b.classList.toggle('on', on);
      drawIcon(b.querySelector('canvas'), on ? 'radio-on' : 'radio-off');
    });
  }
}
refreshTraining();

// ---------- Teclado: redefinir teclas ----------

let keyAssign = null;       // { player, step, map }

function keysStatus() {
  $('#keys-status').innerHTML =
    `<b>Jugador 1</b>: ${schemeLabel('p1')}<br><b>Jugador 2</b>: ${schemeLabel('p2')}<br>` +
    'En el modo de 1 jugador valen las teclas de los dos.';
}

function keyPrompt(extra = '') {
  const [, name] = KEY_ACTIONS[keyAssign.step];
  $('#keys-prompt').textContent = `${extra}Jugador ${keyAssign.player === 'p1' ? 1 : 2}: pulsa la tecla para ${name} (Esc cancela)`;
}

function startKeyAssign(player) {
  keyAssign = { player, step: 0, map: {} };
  $('#keys-prompt').hidden = false;
  keyPrompt();
}

// Recoge la tecla antes que el juego y que el menú (fase de captura), para que no haga nada más.
window.addEventListener('keydown', e => {
  if (!keyAssign) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  if (e.code === 'Escape') {
    keyAssign = null;
    $('#keys-prompt').textContent = 'Cancelado: se quedan las teclas que había.';
    return;
  }
  // No se puede repetir una tecla en el mismo jugador.
  const used = Object.values(keyAssign.map).flat();
  if (used.includes(e.code)) { keyPrompt(`«${keyLabel(e.code)}» ya está usada. `); return; }
  rememberLabel(e);
  keyAssign.map[KEY_ACTIONS[keyAssign.step][0]] = [e.code];
  keyAssign.step++;
  if (keyAssign.step < KEY_ACTIONS.length) { keyPrompt(); return; }
  const p = keyAssign.player;
  setKeys(p, keyAssign.map);
  keyAssign = null;
  $('#keys-prompt').textContent = `Teclas del jugador ${p === 'p1' ? 1 : 2} guardadas.`;
  // Si el otro jugador tenía alguna de estas teclas, se le quitan (las demás se quedan).
  const other = p === 'p1' ? 'p2' : 'p1', mine = Object.values(getKeys(p)).flat();
  const o = getKeys(other), fixed = {};
  for (const [k] of KEY_ACTIONS) fixed[k] = o[k].filter(c => !mine.includes(c));
  setKeys(other, fixed);
  keysStatus(); updateHelp();
}, true);

$('#keys-p1').addEventListener('click', e => { e.currentTarget.blur(); startKeyAssign('p1'); });
$('#keys-p2').addEventListener('click', e => { e.currentTarget.blur(); startKeyAssign('p2'); });
$('#keys-reset').addEventListener('click', () => {
  resetKeys(); keyAssign = null;
  $('#keys-prompt').hidden = false; $('#keys-prompt').textContent = 'Teclas por defecto.';
  keysStatus(); updateHelp();
});
keysStatus();

// ---------- Mando: estado y asignación de botones ----------

const PAD_STEPS = [
  ['raso', 'RASO (pase o chut raso, entrada)'],
  ['alto', 'ALTO (pase o chut alto, cabezazo)'],
  ['cambiar', 'CAMBIAR DE JUGADOR'],
  ['pausa', 'PAUSA'],
];
let assign = null;          // { step, map, wasDown }

function padStatus() {
  const pads = connectedPads();
  const m = getPadMap();
  const names = pads.map((g, i) => `<b>${i === 0 ? 'Jugador 1' : 'Jugador 2'}</b>: ${g.id.replace(/\(.*?\)/g, '').trim() || 'mando'}`);
  $('#pad-status').innerHTML = pads.length
    ? `${names.join(' · ')}<br>Botones: raso ${m.raso.join('/')} · alto ${m.alto.join('/')} · cambiar ${m.cambiar.join('/')} · pausa ${m.pausa.join('/')}`
    : 'Mando: no detectado (conéctalo y pulsa cualquier botón)';
}

$('#pad-assign').addEventListener('click', () => {
  if (!connectedPads().length) { padStatus(); $('#pad-prompt').hidden = false; $('#pad-prompt').textContent = 'Conecta el mando y pulsa un botón para que el navegador lo vea.'; return; }
  assign = { step: 0, map: {}, wasDown: true };
  $('#pad-prompt').hidden = false;
  $('#pad-prompt').textContent = `Pulsa en el mando el botón para ${PAD_STEPS[0][1]}`;
});
$('#pad-reset').addEventListener('click', () => { resetPadMap(); assign = null; $('#pad-prompt').hidden = true; padStatus(); });

// Se llama en cada fotograma mientras está el menú: detecta el mando y recoge los botones.
function pollPadMenu() {
  if ($('#menu').hidden) return;
  padStatus();
  if (!assign) return;
  const g = connectedPads()[0];
  if (!g) return;
  const down = g.buttons.findIndex(b => b.pressed);
  if (down < 0) { assign.wasDown = false; return; }
  if (assign.wasDown) return;           // hay que soltar antes de pulsar el siguiente
  assign.wasDown = true;
  const [key] = PAD_STEPS[assign.step];
  assign.map[key] = [down];
  assign.step++;
  if (assign.step < PAD_STEPS.length) {
    $('#pad-prompt').textContent = `Pulsa en el mando el botón para ${PAD_STEPS[assign.step][1]}`;
  } else {
    setPadMap(assign.map);
    assign = null;
    $('#pad-prompt').textContent = 'Botones guardados.';
  }
}

const SKILL = { facil: 0.82, normal: 0.95, dificil: 1.06 };

function startMatch() {
  sfx.unlock();
  const home = readTeamForm('home'), away = readTeamForm('away');
  if (home.color === away.color) away.color = (away.color + 1) % COLORS.length;
  Object.assign(prefs, {
    mode: $('#mode').value, halfMinutes: +$('#half').value,
    difficulty: $('#difficulty').value, pace: $('#pace').value, sound: $('#sound').checked, home, away,
    training: $('#training').value,
    trainingField: $('#training-field').value,
  });
  savePrefs(prefs);
  sfx.setEnabled(prefs.sound);

  const cpuSkill = SKILL[prefs.difficulty];
  const mode = prefs.mode;
  const mk = (t, cpu) => ({
    ...t, color: COLORS[t.color], cpu, autoKeeper: prefs.keeper === 'auto', skill: cpu ? cpuSkill : 1,
    gkColor: t.color === 3 ? '#2f6fe0' : '#f2c230',
  });
  match = new Match({
    walkOut: true,                 // empieza con los equipos saliendo del vestuario
    halfMinutes: prefs.halfMinutes,
    pace: prefs.pace,
    home: mk(home, mode === 'cpu'),
    away: mk(away, mode !== '2p'),
    training: mode === 'training'
      ? (([mates, rivals]) => ({ mates, rivals, small: $('#training-field').value === 'small' }))($('#training').value.split('-').map(Number))
      : null,
  });
  match.devLog = prefs.dev === 'on';     // registro de goles para estudiar al portero

  if (mode === '1p' || mode === 'training') {
    const src = [{ type: 'keys', scheme: 'solo' }, { type: 'pad', index: 0 }];
    if (hasTouch) src.push({ type: 'touch' });
    match.addHuman(new Human(match.home, makeInput(src), 1));
  } else if (mode === '2p') {
    const s1 = [{ type: 'keys', scheme: 'p1' }, { type: 'pad', index: 0 }];
    if (hasTouch) s1.push({ type: 'touch' });
    match.addHuman(new Human(match.home, makeInput(s1), 1));
    match.addHuman(new Human(match.away, makeInput([{ type: 'keys', scheme: 'p2' }, { type: 'pad', index: 1 }]), 2));
  }

  $('#menu').hidden = true;
  $('#pause').hidden = true;
  // Intro es una tecla de juego: si el botón «Jugar» siguiera con el foco, la pulsación lo activaría.
  document.activeElement?.blur();
  document.body.classList.toggle('playing', true);
  document.body.classList.toggle('has-human', mode !== 'cpu');
  paused = false;
  mutePads();
}

$('#play').addEventListener('click', startMatch);

// ---------- Pausa y cambios tácticos ----------

// kind: 'pause' (pausa normal), 'half' (descanso, todos en el vestuario) o 'final' (partido acabado).
let pauseKind = 'pause';
function openPause(kind = 'pause') {
  if (!match) return;
  if (kind === 'pause' && (match.tunnelShow || ['end', 'interval', 'over', 'walkon'].includes(match.state))) return;
  pauseKind = kind;
  paused = true;
  $('#pause h2').textContent = kind === 'half' ? 'Descanso · Tácticas' : kind === 'final' ? 'Final del partido' : 'Pausa · Tácticas';
  $('#resume').textContent = kind === 'half' ? 'Jugar la segunda parte' : kind === 'final' ? 'Volver al menú' : 'Continuar';
  $('#quit').style.display = kind === 'final' ? 'none' : '';
  $('#pause-teams').style.display = kind === 'final' ? 'none' : '';
  updateGoalLogButtons();
  const box = $('#pause-teams');
  box.innerHTML = '';
  for (const t of match.teams) {
    const div = document.createElement('div');
    div.className = 'team-tactic';
    div.innerHTML = `
      <h3><span class="chip" style="background:${t.color.shirt}"></span>${t.name}</h3>
      <label>Formación <select data-k="formation"></select></label>
      <label>Mentalidad <select data-k="mentality"></select></label>
      <label>Pases <select data-k="passing"></select></label>
      ${match.humans.some(h => h.team === t) ? '<label>Portero <select data-k="keeper"></select></label>' : ''}`;
    options(div.querySelector('[data-k=formation]'), Object.keys(FORMATIONS).map(k => [k, k]), t.formation);
    options(div.querySelector('[data-k=mentality]'), Object.entries(MENTALITIES).map(([k, v]) => [k, v.label]), t.mentality);
    options(div.querySelector('[data-k=passing]'), Object.entries(PASSING).map(([k, v]) => [k, v.label]), t.passing);
    const gk = div.querySelector('[data-k=keeper]');
    if (gk) options(gk, [['manual', 'Manual'], ['auto', 'Automático']], t.autoKeeper ? 'auto' : 'manual');
    div.querySelectorAll('select').forEach(s => s.addEventListener('change', () => {
      if (s.dataset.k === 'formation') t.setFormation(s.value);
      else if (s.dataset.k === 'keeper') t.autoKeeper = s.value === 'auto';
      else t[s.dataset.k] = s.value;
    }));
    box.appendChild(div);
  }
  const [h, a] = match.stats.possession;
  const pos = h + a > 0 ? Math.round(h / (h + a) * 100) : 50;
  const score = kind === 'pause' ? '' : `${match.home.name} ${match.home.score} - ${match.away.score} ${match.away.name} · `;
  $('#pause-stats').textContent =
    `${score}Posesión ${pos}% - ${100 - pos}% · Tiros ${match.stats.shots[0]} - ${match.stats.shots[1]}`;
  $('#pause').hidden = false;
}

function closePause() {
  if (pauseKind === 'final') return toMenu();
  $('#pause').hidden = true; paused = false; last = performance.now(); document.activeElement?.blur();
  mutePads();
  // Del descanso se sale al campo por el túnel.
  if (pauseKind === 'half' && match?.state === 'interval') match.startSecondHalf();
  pauseKind = 'pause';
}

// Escena del túnel: Esc, un toque o un clic la saltan.
function skipTunnel() {
  if (!match?.tunnelShow) return false;
  match.tunnelShow.skip();
  return true;
}

// Pausas de falta, banda, córner y puerta. Con jugadores, sus botones ya las saltan (Human);
// esto es para el toque en la pantalla y para CPU contra CPU.
function skipOut() { return !!match && !paused && match.skipOut(); }

function toMenu() {
  match = null;
  pauseKind = 'pause';
  paused = true;
  $('#pause').hidden = true;
  $('#menu').hidden = false;
  showView('home');
  document.body.classList.remove('playing', 'has-human');
}

$('#resume').addEventListener('click', closePause);
$('#quit').addEventListener('click', toMenu);
$('#pause-btn').addEventListener('click', () => (paused ? closePause() : openPause()));

window.addEventListener('keydown', e => {
  // Espacio salta la escena del túnel (con un fundido a negro).
  if (e.code === 'Space' && match?.tunnelShow && !paused) { e.preventDefault(); skipTunnel(); return; }
  if (e.code === 'Space' && !e.repeat) skipOut();
  if (e.code === 'Escape') {
    if (!match) return;
    if (!paused && skipTunnel()) return;
    if (match.state === 'over' && !paused) return openPause('final');
    if (paused) closePause(); else openPause();
  }
  // Intro empieza el partido, salvo si está sobre un botón o un campo del menú (ahí lo pulsa).
  const tag = document.activeElement?.tagName;
  if (!match && e.code === 'Enter' && !$('#menu').hidden && !['BUTTON', 'SELECT', 'INPUT'].includes(tag)) startMatch();
});
canvas.addEventListener('pointerdown', e => {
  if (!match || paused) return;
  if (skipTunnel()) return;
  // Marcador: abrir las estrategias y cambiar la tuya sin parar el partido.
  const r = canvas.getBoundingClientRect();
  const { change, used } = renderer.hudTap(e.clientX - r.left, e.clientY - r.top);
  if (!used) skipOut();
  if (change) {
    if (change.key === 'formation') change.team.setFormation(change.value);
    else change.team[change.key] = change.value;
    sfx.click?.();
  }
});
canvas.addEventListener('pointermove', e => {
  const r = canvas.getBoundingClientRect();
  canvas.style.cursor = match && !paused && renderer.hudHover(e.clientX - r.left, e.clientY - r.top) ? 'pointer' : '';
});

// Botón Start del mando = pausa (en el menú, «Jugar»). RASO salta la escena del túnel.
let startWas = false, skipWas = true;
function pollPadStart() {
  const pads = connectedPads();
  const now = !assign && pads.some(g => padPressed(g, getPadMap().pausa));
  if (now && !startWas) {
    if (match) (paused ? closePause() : openPause());
    else if (!$('#menu').hidden) startMatch();
  }
  startWas = now;
  const skip = pads.some(g => padPressed(g, getPadMap().raso));
  if (skip && !skipWas && !paused) skipTunnel() || skipOut();
  skipWas = skip;
}

// Mando en uso: se ocultan los botones táctiles. Vuelven en cuanto se toca la pantalla.
function watchPad() {
  if (document.body.classList.contains('pad-mode')) return;
  const used = connectedPads().some(g =>
    g.buttons.some(b => b.pressed) || [g.axes[0], g.axes[1]].some(v => Math.abs(v || 0) > 0.5));
  if (used) document.body.classList.add('pad-mode');
}
window.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') document.body.classList.remove('pad-mode');
}, true);

// Menús con el mando: el menú principal, o la pausa/descanso/final mientras está abierta.
function padNavRoot() {
  if (assign) return null;
  if (match) return paused && !$('#pause').hidden ? $('#pause') : null;
  return $('#menu').hidden ? null : $('#menu');
}
function padBack() {
  if (match) return closePause();
  if (!$('#back').hidden) showView('home');
}

// ---------- Bucle ----------

// Móvil en vertical: sale el aviso de «Gira el móvil» (CSS) y el partido se para. Al girarlo
// vuelve a correr solo.
const portrait = matchMedia('(orientation: portrait) and (pointer: coarse)');

function frame(t) {
  // Se pide el siguiente fotograma lo primero: si algo falla en este, el juego no se queda congelado.
  requestAnimationFrame(frame);
  // Nunca negativo: el primer fotograma puede llevar una marca de tiempo anterior a 'last'.
  const dt = Math.max(0, Math.min(0.05, (t - last) / 1000));
  last = t;
  pollPadStart();
  pollPadMenu();
  watchPad();
  pollPadNav(padNavRoot(), dt, padBack);
  if (match) {
    if (!paused && !portrait.matches) {
      // Pasos fijos para que la física sea estable.
      const steps = Math.ceil(dt / (1 / 120));
      for (let i = 0; i < steps; i++) match.update(dt / steps);
      renderer.updateCamera(match, dt);
    }
    renderer.draw(match, match.humans);
    // Todos en el vestuario: menú del descanso o del final.
    if (!paused && match.state === 'interval') openPause('half');
    else if (!paused && match.state === 'over') openPause('final');
  } else {
    drawAttract(dt);
  }
}

// Fondo del menú: un partido CPU contra CPU.
let demo = null;
function drawAttract(dt) {
  if (!demo) {
    demo = new Match({
      halfMinutes: 30,
      home: { ...DEFAULTS.home, color: COLORS[0], cpu: true, skill: 1 },
      away: { ...DEFAULTS.away, color: COLORS[1], cpu: true, skill: 1 },
    });
  }
  sfx.setEnabled(false);
  const steps = Math.ceil(dt / (1 / 120));
  for (let i = 0; i < steps; i++) demo.update(dt / steps);
  // El de fondo no tiene menús: sale solo a la segunda parte y al acabar empieza otro.
  if (demo.state === 'interval') demo.startSecondHalf();
  else if (demo.state === 'over') { demo = null; return; }
  sfx.setEnabled(prefs.sound);
  renderer.updateCamera(demo, dt);
  renderer.draw(demo, []);
}

requestAnimationFrame(frame);

// ---------- Sonido del menú ----------

// Clic en cualquier botón del menú o de la pausa.
for (const id of ['#menu', '#pause']) {
  $(id).addEventListener('click', e => { if (e.target.closest('button')) sfx.click(); });
}

// Al abrir el juego: tres pitidos y el público. Se espera un segundo a que esté todo cargado. El
// navegador no deja sonar nada hasta que la persona pulsa algo: si aún no se puede, suena con el
// primer clic o la primera tecla.
let introDone = false;
function playIntro() {
  if (introDone || !prefs.sound) return;
  introDone = true;
  sfx.setEnabled(true);
  sfx.intro();
}
// Safari deja el audio «suspendido» para siempre si se crea antes de que la persona pulse algo:
// allí solo se intenta si ya ha habido una pulsación en la página.
const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
function tryIntro() {
  if (introDone || !prefs.sound) return;
  if (isSafari && !navigator.userActivation?.hasBeenActive) return;
  sfx.unlock();
  setTimeout(() => { if (sfx.running) playIntro(); }, 150);
}
const GESTURES = ['pointerdown', 'mousedown', 'click', 'keydown', 'touchend'];
const firstGesture = () => {
  if (!introDone) { sfx.unlock(); playIntro(); }
  for (const ev of GESTURES) window.removeEventListener(ev, firstGesture, true);
};
for (const ev of GESTURES) window.addEventListener(ev, firstGesture, true);
if (document.readyState === 'complete') setTimeout(tryIntro, 1000);
else window.addEventListener('load', () => setTimeout(tryIntro, 1000));

// Exponer para depuración.
window.matchGoal = { renderer, get match() { return match || demo; } };
