// ─── Monitor de envíos de datos (proceso principal) ──────────────────────────
//
// Qué hace: mira qué procesos tienen conexiones abiertas hacia fuera del Mac, a
// dónde (IP, nombre, organización, país, puerto), cuánto han subido y si es
// legítimo. Todo funciona como usuario normal: sin contraseña ni helper.
//
// Reglas de seguridad de este módulo:
//  • El renderer solo llama a canales IPC con acciones fijas. Ningún comando
//    se construye con texto del renderer: todo va por execFile sin shell.
//  • "Cerrar proceso" y "Mostrar en Finder" solo aceptan PIDs/rutas que salieron
//    en el último análisis, nunca valores arbitrarios.
//  • Las consultas externas (RDAP) solo envían la IP remota, nunca datos del
//    usuario, tienen límite y caché de 7 días, y se pueden desactivar.
//  • No se bloquea nada: el helper privilegiado no tiene una acción segura de pf.

const { execFile } = require('child_process');
const dns = require('dns');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('./core');

const { VERDICT } = core;
const DAY = 24 * 3600 * 1000;
const HISTORY_DAYS = 7;
const RDAP_TTL = 7 * DAY;
const RDAP_MAX_PER_SCAN = 30;
const UPLOAD_WINDOW_MS = 5 * 60 * 1000;

let dataDir = os.tmpdir();
let electron = null; // { Notification, shell, app } — se inyecta al registrar
const state = {
  config: null,
  history: null,
  rdap: null,
  lastScan: null,
  lastNettop: null,          // { t, data }
  uploadSamples: [],         // [{ t, data }] para subidas sostenidas
  notified: new Map(),       // clave → timestamp
  watchTimer: null,
  scanning: null,
};
const signCache = new Map(); // ruta|mtime → firma
const iconCache = new Map();
let persistenceCache = { t: 0, map: new Map() };

// ─── Utilidades ─────────────────────────────────────────────────────────────

const ENV = { ...process.env, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LC_ALL: 'C' };

function run(file, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(file, args, { encoding: 'utf-8', timeout, env: ENV, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ ok: !err, stdout: stdout || '', stderr: stderr || '' }));
  });
}

