// Pruebas del monitor de envíos de datos: `npm test` (node:test, sin dependencias).
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/ipc/egress/core');

const { VERDICT } = core;

// ─── Parsers ────────────────────────────────────────────────────────────────

const LSOF = [
  'p638', 'crapportd', 'u501',
  'f18', 'PTCP', 'n192.168.1.36:49152->192.168.1.37:56104', 'TST=ESTABLISHED', 'TQR=0', 'TQS=0',
  'f19', 'PUDP', 'n*:3722',
  'p900', 'cGoogle Chrome He', 'u501',
  'f30', 'PTCP', 'n10.0.0.5:50000->142.250.184.14:443', 'TST=ESTABLISHED',
  'f31', 'PTCP', 'n10.0.0.5:50001->142.250.184.14:443', 'TST=ESTABLISHED',
  'f32', 'PTCP', 'n10.0.0.5:50002->142.250.184.14:443', 'TST=CLOSE_WAIT',
  'f33', 'PUDP', 'n[2a01:db8::1]:51000->[2a00:1450:4003:80f::200e]:443',
  'f34', 'PTCP', 'n[fe80:15::da13:32d8:7f9d:eb13]:1024->[fe80:15::d15e:f86e:4d1d:5eba]:1024', 'TST=ESTABLISHED',
  'p77', 'cevil', 'u501',
  'f5', 'PTCP', 'n10.0.0.5:51515->45.9.148.3:4444', 'TST=ESTABLISHED',
].join('\n');

test('parseLsofF: conexiones salientes con pid, comando, destino y puerto', () => {
  const c = core.parseLsofF(LSOF);
  assert.equal(c.length, 6);
  const chrome = c.filter((x) => x.pid === 900);
  assert.equal(chrome.length, 4, 'CLOSE_WAIT fuera; UDP conectado y enlace local dentro');
  assert.deepEqual(chrome.map((x) => [x.proto, x.ip, x.port]), [
    ['TCP', '142.250.184.14', 443],
    ['TCP', '142.250.184.14', 443],
    ['UDP', '2a00:1450:4003:80f::200e', 443],
    ['TCP', 'fe80:15::d15e:f86e:4d1d:5eba', 1024],
  ]);
  assert.equal(c.find((x) => x.pid === 77).command, 'evil');
  assert.equal(c.find((x) => x.pid === 77).port, 4444);
  assert.ok(!c.some((x) => x.ip === '*'), 'UDP sin destino (escuchando) no cuenta');
});

test('parseNettop: nombre con puntos, pid y bytes', () => {
  const out = ',bytes_in,bytes_out,\nsyslogd.380,0,48821,\nio.tailscale.ip.877,282430540,152049764,\nGoogle Chrome H.900,10,20,\nbasura\n';
  const n = core.parseNettop(out);
  assert.deepEqual(n[877], { name: 'io.tailscale.ip', bytesIn: 282430540, bytesOut: 152049764 });
  assert.equal(n[900].name, 'Google Chrome H');
  assert.equal(n[380].bytesOut, 48821);
  assert.equal(Object.keys(n).length, 3);
});

test('uploadRates: tasa por segundo y 0 si el contador baja', () => {
  const a = { 1: { bytesOut: 1000 }, 2: { bytesOut: 5000 } };
  const b = { 1: { bytesOut: 3000 }, 2: { bytesOut: 10 }, 3: { bytesOut: 99 } };
  assert.deepEqual(core.uploadRates(a, b, 2), { 1: 1000, 2: 0, 3: 0 });
});

