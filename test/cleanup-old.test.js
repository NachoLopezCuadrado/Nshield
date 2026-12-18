// Limpieza de cachés y registros: solo lo antiguo (npm test).
//
// 18-dic-2026: «Limpieza › Logs del Sistema» vació ~/Library/Logs entero y las
// apps abiertas (Claude) se quedaron escribiendo en archivos borrados. Estas
// pruebas usan un HOME falso: nunca tocan la carpeta personal de verdad.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

// HOME falso ANTES de cargar nada: cleanup.js usa os.homedir() y helpers.js
// copia el entorno al cargarse.
const FAKE = fs.mkdtempSync(path.join(os.tmpdir(), 'nshield-home-'));
process.env.HOME = FAKE;
assert.equal(os.homedir(), FAKE, 'os.homedir() debe ser el HOME falso');

const C = require('../src/ipc/clean-old');
const { registerCleanupHandlers } = require('../src/ipc/cleanup');

const DAY = 24 * 3600 * 1000;
const sh = (cmd) => execSync(cmd, { shell: '/bin/sh', stdio: 'pipe' });

// Crea un archivo con `bytes` bytes y antigüedad `days` días.
function file(p, days, bytes = 100) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, 'x'.repeat(bytes));
  const t = new Date(Date.now() - days * DAY);
  fs.utimesSync(p, t, t);
  return p;
}
const exists = (p) => fs.existsSync(p);

function freshRoot(name) {
  const root = path.join(FAKE, 'Library', name);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  return root;
}

function logsTree() {
  const L = freshRoot('Logs');
  return {
    L,
    oldTop: file(path.join(L, 'viejo.log'), 10, 300),
    newTop: file(path.join(L, 'nuevo.log'), 1),
    claudeMain: file(path.join(L, 'Claude', 'main.log'), 0),      // app abierta escribiendo
    claudeOld: file(path.join(L, 'Claude', 'mcp-2026-11.log'), 30, 500),
    onlyOldDir: path.join(L, 'App', 'Antigua'),
    onlyOld: file(path.join(L, 'App', 'Antigua', 'a.log'), 40, 200),
  };
}

test('registros: borra solo los de más de 7 días y deja los de las apps abiertas', () => {
  const t = logsTree();
  sh(C.oldLogsCmd(t.L));
  assert.ok(!exists(t.oldTop), 'el registro de 10 días se borra');
  assert.ok(!exists(t.claudeOld), 'el registro viejo de Claude se borra');
  assert.ok(exists(t.newTop), 'el registro de ayer se queda');
  assert.ok(exists(t.claudeMain), 'el main.log que Claude está escribiendo se queda');
  assert.ok(!exists(t.onlyOldDir), 'la subcarpeta que se queda vacía se quita');
  assert.ok(exists(path.join(t.L, 'App')), 'la carpeta de primer nivel de cada app se queda');
  assert.ok(exists(t.L), 'la carpeta Logs se queda');
});

test('cachés: borra solo lo de más de 3 días y nunca las del sistema que guardan cuentas', () => {
  const K = freshRoot('Caches');
  const oldApp = file(path.join(K, 'com.ejemplo.app', 'Cache.db'), 5);
  const recent = file(path.join(K, 'com.ejemplo.app', 'reciente.db'), 2);
  const cloud = file(path.join(K, 'CloudKit', 'estado.db'), 90);
  const akd = file(path.join(K, 'com.apple.akd', 'x'), 90);
  sh(C.oldCachesCmd(K));
  assert.ok(!exists(oldApp), 'la caché de 5 días se borra');
  assert.ok(exists(recent), 'la caché de 2 días se queda');
  assert.ok(exists(cloud), 'CloudKit no se toca aunque sea vieja');
  assert.ok(exists(akd), 'com.apple.akd no se toca aunque sea vieja');
});

test('el tamaño que se enseña es el de lo que se va a borrar, no el de toda la carpeta', () => {
  const t = logsTree();
  assert.equal(parseInt(sh(C.oldLogsBytesCmd(t.L)).toString(), 10), 300 + 500 + 200);
  const K = freshRoot('Caches');
  file(path.join(K, 'a', 'viejo'), 10, 1234);
  file(path.join(K, 'a', 'nuevo'), 0, 999);
  file(path.join(K, 'CloudKit', 'viejo'), 10, 777);
  assert.equal(parseInt(sh(C.oldCachesBytesCmd(K)).toString(), 10), 1234);
});

test('rutas con espacios, comillas y $ no rompen la orden', () => {
  const L = path.join(FAKE, 'Raro "dir" $HOME `x`');
  const old = file(path.join(L, 'sub', 'v.log'), 20);
  const keep = file(path.join(L, 'sub', 'n.log'), 0);
  sh(C.oldLogsCmd(L));
  assert.ok(!exists(old));
  assert.ok(exists(keep));
});

// ─── Los manejadores reales de la Limpieza (lo que llama el botón «Limpiar») ───
const handlers = {};
registerCleanupHandlers({ handle: (name, fn) => { handlers[name] = fn; } }, null);

test('Limpieza › escanear: registros y cachés enseñan solo lo antiguo y la Papelera no va marcada', async () => {
  logsTree();
  const K = freshRoot('Caches');
  file(path.join(K, 'a', 'viejo'), 10, 4096);
  file(path.join(K, 'a', 'nuevo'), 0, 8192);
  const cats = await handlers['cleanup:scan']();
  assert.ok(Array.isArray(cats), JSON.stringify(cats));
  const by = Object.fromEntries(cats.map((c) => [c.id, c]));
  assert.equal(by.logs.size, 300 + 500 + 200, 'logs: solo los bytes de más de 7 días');
  assert.match(by.logs.name, /más de 7 días/);
  assert.equal(by.caches.size, 4096, 'cachés: solo los bytes de más de 3 días');
  assert.match(by.caches.name, /más de 3 días/);
  assert.equal(by.trash.selected, false, 'vaciar la Papelera no se puede deshacer: no va marcada');
});

test('Limpieza › limpiar logs y cachés: no vacía las carpetas enteras', async () => {
  const t = logsTree();
  const K = freshRoot('Caches');
  const oldC = file(path.join(K, 'com.ejemplo', 'viejo'), 10);
  const newC = file(path.join(K, 'com.ejemplo', 'nuevo'), 0);
  const res = await handlers['cleanup:clean'](null, ['logs', 'caches']);
  assert.deepEqual(res.map((r) => [r.id, r.success]), [['logs', true], ['caches', true]]);
  assert.ok(!exists(t.oldTop) && !exists(t.claudeOld), 'los registros viejos se borran');
  assert.ok(exists(t.claudeMain) && exists(t.newTop), 'los registros recientes se quedan');
  assert.ok(!exists(oldC), 'la caché vieja se borra');
  assert.ok(exists(newC), 'la caché en uso se queda');
});

test.after(() => fs.rmSync(FAKE, { recursive: true, force: true }));