const file = (n) => path.join(dataDir, n);
function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf-8')); } catch { return fallback; }
}
function writeJson(name, obj) {
  try {
    const tmp = file(`${name}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, file(name));
  } catch {}
}

const DEFAULT_CONFIG = {
  externalLookups: true, // consultas RDAP (organización/país) con solo la IP
  watch: true,           // vigilancia en segundo plano
  intervalSec: 45,
  notify: true,
  trustedProcesses: [],  // rutas de ejecutable
  trustedDestinations: [], // dominios o IPs
};

function config() {
  if (!state.config) state.config = { ...DEFAULT_CONFIG, ...readJson('egress-config.json', {}) };
  return state.config;
}
function saveConfig() { writeJson('egress-config.json', state.config); }

// ─── Firma del ejecutable (caché por ruta + mtime) ───────────────────────────

async function signatureOf(exePath) {
  if (!exePath || !exePath.startsWith('/')) return { sign: core.parseCodesign(''), notarized: null };
  let mtime = 0;
  try { mtime = fs.statSync(exePath).mtimeMs; } catch { return { sign: { ...core.parseCodesign(''), missing: true }, notarized: null }; }
  const key = `${exePath}|${mtime}`;
  if (signCache.has(key)) return signCache.get(key);
  const [cs, sp] = await Promise.all([
    run('/usr/bin/codesign', ['-dv', '--verbose=2', exePath], 20000),
    run('/usr/sbin/spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', '-vv', exePath], 20000),
  ]);
  const sign = core.parseCodesign(cs.stderr + cs.stdout);
  const spctl = core.parseSpctl(sp.stderr + sp.stdout);
  const res = { sign, notarized: spctl.notarized, spctlSource: spctl.source };
  signCache.set(key, res);
  return res;
}

// Bundle id de la .app contenedora (Info.plist), si la hay.
async function bundleIdOf(appPath) {
  if (!appPath) return null;
  const r = await run('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', path.join(appPath, 'Contents', 'Info.plist')], 5000);
  return r.ok ? r.stdout.trim() || null : null;
}

// ─── Persistencia: qué ejecutables arrancan solos ────────────────────────────

async function persistenceMap() {
  if (Date.now() - persistenceCache.t < 10 * 60 * 1000) return persistenceCache.map;
  const map = new Map();
  const dirs = [
    [path.join(os.homedir(), 'Library', 'LaunchAgents'), 'LaunchAgent de usuario'],
    ['/Library/LaunchAgents', 'LaunchAgent'],
    ['/Library/LaunchDaemons', 'LaunchDaemon'],
  ];
  for (const [dir, kind] of dirs) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.plist')).slice(0, 120); } catch { continue; }
    for (const f of files) {
      const p = path.join(dir, f);
      let r = await run('/usr/bin/plutil', ['-extract', 'Program', 'raw', '-o', '-', p], 5000);
      if (!r.ok || !r.stdout.trim()) r = await run('/usr/bin/plutil', ['-extract', 'ProgramArguments.0', 'raw', '-o', '-', p], 5000);
      const prog = r.ok ? r.stdout.trim() : '';
      if (prog) map.set(prog, `${kind}: ${f}`);
    }
  }
  persistenceCache = { t: Date.now(), map };
  return map;
}

// ─── Destinos: DNS inverso y RDAP ────────────────────────────────────────────

const resolver = new dns.promises.Resolver({ timeout: 1200, tries: 1 });
const rdnsCache = new Map(); // ip → { host, t }

async function reverseDns(ip) {
  const c = rdnsCache.get(ip);
  if (c && Date.now() - c.t < 6 * 3600 * 1000) return c.host;
  let host = null;
  try {
    const names = await Promise.race([
      resolver.reverse(ip),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500)),
    ]);
    host = (names && names[0]) || null;
  } catch {}
  rdnsCache.set(ip, { host, t: Date.now() });
  return host;
}

function rdapCache() {
  if (!state.rdap) state.rdap = readJson('egress-rdap-cache.json', {});
  return state.rdap;
}

async function rdapLookup(ip) {
  const cache = rdapCache();
  const c = cache[ip];
  if (c && Date.now() - c.t < RDAP_TTL) return c.info;
  try {
    const res = await fetch(`https://rdap.arin.net/registry/ip/${encodeURIComponent(ip)}`, {
      redirect: 'follow',
      signal: AbortSignal.timeout(6000),
      headers: { accept: 'application/rdap+json, application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const info = core.parseRdap(await res.json());
    cache[ip] = { t: Date.now(), info };
    return info;
  } catch {
    cache[ip] = { t: Date.now() - RDAP_TTL + 3600 * 1000, info: null }; // reintentar en 1 h
    return null;
  }
}

async function enrichDestinations(ips) {
  const out = new Map();
  const cfg = config();
  const cache = rdapCache();
  let budget = RDAP_MAX_PER_SCAN;
  const queue = [...ips];
  const worker = async () => {
    while (queue.length) {
      const ip = queue.shift();
      const host = await reverseDns(ip);
      let info = null;
      if (cfg.externalLookups) {
        const cached = cache[ip] && Date.now() - cache[ip].t < RDAP_TTL;
        if (cached) info = cache[ip].info;
        else if (budget > 0) { budget--; info = await rdapLookup(ip); }
      }
      out.set(ip, { host, org: info && info.org, country: info && info.country, asn: info && info.asn, network: info && info.network });
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (cfg.externalLookups) writeJson('egress-rdap-cache.json', cache);
  return out;
}

// ─── Volumen enviado ────────────────────────────────────────────────────────

async function nettopSample() {
  const r = await run('/usr/bin/nettop', ['-P', '-L', '1', '-x', '-J', 'bytes_in,bytes_out'], 15000);
  return { t: Date.now(), data: core.parseNettop(r.stdout) };
}

function sustainedUpload(pid, nowSample) {
  const old = state.uploadSamples.find((s) => nowSample.t - s.t <= UPLOAD_WINDOW_MS && s.data[pid]);
  if (!old || !nowSample.data[pid]) return 0;
  return Math.max(0, nowSample.data[pid].bytesOut - old.data[pid].bytesOut);
}

// ─── Historial (7 días) ─────────────────────────────────────────────────────

function history() {
  if (!state.history) state.history = readJson('egress-history.json', {});
  return state.history;
}

function recordHistory(procs) {
  const h = history();
  const now = Date.now();
  for (const p of procs) {
    const key = p.path || p.name;
    const e = h[key] || (h[key] = { name: p.name, path: p.path, dests: {} });
    e.name = p.name;
    for (const d of p.destinations) {
      if (d.scope !== 'internet') continue;
      const dk = d.host || d.ip;
      const x = e.dests[dk] || (e.dests[dk] = { firstSeen: now, ips: [] });
      Object.assign(x, { host: d.host, org: d.org, country: d.country, port: d.port, lastSeen: now, verdict: d.verdict });
      if (!x.ips.includes(d.ip)) x.ips = [...x.ips, d.ip].slice(-10);
    }
  }
  const limit = now - HISTORY_DAYS * DAY;
  for (const [k, e] of Object.entries(h)) {
    for (const [dk, d] of Object.entries(e.dests)) if (d.lastSeen < limit) delete e.dests[dk];
    if (!Object.keys(e.dests).length) delete h[k];
  }
  writeJson('egress-history.json', h);
}

// ─── Análisis completo ──────────────────────────────────────────────────────

async function appIcon(appPath) {
  if (!appPath || !electron || !electron.app) return null;
  if (iconCache.has(appPath)) return iconCache.get(appPath);
  let url = null;
  try {
    // createThumbnailFromPath da el icono real de la .app; getFileIcon a veces devuelve el genérico.
    const { nativeImage } = require('electron');
    const img = await nativeImage.createThumbnailFromPath(appPath, { width: 64, height: 64 });
    if (img && !img.isEmpty()) url = img.toDataURL();
  } catch {}
  if (!url) { try { url = (await electron.app.getFileIcon(appPath, { size: 'normal' })).toDataURL(); } catch {} }
  iconCache.set(appPath, url);
  return url;
}

function isTrustedDest(cfg, d) {
  const list = cfg.trustedDestinations || [];
  const host = (d.host || '').toLowerCase();
  return list.some((t) => t === d.ip || (host && (host === t || host.endsWith(`.${t}`))));
}

// Árbol de procesos (para saber de quién cuelga cada PID) y trabajos de launchd del usuario.
async function processTree() {
  const [ps, lc] = await Promise.all([
    run('/bin/ps', ['-axww', '-o', 'pid=,ppid=,args='], 10000),
    run('/bin/launchctl', ['list'], 10000),
  ]);
  return { tree: core.parsePsTree(ps.stdout), jobs: core.parseLaunchctlList(lc.stdout) };
}

async function doScan({ withRate = true } = {}) {
  const cfg = config();
  const sampleA = await nettopSample();
  const lsof = await run('/usr/sbin/lsof', ['-nP', '-iTCP', '-sTCP:ESTABLISHED', '-iUDP', '-F', 'pcnPTu'], 20000);
  const conns = core.parseLsofF(lsof.stdout).filter((c) => c.pid !== process.pid);
  // Los procesos de N Shield (renderer, helpers de Electron) no se analizan a sí mismos.
  const ownBundle = (process.execPath.match(/^(.*?\.app)\//) || [])[1] || null;
  const pids = [...new Set(conns.map((c) => c.pid))];
  const ps = pids.length ? core.parsePs((await run('/bin/ps', ['-o', 'pid=,comm=', '-p', pids.join(',')])).stdout) : {};
  // Algunos procesos cambian su nombre visible (p. ej. "npm exec …" o "ssh"): la ruta real es su primer "txt".
  const unknown = pids.filter((pid) => !ps[pid] || !ps[pid].startsWith('/'));
  if (unknown.length) {
    const txt = core.parseLsofTxt((await run('/usr/sbin/lsof', ['-a', '-p', unknown.join(','), '-d', 'txt', '-F', 'pn'], 15000)).stdout);
    for (const pid of unknown) if (txt[pid]) ps[pid] = txt[pid];
  }
  const persist = await persistenceMap();
  const { tree, jobs } = await processTree();

  // Destinos
  const internetIps = [...new Set(conns.filter((c) => core.ipScope(c.ip) === 'internet').map((c) => c.ip))];
  const destInfo = await enrichDestinations(internetIps);

  // Segunda muestra de nettop para la tasa de subida
  let sampleB = sampleA;
  let elapsed = 0;
  if (withRate) {
    const wait = 1500 - (Date.now() - sampleA.t);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    sampleB = await nettopSample();
    elapsed = (sampleB.t - sampleA.t) / 1000;
  } else if (state.lastNettop) {
    sampleB = sampleA;
    elapsed = (sampleA.t - state.lastNettop.t) / 1000;
  }
  const rates = withRate ? core.uploadRates(sampleA.data, sampleB.data, elapsed)
    : core.uploadRates(state.lastNettop && state.lastNettop.data, sampleA.data, elapsed);
  state.lastNettop = sampleB;
  state.uploadSamples = [...state.uploadSamples.filter((s) => sampleB.t - s.t <= UPLOAD_WINDOW_MS), sampleB];

  // Procesos: se agrupan por ejecutable (p. ej. 10 procesos "claude" → una fila con 10 PIDs)
  const groups = new Map();
  for (const c of conns) {
    const exe = (ps[c.pid] && ps[c.pid].startsWith('/')) ? ps[c.pid] : null;
    if (exe && ownBundle && exe.startsWith(`${ownBundle}/`)) continue;
    const args = (tree.get(c.pid) || {}).args || '';
    const key = core.groupKey(exe, args, c.pid, c.command);
    if (!groups.has(key)) groups.set(key, { exe, pids: new Set(), list: [] });
    const g = groups.get(key);
    g.pids.add(c.pid);
    g.list.push(c);
  }
  const procs = [];
  for (const { exe, pids: pidSet, list } of groups.values()) {
    const pidList = [...pidSet];
    const pid = pidList[0];
    const facts = core.pathFacts(exe, os.homedir());
    const { sign, notarized, spctlSource } = await signatureOf(exe);
    const bundleId = (await bundleIdOf(facts.appPath)) || sign.identifier;
    const base = exe ? path.basename(exe) : list[0].command;
    const firstArgs = (tree.get(pid) || {}).args || '';
    const script = core.isInterpreter(exe) ? core.scriptLabel(firstArgs, exe) : '';
    const name = facts.appName || (script ? `${base} · ${script}` : base);
    // Cada PID con su comando completo y si se puede cerrar (ver core.killGuard).
    const members = pidList.map((x) => {
      const g = core.killGuard(x, tree, { jobs, selfPid: process.pid, selfPpid: process.ppid });
      return { pid: x, args: (tree.get(x) || {}).args || '', closable: g.allowed, protectedReason: g.reason };
    });
    const sum = (f) => pidList.reduce((a, x) => a + f(x), 0);
    const nt = (x) => sampleB.data[x] || sampleA.data[x] || null;
    const proc = {
      pid, pids: pidList, members, name, command: list[0].command, path: exe, appPath: facts.appPath, bundleId,
      sign, notarized, spctlSource, facts,
      browser: core.BROWSERS.test(bundleId || ''),
      devTool: core.DEV_TOOLS.test(base) || core.DEV_TOOLS.test(bundleId || ''),
      persistent: (exe && persist.get(exe)) || null,
      bytesOut: sum((x) => (nt(x) ? nt(x).bytesOut : 0)),
      bytesIn: sum((x) => (nt(x) ? nt(x).bytesIn : 0)),
      uploadRate: sum((x) => rates[x] || 0),
      sustainedUpload: sum((x) => sustainedUpload(x, sampleB)),
      trusted: !!exe && cfg.trustedProcesses.includes(exe),
    };
    // Destinos únicos por IP+puerto
    const seen = new Map();
    for (const c of list) {
      const k = `${c.ip}|${c.port}|${c.proto}`;
      if (seen.has(k)) continue;
      const scope = core.ipScope(c.ip);
      const info = destInfo.get(c.ip) || {};
      const d = { ip: c.ip, port: c.port, proto: c.proto, scope, scopeLabel: core.SCOPE_LABEL[scope], ...info };
      d.trusted = isTrustedDest(cfg, d);
      Object.assign(d, core.judgeConnection(proc, d, { process: proc.trusted, destination: d.trusted }));
      seen.set(k, d);
    }
    const destinations = [...seen.values()].sort((a, b) => core.RANK[b.verdict] - core.RANK[a.verdict] || (a.scope === 'internet' ? -1 : 1));
    proc.destinations = destinations;
    proc.internetCount = destinations.filter((d) => d.scope === 'internet').length;
    proc.verdict = core.judgeProcess(destinations);
    proc.findings = core.processFindings(proc).map((f) => f.text);
    proc.signer = core.trustedSigner(proc);
    proc.signLabel = signLabel(proc);
    proc.icon = await appIcon(facts.appPath);
    delete proc.facts;
    procs.push(proc);
  }
  procs.sort((a, b) => core.RANK[b.verdict] - core.RANK[a.verdict] || b.bytesOut - a.bytesOut);

  recordHistory(procs);
  const result = {
    at: Date.now(),
    processes: procs,
    totals: {
      processes: procs.length,
      internet: procs.filter((p) => p.internetCount > 0).length,
      suspicious: procs.filter((p) => p.verdict === VERDICT.BAD).length,
      review: procs.filter((p) => p.verdict === VERDICT.REVIEW).length,
      ok: procs.filter((p) => p.verdict === VERDICT.OK).length,
      uploadRate: procs.reduce((a, p) => a + p.uploadRate, 0),
    },
    externalLookups: cfg.externalLookups,
    note: 'Como usuario normal solo se ven las conexiones de tus propios procesos; los servicios del sistema que corren como root no aparecen.',
  };
  state.lastScan = result;
  return result;
}

function signLabel(p) {
  const s = p.sign || {};
  if (!p.path) return 'Desconocido';
  if (s.apple) return 'Apple';
  if (s.appStore) return 'Mac App Store';
  if (s.devId) return `${s.developer || 'Desarrollador identificado'}${p.notarized ? ' · notarizado' : ' · sin notarizar'}`;
  if (s.invalid) return 'Firma no válida';
  if (s.adhoc) return p.facts && p.facts.homebrew ? 'Homebrew (ad-hoc)' : 'Ad-hoc (sin desarrollador)';
  if (s.unsigned) return 'Sin firmar';
  return s.authority || 'Firmado';
}

function scan(opts) {
  if (state.scanning) return state.scanning;
  state.scanning = doScan(opts).finally(() => { state.scanning = null; });
  return state.scanning;
}

// ─── Vigilancia en segundo plano ────────────────────────────────────────────

function notify(title, body) {
  const cfg = config();
  if (!cfg.notify || !electron || !electron.Notification || !electron.Notification.isSupported()) return;
  try { new electron.Notification({ title, body, silent: false }).show(); } catch {}
}

async function watchTick() {
  let r;
  try { r = await scan({ withRate: false }); } catch { return; }
  const now = Date.now();
  for (const p of r.processes) {
    for (const d of p.destinations) {
      if (d.verdict !== VERDICT.BAD) continue;
      const key = `bad|${p.path || p.name}|${d.host || d.ip}|${d.port}`;
      if (state.notified.has(key)) continue;
      state.notified.set(key, now);
      notify(`N Shield: envío sospechoso de ${p.name}`,
        `→ ${d.host || d.ip}:${d.port}${d.org ? ` (${d.org})` : ''}. ${d.reasons.slice(0, 2).join('. ')}`);
    }
    if (p.sustainedUpload >= core.BIG_UPLOAD_BYTES && !p.trusted && !core.SYNC_APPS.test(p.name)) {
      const key = `up|${p.path || p.name}`;
      const last = state.notified.get(key) || 0;
      if (now - last > 3600 * 1000) {
        state.notified.set(key, now);
        notify(`N Shield: ${p.name} está subiendo muchos datos`,
          `${Math.round(p.sustainedUpload / 1048576)} MB en los últimos minutos. Ábrelo en «Envíos de datos» para ver a dónde.`);
      }
    }
  }
}

function startWatch() {
  stopWatch();
  const cfg = config();
  if (!cfg.watch) return;
  const sec = Math.min(120, Math.max(30, Number(cfg.intervalSec) || 45));
  state.watchTimer = setInterval(watchTick, sec * 1000);
  if (state.watchTimer.unref) state.watchTimer.unref();
  setTimeout(watchTick, 5000);
}
function stopWatch() {
  if (state.watchTimer) clearInterval(state.watchTimer);
  state.watchTimer = null;
}

// ─── Resumen para "Dejar perfecto" (solo avisa) ─────────────────────────────

async function quickCheck() {
  const r = await scan({ withRate: true });
  const bad = r.processes.filter((p) => p.verdict === VERDICT.BAD);
  const review = r.processes.filter((p) => p.verdict === VERDICT.REVIEW);
  return {
    total: r.processes.length,
    internet: r.totals.internet,
    suspicious: bad.map((p) => ({
      name: p.name, path: p.path, pid: p.pid,
      // Solo se ofrece cerrarlo desde fuera del panel si es un único proceso cerrable.
      closable: p.members.length === 1 && p.members[0].closable,
      to: p.destinations.filter((d) => d.verdict === VERDICT.BAD).slice(0, 3).map((d) => `${d.host || d.ip}:${d.port}`),
      reasons: [...new Set(p.destinations.filter((d) => d.verdict === VERDICT.BAD).flatMap((d) => d.reasons))].slice(0, 3),
    })),
    review: review.map((p) => p.name),
  };
}

// ─── IPC ────────────────────────────────────────────────────────────────────

function findInLastScan(pid) {
  const p = state.lastScan && state.lastScan.processes.find((x) => x.pid === pid || (x.pids || []).includes(pid));
  return p || null;
}

function publicConfig() {
  const c = config();
  return { externalLookups: c.externalLookups, watch: c.watch, intervalSec: c.intervalSec, notify: c.notify,
    trustedProcesses: c.trustedProcesses, trustedDestinations: c.trustedDestinations };
}

// Cierra (SIGTERM) UN solo PID, elegido en la confirmación. Antes de cerrarlo se
// comprueba otra vez que sigue siendo el mismo programa (mismo comando) y que no
// es de Claude, de launchd ni de N Shield. Nunca se cierra una fila en bloque.
async function closeProcess(rawPid) {
  const pid = Number(rawPid);
  const p = findInLastScan(pid);
  const member = p && (p.members || []).find((m) => m.pid === pid);
  if (!member) return { success: false, message: 'Solo se pueden cerrar procesos del último análisis' };
  const { tree, jobs } = await processTree();
  const now = tree.get(pid);
  if (!now) return { success: false, message: 'Ese proceso ya se había cerrado' };
  if (now.args !== member.args) return { success: false, message: 'Ese número de proceso ya es otro programa: vuelve a analizar' };
  const g = core.killGuard(pid, tree, { jobs, selfPid: process.pid, selfPpid: process.ppid });
  if (!g.allowed) return { success: false, message: `No lo cierro: ${g.reason}` };
  try { process.kill(pid, 'SIGTERM'); } catch (e) {
    return { success: false, message: e.code === 'EPERM' ? 'No tienes permiso para cerrar este proceso' : 'Ese proceso ya se había cerrado' };
  }
  await new Promise((r) => setTimeout(r, 1500));
  let alive = true;
  try { process.kill(pid, 0); } catch { alive = false; }
  return { success: true, message: alive ? `Se pidió al proceso ${pid} que se cerrara; sigue abierto` : `Proceso ${pid} cerrado` };
}

// Marca como de confianza un programa que salió en el último análisis.
function trustProcess(pid, trusted = true) {
  const c = config();
  const p = findInLastScan(Number(pid));
  if (!p) return { success: false, message: 'Vuelve a analizar: ese proceso ya no está en la lista' };
  if (!p.path) return { success: false, message: 'No se conoce la ruta de este proceso' };
  c.trustedProcesses = c.trustedProcesses.filter((x) => x !== p.path);
  if (trusted) c.trustedProcesses.push(p.path);
  saveConfig();
  return { success: true, message: `${p.name} marcado como de confianza`, settings: publicConfig() };
}

function registerEgressHandlers(ipcMain, app) {
  try {
    const e = require('electron');
    electron = { Notification: e.Notification, shell: e.shell, app };
  } catch { electron = { app }; }
  try { dataDir = app.getPath('userData'); fs.mkdirSync(dataDir, { recursive: true }); } catch {}

  ipcMain.handle('egress:scan', async () => {
    try { return await scan({ withRate: true }); } catch (e) { return { error: e.message }; }
  });

  ipcMain.handle('egress:settings', () => publicConfig());

  ipcMain.handle('egress:set-settings', (_, patch) => {
    const c = config();
    if (patch && typeof patch === 'object') {
      if (typeof patch.externalLookups === 'boolean') c.externalLookups = patch.externalLookups;
      if (typeof patch.watch === 'boolean') c.watch = patch.watch;
      if (typeof patch.notify === 'boolean') c.notify = patch.notify;
      if (Number.isFinite(patch.intervalSec)) c.intervalSec = Math.min(120, Math.max(30, Math.round(patch.intervalSec)));
    }
    saveConfig();
    startWatch();
    return publicConfig();
  });

  // Lista blanca: solo valores que salieron en el último análisis.
  ipcMain.handle('egress:trust', (_, { kind, pid, value, trusted } = {}) => {
    const c = config();
    const p = findInLastScan(Number(pid));
    if (!p) return { success: false, message: 'Vuelve a analizar: ese proceso ya no está en la lista' };
    if (kind === 'process') {
      return trustProcess(pid, trusted !== false);
    } else if (kind === 'destination') {
      const d = p.destinations.find((x) => x.ip === value || x.host === value);
      if (!d) return { success: false, message: 'Destino no encontrado en el último análisis' };
      const key = d.host || d.ip;
      c.trustedDestinations = c.trustedDestinations.filter((x) => x !== key);
      if (trusted !== false) c.trustedDestinations.push(key);
    } else {
      return { success: false, message: 'Acción no válida' };
    }
    saveConfig();
    return { success: true, settings: publicConfig() };
  });

  ipcMain.handle('egress:untrust', (_, { kind, value } = {}) => {
    const c = config();
    if (kind === 'process') c.trustedProcesses = c.trustedProcesses.filter((x) => x !== value);
    else if (kind === 'destination') c.trustedDestinations = c.trustedDestinations.filter((x) => x !== value);
    saveConfig();
    return publicConfig();
  });

  ipcMain.handle('egress:kill', (_, req) => closeProcess(req && typeof req === 'object' ? req.pid : req));

  ipcMain.handle('egress:reveal', (_, pid) => {
    const p = findInLastScan(Number(pid));
    if (!p || !p.path || !electron.shell) return { success: false };
    electron.shell.showItemInFolder(p.appPath || p.path);
    return { success: true };
  });

  ipcMain.handle('egress:history', (_, pid) => {
    const p = findInLastScan(Number(pid));
    if (!p) return null;
    const e = history()[p.path || p.name];
    if (!e) return { name: p.name, dests: [] };
    return { name: e.name, path: e.path, dests: Object.entries(e.dests).map(([k, d]) => ({ key: k, ...d })).sort((a, b) => b.lastSeen - a.lastSeen) };
  });

  if (app && app.whenReady) app.whenReady().then(startWatch);
  else startWatch();
}

module.exports = { registerEgressHandlers, scan, quickCheck, closeProcess, trustProcess, startWatch, stopWatch, _state: state };
