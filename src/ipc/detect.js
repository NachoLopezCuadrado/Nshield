// ─── Reglas de detección (funciones puras, sin tocar el Mac) ───
//
// Un aviso tiene que señalar un COMPORTAMIENTO malicioso, no una palabra suelta:
// `curl -s -o /dev/null` comprueba una web; `curl … | sh` ejecuta lo que baja.

// Reglas retiradas por dar solo falsas alarmas. Se filtran al cargar porque la
// base guardada en ~/.MacShield_VirusDB tiene prioridad sobre la del código.
//  · suspicious_001 `sh_|bash_` coincidía con finish_reason, refresh_token, hash_pw…
//  · suspicious_002 `\/.hidden|\/.cache.*bin` coincidía con cualquier ruta a ~/.cache
const RETIRED_SIGNATURES = new Set(['suspicious_001', 'suspicious_002']);

function activeSignatures(signatures) {
  return (Array.isArray(signatures) ? signatures : []).filter((s) => s && s.pattern && !RETIRED_SIGNATURES.has(s.id));
}

// ─── Comandos peligrosos ─────────────────────────────────────────────────────

const SHELL = String.raw`(?:\S*/)?(?:ba|z|da|k)?sh\b(?!\s+-c)(?![.\w])`;
const INTERPRETER = String.raw`(?:\S*/)?(?:python[\d.]*|perl|ruby|node|osascript)(?:\s+-)?\s*(?=$|[\n;&)"'\x60])`;
const RUNNER = String.raw`(?:sudo\s+(?:-\S+\s+)*)?(?:env\s+)?(?:${SHELL}|${INTERPRETER})`;
// Acotado: sin límite, una línea enorme con muchos `curl` bloquearía la app.
const SAME_CMD = String.raw`(?:(?!;|&&|\|\|)[^\n]){0,2000}?`;
const PIPE = String.raw`(?<!\|)\|(?!\|)\s*`;

const PIPED_DOWNLOAD = new RegExp(String.raw`\b(?:curl|wget)\s${SAME_CMD}${PIPE}${RUNNER}`, 'g');
const SUBST_DOWNLOAD = new RegExp(
  String.raw`(?:(?:^|[\s;&|("'\x60/])(?:ba|z|da|k)?sh(?:\s+-\S+)*\s+|\beval\s+|\bsource\s+|(?:^|[\s;&])\.\s+)["']?(?:\$\(|\x60|<\()\s*(?:curl|wget)\s[^\n]*`, 'gm');
