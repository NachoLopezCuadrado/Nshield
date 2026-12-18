// ─── Monitor de envíos de datos: lógica pura (sin E/S) ───────────────────────
//
// Todo lo de aquí es determinista y se prueba con `npm test`:
//  • parsers de `lsof -F`, `nettop -x -J bytes_in,bytes_out`, `ps`, `codesign`, `spctl` y RDAP
//  • clasificación de IP (local / privada / internet)
//  • reglas de veredicto: "Legítimo", "Revisar" o "Sospechoso", siempre con motivos en español.
// Nada es una caja negra: cada punto de sospecha deja un motivo legible.

const net = require('net');
const path = require('path');

// ─── Parsers ────────────────────────────────────────────────────────────────

// `lsof -nP -iTCP -sTCP:ESTABLISHED -iUDP -F pcnPTu`
// Cada línea empieza por un carácter de campo: p=pid, c=comando, u=uid, f=fd, P=protocolo, n=nombre, T=TCP info.
function splitHostPort(s) {
  if (!s) return null;
  if (s.startsWith('[')) {
    const m = s.match(/^\[([^\]]+)\]:(\d+|\*)$/);
    return m ? { ip: m[1], port: m[2] === '*' ? null : parseInt(m[2], 10) } : null;
  }
  const i = s.lastIndexOf(':');
  if (i < 0) return null;
  const ip = s.slice(0, i);
  const port = s.slice(i + 1);
  return { ip, port: port === '*' ? null : parseInt(port, 10) };
}

