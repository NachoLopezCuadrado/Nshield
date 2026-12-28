// Botones de arreglo de «Dejar perfecto» (npm test).
//
// No se toca el Mac: los módulos que ejecutan órdenes se sustituyen por dobles.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pendingUpdates, hostRedirects, withoutRedirects } = require('../src/ipc/detect');

const LIST = `Software Update Tool

Finding available software
Software Update found the following new or updated software:
* Label: Command Line Tools for Xcode 27.3-27.3
\tTitle: Command Line Tools for Xcode 27.3, Version: 27.3, Size: 883903KiB, Recommended: YES, 
* Label: macOS 27.3.1-26C91
\tTitle: macOS 27.3.1, Version: 27.3.1, Size: 3203291KiB, Recommended: YES, Action: restart, 
`;
const ONLY_MACOS = LIST.replace(/\* Label: Command[^\n]*\n[^\n]*\n/, '');
const CLT = 'Command Line Tools for Xcode 27.3-27.3';

test('pendingUpdates separa lo que reinicia el Mac de lo que no', () => {
  assert.deepEqual(pendingUpdates(LIST), [
    { label: CLT, restart: false },
    { label: 'macOS 27.3.1-26C91', restart: true },
  ]);
  assert.deepEqual(pendingUpdates('* Label: Firmware-1\n\tTitle: F, Action: restart,\n'), [{ label: 'Firmware-1', restart: true }]);
  assert.deepEqual(pendingUpdates('No new software available.'), []);
});

test('withoutRedirects comenta solo lo añadido y no pierde ninguna línea', () => {
  const hosts = '##\n127.0.0.1\tlocalhost\n255.255.255.255\tbroadcasthost\n::1 localhost\n0.0.0.0 banco.es\n';
  assert.deepEqual(hostRedirects(hosts), ['0.0.0.0 banco.es']);
  const after = withoutRedirects(hosts);
  assert.equal(after, hosts.replace('0.0.0.0', '# N Shield: 0.0.0.0'));
  assert.deepEqual(hostRedirects(after), []);
});

test('install-updates del asistente instala lo que no reinicia y nunca macOS', (t) => {
  const { HELPER_SCRIPT } = require('../src/ipc/privileged');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nshield-upd-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'list.txt'), LIST);
  fs.writeFileSync(path.join(dir, 'softwareupdate'),
    `#!/bin/bash\nif [ "$1" = "-l" ]; then cat "${dir}/list.txt"; else echo "$1|$2" >> "${dir}/calls"; fi\n`, { mode: 0o755 });
  // El mismo script, con el softwareupdate falso delante y sin exigir root.
  const script = HELPER_SCRIPT
    .replace('export PATH=', `export PATH=${dir}:`)
    .replace(/^if \[ "\$\(id -u\)".*$/m, '');
  assert.notEqual(script, HELPER_SCRIPT);
  const out = execFileSync('/bin/bash', ['-s', '--', 'install-updates'], { input: script, encoding: 'utf-8' });
  assert.match(out, /@@NSHIELD:install-updates:0/);
  assert.equal(fs.readFileSync(path.join(dir, 'calls'), 'utf-8'), `-i|${CLT}\n`);
});

// ─── Recorrido completo con dobles ───────────────────────────────────────────

function load(t, { cancel = false, version = 3 } = {}) {
  const w = { updates: LIST, opened: [], priv: [], helperInstalls: 0, disabled: [], firewall: true };
  const ipc = (n) => require.resolve(`../src/ipc/${n}`);
  const mock = (id, exports) => { require.cache[id] = { id, filename: id, loaded: true, exports }; };
  const ids = ['helpers', 'privileged', 'malware', 'startup', 'egress'].map(ipc);
  const saved = [...ids, ipc('perfect')].map((id) => [id, require.cache[id]]);
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'nshield-home-'));
  const home = process.env.HOME;
  process.env.HOME = empty;
  t.after(() => {
    process.env.HOME = home;
    fs.rmSync(empty, { recursive: true, force: true });
    for (const [id, m] of saved) { if (m) require.cache[id] = m; else delete require.cache[id]; }
  });
  mock(ids[0], {
    formatSize: (n) => `${n} B`,
    runCmdAsync: async (cmd) => {
      const ok = (stdout) => ({ ok: true, stdout, stderr: '' });
      if (cmd.startsWith('open ')) { w.opened.push(cmd); return ok(''); }
      if (cmd.startsWith('softwareupdate')) return ok(w.updates);
      if (cmd.includes('getglobalstate')) return ok(w.firewall ? 'Firewall is enabled.' : 'Firewall is disabled.');
      if (cmd.includes('getstealthmode')) return ok('stealth mode is on');
      if (cmd.startsWith('spctl')) return ok('assessments enabled');
      if (cmd.startsWith('fdesetup')) return ok('FileVault is Off.');
      if (cmd.startsWith('csrutil')) return ok('status: enabled.');
      if (cmd.includes('AutomaticCheckEnabled')) return ok('A=1\nB=1');
      if (cmd.includes('askForPasswordDelay')) return ok('0');
      if (cmd.includes('askForPassword')) return ok('1');
      return ok('');
    },
  });
  mock(ids[1], {
    helperStatus: async () => ({ installed: true, outdated: false, version, updatable: version < 3 }),
    installHelper: async () => { w.helperInstalls++; version = 3; return { success: true }; },
    runAsAdmin: async () => ({ code: 0, cancelled: false }),
    runPrivileged: async (actions) => {
      if (cancel && actions[0] === 'install-updates') return { success: false, cancelled: true, results: {} };
      w.priv.push(...actions);
      if (actions.includes('install-updates')) w.updates = ONLY_MACOS;
      if (actions[0] === 'firewall-on') w.firewall = true;
      return { success: true, results: Object.fromEntries(actions.map((a) => [a, { ok: true, output: '' }])) };
    },
  });
  mock(ids[2], { scanMalware: async () => ({ threats: [], summary: { total: 0 }, stats: { filesScanned: 5 } }), quarantineFiles: async () => ({}) });
  mock(ids[3], { disableStartupItem: async (p) => { w.disabled.push(p); return { success: true, message: 'ok' }; } });
  mock(ids[4], { quickCheck: async () => ({ total: 0, suspicious: [], review: [] }) });
  delete require.cache[ipc('perfect')];
  const h = {};
  require('../src/ipc/perfect').registerPerfectHandlers({ handle: (ch, fn) => { h[ch] = fn; } });
  w.msgs = [];
  const event = { sender: { isDestroyed: () => false, send: (_, m) => w.msgs.push(structuredClone(m)) } };
  w.call = (ch, arg) => h[ch](event, arg);
  w.step = async (id) => (await w.call('perfect:state')).steps.find((s) => s.id === id);
  return w;
}

