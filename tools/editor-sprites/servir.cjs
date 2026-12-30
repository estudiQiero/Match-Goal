// Editor de sprites en el Mac: node tools/editor-sprites/servir.cjs [puerto]
// Lee www/js/sprite-data.js y, al pulsar «Guardar en el juego», lo sobrescribe (antes deja una copia en copias/).
const http = require('http'), fs = require('fs'), path = require('path');
let port = +(process.env.PORT || process.argv[2] || 8091);
// Busca el juego subiendo carpetas, así da igual en qué subcarpeta de Game/ esté el editor.
function findData() {
  for (let d = __dirname; ; d = path.dirname(d)) {
    const f = path.join(d, 'www', 'js', 'sprite-data.js');
    if (fs.existsSync(f)) return f;
    if (d === path.dirname(d)) return null;
  }
}
const DATA = process.env.SPRITE_DATA || findData();
if (!DATA) {
  console.error('No encuentro www/js/sprite-data.js.\nPon la carpeta editor-sprites dentro de la carpeta Game/ del juego y vuelve a probar.');
  process.exit(1);
}
const COPIES = process.env.SPRITE_COPIAS || path.join(__dirname, 'copias');
const FILES = { '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/core.js': ['core.js', 'text/javascript'], '/icono.png': ['icono.png', 'image/png'], '/app.webmanifest': ['app.webmanifest', 'application/manifest+json'] };

const handler = (req, res) => {
  const end = (code, body, type = 'text/plain') => { res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body); };
  const local = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!local.includes(req.headers.host)) return end(403, 'Solo desde este ordenador');
  const url = req.url.split('?')[0];
  if (req.method === 'PUT' && url === '/guardar') {
    // Otra página abierta en el navegador no puede escribir aquí.
    if (!local.some(h => req.headers.origin === 'http://' + h)) return end(403, 'Origen no permitido');
    const parts = []; let size = 0;
    req.on('data', d => { size += d.length; if (size > 2e7) req.destroy(); else parts.push(d); });
    req.on('end', () => {
      try {
        const text = Buffer.concat(parts).toString('utf8');
        const art = JSON.parse(text.slice(text.indexOf('{', text.indexOf('PLAYER_ART')), text.lastIndexOf('}') + 1));
        if (!text.includes('export const PLAYER_ART') || !art.anims?.quieto || !art.palette) throw new Error('contenido no válido');
        fs.mkdirSync(COPIES, { recursive: true });
        const name = `sprite-data-${new Date().toISOString().replace(/[:.]/g, '-')}.js`;
        fs.copyFileSync(DATA, path.join(COPIES, name));
        fs.writeFileSync(DATA + '.nuevo', text);
        fs.renameSync(DATA + '.nuevo', DATA);
        end(200, JSON.stringify({ copia: name }), 'application/json');
      } catch (e) { end(400, 'No se ha guardado: ' + e.message); }
    });
    return;
  }
  if (url === '/local') return end(200, '{"local":true}', 'application/json');
  if (url === '/sprite-data.js') return fs.readFile(DATA, (e, d) => e ? end(404, 'No encuentro sprite-data.js') : end(200, d, 'text/javascript'));
  const f = FILES[url];
  if (!f) return end(404, '404');
  fs.readFile(path.join(__dirname, f[0]), (e, d) => e ? end(404, '404') : end(200, d, f[1]));
};

// Escucha en las dos direcciones de «localhost» (IPv4 e IPv6). Si el puerto está ocupado, prueba el siguiente.
function start(tries) {
  const server = http.createServer(handler);
  server.on('error', e => {
    if (e.code === 'EADDRINUSE' && tries > 0) { port++; return start(tries - 1); }
    console.error('No se ha podido arrancar: ' + e.message); process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    http.createServer(handler).on('error', () => { /* sin IPv6: basta con IPv4 */ }).listen(port, '::1');
    console.log(`Editor de sprites en marcha. Abre esta dirección en el navegador:\n\n   http://localhost:${port}\n\nEdita: ${DATA}\nDeja esta ventana abierta mientras lo uses. Para cerrarlo: Ctrl + C.`);
  });
}
start(10);
