// «Cerrar proceso» del monitor de envíos: solo se cierra el PID elegido (npm test).
//
// 18-dic-2026: cerrar una fila mandaba SIGTERM a todos los node del Mac a la vez
// (conectores MCP de Claude, vite, el puente del Brain). Estas pruebas lo fijan.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const core = require('../src/ipc/egress/core');

// ─── Lógica pura ─────────────────────────────────────────────────────────────

const TREE = core.parsePsTree([
  '    1     0 /sbin/launchd',
  '  500     1 /Applications/Claude.app/Contents/MacOS/Claude',
  '  510   500 /Applications/Claude.app/Contents/Helpers/disclaimer --pgroup /opt/homebrew/bin/node /Users/n/open-brain/server.js',
  '  511   510 /opt/homebrew/bin/node /Users/n/open-brain/server.js',
  '  520     1 /opt/homebrew/bin/node /Users/n/bridge/index.js',
  '  600     1 /System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal',
  '  601   600 -zsh',
  '  602   601 /opt/homebrew/bin/node /Users/n/web/node_modules/.bin/vite --port 5173',
  '  700   601 /Users/n/.local/share/claude/versions/2.3.1 --resume',
  '  701   700 /opt/homebrew/bin/node /opt/homebrew/bin/npm exec @playwright/mcp',
].join('\n'));
const JOBS = core.parseLaunchctlList([
  'PID\tStatus\tLabel',
  '520\t0\tcom.nacho.openbrain-bridge',
  '500\t0\tapplication.com.anthropic.claudefordesktop.123.456',
  '600\t0\tapplication.com.apple.Terminal.1.2',
  '-\t0\tcom.apple.something',
].join('\n'));

test('parseLaunchctlList: solo trabajos de launchd, no las apps abiertas a mano', () => {
  assert.deepEqual([...JOBS.entries()], [[520, 'com.nacho.openbrain-bridge']]);
});

test('killGuard: protege Claude, sus conectores MCP y los trabajos de launchd', () => {
  const g = (pid) => core.killGuard(pid, TREE, { jobs: JOBS, selfPid: 9999, selfPpid: 9998 });
  assert.equal(g(500).allowed, false, 'Claude.app');
  assert.equal(g(511).allowed, false, 'conector MCP colgado de Claude vía disclaimer');
  assert.match(g(511).reason, /Claude/);
  assert.equal(g(701).allowed, false, 'conector MCP del claude de terminal');
  assert.equal(g(520).allowed, false, 'puente del Brain lanzado por launchd');
  assert.match(g(520).reason, /launchd \(com\.nacho\.openbrain-bridge\)/);
  assert.equal(g(602).allowed, true, 'un vite abierto desde Terminal sí se puede cerrar');
  assert.equal(g(1).allowed, false);
  assert.equal(g(9999).allowed, false);
  assert.equal(g(4242).allowed, false, 'PID que ya no existe');
});

test('groupKey: los intérpretes se agrupan por comando, el resto por ejecutable', () => {
  const node = '/opt/homebrew/bin/node';
  assert.notEqual(core.groupKey(node, TREE.get(511).args, 511), core.groupKey(node, TREE.get(602).args, 602));
  assert.equal(core.groupKey(node, 'node a.js', 1), core.groupKey(node, 'node a.js', 2));
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  assert.equal(core.groupKey(chrome, `${chrome} --type=x`, 1), core.groupKey(chrome, `${chrome} --type=y`, 2));
  for (const x of ['node', 'python3', 'python3.12', 'bun', 'deno', 'ruby', 'java']) assert.ok(core.isInterpreter(`/usr/bin/${x}`), x);
});

test('scriptLabel: nombre legible para cada script', () => {
  assert.equal(core.scriptLabel(TREE.get(701).args, '/opt/homebrew/bin/node'), 'npm exec @playwright/mcp');
  assert.equal(core.scriptLabel(TREE.get(511).args, '/opt/homebrew/bin/node'), 'server.js');
});

// ─── Integración: varios node reales con comandos distintos ─────────────────

function fakeIpc() {
  const h = {};
  return { handle: (ch, fn) => { h[ch] = fn; }, call: (ch, arg) => h[ch]({}, arg) };
}

test('Cerrar un node no toca a los demás node', { timeout: 60000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nshield-kill-'));
  const server = net.createServer((s) => s.on('error', () => {}));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  // Nietos huérfanos (su padre pasa a ser launchd), para que no cuelguen de quien
  // lance las pruebas: si se lanzan desde Claude, killGuard los protegería.
  const spawnOrphan = (tag) => new Promise((resolve) => {
    const code = `require('net').connect(${port},'127.0.0.1');setInterval(()=>{},1000)`;
    const launcher = spawn(process.execPath, ['-e',
      `const c=require('child_process').spawn(process.execPath,['-e',${JSON.stringify(code)},'nshield-test-${tag}'],{detached:true,stdio:'ignore'});c.unref();process.stdout.write(String(c.pid))`]);
    let out = '';
    launcher.stdout.on('data', (d) => { out += d; });
    launcher.on('exit', () => resolve(Number(out)));
  });
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const pids = await Promise.all(['uno', 'dos', 'tres'].map(spawnOrphan));
  t.after(() => {
    for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch {} }
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((r) => setTimeout(r, 1200));

  const egress = require('../src/ipc/egress');
  const ipc = fakeIpc();
  egress.registerEgressHandlers(ipc, { getPath: () => dir, whenReady: () => new Promise(() => {}) });
  await ipc.call('egress:set-settings', { externalLookups: false, watch: false, notify: false });
  const res = await ipc.call('egress:scan');
  assert.ok(!res.error, res.error);

  const rows = res.processes.filter((p) => (p.pids || []).some((x) => pids.includes(x)));
  assert.equal(rows.length, 3, 'cada node con un comando distinto va en su propia fila');
  for (const r of rows) {
    assert.equal(r.members.length, 1);
    assert.match(r.members[0].args, /nshield-test-(uno|dos|tres)/);
  }

  const [victim, ...others] = pids;
  const out = await ipc.call('egress:kill', { pid: victim });
  assert.equal(out.success, true, out.message);
  assert.equal(alive(victim), false, 'el elegido se cerró');
  for (const pid of others) assert.equal(alive(pid), true, `PID ${pid} sigue vivo`);

  // Un PID que no salió en el análisis no se cierra.
  const stranger = await ipc.call('egress:kill', { pid: process.pid });
  assert.equal(stranger.success, false);
  egress.stopWatch();
});