test('parsePs: rutas con espacios', () => {
  const ps = core.parsePs('  638 /usr/libexec/rapportd\n  900 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n');
  assert.equal(ps[900], '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
});

test('parseCodesign: Apple, Developer ID, ad-hoc y sin firmar', () => {
  const apple = core.parseCodesign('Identifier=com.apple.rapportd\nAuthority=macOS Software Signing\nAuthority=Apple Code Signing Certification Authority\nAuthority=Apple Root CA\nTeamIdentifier=not set\n');
  assert.equal(apple.apple, true);
  assert.equal(apple.teamId, null);
  const g = core.parseCodesign('Identifier=com.google.Chrome\nAuthority=Developer ID Application: Google LLC (EQHXZ8M8AV)\nAuthority=Developer ID Certification Authority\nTeamIdentifier=EQHXZ8M8AV\n');
  assert.equal(g.devId, true);
  assert.equal(g.developer, 'Google LLC');
  assert.equal(g.teamId, 'EQHXZ8M8AV');
  const adhoc = core.parseCodesign('Identifier=node-55\nCodeDirectory v=20400 size=1254 flags=0x2(adhoc) hashes=33+2\nSignature=adhoc\nTeamIdentifier=not set\n');
  assert.equal(adhoc.adhoc, true);
  assert.equal(adhoc.devId, false);
  const none = core.parseCodesign('/tmp/x: code object is not signed at all\n');
  assert.equal(none.unsigned, true);
  assert.equal(none.signed, false);
});

test('parseSpctl: notarizado y sistema', () => {
  assert.equal(core.parseSpctl('/x: accepted\nsource=Notarized Developer ID\norigin=Developer ID Application: Google LLC').notarized, true);
  assert.equal(core.parseSpctl('/x: rejected (the code is valid but does not seem to be an app)\norigin=macOS Software Signing\nsource=Apple System').appleSystem, true);
  assert.equal(core.parseSpctl('/x: rejected').notarized, false);
});

test('parseRdap: organización, país y ASN', () => {
  const arin = { name: 'GOOGLE', arin_originas0_originautnums: [15169], entities: [{ roles: ['registrant'], vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'Google LLC'], ['adr', { label: '1600 Amphitheatre Parkway\nMountain View\nCA\n94043\nUnited States' }, 'text', ['']]]] }] };
  assert.deepEqual(core.parseRdap(arin), { org: 'Google LLC', network: 'GOOGLE', country: 'United States', asn: 'AS15169' });
  const ripe = { name: 'WIKIMEDIA-EU-NET', country: 'NL', entities: [{ roles: ['registrant'], vcardArray: ['vcard', [['fn', {}, 'text', 'RIPE-NCC-END-MNT']]] }, { roles: ['registrant'], vcardArray: ['vcard', [['fn', {}, 'text', 'Wikimedia Foundation, Inc.']]] }] };
  assert.equal(core.parseRdap(ripe).org, 'Wikimedia Foundation, Inc.');
  assert.equal(core.parseRdap(ripe).country, 'NL');
  assert.equal(core.parseRdap(null), null);
});

test('ipScope: loopback, LAN, Tailscale, internet', () => {
  assert.equal(core.ipScope('127.0.0.1'), 'loopback');
  assert.equal(core.ipScope('192.168.1.37'), 'lan');
  assert.equal(core.ipScope('172.20.1.1'), 'lan');
  assert.equal(core.ipScope('172.32.1.1'), 'internet');
  assert.equal(core.ipScope('100.101.102.103'), 'vpn');
  assert.equal(core.ipScope('fe80::1'), 'lan');
  assert.equal(core.ipScope('fd7a:115c:a1e0::1'), 'vpn');
  assert.equal(core.ipScope('::ffff:8.8.8.8'), 'internet');
  assert.equal(core.ipScope('2a00:1450:4003:80f::200e'), 'internet');
});

// ─── Veredictos ─────────────────────────────────────────────────────────────

const SIGN = {
  apple: core.parseCodesign('Authority=macOS Software Signing\nTeamIdentifier=not set\nIdentifier=com.apple.rapportd'),
  google: core.parseCodesign('Identifier=com.google.Chrome\nAuthority=Developer ID Application: Google LLC (EQHXZ8M8AV)\nTeamIdentifier=EQHXZ8M8AV'),
  slack: core.parseCodesign('Identifier=com.tinyspeck.slackmacgap\nAuthority=Developer ID Application: Slack Technologies, Inc. (BQR82RBBHL)\nTeamIdentifier=BQR82RBBHL'),
  dev: core.parseCodesign('Identifier=com.acme.widget\nAuthority=Developer ID Application: Acme SL (ABCDE12345)\nTeamIdentifier=ABCDE12345'),
  adhoc: core.parseCodesign('Identifier=a.out\nSignature=adhoc\nTeamIdentifier=not set'),
  unsigned: core.parseCodesign('code object is not signed at all'),
};

