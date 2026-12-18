// Pruebas de los comandos que N Shield ejecuta como root (npm test).
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const { shq, normalizeIp, pfBlockScript, isSafeAppPath, PF_RULES } = require('../src/ipc/shell-safe');

test('shq: el shell recibe exactamente el mismo texto, sin ejecutar nada', () => {
  for (const s of ['/Applications/Mi App.app', "a'b", 'x; echo INYECTADO', '$(echo INYECTADO)', '`echo INYECTADO`', 'a"b\\c']) {
    assert.equal(execFileSync('/bin/sh', ['-c', `printf %s ${shq(s)}`], { encoding: 'utf-8' }), s);
  }
});

test('pfBlockScript: sin archivo en /tmp, reglas por stdin', () => {
  const sh = pfBlockScript('45.9.148.3');
  assert.ok(!/\/tmp\b/.test(sh), 'no usa /tmp');
  assert.match(sh, /pfctl -a com\.nshield -f - /);
  assert.match(sh, /-T add 45\.9\.148\.3 /);
  const b64 = sh.match(/echo ([A-Za-z0-9+/=]+) \|/)[1];
  assert.equal(Buffer.from(b64, 'base64').toString('utf-8'), PF_RULES);
});

test('pfBlockScript: rechaza todo lo que no sea una IP', () => {
  for (const bad of ['1.2.3.4; echo INYECTADO', '$(echo INYECTADO)', '', 'example.com', '1.2.3.4 5.6.7.8', null]) {
    assert.throws(() => pfBlockScript(bad), /IP no válida/);
  }
  assert.match(pfBlockScript('::ffff:8.8.8.8'), /-T add 8\.8\.8\.8 /);
  assert.match(pfBlockScript('2a00:1450:4003:80f::200e'), /-T add 2a00:1450:4003:80f::200e /);
  assert.equal(normalizeIp(' 10.0.0.1 '), '10.0.0.1');
});

test('isSafeAppPath: absoluta, sin control ni "..", y existente', () => {
  const yes = () => true;
  assert.equal(isSafeAppPath('/Applications/Google Chrome.app', yes), true);
  assert.equal(isSafeAppPath('Applications/X.app', yes), false);
  assert.equal(isSafeAppPath('/Applications/X.app\n; echo INYECTADO', yes), false);
  assert.equal(isSafeAppPath('/Applications/../etc/hosts', yes), false);
  assert.equal(isSafeAppPath({}, yes), false);
  assert.equal(isSafeAppPath('/Applications/NoExiste.app', () => false), false);
});
