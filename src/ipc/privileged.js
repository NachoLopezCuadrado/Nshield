// ─── Privileged operations (root) ─────────────────────────────────────────────
//
// N Shield needs root for a handful of things (firewall, DNS flush, purge,
// system preferences…). Before this module every one of them opened its own
// macOS password dialog. Now there are two paths, and both run the SAME fixed
// whitelist of actions (the helper script below):
//
//  1. "Modo sin contraseña" (opt-in): the helper script is installed once,
//     owned by root, in /Library/PrivilegedHelperTools, plus a sudoers rule
//     that lets ONLY the current user run ONLY that script without password.
//     The script accepts only the action names below — no free-form commands —
//     and every action either raises security or is harmless maintenance.
//     So malware running as the user gains nothing from it: the worst it can
//     do is turn the firewall on or flush the DNS cache.
//
//  2. Without the helper: all actions of a run are batched into ONE password
//     prompt (osascript "with administrator privileges") instead of one each.
//
// Anything that LOWERS security (turning the firewall off, deleting system
// files…) is deliberately NOT in the whitelist and still asks for the password.

const { execFile } = require('child_process');
const os = require('os');
const fs = require('fs');

const HELPER_PATH = '/Library/PrivilegedHelperTools/com.nshield.helper';
// sudo ignores files in sudoers.d whose name contains a dot, so no ".plist"-style name.
const SUDOERS_PATH = '/etc/sudoers.d/nshield';
const HELPER_VERSION = 3;
// An installed helper older than this is not used at all.
const HELPER_MIN_VERSION = 2;
// Actions added after HELPER_MIN_VERSION: an older helper keeps doing everything else.
const ACTION_SINCE = { 'install-updates': 3 };

const ACTIONS = {
  'flush-dns':          'Vaciar caché DNS',
  'purge-ram':          'Liberar memoria inactiva',
  'firewall-on':        'Activar firewall y su registro',
  'stealth-on':         'Activar modo sigiloso del firewall',
  'gatekeeper-on':      'Activar Gatekeeper',
  'autoupdates-on':     'Activar actualizaciones automáticas de seguridad',
  'guest-off':          'Desactivar cuenta de invitado',
  'autologin-off':      'Desactivar inicio de sesión automático',
  'clean-system-logs':  'Borrar logs del sistema de más de 7 días',
  'install-updates':    'Instalar las actualizaciones de Apple que no reinician el Mac',
};

const HELPER_SCRIPT = `#!/bin/bash
# N Shield privileged helper v${HELPER_VERSION}
# Root-owned. Runs ONLY the fixed actions below; each one raises security or is
# harmless maintenance. Anything else is rejected.
set -u
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
umask 022
FW=/usr/libexec/ApplicationFirewall/socketfilterfw
SU=/Library/Preferences/com.apple.SoftwareUpdate
LW=/Library/Preferences/com.apple.loginwindow

if [ "$(id -u)" -ne 0 ]; then echo "nshield-helper: must run as root" >&2; exit 1; fi

# Installs what Apple's own softwareupdate lists, except anything that restarts
# the Mac (macOS itself). Takes no arguments: the caller can't choose a package.
install_updates() {
  local labels label rc=0
  labels="$(softwareupdate -l 2>&1 | awk '
    /^[[:space:]]*[*] Label: / { if (l != "") print l; sub(/^[[:space:]]*[*] Label: /, ""); l = $0; if (l ~ /^macOS/) l = ""; next }
    /Action:[[:space:]]*restart/ { l = "" }
    END { if (l != "") print l }')"
  [ -z "$labels" ] && return 0
  while IFS= read -r label; do
    softwareupdate -i "$label" </dev/null || rc=1
  done <<< "$labels"
  return $rc
}

run_action() {
  case "$1" in
    version)           echo "NSHIELD_HELPER_VERSION=${HELPER_VERSION}" ;;
    flush-dns)         dscacheutil -flushcache && killall -HUP mDNSResponder ;;
    purge-ram)         purge ;;
    firewall-on)       "$FW" --setglobalstate on && "$FW" --setloggingmode on ;;
    stealth-on)        "$FW" --setstealthmode on ;;
    gatekeeper-on)     spctl --global-enable 2>/dev/null || spctl --master-enable ;;
    autoupdates-on)    for k in AutomaticCheckEnabled AutomaticDownload CriticalUpdateInstall ConfigDataInstall; do
                         defaults write "$SU" "$k" -bool true || return 1
                       done ;;
    guest-off)         defaults write "$LW" GuestEnabled -bool false ;;
    autologin-off)     defaults delete "$LW" autoLoginUser 2>/dev/null; rm -f /etc/kcpassword; true ;;
    clean-system-logs) find /Library/Logs/DiagnosticReports -type f -mtime +7 -delete 2>/dev/null
                       find /private/var/log -type f \\( -name '*.gz' -o -name '*.bz2' \\) -mtime +7 -delete 2>/dev/null
                       true ;;
    install-updates)   install_updates ;;
    *)                 echo "nshield-helper: unknown action '$1'" >&2; return 2 ;;
  esac
}

for a in "$@"; do
  out="$(run_action "$a" 2>&1)"; rc=$?
  [ -n "$out" ] && printf '%s\\n' "$out"
  echo "@@NSHIELD:$a:$rc"
done
`;

