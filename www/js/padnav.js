// Menús con el mando: la cruceta o el stick mueven el foco al botón más cercano en esa
// dirección, el botón de RASO pulsa y el de ALTO vuelve atrás. En un desplegable, RASO entra
// a cambiarlo (izquierda/derecha cambian el valor) y RASO o ALTO salen.

import { connectedPads, getPadMap, padPressed } from './input.js';

const FIRST = 0.35, REPEAT = 0.13;   // segundos: primera repetición y siguientes al mantener

let held = null, heldFor = 0, next = 0;   // dirección mantenida
let aWas = true, bWas = true;             // empiezan «pulsados»: hay que soltar antes de usarlos
let editing = null;                        // desplegable que se está cambiando
let current = null;

// Elementos que se pueden elegir dentro de una capa visible.
function items(root) {
  return [...root.querySelectorAll('button, select')].filter(el =>
    !el.disabled && !el.hidden && el.offsetParent !== null && el.getClientRects().length &&
    getComputedStyle(el).visibility !== 'hidden');
}

function setCurrent(el) {
  current?.classList.remove('pad-focus');
  current = el;
  if (!el) return;
  el.classList.add('pad-focus');
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function first(list) {
  const inside = list.filter(el => !el.closest('.menu-nav'));
  return inside.find(el => el.matches('[data-mode].selected')) || inside[0] || list[0] || null;
}

function centre(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// El más cercano en la dirección pedida; lo que queda muy de lado cuenta el doble.
function nearest(list, from, dx, dy) {
  const c = centre(from);
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === from) continue;
    const p = centre(el);
    const along = (p.x - c.x) * dx + (p.y - c.y) * dy;
    if (along <= 4) continue;
    const side = Math.abs((p.x - c.x) * dy - (p.y - c.y) * dx);
    const score = along + side * 2;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

function step(sel, d) {
  const opts = [...sel.options].filter(o => !o.disabled && !o.hidden);
  const i = opts.findIndex(o => o.value === sel.value);
  const o = opts[Math.max(0, Math.min(opts.length - 1, i + d))];
  if (!o || o.value === sel.value) return;
  sel.value = o.value;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}

function readDir(g) {
  let x = g.axes[0] || 0, y = g.axes[1] || 0;
  if (g.mapping === 'standard') {
    if (g.buttons[14]?.pressed) x = -1;
    if (g.buttons[15]?.pressed) x = 1;
    if (g.buttons[12]?.pressed) y = -1;
    if (g.buttons[13]?.pressed) y = 1;
  } else {
    const h = g.axes[9];
    if (h !== undefined && h >= -1.05 && h <= 1.05) {
      const i = Math.round((h + 1) / (2 / 7));
      [x, y] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][i] || [x, y];
    }
  }
  if (Math.max(Math.abs(x), Math.abs(y)) < 0.5) return null;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
}

const VEC = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** Se llama en cada fotograma. root: la capa activa (menú o pausa) o null si no hay.
 *  onBack: qué hacer con ALTO cuando no se está cambiando un desplegable. */
export function pollPadNav(root, dt, onBack) {
  const g = connectedPads()[0];
  if (!root || !g) { held = null; aWas = bWas = true; if (!root) { editing = null; setCurrent(null); } return; }
  const map = getPadMap();
  const a = padPressed(g, map.raso), b = padPressed(g, map.alto);
  const aDown = a && !aWas, bDown = b && !bWas;
  aWas = a; bWas = b;

  const list = items(root);
  // Al cambiar de pantalla, el foco salta al primer botón de la nueva (o al elegido en ella).
  if (current && !list.includes(current)) { editing = null; setCurrent(first(list)); }

  const dir = readDir(g);
  let fire = false;
  if (dir !== held) { held = dir; heldFor = 0; next = FIRST; fire = !!dir; }
  else if (dir) { heldFor += dt; if (heldFor >= next) { next += REPEAT; fire = true; } }

  if (fire) {
    document.body.classList.add('pad-mode');
    if (!current) setCurrent(first(list));
    else if (editing) {
      if (dir === 'left' || dir === 'up') step(editing, -1);
      else step(editing, 1);
    } else {
      const to = nearest(list, current, ...VEC[dir]);
      if (to) setCurrent(to);
    }
  }

  if (aDown) {
    document.body.classList.add('pad-mode');
    if (!current) setCurrent(first(list));
    else if (current.tagName === 'SELECT') {
      editing = editing ? null : current;
      current.classList.toggle('pad-edit', !!editing);
    } else current.click();
  }
  if (bDown) {
    if (editing) { editing.classList.remove('pad-edit'); editing = null; }
    else onBack?.();
  }
}

/** Para no chutar al empezar: el juego no ve los botones del mando hasta que se suelten. */
export function padButtonsHeld() {
  const g = connectedPads()[0];
  return !!g && g.buttons.some(x => x.pressed);
}