function parseLsofF(out) {
  const conns = [];
  let proc = null;
  let file = null;
  const flush = () => {
    if (!proc || !file || !file.name || !file.name.includes('->')) return;
    const [l, r] = file.name.split('->');
    const local = splitHostPort(l);
    const remote = splitHostPort(r);
    if (!remote || !remote.ip || remote.ip === '*') return;
    if (file.proto === 'TCP' && file.state && file.state !== 'ESTABLISHED') return;
    conns.push({
      pid: proc.pid, command: proc.command, uid: proc.uid,
      proto: file.proto || '?', localIp: local && local.ip, localPort: local && local.port,
      ip: remote.ip.replace(/%.*$/, ''), port: remote.port, state: file.state || null,
    });
  };
  for (const raw of String(out || '').split('\n')) {
    if (!raw) continue;
    const k = raw[0];
    const v = raw.slice(1);
    if (k === 'p') { flush(); file = null; proc = { pid: parseInt(v, 10), command: '', uid: null }; }
    else if (k === 'c' && proc) proc.command = v;
    else if (k === 'u' && proc) proc.uid = parseInt(v, 10);
    else if (k === 'f') { flush(); file = { fd: v, proto: null, name: null, state: null }; }
    else if (k === 'P' && file) file.proto = v;
    else if (k === 'n' && file) file.name = v;
    else if (k === 'T' && file && v.startsWith('ST=')) file.state = v.slice(3);
  }
  flush();
  // Quitar duplicados exactos (mismo pid/destino/puerto/proto en varios fd).
  const seen = new Set();
  return conns.filter((c) => {
    const key = `${c.pid}|${c.proto}|${c.ip}|${c.port}|${c.localPort}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// `nettop -P -L 1 -x -J bytes_in,bytes_out` → { pid: { name, bytesIn, bytesOut } }
// Las filas son "nombre.pid,bytes_in,bytes_out," y el nombre puede contener puntos.
function parseNettop(out) {
  const res = {};
  for (const line of String(out || '').split('\n')) {
    const m = line.trim().match(/^(.*)\.(\d+),(\d+),(\d+),?$/);
    if (!m) continue;
    const pid = parseInt(m[2], 10);
    const prev = res[pid];
    const bytesIn = parseInt(m[3], 10) + (prev ? prev.bytesIn : 0);
    const bytesOut = parseInt(m[4], 10) + (prev ? prev.bytesOut : 0);
    res[pid] = { name: m[1], bytesIn, bytesOut };
  }
  return res;
}

// Tasa de subida entre dos muestras de nettop (bytes/s). Si el contador baja (pid reutilizado), 0.
function uploadRates(a, b, seconds) {
  const rates = {};
  if (!seconds || seconds <= 0) return rates;
  for (const [pid, s] of Object.entries(b || {})) {
    const p = a && a[pid];
    const d = p ? s.bytesOut - p.bytesOut : 0;
    rates[pid] = d > 0 ? d / seconds : 0;
  }
  return rates;
}

// `ps -o pid=,comm= -p 1,2,3` → { pid: path }
function parsePs(out) {
  const res = {};
  for (const line of String(out || '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.+?)\s*$/);
    if (m) res[parseInt(m[1], 10)] = m[2];
  }
  return res;
}

// `lsof -a -p PIDS -d txt -F pn` → { pid: ruta del ejecutable } (el primer "txt" es el binario)
function parseLsofTxt(out) {
  const res = {};
  let pid = null;
  for (const line of String(out || '').split('\n')) {
    if (line[0] === 'p') pid = parseInt(line.slice(1), 10);
    else if (line[0] === 'n' && pid && !res[pid] && line.startsWith('n/')) res[pid] = line.slice(1);
  }
  return res;
}

// Salida (stderr) de `codesign -dv --verbose=2 RUTA`
function parseCodesign(text) {
  const t = String(text || '');
  const authorities = [...t.matchAll(/^Authority=(.+)$/gm)].map((m) => m[1].trim());
  const team = (t.match(/^TeamIdentifier=(.+)$/m) || [])[1];
  const identifier = (t.match(/^Identifier=(.+)$/m) || [])[1] || null;
  const unsigned = /code object is not signed|not signed at all/i.test(t);
  const invalid = !unsigned && /(invalid signature|a sealed resource is missing or invalid|code has no resources but signature indicates)/i.test(t);
  const adhoc = /Signature=adhoc/.test(t) || /flags=0x[0-9a-f]*\(.*adhoc/.test(t);
  const leaf = authorities[0] || null;
  const apple = !!leaf && /^(Software Signing|macOS Software Signing|Apple Mac OS Application Signing|Apple iPhone OS Application Signing)$/.test(leaf);
  const devId = !!leaf && /^Developer ID Application:/.test(leaf);
  const appStore = !!leaf && /^Apple Mac OS Application Signing$/.test(leaf);
  let developer = null;
  if (devId) developer = leaf.replace(/^Developer ID Application:\s*/, '').replace(/\s*\([A-Z0-9]+\)\s*$/, '');
  else if (apple) developer = 'Apple';
  return {
    signed: !unsigned && (adhoc || authorities.length > 0),
    unsigned, invalid, adhoc: adhoc && !unsigned,
    apple: apple && !appStore, appStore, devId,
    developer,
    teamId: team && team !== 'not set' ? team.trim() : null,
    identifier,
    authority: leaf,
  };
}

// Salida de `spctl --assess --type open --context context:primary-signature -vv RUTA`
function parseSpctl(text) {
  const t = String(text || '');
  const source = (t.match(/^source=(.+)$/m) || [])[1] || null;
  return {
    source,
    notarized: !!source && /Notarized|Apple System|Mac App Store/i.test(source),
    appleSystem: !!source && /Apple System/i.test(source),
    rejected: /: rejected/.test(t),
  };
}

// RDAP (rdap.arin.net y los demás RIR) → { org, country, asn, network }
function parseRdap(json) {
  if (!json || typeof json !== 'object') return null;
  let org = null;
  let country = typeof json.country === 'string' ? json.country : null;
  for (const e of Array.isArray(json.entities) ? json.entities : []) {
    const roles = Array.isArray(e.roles) ? e.roles : [];
    const card = Array.isArray(e.vcardArray) && Array.isArray(e.vcardArray[1]) ? e.vcardArray[1] : [];
    const fn = card.find((v) => Array.isArray(v) && v[0] === 'fn');
    const name = fn && typeof fn[3] === 'string' ? fn[3] : null;
    if (!org && roles.includes('registrant') && name && !/(^MNT-|-MNT$)/i.test(name)) org = name;
    if (!country) {
      const adr = card.find((v) => Array.isArray(v) && v[0] === 'adr');
      const label = adr && adr[1] && typeof adr[1].label === 'string' ? adr[1].label : '';
      const last = label.split('\n').map((s) => s.trim()).filter(Boolean).pop();
      if (last && /^[A-Za-z .]{2,40}$/.test(last)) country = last;
    }
  }
  const asns = Array.isArray(json.arin_originas0_originautnums) ? json.arin_originas0_originautnums : [];
  return {
    org: org || (typeof json.name === 'string' ? json.name : null),
    network: typeof json.name === 'string' ? json.name : null,
    country: country || null,
    asn: asns.length ? `AS${asns[0]}` : null,
  };
}

// ─── IP ─────────────────────────────────────────────────────────────────────

function ipv4ToInt(ip) {
  return ip.split('.').reduce((a, o) => (a << 8) + (parseInt(o, 10) & 255), 0) >>> 0;
}
function inCidr4(ip, base, bits) {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

// 'loopback' | 'lan' | 'vpn' (Tailscale/CGNAT) | 'multicast' | 'internet'
function ipScope(ipRaw) {
  const ip = String(ipRaw || '').replace(/^::ffff:/i, '');
  const v = net.isIP(ip);
  if (v === 4) {
    if (inCidr4(ip, '127.0.0.0', 8) || ip === '0.0.0.0') return 'loopback';
    if (inCidr4(ip, '10.0.0.0', 8) || inCidr4(ip, '172.16.0.0', 12) || inCidr4(ip, '192.168.0.0', 16) || inCidr4(ip, '169.254.0.0', 16)) return 'lan';
    if (inCidr4(ip, '100.64.0.0', 10)) return 'vpn';
    if (inCidr4(ip, '224.0.0.0', 4) || ip === '255.255.255.255') return 'multicast';
    return 'internet';
  }
  if (v === 6) {
    const l = ip.toLowerCase();
    if (l === '::1' || l === '::') return 'loopback';
    if (/^fe[89ab]/.test(l) || /^f[cd]/.test(l)) return l.startsWith('fd7a:115c:a1e0') ? 'vpn' : 'lan';
    if (/^ff/.test(l)) return 'multicast';
    return 'internet';
  }
  return 'internet';
}

const SCOPE_LABEL = {
  loopback: 'Este Mac',
  lan: 'Red local',
  vpn: 'Red privada (Tailscale/VPN)',
  multicast: 'Difusión en la red local',
  internet: 'Internet',
};

// ─── Conocimiento: desarrolladores, infraestructura, rastreo, puertos ────────

// Desarrollador → dominios/organizaciones coherentes con él.
const VENDORS = [
  { name: 'Apple', teamIds: [], bundle: /^com\.apple\./, domains: /(^|\.)(apple\.com|icloud\.com|icloud-content\.com|me\.com|mzstatic\.com|apple-dns\.net|aaplimg\.com|cdn-apple\.com|apple\.news|push\.apple\.com|akadns\.net|akamaiedge\.net|akamai\.net|akamaitechnologies\.com)$/i, orgs: /apple|akamai/i },
  { name: 'Google', teamIds: ['EQHXZ8M8AV'], bundle: /^com\.google\./, domains: /(^|\.)(google\.com|1e100\.net|gstatic\.com|googleapis\.com|googleusercontent\.com|youtube\.com|ytimg\.com|googlevideo\.com|gvt1\.com|gvt2\.com|ggpht\.com|google\.[a-z.]+)$/i, orgs: /google/i },
  { name: 'Microsoft', teamIds: ['UBF8T346G9'], bundle: /^com\.microsoft\./, domains: /(^|\.)(microsoft\.com|msedge\.net|azure\.com|azureedge\.net|windows\.net|office\.com|office\.net|office365\.com|live\.com|skype\.com|msn\.com|bing\.com|trafficmanager\.net|cloudapp\.net|githubusercontent\.com|github\.com)$/i, orgs: /microsoft|azure/i },
  { name: 'Anthropic', teamIds: ['Q6L2SF6YDW'], bundle: /^com\.anthropic\./, domains: /(^|\.)(anthropic\.com|claude\.ai|claude\.com|claudeusercontent\.com)$/i, orgs: /anthropic/i },
  { name: 'Slack', teamIds: ['BQR82RBBHL'], bundle: /^com\.tinyspeck\.|^com\.slack\./, domains: /(^|\.)(slack\.com|slack-edge\.com|slack-msgs\.com|slack-imgs\.com|slackb\.com)$/i, orgs: /slack/i },
  { name: 'Dropbox', teamIds: ['G7HH3F8CAK'], bundle: /^com\.getdropbox\./, domains: /(^|\.)(dropbox\.com|dropboxapi\.com|dropbox-dns\.com|dropboxusercontent\.com)$/i, orgs: /dropbox/i },
  { name: 'Spotify', teamIds: ['2FNC3A47ZF'], bundle: /^com\.spotify\./, domains: /(^|\.)(spotify\.com|scdn\.co|spotifycdn\.com|spotify\.net)$/i, orgs: /spotify/i },
  { name: 'Zoom', teamIds: ['BJ4HAAB9B3'], bundle: /^us\.zoom\./, domains: /(^|\.)(zoom\.us|zoom\.com|zoomgov\.com)$/i, orgs: /zoom/i },
  { name: 'Meta (WhatsApp)', teamIds: ['57T9237FN3'], bundle: /^(net\.whatsapp\.|com\.facebook\.|WhatsApp)/, domains: /(^|\.)(whatsapp\.net|whatsapp\.com|facebook\.com|fbcdn\.net|facebook\.net|instagram\.com|cdninstagram\.com)$/i, orgs: /facebook|meta platforms|whatsapp/i },
  { name: 'Telegram', teamIds: ['6N38VWS5BX'], bundle: /^(ru\.keepcoder\.Telegram|org\.telegram\.)/, domains: /(^|\.)(telegram\.org|t\.me|telegram\.me|telesco\.pe)$/i, orgs: /telegram/i },
  { name: 'GitHub', teamIds: ['VEKTX9H2N7'], bundle: /^com\.github\./, domains: /(^|\.)(github\.com|githubusercontent\.com|githubassets\.com|github\.io)$/i, orgs: /github|microsoft/i },
  { name: 'npm', teamIds: [], bundle: null, domains: /(^|\.)(npmjs\.org|npmjs\.com|yarnpkg\.com)$/i, orgs: /npm|github|cloudflare/i },
  { name: 'Tailscale', teamIds: ['W5364U7YZB'], bundle: /^io\.tailscale\./, domains: /(^|\.)(tailscale\.com|tailscale\.io|ts\.net)$/i, orgs: /tailscale/i },
  { name: 'Mozilla', teamIds: ['43AQ936H96'], bundle: /^org\.mozilla\./, domains: /(^|\.)(mozilla\.(com|org|net)|firefox\.com|mozaws\.net)$/i, orgs: /mozilla/i },
  { name: 'Notion', teamIds: ['LBQJ96FQ8D'], bundle: /^notion\./, domains: /(^|\.)(notion\.so|notion\.com|notion-static\.com)$/i, orgs: /notion/i },
];

// Infraestructura compartida: CDNs y nubes que usan casi todas las apps.
const INFRA = [
  { name: 'Cloudflare', domains: /(^|\.)(cloudflare\.com|cloudflare\.net|cloudflare-dns\.com)$/i, orgs: /cloudflare/i },
  { name: 'Amazon AWS', domains: /(^|\.)(amazonaws\.com|cloudfront\.net|awsglobalaccelerator\.com|aws\.dev)$/i, orgs: /amazon|aws/i },
  { name: 'Fastly', domains: /(^|\.)(fastly\.net|fastlylb\.net|fastly\.com)$/i, orgs: /fastly/i },
  { name: 'Akamai', domains: /(^|\.)(akamai\.net|akamaiedge\.net|akamaitechnologies\.com|akadns\.net|edgekey\.net|edgesuite\.net)$/i, orgs: /akamai/i },
  { name: 'Google Cloud', domains: /(^|\.)(bc\.googleusercontent\.com|1e100\.net)$/i, orgs: /google/i },
  { name: 'Microsoft Azure', domains: /(^|\.)(azureedge\.net|cloudapp\.azure\.com|azurefd\.net)$/i, orgs: /microsoft/i },
  { name: 'Akamai/Linode', domains: /(^|\.)(linodeusercontent\.com|linode\.com)$/i, orgs: /linode/i },
  { name: 'DigitalOcean', domains: /(^|\.)(digitaloceanspaces\.com)$/i, orgs: /digitalocean/i },
];

// Rastreo / telemetría: no es malware, pero envía datos de uso a terceros.
const TRACKERS = /(^|\.)(doubleclick\.net|google-analytics\.com|googletagmanager\.com|googleadservices\.com|googlesyndication\.com|app-measurement\.com|crashlytics\.com|firebaselogging-pa\.googleapis\.com|segment\.io|segment\.com|mixpanel\.com|amplitude\.com|hotjar\.com|appsflyer\.com|adjust\.com|branch\.io|braze\.com|sentry\.io|datadoghq\.com|newrelic\.com|nr-data\.net|bugsnag\.com|app-analytics-services\.com|scorecardresearch\.com|criteo\.com|taboola\.com|outbrain\.com|adnxs\.com|rubiconproject\.com|pubmatic\.com|bat\.bing\.com|clarity\.ms|fullstory\.com|heapanalytics\.com|intercom\.io|launchdarkly\.com|statsig\.com|posthog\.com|metrics\.icloud\.com|xp\.apple\.com|iadsdk\.apple\.com)$/i;

// Puertos típicos de puertas traseras, botnets IRC, Tor o shells remotas.
const SUSPICIOUS_PORTS = {
  1337: 'puerto "leet", típico de puertas traseras',
  31337: 'puerto "elite", típico de puertas traseras (Back Orifice)',
  4444: 'puerto por defecto de Metasploit/shells inversas',
  4445: 'puerto de shells inversas',
  5555: 'puerto de depuración Android/shells inversas',
  6666: 'IRC alternativo (botnets)',
  6667: 'IRC (canal de control de botnets)',
  6668: 'IRC (canal de control de botnets)',
  6669: 'IRC (canal de control de botnets)',
  9001: 'Tor (nodo de entrada)',
  9030: 'Tor (directorio)',
  9050: 'Tor (proxy SOCKS)',
  9051: 'Tor (control)',
  12345: 'NetBus (troyano clásico)',
  27374: 'SubSeven (troyano clásico)',
  1080: 'proxy SOCKS',
  3389: 'Escritorio remoto de Windows (RDP) saliente',
  5900: 'VNC saliente (control remoto)',
  23: 'Telnet (sin cifrar)',
};

// Navegadores: van a cualquier web por decisión del usuario.
const BROWSERS = /^(com\.apple\.Safari|com\.apple\.WebKit\.|com\.google\.Chrome|org\.mozilla\.firefox|company\.thebrowser\.Browser|com\.brave\.Browser|com\.microsoft\.edgemac|com\.operasoftware\.|com\.vivaldi\.|org\.chromium\.|com\.openai\.atlas)/;

// Procesos cuyo trabajo es subir mucho: copias y sincronización.
const SYNC_APPS = /(Dropbox|Google Drive|OneDrive|iCloud|bird|cloudd|backupd|Backblaze|bzserv|Arq|Carbon Copy|Synology|Resilio|Syncthing|rclone|Time Machine|nsurlsessiond|photolibraryd|Box|MEGAsync|pCloud|Tailscale|rsync|scp|git|ssh|Zoom|Teams|Slack|FaceTime|avconferenced)/i;

// Herramientas de desarrollo/CLI que se conectan a muchos sitios por orden del usuario.
const DEV_TOOLS = /^(node|python\d?(\.\d+)?|ruby|git|git-remote-https|ssh|curl|wget|brew|npm|yarn|pnpm|bun|deno|go|cargo|rustup|java|docker|com\.docker\.|gh|claude|code|Cursor|rsync|scp)$/i;

function domainOf(host) {
  return String(host || '').toLowerCase().replace(/\.$/, '');
}

function matchVendorFor(proc) {
  const id = (proc.sign && proc.sign.identifier) || proc.bundleId || '';
  const team = proc.sign && proc.sign.teamId;
  if (proc.sign && proc.sign.apple) return VENDORS[0];
  return VENDORS.find((v) => (team && v.teamIds.includes(team)) || (v.bundle && v.bundle.test(id))) || null;
}

function matchDest(list, dest) {
  const host = domainOf(dest.host);
  const org = dest.org || '';
  return list.find((v) => (host && v.domains.test(host)) || (org && v.orgs.test(org))) || null;
}

function isTracker(dest) {
  return !!dest.host && TRACKERS.test(domainOf(dest.host));
}

// ─── Ubicación y tipo del ejecutable ─────────────────────────────────────────

function pathFacts(exePath, home = '') {
  const p = String(exePath || '');
  const facts = {
    temp: /^\/(private\/)?tmp\//.test(p) || /^\/private\/var\/folders\//.test(p) || /^\/var\/folders\//.test(p),
    hidden: /\/\.[^/]+\//.test(p.replace(/\/\.Trash\//, '/Trash/')) && !/\/\.(nvm|volta|asdf|bun|cargo|rustup|pyenv|rbenv|local|npm|deno|yarn|pnpm|vscode|cursor|docker|orbstack|claude|config|codeium)\//.test(p),
    library: !!home && p.startsWith(`${home}/Library/`) && !/\/Library\/(Application Support|Containers|Group Containers)\/.+\.app\//.test(p),
    homebrew: /^\/(opt\/homebrew|usr\/local\/(Cellar|Homebrew|opt|bin|sbin|lib))\//.test(p),
    system: /^\/(System|usr\/(bin|sbin|libexec|lib)|bin|sbin)\//.test(p) || /^\/Library\/Apple\//.test(p),
    inApp: /\.app\//.test(p),
    sharedUsers: /^\/Users\/Shared\//.test(p),
  };
  const m = p.match(/^(.*?\.app)\//);
  facts.appPath = m ? m[1] : null;
  facts.appName = m ? m[1].split('/').pop().replace(/\.app$/, '') : null;
  return facts;
}

// ─── Reglas de veredicto ────────────────────────────────────────────────────

const VERDICT = { OK: 'Legítimo', REVIEW: 'Revisar', BAD: 'Sospechoso' };
const RANK = { [VERDICT.OK]: 0, [VERDICT.REVIEW]: 1, [VERDICT.BAD]: 2 };
const BIG_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
const SUSPECT_THRESHOLD = 4;

// Puntos de sospecha del propio proceso (no dependen del destino).
function processFindings(proc) {
  const s = proc.sign || {};
  const f = proc.facts || pathFacts(proc.path);
  const out = []; // { pts, text }
  const name = proc.name || '';
  if (!proc.path) out.push({ pts: 1, text: 'No se pudo saber qué programa es (ruta desconocida)' });
  if (proc.path && s.unsigned) out.push({ pts: 3, text: 'El programa no está firmado' });
  else if (s.invalid) out.push({ pts: 3, text: 'La firma del programa no es válida (¿modificado?)' });
  else if (s.adhoc && !f.homebrew && !proc.devTool) out.push({ pts: 2, text: 'Firma ad-hoc: no hay un desarrollador identificado detrás' });
  if (s.devId && proc.notarized === false) out.push({ pts: 1, text: 'Desarrollador identificado pero sin notarizar por Apple' });
  if (f.temp) out.push({ pts: 3, text: 'Se ejecuta desde una carpeta temporal' });
  if (f.hidden) out.push({ pts: 3, text: 'Se ejecuta desde una carpeta oculta' });
  if (f.library && !f.inApp) out.push({ pts: 2, text: 'Se ejecuta desde ~/Library (sitio típico de adware)' });
  if (f.sharedUsers) out.push({ pts: 2, text: 'Se ejecuta desde /Users/Shared' });
  if (proc.path && !f.inApp && !s.apple && !f.system && !f.homebrew && !proc.devTool) out.push({ pts: 1, text: 'Programa suelto (fuera de una .app) que no es de Apple ni de Homebrew' });
  if (proc.persistent && (s.unsigned || s.adhoc || s.invalid)) out.push({ pts: 2, text: `Se arranca solo (${proc.persistent}) y no tiene una firma de confianza` });
  if (proc.sustainedUpload >= BIG_UPLOAD_BYTES && !SYNC_APPS.test(name) && !SYNC_APPS.test(f.appName || '')) {
    out.push({ pts: 2, text: `Subida grande y sostenida (${Math.round(proc.sustainedUpload / 1048576)} MB en pocos minutos) sin ser una app de copias o sincronización` });
  }
  return out;
}

function trustedSigner(proc) {
  const s = proc.sign || {};
  const f = proc.facts || pathFacts(proc.path);
  if (s.apple || s.appStore) return 'Apple';
  if (s.devId && proc.notarized) return s.developer || 'Desarrollador identificado';
  if (f.homebrew && !s.unsigned && !s.invalid) return 'Homebrew';
  return null;
}

// Veredicto de UNA conexión (proceso → destino).
// proc: { name, path, bundleId, sign, notarized, facts, devTool, browser, persistent, bytesOut, sustainedUpload }
// dest: { ip, port, proto, scope, host, org, country, asn }
// trust: { process: bool, destination: bool }
function judgeConnection(proc, dest, trust = {}) {
  const reasons = [];
  const tags = [];
  const scope = dest.scope || ipScope(dest.ip);
  if (trust.process) return { verdict: VERDICT.OK, score: 0, reasons: ['Marcaste este proceso como de confianza'], tags: ['confianza'] };
  if (trust.destination) return { verdict: VERDICT.OK, score: 0, reasons: ['Marcaste este destino como de confianza'], tags: ['confianza'] };
  if (scope !== 'internet') {
    return { verdict: VERDICT.OK, score: 0, reasons: [`${SCOPE_LABEL[scope]}: los datos no salen a Internet`], tags: ['local'] };
  }

  let score = 0;
  for (const f of processFindings(proc)) { score += f.pts; reasons.push(f.text); }

  if (dest.port && SUSPICIOUS_PORTS[dest.port]) {
    score += 3;
    reasons.push(`Puerto ${dest.port}: ${SUSPICIOUS_PORTS[dest.port]}`);
  }
  const identified = !!(dest.host || dest.org);
  if (!dest.host) {
    score += 1;
    reasons.push(dest.org ? `La IP no tiene nombre (DNS inverso); pertenece a ${dest.org}` : 'La IP no tiene nombre (DNS inverso) y no se sabe de quién es');
  }

  const signer = trustedSigner(proc);
  const vendor = matchVendorFor(proc);
  const destVendor = matchDest(VENDORS, dest);
  const infra = matchDest(INFRA, dest);
  const coherent = !!vendor && !!destVendor && (vendor === destVendor || (vendor.name === 'Apple' && destVendor.name === 'Apple'));
  if (isTracker(dest)) tags.push('rastreo');

  if (signer) reasons.unshift(signer === 'Apple' ? 'Firmado por Apple' : signer === 'Homebrew' ? 'Instalado con Homebrew (su firma ad-hoc es la normal)' : `Firmado por ${signer} y notarizado por Apple`);

  // Ajustes a favor (solo si el programa es de fiar).
  let coherenceNote = null;
  if (signer) {
    if (coherent) coherenceNote = `El destino es de ${destVendor.name}, el mismo desarrollador`;
    else if (signer === 'Apple' && (destVendor || infra)) coherenceNote = `Servicio de Apple hacia ${(destVendor || infra).name}`;
    else if (infra) coherenceNote = `Destino en infraestructura común (${infra.name}), habitual en apps legítimas`;
    else if (proc.browser) coherenceNote = 'Es un navegador: se conecta a las webs que visitas';
    else if (proc.devTool && identified) coherenceNote = 'Herramienta de desarrollo: se conecta a los servicios que usas';
    else if (destVendor) coherenceNote = `El destino es un servicio conocido (${destVendor.name})`;
  }
  if (coherenceNote) reasons.push(coherenceNote);

  let verdict;
  if (score >= SUSPECT_THRESHOLD) verdict = VERDICT.BAD;
  else if (signer && score <= 1 && coherenceNote && !(dest.port && SUSPICIOUS_PORTS[dest.port])) verdict = VERDICT.OK;
  // Servicios de Apple: sí. Intérpretes de Apple (python, ssh, curl…) ejecutan lo que les manden: no.
  else if (signer === 'Apple' && !proc.devTool && score <= 1) verdict = VERDICT.OK;
  else verdict = VERDICT.REVIEW;

  if (verdict === VERDICT.REVIEW && signer && !coherenceNote) reasons.push(`Destino no asociado a ${signer === 'Homebrew' ? 'esta herramienta' : signer}${dest.org ? ` (es de ${dest.org})` : ''}`);
  if (tags.includes('rastreo')) {
    reasons.push('Rastreo/telemetría: envía datos de uso a un servicio de analítica o publicidad (no es malware)');
    if (verdict === VERDICT.OK) verdict = VERDICT.REVIEW;
  }
  if (!signer && score < SUSPECT_THRESHOLD && !reasons.length) reasons.push('No se pudo confirmar quién firmó el programa');
  return { verdict, score, reasons: [...new Set(reasons)], tags };
}

// Veredicto del proceso: el peor de sus conexiones a Internet (+ subida anómala).
function judgeProcess(conns) {
  let worst = VERDICT.OK;
  for (const c of conns) if (RANK[c.verdict] > RANK[worst]) worst = c.verdict;
  return worst;
}

function worse(a, b) { return RANK[a] >= RANK[b] ? a : b; }

// ─── Cerrar procesos: qué PID se puede cerrar y cómo se agrupan ──────────────
//
// 18-dic: «Cerrar proceso» mandaba SIGTERM a todos los PID de una fila, y las
// filas se agrupaban por ejecutable: todos los node del Mac (conectores MCP de
// Claude, servidores de desarrollo, puentes de launchd) caían juntos. Ahora:
//  • los intérpretes se agrupan por línea de comandos completa, no por ejecutable;
//  • se cierra un solo PID, elegido viendo su comando;
//  • nunca se cierran Claude ni sus hijos, ni trabajos de launchd del usuario.

const INTERPRETERS = /^(node|nodejs|python[\d.]*|bun|deno|ruby|java|perl|php|osascript|bash|zsh|sh|dash|fish)$/i;

// `ps -axww -o pid=,ppid=,args=` → Map(pid → { pid, ppid, args })
function parsePsTree(out) {
  const tree = new Map();
  for (const line of String(out || '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s(.*)$/);
    if (m) tree.set(parseInt(m[1], 10), { pid: parseInt(m[1], 10), ppid: parseInt(m[2], 10), args: m[3].trim() });
  }
  return tree;
}

// `launchctl list` → Map(pid → label) de los trabajos de launchd (no las apps abiertas a mano).
function parseLaunchctlList(out) {
  const jobs = new Map();
  for (const line of String(out || '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s+\S+\s+(\S+)\s*$/);
    if (m && !/^application\./.test(m[2])) jobs.set(parseInt(m[1], 10), m[2]);
  }
  return jobs;
}

function isInterpreter(exe) {
  return !!exe && INTERPRETERS.test(path.basename(exe));
}

// Clave de agrupación de filas: los intérpretes, por comando completo.
function groupKey(exe, args, pid, command) {
  if (!exe) return `cmd:${command}:${pid}`;
  return isInterpreter(exe) ? `${exe}\u0000${args || pid}` : exe;
}

// "node /opt/homebrew/bin/npm exec @playwright/mcp" → "npm exec @playwright/mcp"
function scriptLabel(args, exe) {
  let rest = String(args || '');
  if (exe && rest.startsWith(exe)) rest = rest.slice(exe.length);
  else rest = rest.replace(/^\S+/, '');
  const words = rest.trim().split(/\s+/).filter((w) => w && !w.startsWith('-')).slice(0, 3)
    .map((w, i) => (i === 0 && w.includes('/') ? path.basename(w) : w));
  const label = words.join(' ');
  return label.length > 60 ? `${label.slice(0, 57)}…` : label;
}

const CLAUDE_PROC = /\/Claude\.app\/|(^|\/)disclaimer(\s|$)|\/claude\/versions\/|(^|\/)claude(\s|$)/;

// ¿Se puede cerrar este PID? Mira el propio proceso y toda su cadena de padres.
function killGuard(pid, tree, { jobs = new Map(), selfPid = -1, selfPpid = -1 } = {}) {
  pid = Number(pid);
  if (!Number.isInteger(pid) || pid <= 1) return { allowed: false, reason: 'Es un proceso del sistema' };
  if (pid === selfPid || pid === selfPpid) return { allowed: false, reason: 'Es el propio N Shield' };
  if (!tree.has(pid)) return { allowed: false, reason: 'El proceso ya no existe' };
  const seen = new Set();
  for (let cur = tree.get(pid); cur && cur.pid > 1 && !seen.has(cur.pid); cur = tree.get(cur.ppid)) {
    seen.add(cur.pid);
    if (CLAUDE_PROC.test(cur.args)) {
      return { allowed: false, reason: cur.pid === pid ? 'Es de Claude: ciérralo desde la propia app' : 'Depende de Claude (p. ej. un conector MCP): si lo cierras, Claude pierde esa herramienta' };
    }
    if (cur.pid === selfPid) return { allowed: false, reason: 'Lo ha abierto N Shield' };
    if (jobs.has(cur.pid)) {
      if (/^com\.apple\./.test(jobs.get(cur.pid))) return { allowed: false, reason: `Es un servicio de macOS (${jobs.get(cur.pid)})` };
      return { allowed: false, reason: `Lo arranca launchd (${jobs.get(cur.pid)}): se volvería a abrir o dejaría de funcionar ese servicio. Desactívalo en su app o en Ajustes › General › Ítems de inicio` };
    }
  }
  return { allowed: true, reason: null };
}

module.exports = {
  parseLsofF, parseLsofTxt, parsePsTree, parseLaunchctlList, isInterpreter, groupKey, scriptLabel, killGuard, INTERPRETERS, parseNettop, uploadRates, parsePs, parseCodesign, parseSpctl, parseRdap,
  ipScope, SCOPE_LABEL, pathFacts, processFindings, trustedSigner, judgeConnection, judgeProcess, worse,
  matchVendorFor, matchDest, isTracker,
  VENDORS, INFRA, TRACKERS, SUSPICIOUS_PORTS, BROWSERS, SYNC_APPS, DEV_TOOLS, VERDICT, RANK, BIG_UPLOAD_BYTES,
};