const ENCODED = [
  new RegExp(String.raw`\bbase64\s+(?:-d|-D|--decode)\b${SAME_CMD}${PIPE}${RUNNER}`),
  /(?:\beval\s+|(?:^|[\s;&|("'`/])(?:ba|z|da|k)?sh(?:\s+-\S+)*\s+)["']?(?:\$\(|`|<\()[^\n)`]*\bbase64\s+(?:-d|-D|--decode)\b/m,
  /\b(?:exec|eval)\s*\(\s*(?:compile\s*\(\s*)?(?:__import__\(\s*['"](?:base64|zlib|marshal|codecs|urllib)|base64\.|base64_decode|zlib\.|marshal\.|codecs\.decode|bytes\.fromhex|atob\s*\()/,
];
const REMOTE_EXEC = /\b(?:exec|eval)\s*\(\s*(?:compile\s*\(\s*)?(?:urllib|urlopen|requests\.get)/;
const REVERSE_SHELL = /\bsh\s+-i\b[^\n]{0,300}\/dev\/(?:tcp|udp)\/|\/dev\/(?:tcp|udp)\/[^\n]{0,300}0>&1|\b(?:nc|ncat|netcat)\s[^\n]{0,300}-\w{0,10}e\s+\S{0,100}sh\b/;

// Instaladores oficiales que se usan justo así (`curl … | sh`).
const OFFICIAL_INSTALLER = /^https:\/\/(?:bun\.sh|sh\.rustup\.rs|get\.docker\.com|astral\.sh|deno\.land|get\.pnpm\.io|deb\.nodesource\.com|raw\.githubusercontent\.com\/(?:Homebrew\/install|nvm-sh\/nvm))(?:\/|$)/;

function isOfficialInstaller(command) {
  const urls = command.match(/https?:\/\/[^\s"'`)|;]+/g) || [];
  return urls.length > 0 && urls.every((u) => OFFICIAL_INSTALLER.test(u));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Deja solo lo que se ejecuta: sin comentarios, con las líneas partidas unidas y,
// si es un plist, con los argumentos del programa como una línea de comandos.
function commandText(content) {
  let t = String(content || '');
  if (/<plist[\s>]/.test(t)) {
    t = t.replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<\/string>\s*<string>/g, ' ')
      .replace(/<[^>]+>/g, '\n')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  return t.replace(/^[ \t]*#.*$/gm, '').replace(/\\\r?\n/g, ' ');
}

// Archivo donde una orden guarda lo que baja o descodifica (null si no guarda nada).
function savedFile(line) {
  if (/\b(?:curl|wget)\s|\bbase64\s+(?:-d|-D|--decode)\b/.test(line)) {
    const redirect = line.match(/(?:^|[^\d&>])>>?\s*([^\s;&|)<>]+)/);
    if (redirect && !redirect[1].startsWith('/dev/')) return redirect[1];
  }
  const m = line.match(/\b(curl|wget)\s(.*)$/);
  if (!m) return null;
  const [, tool, args] = m;
  const out = tool === 'curl'
    ? args.match(/(?:^|\s)(?:-[a-zA-Z]*o\s*|--output[\s=]+)([^\s;&|)]+)/)
    : args.match(/(?:^|\s)(?:-[a-zA-Z]*O\s*|--output-document[\s=]+)([^\s;&|)]+)/);
  if (out) return out[1] === '-' || out[1].startsWith('/dev/') ? null : out[1];
  if (tool === 'curl' && !/(?:^|\s)(?:-[a-zA-Z]*O|--remote-name)(?=\s|$)/.test(args)) return null;
  const url = args.match(/https?:\/\/[^\s;&|)?#]+/);
  return url ? url[0].split('/').pop() || null : null;
}

const unquoted = (text) => text.replace(/["']/g, '').replace(/\$\{(\w+)\}/g, '$$$1');

// X=$(curl …) y después eval "$X", sh -c "$X" o echo "$X" | sh
function runsDownloadedVariable(text) {
  const t = unquoted(text);
  const names = new Set([...t.matchAll(/(?:^|[\s;&|(])(\w+)=(?:\$\(|`)\s*(?:curl|wget)\s/g)].map((m) => m[1]).slice(0, 100));
  return [...names].some((n) => new RegExp(
    `(?:\\beval|(?:^|[\\s;&|(/])(?:ba|z|da|k)?sh(?:[ \\t]+-\\w+)*[ \\t]+-\\w*c)[ \\t]+\\$${n}\\b|\\b(?:echo|printf)\\s[^\\n;|]{0,200}\\$${n}\\b[^\\n;|]{0,200}${PIPE}${RUNNER}`, 'm').test(t));
}

function runsDownloadedFile(text) {
  const t = unquoted(text);
  const targets = new Set();
  for (const line of t.split(/\n|;|&&|\|\|/)) {
    if (targets.size >= 100) break;
    const target = savedFile(line);
    if (target) targets.add(target.replace(/^\.\//, ''));
  }
  for (const target of targets) {
    const file = `(?:\\./|[^\\s;&|]*/)?${escapeRe(target)}(?=[\\s;&|)]|$)`;
    const start = '(?:^|[;&|(\\n]|\\b(?:then|do|else|sudo|nohup|exec|-c)\\s)[ \\t]*';
    const opened = /\.(?:app|dmg|pkg|command)$/i.test(target) ? '|open' : '';
    if (new RegExp(`${start}${file}`).test(t)) return true;
    if (new RegExp(`(?:^|[\\s;&|(/])(?:(?:ba|z|da|k)?sh|python[\\d.]*|perl|ruby|node|osascript|source|\\.${opened})(?:[ \\t]+-\\w+)*[ \\t]+${file}`, 'm').test(t)) return true;
    if (new RegExp(`\\bchmod\\s+(?:-\\w+\\s+)*(?:[ugoa]*\\+[rwx]*x[rwx]*|0?[1357]\\d\\d|0?\\d[1357]\\d)\\s+${file}`).test(t)) return true;
    if (new RegExp(`\\binstaller\\s[^\\n]*-pkg\\s+${file}`).test(t)) return true;
  }
  return false;
}

// Motivo por el que un script o plist es peligroso, o null si no lo es.
function dangerousCommand(content) {
  const text = commandText(content);
  const downloads = [...(text.match(PIPED_DOWNLOAD) || []), ...(text.match(SUBST_DOWNLOAD) || [])];
  if (downloads.some((c) => !isOfficialInstaller(c)) || REMOTE_EXEC.test(text) || runsDownloadedVariable(text)) return 'descarga código de internet y lo ejecuta al momento';
  if (ENCODED.some((re) => re.test(text))) return 'ejecuta código oculto (cifrado en base64 o similar)';
  if (REVERSE_SHELL.test(text)) return 'abre una consola remota hacia otro equipo';
  if (runsDownloadedFile(text)) return 'descarga o descodifica un archivo y lo ejecuta';
  return null;
}

// ─── Perfiles de configuración ───────────────────────────────────────────────

// Salida de `profiles list -verbose` → perfiles que ha instalado alguien.
// macOS crea los suyos para Tiempo de uso y Ajustes no los enseña. El
// identificador se puede copiar, así que se exigen TODAS las señales.
function installedProfiles(out) {
  const found = new Map();
  for (const line of String(out || '').split('\n')) {
    const m = line.match(/^\s*(.+?\[\d+\])\s+(attribute: (\w+): (.*)|payload\[\d+\] type\s*=\s*(.*))$/);
    if (!m) continue;
    if (!found.has(m[1])) found.set(m[1], { types: [] });
    const p = found.get(m[1]);
    if (m[3]) p[m[3]] = m[4].trim();
    else p.types.push(m[5].trim());
  }
  return [...found.values()].filter((p) => p.profileIdentifier).filter((p) => !(
    p.profileIdentifier.startsWith('com.apple.ManagedSettings.')
    && p.internaldata === 'TRUE'
    && p.installedByMDM === 'FALSE'
    && p.types.length > 0
    && p.types.every((t) => t.startsWith('com.apple.familycontrols.'))
  ));
}

// ─── /etc/hosts ──────────────────────────────────────────────────────────────

const STANDARD_HOST = /^(127\.0\.0\.1|::1|255\.255\.255\.255|fe80::1%lo0)\s+(localhost|broadcasthost)\b/;
const isRedirect = (line) => {
  const l = line.trim();
  return !!l && !l.startsWith('#') && !STANDARD_HOST.test(l);
};

// Líneas que no vienen de fábrica.
const hostRedirects = (content) => String(content || '').split('\n').filter(isRedirect).map((l) => l.trim());

// El mismo archivo con esas líneas comentadas (no se borra ninguna).
const withoutRedirects = (content) => String(content || '').split('\n')
  .map((l) => (isRedirect(l) ? `# N Shield: ${l}` : l)).join('\n');

// ─── Actualizaciones ─────────────────────────────────────────────────────────

// Salida de `softwareupdate -l` → [{ label, restart }]. Las que reinician son
// las de macOS: en Apple Silicon solo se instalan con la clave del dueño del Mac.
function pendingUpdates(out) {
  const list = [];
  for (const line of String(out || '').split('\n')) {
    const m = line.match(/^\s*\* Label: (.+?)\s*$/);
    if (m) list.push({ label: m[1], restart: /^macOS\b/i.test(m[1]) });
    else if (list.length && /Action:\s*restart/i.test(line)) list[list.length - 1].restart = true;
  }
  return list;
}

// ─── Arranque automático ─────────────────────────────────────────────────────

// Los scripts nunca van firmados, así que «sin firmar» no dice nada de ellos.
// Se mira quién los puede cambiar y qué hacen. → lista de motivos (vacía = bien)
function scriptProblems({ content, uid, mode, myUid }) {
  const reasons = [];
  if (uid !== 0 && uid !== myUid) reasons.push('el script es de otro usuario');
  if (mode & 0o002) reasons.push('cualquiera puede modificar el script');
  const danger = dangerousCommand(content);
  if (danger) reasons.push(danger);
  return reasons;
}

module.exports = {
  activeSignatures, dangerousCommand, installedProfiles, scriptProblems,
  hostRedirects, withoutRedirects, pendingUpdates,
};