const proc = (o) => ({ name: 'x', path: '/Applications/X.app/Contents/MacOS/X', notarized: true, ...o, facts: core.pathFacts(o.path || '/Applications/X.app/Contents/MacOS/X', '/Users/n') });
const dest = (o) => ({ ip: '1.2.3.4', port: 443, proto: 'TCP', ...o });

test('Legítimo: Chrome (Google, notarizado) hacia Google', () => {
  const r = core.judgeConnection(
    proc({ path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', sign: SIGN.google, bundleId: 'com.google.Chrome', browser: true }),
    dest({ ip: '142.250.184.14', host: 'mad41s14-in-f14.1e100.net', org: 'Google LLC' }));
  assert.equal(r.verdict, VERDICT.OK);
  assert.ok(r.reasons.some((x) => /mismo desarrollador/.test(x)));
});

test('Legítimo: Slack hacia AWS (infraestructura común)', () => {
  const r = core.judgeConnection(
    proc({ path: '/Applications/Slack.app/Contents/MacOS/Slack', sign: SIGN.slack, bundleId: 'com.tinyspeck.slackmacgap' }),
    dest({ host: 'ec2-3-1-1-1.compute-1.amazonaws.com', org: 'Amazon Technologies Inc.' }));
  assert.equal(r.verdict, VERDICT.OK);
});

test('Legítimo: servicio de Apple sin DNS inverso pero de Apple', () => {
  const r = core.judgeConnection(
    proc({ path: '/usr/libexec/rapportd', sign: SIGN.apple, notarized: true }),
    dest({ ip: '17.57.144.10', host: null, org: 'Apple Inc.' }));
  assert.equal(r.verdict, VERDICT.OK);
});

test('Legítimo: red local, aunque el proceso no esté firmado', () => {
  const r = core.judgeConnection(proc({ path: '/tmp/x', sign: SIGN.unsigned }), dest({ ip: '192.168.1.20' }));
  assert.equal(r.verdict, VERDICT.OK);
  assert.ok(r.tags.includes('local'));
});

test('Revisar: app notarizada hacia un destino ajeno a su desarrollador', () => {
  const r = core.judgeConnection(
    proc({ path: '/Applications/Widget.app/Contents/MacOS/Widget', sign: SIGN.dev, bundleId: 'com.acme.widget' }),
    dest({ host: 'srv1.hosting-raro.example', org: 'Hosting Raro SRL' }));
  assert.equal(r.verdict, VERDICT.REVIEW);
  assert.ok(r.reasons.some((x) => /no asociado/.test(x)));
});

test('Revisar (rastreo/telemetría, no malware): app legítima hacia analítica', () => {
  const r = core.judgeConnection(
    proc({ path: '/Applications/Widget.app/Contents/MacOS/Widget', sign: SIGN.dev, bundleId: 'com.acme.widget' }),
    dest({ host: 'api2.amplitude.com', org: 'Amazon.com, Inc.' }));
  assert.equal(r.verdict, VERDICT.REVIEW);
  assert.ok(r.tags.includes('rastreo'));
  assert.ok(r.reasons.some((x) => /Rastreo\/telemetría/.test(x)));
  assert.ok(!r.reasons.some((x) => /malware/.test(x) && !/no es malware/.test(x)));
});

test('Sospechoso: binario sin firmar en /tmp hacia puerto 4444 sin DNS inverso', () => {
  const r = core.judgeConnection(proc({ name: 'evil', path: '/tmp/.x/evil', sign: SIGN.unsigned }), dest({ ip: '45.9.148.3', port: 4444 }));
  assert.equal(r.verdict, VERDICT.BAD);
  const txt = r.reasons.join(' | ');
  assert.match(txt, /no está firmado/);
  assert.match(txt, /temporal/);
  assert.match(txt, /4444/);
  assert.match(txt, /DNS inverso/);
});

test('Sospechoso: ad-hoc en ~/Library oculto y arranca solo', () => {
  const r = core.judgeConnection(
    proc({ name: 'updater', path: '/Users/n/Library/.hidden/updater', sign: SIGN.adhoc, persistent: 'LaunchAgent de usuario: com.x.plist' }),
    dest({ host: 'x.example.net', org: 'Some Host' }));
  assert.equal(r.verdict, VERDICT.BAD);
  assert.match(r.reasons.join(' '), /arranca solo/);
});

test('Sospechoso: app firmada pero hacia Tor', () => {
  const r = core.judgeConnection(
    proc({ path: '/Applications/Widget.app/Contents/MacOS/Widget', sign: SIGN.dev, notarized: false }),
    dest({ ip: '185.220.101.1', port: 9001, host: null, org: null }));
  assert.equal(r.verdict, VERDICT.BAD);
});

test('Homebrew ad-hoc (node) a un servicio identificado: no se penaliza la firma', () => {
  const p = proc({ name: 'node', path: '/opt/homebrew/Cellar/node/26.9.0/bin/node', sign: SIGN.adhoc, devTool: true });
  const r = core.judgeConnection(p, dest({ host: 'registry.npmjs.org', org: 'Cloudflare, Inc.' }));
  assert.equal(r.verdict, VERDICT.OK);
  assert.ok(!r.reasons.some((x) => /^Firma ad-hoc/.test(x)), 'la firma ad-hoc de Homebrew no suma sospecha');
});

test('Lista blanca: confiar en proceso o destino lo deja en Legítimo', () => {
  const p = proc({ path: '/tmp/x', sign: SIGN.unsigned });
  assert.equal(core.judgeConnection(p, dest({ port: 4444 }), { process: true }).verdict, VERDICT.OK);
  assert.equal(core.judgeConnection(p, dest({ port: 4444 }), { destination: true }).verdict, VERDICT.OK);
});

test('Subida grande sostenida: suma sospecha salvo en apps de sincronización', () => {
  const big = 80 * 1024 * 1024;
  const a = core.processFindings(proc({ name: 'Widget', path: '/Applications/Widget.app/Contents/MacOS/Widget', sign: SIGN.dev, sustainedUpload: big }));
  assert.ok(a.some((f) => /Subida grande/.test(f.text)));
  const b = core.processFindings(proc({ name: 'Dropbox', path: '/Applications/Dropbox.app/Contents/MacOS/Dropbox', sign: SIGN.dev, sustainedUpload: big }));
  assert.ok(!b.some((f) => /Subida grande/.test(f.text)));
});

test('judgeProcess: el peor veredicto de sus conexiones', () => {
  assert.equal(core.judgeProcess([{ verdict: VERDICT.OK }, { verdict: VERDICT.REVIEW }]), VERDICT.REVIEW);
  assert.equal(core.judgeProcess([{ verdict: VERDICT.OK }, { verdict: VERDICT.BAD }]), VERDICT.BAD);
  assert.equal(core.judgeProcess([]), VERDICT.OK);
});

test('parseLsofTxt: ruta real del ejecutable cuando ps solo da el nombre', () => {
  const r = core.parseLsofTxt('p85544\nftxt\nn/opt/homebrew/Cellar/node/26.9.0/bin/node\nftxt\nn/usr/lib/dyld\np80995\nftxt\nn/usr/bin/ssh\n');
  assert.deepEqual(r, { 85544: '/opt/homebrew/Cellar/node/26.9.0/bin/node', 80995: '/usr/bin/ssh' });
});

test('Intérprete de Apple (python/ssh) hacia IP desconocida: Revisar, no Legítimo', () => {
  const r = core.judgeConnection(
    proc({ name: 'Python', path: '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework/Versions/3.9/Resources/Python.app/Contents/MacOS/Python', sign: SIGN.apple, devTool: true }),
    dest({ ip: '104.18.2.115', host: null, org: null }));
  assert.equal(r.verdict, VERDICT.REVIEW);
});