const b64 = (s) => Buffer.from(s, 'utf-8').toString('base64');

function execFileP(file, args, timeout = 120000) {
  return new Promise((resolve) => {
    execFile(file, args, { encoding: 'utf-8', timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: stdout || '', stderr: stderr || '', err });
    });
  });
}

// AppleScript string literal escaping (backslash and double quote).
const asString = (s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

// One macOS admin prompt for a whole shell script.
async function runAsAdmin(shellScript, prompt, timeout = 180000) {
  let as = `do shell script ${asString(shellScript)}`;
  if (prompt) as += ` with prompt ${asString(prompt)}`;
  as += ' with administrator privileges without altering line endings';
  const r = await execFileP('osascript', ['-e', as], timeout);
  const cancelled = /-128|User cancel|cancelad/i.test(r.stderr);
  return { ...r, cancelled };
}

function parseResults(actions, stdout) {
  const results = {};
  for (const a of actions) results[a] = { ok: false, output: '' };
  let buf = [];
  for (const line of stdout.split(/\r?\n|\r/)) {
    const m = line.match(/^@@NSHIELD:([a-z-]+):(\d+)$/);
    if (m) {
      if (results[m[1]]) results[m[1]] = { ok: m[2] === '0', output: buf.join('\n').trim() };
      buf = [];
    } else {
      buf.push(line);
    }
  }
  return results;
}

// ─── Status of passwordless mode ───
async function helperStatus() {
  if (process.platform !== 'darwin') return { installed: false, supported: false };
  if (!fs.existsSync(HELPER_PATH)) return { installed: false, supported: true };
  const r = await execFileP('sudo', ['-n', HELPER_PATH, 'version'], 10000);
  const m = r.stdout.match(/NSHIELD_HELPER_VERSION=(\d+)/);
  const version = m ? parseInt(m[1], 10) : 0;
  return {
    installed: !!m,
    supported: true,
    version,
    outdated: !!m && version < HELPER_MIN_VERSION,
    updatable: !!m && version < HELPER_VERSION,
    brokenInstall: !m, // file exists but sudo rule missing or broken
  };
}

// ─── Install passwordless mode (one password prompt, once) ───
async function installHelper() {
  const user = os.userInfo().username;
  if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(user)) {
    return { success: false, message: `Nombre de usuario no soportado: ${user}` };
  }
  const sudoers = `# N Shield: let ${user} run ONLY the N Shield helper (fixed actions) without password.\n` +
    `${user} ALL=(root) NOPASSWD: ${HELPER_PATH}\n`;
  const script = [
    'set -e',
    'umask 022',
    'mkdir -p /Library/PrivilegedHelperTools',
    'chown root:wheel /Library/PrivilegedHelperTools',
    'chmod 755 /Library/PrivilegedHelperTools',
    `echo ${b64(HELPER_SCRIPT)} | base64 -D > ${HELPER_PATH}.new`,
    `chown root:wheel ${HELPER_PATH}.new`,
    `chmod 755 ${HELPER_PATH}.new`,
    `mv -f ${HELPER_PATH}.new ${HELPER_PATH}`,
    `echo ${b64(sudoers)} | base64 -D > /etc/sudoers.d/nshield_tmp`,
    'chown root:wheel /etc/sudoers.d/nshield_tmp',
    'chmod 440 /etc/sudoers.d/nshield_tmp',
    // Never install a sudoers file that does not validate.
    'visudo -cf /etc/sudoers.d/nshield_tmp',
    `mv -f /etc/sudoers.d/nshield_tmp ${SUDOERS_PATH}`,
  ].join('\n');
  const r = await runAsAdmin(script, 'N Shield quiere activar el modo sin contraseña (solo para acciones seguras y fijas).');
  if (r.cancelled) return { success: false, cancelled: true, message: 'Cancelado' };
  if (r.code !== 0) return { success: false, message: (r.stderr || r.stdout).trim() };
  const st = await helperStatus();
  return st.installed
    ? { success: true, message: 'Modo sin contraseña activado' }
    : { success: false, message: 'El asistente se instaló pero sudo no lo acepta. Revisa /etc/sudoers (#includedir).' };
}