test('el aviso de actualizaciones se arregla desde su botón', async (t) => {
  const w = load(t);
  const summary = await w.call('perfect:run');
  const step = await w.step('updates');
  assert.equal(step.status, 'warning');
  assert.deepEqual(step.fixes.map((f) => f.label), ['Instalar Command Line Tools for Xcode 27.3', 'Actualizar macOS']);
  const inBox = summary.warnings.find((x) => x.stepId === 'updates');
  assert.deepEqual(inBox.fixes.map((f) => f.id), step.fixes.map((f) => f.id), 'el mismo botón arriba y abajo');
  structuredClone(summary); // lo que se manda a la ventana no lleva funciones

  w.msgs.length = 0;
  const r = await w.call('perfect:fix', step.fixes[0].id);
  assert.equal(r.success, true, r.message);
  assert.equal(w.msgs[0].step.status, 'running');
  assert.equal(w.msgs.at(-1).type, 'done');
  const after = await w.step('updates');
  assert.equal(after.detail, '1 pendiente(s): macOS 27.3.1-26C91');
  assert.deepEqual(after.fixes.map((f) => f.label), ['Actualizar macOS']);
  assert.ok((await w.call('perfect:state')).summary.fixed.some((x) => x.includes(CLT)));
  assert.equal((await w.call('perfect:fix', step.fixes[0].id)).success, false, 'un botón antiguo ya no hace nada');

  const open = await w.call('perfect:fix', after.fixes[0].id);
  assert.equal(open.manual, true);
  assert.match(w.opened[0], /Software-Update-Settings/);
  assert.equal((await w.step('updates')).status, 'warning', 'abrir Ajustes no lo da por resuelto');

  w.updates = 'No new software available.';
  assert.equal((await w.call('perfect:recheck', 'updates')).message, 'Resuelto');
  const end = await w.call('perfect:state');
  assert.equal(end.steps.find((s) => s.id === 'updates').status, 'done');
  assert.ok(end.summary.score > summary.score);
});

test('cancelar la clave deja el aviso y su botón como estaban', async (t) => {
  const w = load(t, { cancel: true });
  await w.call('perfect:run');
  const before = await w.step('updates');
  const r = await w.call('perfect:fix', before.fixes[0].id);
  assert.equal(r.cancelled, true);
  assert.deepEqual(await w.step('updates'), before);
});

test('con un asistente anterior se renueva una sola vez antes de instalar', async (t) => {
  const w = load(t, { version: 2 });
  await w.call('perfect:run');
  assert.equal(w.helperInstalls, 0, 'la pasada normal no pide nada');
  await w.call('perfect:fix', (await w.step('updates')).fixes[0].id);
  assert.equal(w.helperInstalls, 1);
  assert.ok(w.priv.includes('install-updates'));
});

test('un ajuste apagado después se activa desde la comprobación final', async (t) => {
  const w = load(t);
  await w.call('perfect:run');
  w.firewall = false;
  await w.call('perfect:recheck', 'audit');
  let { summary } = await w.call('perfect:state');
  const warn = summary.warnings.find((x) => x.title.startsWith('Firewall'));
  const r = await w.call('perfect:fix', warn.fixes[0].id);
  assert.equal(r.success, true, r.message);
  ({ summary } = await w.call('perfect:state'));
  assert.ok(!summary.warnings.some((x) => x.title.startsWith('Firewall')));
});

test('la ventana solo puede mandar identificadores conocidos', async (t) => {
  const w = load(t);
  assert.equal((await w.call('perfect:fix', 'updates-1')).success, false);
  await w.call('perfect:run');
  assert.equal((await w.call('perfect:fix', '/bin/rm')).success, false);
  assert.equal((await w.call('perfect:recheck', 'constructor')).success, false);
});