// ─── Uninstall passwordless mode ───
async function uninstallHelper() {
  const r = await runAsAdmin(`rm -f ${SUDOERS_PATH} /etc/sudoers.d/nshield_tmp ${HELPER_PATH} ${HELPER_PATH}.new`,
    'N Shield va a desactivar el modo sin contraseña.');
  if (r.cancelled) return { success: false, cancelled: true, message: 'Cancelado' };
  return r.code === 0
    ? { success: true, message: 'Modo sin contraseña desactivado' }
    : { success: false, message: (r.stderr || r.stdout).trim() };
}

// ─── Run whitelisted actions as root: no prompt with helper, ONE prompt without ───
async function runPrivileged(actions, { prompt, timeout = 180000 } = {}) {
  const list = [...new Set(actions)].filter((a) => ACTIONS[a]);
  const rejected = actions.filter((a) => !ACTIONS[a]);
  if (list.length === 0) return { success: rejected.length === 0, results: {}, rejected, usedHelper: false };

  const st = await helperStatus();
  if (st.installed && !st.outdated && list.every((a) => (ACTION_SINCE[a] || 0) <= st.version)) {
    const r = await execFileP('sudo', ['-n', HELPER_PATH, ...list], timeout);
    const results = parseResults(list, r.stdout);
    return { success: Object.values(results).every((x) => x.ok), results, rejected, usedHelper: true };
  }

  // Same script, piped from base64 → no quoting issues, no temp file to tamper with.
  const shell = `echo ${b64(HELPER_SCRIPT)} | base64 -D | /bin/bash -s -- ${list.join(' ')}`;
  const r = await runAsAdmin(shell, prompt || 'N Shield necesita permisos de administrador una sola vez para aplicar todos los ajustes.', timeout);
  if (r.cancelled) return { success: false, cancelled: true, results: {}, rejected, usedHelper: false };
  const results = parseResults(list, r.stdout);
  return { success: Object.values(results).every((x) => x.ok), results, rejected, usedHelper: false };
}

function registerPrivilegedHandlers(ipcMain) {
  ipcMain.handle('priv:status', () => helperStatus());
  ipcMain.handle('priv:install', () => installHelper());
  ipcMain.handle('priv:uninstall', () => uninstallHelper());
}

module.exports = {
  ACTIONS,
  HELPER_SCRIPT,
  HELPER_PATH,
  helperStatus,
  installHelper,
  uninstallHelper,
  runPrivileged,
  runAsAdmin,
  registerPrivilegedHandlers,
};
