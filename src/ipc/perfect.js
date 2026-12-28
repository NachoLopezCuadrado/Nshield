// ─── "Dejar perfecto": one button that cleans, optimizes and hardens the Mac ───
//
// Safety rules for this mode (it runs everything without asking per item):
//  • Only regenerable data is deleted: caches, logs, temp files, dev caches —
//    and only OLD files (3–7 days) so apps that are running aren't disturbed.
//  • Never touches user data: no Trash, no Downloads, no Docker volumes,
//    no Mail attachments, no .DS_Store (they hold your Finder view settings).
//  • Security changes only ever go one way: MORE protected. Each can be undone
//    from System Settings. Nothing that lowers security is done here.
//  • Malware and suspicious startup items are REPORTED, never deleted: false
//    positives are possible. Each finding carries its own button (see "Fixes").
//  • All root work goes in ONE privileged call → zero prompts with passwordless
//    mode, exactly one prompt without it.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCmdAsync, formatSize } = require('./helpers');
const { oldCachesCmd, oldLogsCmd } = require('./clean-old');
const { runPrivileged, runAsAdmin, helperStatus, installHelper } = require('./privileged');
const { scanMalware, quarantineFiles } = require('./malware');
const { disableStartupItem } = require('./startup');
const { installedProfiles, scriptProblems, hostRedirects, withoutRedirects, pendingUpdates } = require('./detect');
const egress = require('./egress');
const scanCache = require('../cache/ScanCache');

const FW = '/usr/libexec/ApplicationFirewall/socketfilterfw';

const PLAN = [
  { id: 'caches',      group: 'clean',    label: 'Cachés de apps (archivos de más de 3 días)' },
  { id: 'logs',        group: 'clean',    label: 'Logs e informes de fallos antiguos' },
  { id: 'temp',        group: 'clean',    label: 'Archivos temporales antiguos' },
  { id: 'dev',         group: 'clean',    label: 'Cachés de desarrollo (Homebrew, npm, yarn, pnpm, Xcode)' },
  { id: 'quicklook',   group: 'optimize', label: 'Regenerar caché de vistas previas' },
  { id: 'privileged',  group: 'security', label: 'Firewall, Gatekeeper, actualizaciones, DNS, RAM y logs del sistema' },
  { id: 'screenlock',  group: 'security', label: 'Pedir contraseña nada más bloquear la pantalla' },
  { id: 'malware',     group: 'security', label: 'Escaneo de malware y adware' },
  { id: 'persistence', group: 'security', label: 'Revisar lo que se arranca solo (agentes y demonios)' },
  { id: 'network',     group: 'security', label: 'Revisar secuestros de red (proxy, hosts, DNS)' },
  { id: 'egress',      group: 'security', label: 'Revisar a dónde envían datos los programas' },
  { id: 'updates',     group: 'security', label: 'Buscar actualizaciones de macOS pendientes' },
  { id: 'audit',       group: 'check',    label: 'Comprobación final y puntuación' },
];

const home = () => os.homedir();
const q = (p) => `"${String(p).replace(/(["\\$`])/g, '\\$1')}"`;

async function duBytes(paths) {
  let total = 0;
  for (const p of paths) {
    if (!p || !fs.existsSync(p)) continue;
    const r = await runCmdAsync(`du -sk ${q(p)} 2>/dev/null | cut -f1`, 120000);
    total += (parseInt(r.stdout, 10) || 0) * 1024;
  }
  return total;
}

async function has(cmd) {
  const r = await runCmdAsync(`command -v ${cmd} >/dev/null 2>&1 && echo yes`);
  return r.stdout === 'yes';
}

// ─── Read current security state (no privileges needed) ───
async function readSecurityState() {
  const [fw, stealth, gk, fv, sip, guest, autologin, su] = await Promise.all([
    runCmdAsync(`${FW} --getglobalstate`),
    runCmdAsync(`${FW} --getstealthmode`),
    runCmdAsync('spctl --status'),
    runCmdAsync('fdesetup status'),
    runCmdAsync('csrutil status'),
    runCmdAsync('defaults read /Library/Preferences/com.apple.loginwindow GuestEnabled 2>/dev/null'),
    runCmdAsync('defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser 2>/dev/null'),
    runCmdAsync('for k in AutomaticCheckEnabled AutomaticDownload CriticalUpdateInstall ConfigDataInstall; do ' +
      'printf "%s=%s\\n" "$k" "$(defaults read /Library/Preferences/com.apple.SoftwareUpdate $k 2>/dev/null)"; done'),
  ]);
  const suOk = su.stdout.split('\n').every((l) => /=1$/.test(l.trim()));
  const stealthTxt = (stealth.stdout + stealth.stderr).toLowerCase();
  return {
    firewall: /enabled/i.test(fw.stdout) && !/disabled/i.test(fw.stdout),
    stealth: (stealthTxt.includes('enabled') || stealthTxt.includes(' on')) && !stealthTxt.includes('disabled'),
    gatekeeper: /assessments enabled/i.test(gk.stdout + gk.stderr),
    filevault: /FileVault is On/i.test(fv.stdout),
    sip: /enabled/i.test(sip.stdout) && !/disabled/i.test(sip.stdout),
    guestOff: !guest.stdout.trim().startsWith('1'),
    autologinOff: !autologin.ok || autologin.stdout.trim() === '',
    autoupdates: suOk,
  };
}

// A `#!` script with its owner and permissions, or null for anything else.
function readScript(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > 1024 * 1024) return null;
    const content = fs.readFileSync(file, 'utf-8');
    if (!content.startsWith('#!')) return null;
    return { content, uid: st.uid, mode: st.mode, myUid: process.getuid() };
  } catch { return null; }
}

// ─── Persistence audit (what starts by itself) ───
async function auditPersistence() {
  const dirs = [
    path.join(home(), 'Library', 'LaunchAgents'),
    '/Library/LaunchAgents',
    '/Library/LaunchDaemons',
  ];
  const findings = [];
  let total = 0;
  for (const dir of dirs) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.plist')); } catch { continue; }
    for (const f of files.slice(0, 80)) {
      total++;
      const plist = path.join(dir, f);
      let prog = (await runCmdAsync(`plutil -extract Program raw -o - ${q(plist)} 2>/dev/null`)).stdout;
      if (!prog) prog = (await runCmdAsync(`plutil -extract ProgramArguments.0 raw -o - ${q(plist)} 2>/dev/null`)).stdout;
      const reasons = [];
      let mtime = 0;
      try { mtime = fs.statSync(plist).mtimeMs; } catch {}
      const recent = Date.now() - mtime < 7 * 24 * 3600 * 1000;
      if (!prog) {
        // An empty plist ({}) starts nothing: updaters such as Google's leave them behind.
        const json = (await runCmdAsync(`plutil -convert json -o - ${q(plist)} 2>/dev/null`)).stdout;
        if (json.replace(/\s/g, '') === '{}') continue;
        reasons.push('no indica qué programa ejecuta');
      } else if (!fs.existsSync(prog)) {
        reasons.push('apunta a un programa que ya no existe (resto de una app borrada)');
      } else {
        const sig = await runCmdAsync(`codesign --verify --strict ${q(prog)} 2>&1`, 30000);
        if (!sig.ok) {
          const txt = sig.stdout + sig.stderr;
          const script = readScript(prog);
          if (script) reasons.push(...scriptProblems(script));
          else if (/not signed/i.test(txt)) reasons.push('programa sin firmar');
          else reasons.push('firma no válida');
        }
        if (/^\/(tmp|private\/tmp|Users\/Shared)\//.test(prog) || /\/\.[^/]+\//.test(prog)) {
          reasons.push('se ejecuta desde una carpeta oculta o temporal');
        }
      }
      if (recent && reasons.length) reasons.push('añadido en los últimos 7 días');
      if (reasons.length) findings.push({ plist, program: prog || '—', reasons });
    }
  }
  return { total, findings };
}

// ─── Fixes ───
//
// A check returns { status, detail, findings?, fixes?, warnings? }. A fix is
// { label, run, confirm?, items?, busy?, done?, manual? } and lives only here:
// the window gets an id and sends it back, never a path, a PID or a command.
//  • run()   → { success, message, cancelled? }
//  • confirm → text to accept first, for anything that removes or stops something
//  • done    → line for "Arreglado ahora"
//  • manual  → only opens System Settings: the user finishes there and re-checks

const SETTINGS = {
  update: 'x-apple.systempreferences:com.apple.Software-Update-Settings.extension',
  filevault: 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?FileVault',
  profiles: 'x-apple.systempreferences:com.apple.Profiles-Settings.extension',
  lock: 'x-apple.systempreferences:com.apple.Lock-Screen-Settings.extension',
};

const openSettings = (label, pane, message) => ({
  label,
  manual: true,
  run: async () => {
    const r = await runCmdAsync(`open ${q(SETTINGS[pane])}`);
    return r.ok ? { success: true, message } : { success: false, message: 'No se pudo abrir Ajustes del Sistema' };
  },
});

const ACTION_DONE = {
  'firewall-on': 'Firewall activado', 'stealth-on': 'Modo sigiloso activado', 'gatekeeper-on': 'Gatekeeper activado',
  'autoupdates-on': 'Actualizaciones de seguridad automáticas', 'guest-off': 'Cuenta de invitado desactivada',
  'autologin-off': 'Inicio de sesión automático desactivado',
};

const privilegedFix = (label, action) => ({
  label,
  done: ACTION_DONE[action],
  run: async () => {
    const r = await runPrivileged([action]);
    if (r.cancelled) return { success: false, cancelled: true, message: 'Cancelado' };
    return r.success ? { success: true, message: ACTION_DONE[action] } : { success: false, message: 'macOS no aceptó el cambio' };
  },
});

// ─── Checks ───

// Applies every root action that is needed (one prompt at most).
async function applyPrivileged(session, onDetail = () => {}) {
  const before = await readSecurityState();
  const actions = ['flush-dns', 'purge-ram', 'clean-system-logs'];
  if (!before.firewall) actions.push('firewall-on');
  if (!before.stealth) actions.push('stealth-on');
  if (!before.gatekeeper) actions.push('gatekeeper-on');
  if (!before.autoupdates) actions.push('autoupdates-on');
  if (!before.guestOff) actions.push('guest-off');
  if (!before.autologinOff) actions.push('autologin-off');
  const st = await helperStatus();
  session.usedHelper = !!(st.installed && !st.outdated);
  onDetail(session.usedHelper ? 'Modo sin contraseña: aplicando…' : 'Introduce tu contraseña una sola vez…');
  const pr = await runPrivileged(actions);
  const retry = {
    label: 'Reintentar',
    run: async () => {
      const result = await applyPrivileged(session);
      const ok = result.status === 'done';
      return { success: ok, cancelled: result.status === 'skipped', message: ok ? 'Ajustes aplicados' : result.detail, result };
    },
  };
  if (pr.cancelled) {
    return {
      status: 'skipped',
      detail: 'Cancelaste la contraseña: se ha hecho todo lo demás',
      fixes: [retry],
      warnings: [{ title: 'Ajustes de sistema sin aplicar', detail: 'Cancelaste la contraseña. Activa el "Modo sin contraseña" o vuelve a intentarlo.', fixes: [retry] }],
    };
  }
  const ok = actions.filter((a) => pr.results[a] && pr.results[a].ok);
  const failed = actions.filter((a) => !ok.includes(a));
  for (const a of ok) if (ACTION_DONE[a]) addFixed(session, ACTION_DONE[a]);
  return {
    status: failed.length ? 'warning' : 'done',
    detail: `${ok.length}/${actions.length} acciones aplicadas` + (failed.length ? ` · fallaron: ${failed.join(', ')}` : ''),
    fixes: failed.length ? [retry] : [],
  };
}

async function checkScreenLock(session) {
  const read = async (k) => (await runCmdAsync(`defaults read com.apple.screensaver ${k} 2>/dev/null`)).stdout.trim();
  if (await read('askForPassword') === '1' && await read('askForPasswordDelay') === '0') return { status: 'done', detail: 'Ya estaba bien' };
  const w = await runCmdAsync('defaults write com.apple.screensaver askForPassword -int 1 && defaults write com.apple.screensaver askForPasswordDelay -int 0');
  if (w.ok) {
    addFixed(session, 'Contraseña inmediata al bloquear');
    return { status: 'done', detail: 'Activado' };
  }
  return {
    status: 'warning',
    detail: 'No se pudo cambiar: ajústalo en Ajustes > Pantalla de bloqueo',
    fixes: [openSettings('Abrir Pantalla de bloqueo', 'lock', 'Elige «Inmediatamente» en «Solicitar contraseña…» y pulsa «Volver a comprobar»')],
  };
}

function malwareResult(threats, filesScanned) {
  if (threats.length === 0) return { status: 'done', detail: `Limpio (${filesScanned} archivos revisados)` };
  const fixFor = (list, label) => ({
    label,
    confirm: 'Se mueve a la carpeta de cuarentena (~/.MacShield_Quarantine). No se borra: si era una falsa alarma, puedes devolverlo a su sitio.',
    items: list.map((t) => t.path),
    done: list.length === 1 ? `${path.basename(list[0].path)} en cuarentena` : `${list.length} archivos en cuarentena`,
    run: async () => {
      const r = await quarantineFiles(list.map((t) => t.path));
      const failed = (r.results || []).filter((x) => !x.success);
      // No full rescan: just drop what is no longer there.
      const result = malwareResult(threats.filter((t) => fs.existsSync(t.path)), filesScanned);
      return { success: !!r.success, message: r.error || (failed[0] ? `${r.message}: ${failed[0].error}` : r.message), result };
    },
  });
  const movable = threats.filter((t) => t.fixable);
  const all = movable.length > 1 ? [fixFor(movable, `Poner las ${movable.length} en cuarentena`)] : [];
  return {
    status: 'warning',
    detail: `${threats.length} amenaza(s) encontradas`,
    findings: threats.map((t) => ({ plist: t.path, reasons: [t.name, t.detail], fixes: t.fixable ? [fixFor([t], 'Poner en cuarentena')] : [] })),
    fixes: all,
    warnings: [{
      title: `${threats.length} posible(s) amenaza(s)`,
      detail: 'No se ha borrado nada. Ponlas en cuarentena desde aquí o revísalas en Seguridad.',
      panel: 'security',
      fixes: all.length ? all : movable.map((t) => fixFor([t], 'Poner en cuarentena')),
    }],
  };
}

async function checkMalware() {
  const mw = await scanMalware();
  if (mw.error) return { status: 'warning', detail: `No se pudo completar: ${mw.error}` };
  return malwareResult(mw.threats, mw.stats.filesScanned);
}

async function checkPersistence() {
  const pers = await auditPersistence();
  if (pers.findings.length === 0) return { status: 'done', detail: `${pers.total} elementos revisados, nada raro` };
  const findings = pers.findings.map((f) => ({
    ...f,
    fixes: [{
      label: 'Desactivar',
      confirm: 'Dejará de arrancarse solo. No se borra nada: puedes volver a activarlo en Aplicaciones › Arranque.',
      items: [f.plist, `Programa: ${f.program}`],
      done: `${path.basename(f.plist)} ya no se arranca solo`,
      run: () => disableStartupItem(f.plist),
    }],
  }));
  return {
    status: 'warning',
    detail: `${pers.findings.length} de ${pers.total} merecen un vistazo`,
    findings,
    warnings: [{
      title: `${pers.findings.length} elemento(s) de arranque sospechoso(s)`,
      detail: pers.findings.slice(0, 4).map((f) => `${path.basename(f.plist)}: ${f.reasons.join(', ')}`).join(' · '),
      panel: 'apps',
      fixes: findings.length === 1 ? findings[0].fixes : [],
    }],
  };
}

const PROXY_ON = /(HTTPEnable|HTTPSEnable|SOCKSEnable|ProxyAutoConfigEnable)\s*:\s*1/;
const proxyActive = async () => PROXY_ON.test((await runCmdAsync('scutil --proxy')).stdout);
const PROXY_OFF_SCRIPT = `networksetup -listallnetworkservices | tail -n +2 | sed 's/^[*]//' | while IFS= read -r s; do
  for k in -setwebproxystate -setsecurewebproxystate -setsocksfirewallproxystate -setautoproxystate; do networksetup "$k" "$s" off; done
done`;
const HOSTS = '/etc/hosts';
const readHosts = () => { try { return fs.readFileSync(HOSTS, 'utf-8'); } catch { return ''; } };

const proxyFix = {
  label: 'Quitar proxy',
  confirm: 'Se apaga el proxy en todas las redes de este Mac. Si lo usa tu empresa, una VPN o una app como Charles, tendrás que volver a activarlo en Ajustes > Red.',
  done: 'Proxy del sistema apagado',
  run: async () => {
    const r = await runAsAdmin(PROXY_OFF_SCRIPT, 'N Shield quiere apagar el proxy del sistema.');
    if (r.cancelled) return { success: false, cancelled: true, message: 'Cancelado' };
    return await proxyActive()
      ? { success: false, message: 'El proxy sigue activo: lo está poniendo una app o un perfil' }
      : { success: true, message: 'Proxy apagado' };
  },
};

const hostsFix = (lines) => ({
  label: 'Desactivar redirecciones',
  confirm: `Estas líneas de ${HOSTS} quedarán comentadas y se guarda una copia en ${HOSTS}.nshield-copia. Si alguna es tuya (por ejemplo, para desarrollo), cancela.`,
  items: lines,
  done: 'Redirecciones de /etc/hosts desactivadas',
  run: async () => {
    const now = readHosts();
    if (hostRedirects(now).join('\n') !== lines.join('\n')) return { success: false, message: 'El archivo ha cambiado: vuelve a comprobarlo antes' };
    const b64 = Buffer.from(withoutRedirects(now), 'utf-8').toString('base64');
    const r = await runAsAdmin(
      `cp -p ${HOSTS} ${HOSTS}.nshield-copia && echo ${b64} | base64 -D > ${HOSTS} && dscacheutil -flushcache; killall -HUP mDNSResponder; true`,
      'N Shield quiere desactivar las redirecciones de /etc/hosts.');
    if (r.cancelled) return { success: false, cancelled: true, message: 'Cancelado' };
    return hostRedirects(readHosts()).length
      ? { success: false, message: 'No se pudo cambiar /etc/hosts' }
      : { success: true, message: 'Redirecciones desactivadas' };
  },
});

async function checkNetwork() {
  const net = [];
  const fixes = [];
  if (await proxyActive()) { net.push('hay un proxy/PAC del sistema activo'); fixes.push(proxyFix); }
  const lines = hostRedirects(readHosts());
  if (lines.length) { net.push(`/etc/hosts tiene ${lines.length} redirección(es)`); fixes.push(hostsFix(lines)); }
  const nProfiles = installedProfiles((await runCmdAsync('profiles list -verbose 2>/dev/null')).stdout).length;
  if (nProfiles) {
    net.push(`${nProfiles} perfil(es) de configuración instalados`);
    fixes.push(openSettings('Ver perfiles', 'profiles', 'Selecciona el perfil que no reconozcas, quítalo con «−» y pulsa «Volver a comprobar»'));
  }
  if (!net.length) return { status: 'done', detail: 'Sin proxy, hosts limpio, sin perfiles' };
  return {
    status: 'warning',
    detail: net.join(' · '),
    fixes,
    warnings: [{ title: 'Revisa la configuración de red', detail: `${net.join(' · ')}. Si no lo configuraste tú, puede ser adware.`, fixes }],
  };
}

// Nothing is closed or blocked here unless the user presses the button.
async function checkEgress(session) {
  session.egressBad = 0;
  let eg;
  try { eg = await egress.quickCheck(); } catch (e) { return { status: 'skipped', detail: `No se pudo revisar: ${e.message}` }; }
  session.egressBad = eg.suspicious.length;
  if (!eg.suspicious.length) {
    return { status: 'done', detail: `${eg.total} proceso(s) con conexión, ninguno sospechoso` + (eg.review.length ? ` · ${eg.review.length} para revisar` : '') };
  }
  const findings = eg.suspicious.map((p) => {
    const fixes = [];
    if (p.closable) fixes.push({
      label: 'Cerrar',
      confirm: `Se cierra ${p.name} (proceso ${p.pid}). Lo que tengas sin guardar en ese programa se puede perder.`,
      items: [p.path || p.name],
      done: `${p.name} cerrado`,
      run: () => egress.closeProcess(p.pid),
    });
    if (p.path) fixes.push({
      label: 'Confío en él',
      confirm: `N Shield dejará de avisarte de los envíos de ${p.name}. Puedes quitarlo de la lista en «Envíos de datos».`,
      items: [p.path],
      done: `${p.name} marcado como de confianza`,
      run: async () => egress.trustProcess(p.pid),
    });
    return { plist: `${p.name} → ${p.to.join(', ')}`, reasons: p.reasons, fixes };
  });
  return {
    status: 'warning',
    detail: `${eg.suspicious.length} proceso(s) con envíos sospechosos de ${eg.total} con conexión`,
    panel: 'egress',
    findings,
    warnings: [{
      title: `${eg.suspicious.length} programa(s) envían datos de forma sospechosa`,
      detail: eg.suspicious.slice(0, 3).map((p) => `${p.name} → ${p.to.join(', ')}: ${p.reasons.join(', ')}`).join(' · ') + '. No se ha cerrado nada.',
      panel: 'egress',
      fixes: findings.length === 1 ? findings[0].fixes : [],
    }],
  };
}

const INSTALL_TIMEOUT = 60 * 60 * 1000;

// Command Line Tools, Safari…: installed right here, no restart.
const installUpdatesFix = (labels) => ({
  label: labels.length === 1 ? `Instalar ${labels[0].replace(/-[\d.]+$/, '')}` : `Instalar ${labels.length} sin reiniciar`,
  busy: 'Descargando e instalando desde Apple… puede tardar varios minutos',
  done: `Actualizado: ${labels.join(', ')}`,
  run: async () => {
    // Passwordless mode from before this action existed: renew it once, with one prompt.
    const st = await helperStatus();
    if (st.installed && st.updatable) {
      const up = await installHelper();
      if (!up.success) return { success: false, cancelled: up.cancelled, message: up.message };
    }
    const r = await runPrivileged(['install-updates'], { prompt: 'N Shield va a instalar actualizaciones de Apple.', timeout: INSTALL_TIMEOUT });
    if (r.cancelled) return { success: false, cancelled: true, message: 'Cancelado' };
    // softwareupdate can exit 0 without installing: what counts is the new list.
    const result = await checkUpdates();
    if (result.status === 'skipped') return { success: false, message: 'No se pudo confirmar la instalación: vuelve a comprobarlo', result };
    const left = labels.filter((l) => result.pending.includes(l));
    if (!left.length) return { success: true, message: 'Actualización instalada', result };
    const why = ((r.results['install-updates'] || {}).output || '').split('\n').filter(Boolean).pop();
    return { success: false, message: `Sin instalar: ${left.join(', ')}${why ? `. ${why.slice(0, 160)}` : ''}`, result };
  },
});

async function checkUpdates() {
  const su = await runCmdAsync('softwareupdate -l 2>&1', 120000);
  const updates = pendingUpdates(su.stdout);
  const pending = updates.map((u) => u.label);
  if (!updates.length) {
    return /No new software available/i.test(su.stdout)
      ? { status: 'done', detail: 'macOS al día', pending }
      : { status: 'skipped', detail: 'No se pudo consultar (¿sin conexión?)', pending };
  }
  const direct = updates.filter((u) => !u.restart).map((u) => u.label);
  const fixes = [];
  if (direct.length) fixes.push(installUpdatesFix(direct));
  // macOS itself restarts the Mac and Apple asks for the owner's password: only its own screen can do it.
  if (updates.some((u) => u.restart)) {
    fixes.push(openSettings('Actualizar macOS', 'update', 'Pulsa «Actualizar ahora» en la ventana de Apple. El Mac se reiniciará: guarda antes tu trabajo.'));
  }
  return {
    status: 'warning',
    detail: `${pending.length} pendiente(s): ${pending.slice(0, 3).join(', ')}`,
    pending,
    fixes,
    warnings: [{ title: 'Actualizaciones de macOS pendientes', detail: `${pending.join(', ')}. Son la mejor defensa.`, fixes }],
  };
}

async function checkAudit() {
  const s = await readSecurityState();
  const checks = [
    ['FileVault (cifrado del disco)', s.filevault, 'Protege tus datos si te roban el Mac.',
      openSettings('Activar FileVault', 'filevault', 'Pulsa «Activar» en FileVault, guarda la clave de recuperación y pulsa «Volver a comprobar»')],
    ['Protección de integridad (SIP)', s.sip, 'Apple solo deja reactivarla desde el modo de recuperación: abre allí Terminal y escribe "csrutil enable".'],
    ['Firewall', s.firewall, 'Bloquea conexiones entrantes no deseadas.', privilegedFix('Activar', 'firewall-on')],
    ['Modo sigiloso', s.stealth, 'Hace que el Mac no responda a quien lo busca en la red.', privilegedFix('Activar', 'stealth-on')],
    ['Gatekeeper', s.gatekeeper, 'Impide abrir apps que Apple no ha revisado.', privilegedFix('Activar', 'gatekeeper-on')],
    ['Actualizaciones automáticas', s.autoupdates, 'Instala solas las correcciones de seguridad.', privilegedFix('Activar', 'autoupdates-on')],
    ['Sin cuenta de invitado', s.guestOff, 'Cualquiera puede usar el Mac sin clave.', privilegedFix('Desactivar invitado', 'guest-off')],
    ['Sin inicio automático', s.autologinOff, 'El Mac se abre sin pedir la clave.', privilegedFix('Desactivar inicio automático', 'autologin-off')],
  ];
  const failing = checks.filter((c) => !c[1]);
  return {
    status: failing.length ? 'warning' : 'done',
    detail: failing.length ? `Falta: ${failing.map((c) => c[0]).join(', ')}` : 'Todas las protecciones activas',
    base: Math.round(((checks.length - failing.length) / checks.length) * 100),
    warnings: failing.map(([name, , detail, fix]) => ({ title: `${name}: pendiente`, detail, fixes: fix ? [fix] : [] })),
  };
}

const CHECKS = {
  screenlock: checkScreenLock,
  malware: checkMalware,
  persistence: checkPersistence,
  network: checkNetwork,
  egress: checkEgress,
  updates: checkUpdates,
  audit: checkAudit,
};

// ─── Session: the last run, kept so that fixes and re-checks update its report ───

let session = null;
let running = false;
const busy = new Set(); // steps with a fix or a re-check in progress

function newSession() {
  return {
    t0: Date.now(), gen: 0, finished: false, durationSec: 0,
    steps: PLAN.map((s) => ({ ...s, status: 'pending', detail: '' })),
    fixes: new Map(),    // id → { stepId, fix }
    warnings: new Map(), // stepId → warnings
    freedBytes: 0, fixed: [], usedHelper: false, egressBad: 0, base: 0,
  };
}

function addFixed(s, text) { if (!s.fixed.includes(text)) s.fixed.push(text); }

// Stores a check's result and swaps its fixes for ids the window can send back.
function publish(s, stepId, result) {
  for (const [id, f] of s.fixes) if (f.stepId === stepId) s.fixes.delete(id);
  const ids = new Map();
  const expose = (fixes) => (fixes || []).map((fix) => {
    if (!ids.has(fix)) {
      const id = `${stepId}-${++s.gen}`;
      ids.set(fix, id);
      s.fixes.set(id, { stepId, fix });
    }
    return { id: ids.get(fix), label: fix.label, confirm: fix.confirm, items: fix.items, manual: !!fix.manual };
  });
  const i = s.steps.findIndex((x) => x.id === stepId);
  const { id, group, label } = s.steps[i];
  s.steps[i] = {
    id, group, label, status: result.status, detail: result.detail || '', freed: result.freed, error: result.error, panel: result.panel,
    canRecheck: !!CHECKS[stepId] && ['warning', 'skipped'].includes(result.status),
    fixes: expose(result.fixes),
    findings: result.findings && result.findings.map((f) => ({ ...f, fixes: expose(f.fixes) })),
  };
  s.warnings.set(stepId, (result.warnings || []).map((w) => ({ ...w, stepId, fixes: expose(w.fixes) })));
  if (stepId === 'audit') s.base = result.base;
  return s.steps[i];
}

function buildSummary(s) {
  const warnings = PLAN.flatMap((p) => s.warnings.get(p.id) || []);
  const penalties = Math.min(30, warnings.filter((w) => w.stepId !== 'audit').length * 5);
  // Suspicious data egress costs extra: 10 points per process, up to 30.
  const egressPenalty = Math.min(30, s.egressBad * 10);
  return {
    freedBytes: s.freedBytes, freedFormatted: formatSize(s.freedBytes),
    fixed: [...s.fixed], warnings,
    usedHelper: s.usedHelper, prompted: !s.usedHelper,
    score: Math.max(0, s.base - penalties - egressPenalty),
    durationSec: s.durationSec,
    steps: s.steps,
  };
}

// ─── Main run ───
async function runPerfect(send) {
  const s = newSession();
  session = s;
  // Progress only: the final state of a step always goes through publish().
  const progress = (id, detail = '') => {
    const step = s.steps.find((x) => x.id === id);
    Object.assign(step, { status: 'running', detail });
    send({ type: 'step', step });
  };
  const emit = (id, status, detail = '', extra = {}) => {
    if (status === 'running') return progress(id, detail);
    send({ type: 'step', step: publish(s, id, { status, detail, ...extra }) });
  };
  send({ type: 'plan', steps: s.steps });

  const H = home();

  const cleanStep = async (id, targets, cmd, timeout = 180000) => {
    emit(id, 'running');
    const before = await duBytes(targets);
    const r = await runCmdAsync(cmd, timeout);
    const after = await duBytes(targets);
    const freed = Math.max(0, before - after);
    s.freedBytes += freed;
    emit(id, 'done', freed > 0 ? `${formatSize(freed)} liberados` : 'Ya estaba limpio', { freed, error: r.ok ? undefined : r.stderr.slice(0, 200) });
  };

  // 1. Caches: old files only, skipping system caches that hold sync/account state.
  //    Same command as Limpieza › Cachés (src/ipc/clean-old.js).
  const cacheDir = path.join(H, 'Library', 'Caches');
  await cleanStep('caches', [cacheDir], oldCachesCmd(cacheDir));

  // 2. Logs + crash reports > 7 days (same command as Limpieza › Logs)
  const logsDir = path.join(H, 'Library', 'Logs');
  await cleanStep('logs', [logsDir], oldLogsCmd(logsDir));

  // 3. Per-user temp dir, regular files > 3 days (sockets/locks untouched)
  const tmp = os.tmpdir();
  await cleanStep('temp', [tmp],
    `find ${q(tmp)} -mindepth 1 -type f -mtime +3 -delete 2>/dev/null; true`);

  // 4. Developer caches (only tools that are installed)
  {
    const cmds = [];
    const targets = [];
    const used = [];
    if (await has('brew')) {
      const bc = (await runCmdAsync('brew --cache 2>/dev/null')).stdout;
      if (bc) targets.push(bc);
      cmds.push('brew cleanup -s --prune=7 >/dev/null 2>&1');
      used.push('Homebrew');
    }
    if (await has('npm')) { targets.push(path.join(H, '.npm', '_cacache')); cmds.push('npm cache clean --force >/dev/null 2>&1'); used.push('npm'); }
    if (await has('yarn')) { targets.push(path.join(H, 'Library', 'Caches', 'Yarn')); cmds.push('yarn cache clean >/dev/null 2>&1'); used.push('yarn'); }
    if (await has('pnpm')) { targets.push(path.join(H, 'Library', 'pnpm', 'store')); cmds.push('pnpm store prune >/dev/null 2>&1'); used.push('pnpm'); }
    const dd = path.join(H, 'Library', 'Developer', 'Xcode', 'DerivedData');
    if (fs.existsSync(dd)) {
      targets.push(dd);
      cmds.push(`find ${q(dd)} -mindepth 1 -maxdepth 1 -mtime +7 -exec rm -rf {} + 2>/dev/null`);
      used.push('Xcode');
    }
    // Only call simctl if full Xcode is there (xcrun alone may pop the CLT installer).
    if (fs.existsSync('/Applications/Xcode.app')) {
      targets.push(path.join(H, 'Library', 'Developer', 'CoreSimulator'));
      cmds.push('xcrun simctl delete unavailable >/dev/null 2>&1');
    }
    if (cmds.length === 0) {
      emit('dev', 'skipped', 'No hay herramientas de desarrollo instaladas');
    } else {
      await cleanStep('dev', targets, cmds.join('; ') + '; true', 600000);
      const dev = s.steps.find((x) => x.id === 'dev');
      emit('dev', 'done', `${dev.detail} (${used.join(', ')})`, { freed: dev.freed });
    }
  }

  // 5. Quick Look cache
  emit('quicklook', 'running');
  await runCmdAsync('qlmanage -r cache >/dev/null 2>&1; true');
  emit('quicklook', 'done', 'Regenerada');

  // 6. Privileged batch (one prompt at most)
  progress('privileged', 'Comprobando qué hace falta…');
  send({ type: 'step', step: publish(s, 'privileged', await applyPrivileged(s, (d) => progress('privileged', d))) });

  // 7–12. Everything that only looks; findings come with their own buttons.
  const messages = { malware: 'Escaneando…', egress: 'Mirando conexiones salientes…', updates: 'Consultando a Apple…' };
  for (const [id, check] of Object.entries(CHECKS)) {
    progress(id, messages[id]);
    send({ type: 'step', step: publish(s, id, await check(s)) });
  }

  scanCache.invalidateAll();
  s.durationSec = Math.round((Date.now() - s.t0) / 1000);
  s.finished = true;
  const summary = buildSummary(s);
  send({ type: 'done', summary });
  return summary;
}

// Runs `work` for one step of the last run, showing it as running meanwhile.
// work() → { success, message, cancelled?, result? }; without a result the step goes back to how it was.
async function onStep(stepId, detail, send, work) {
  const s = session;
  if (running || !s || !s.finished) return { success: false, message: 'Espera a que termine «Dejar perfecto»' };
  if (busy.has(stepId)) return { success: false, message: 'Ya se está arreglando este punto' };
  busy.add(stepId);
  const i = s.steps.findIndex((x) => x.id === stepId);
  const before = s.steps[i];
  s.steps[i] = { ...before, status: 'running', detail, fixes: [], canRecheck: false, findings: before.findings && before.findings.map((f) => ({ ...f, fixes: [] })) };
  send({ type: 'step', step: s.steps[i] });
  let r;
  try {
    r = await work(s);
    if (r.result) publish(s, stepId, r.result);
    else s.steps[i] = before;
    if (r.success && !r.manual && stepId !== 'audit' && !busy.has('audit')) publish(s, 'audit', await checkAudit());
  } catch (e) {
    s.steps[i] = before;
    r = { success: false, message: e.message };
  } finally {
    busy.delete(stepId);
  }
  scanCache.invalidateAll();
  send({ type: 'done', summary: buildSummary(s) });
  return { success: r.success, cancelled: !!r.cancelled, manual: !!r.manual, message: r.message };
}

async function applyFix(fixId, send) {
  const entry = session && session.fixes.get(String(fixId));
  if (!entry) return { success: false, message: 'Este aviso ya ha cambiado: vuelve a comprobarlo' };
  const { stepId, fix } = entry;
  return onStep(stepId, fix.busy || 'Arreglando…', send, async (s) => {
    const r = await fix.run();
    if (r.cancelled || fix.manual) return { ...r, result: undefined, manual: !!fix.manual };
    if (r.success && fix.done) addFixed(s, fix.done);
    return { ...r, result: r.result || (CHECKS[stepId] && await CHECKS[stepId](s)) };
  });
}

async function recheck(stepId, send) {
  if (!Object.hasOwn(CHECKS, stepId)) return { success: false, message: 'Ese punto no se puede comprobar por separado' };
  return onStep(stepId, 'Comprobando…', send, async (s) => {
    const result = await CHECKS[stepId](s);
    return { success: true, message: result.status === 'done' ? 'Resuelto' : 'Sigue pendiente', result };
  });
}

function registerPerfectHandlers(ipcMain) {
  const sender = (event) => (msg) => { try { if (!event.sender.isDestroyed()) event.sender.send('perfect:progress', msg); } catch {} };
  ipcMain.handle('perfect:run', async (event) => {
    if (running) return { error: 'Ya se está ejecutando' };
    if (busy.size) return { error: 'Espera a que termine el arreglo en curso' };
    running = true;
    const send = sender(event);
    try {
      return await runPerfect(send);
    } catch (e) {
      send({ type: 'error', error: e.message });
      return { error: e.message };
    } finally {
      running = false;
    }
  });
  // The panel is unmounted when you visit another one: this brings the report back.
  ipcMain.handle('perfect:state', () => (session
    ? { running, steps: session.steps, summary: session.finished ? buildSummary(session) : null }
    : null));
  ipcMain.handle('perfect:fix', (event, fixId) => applyFix(fixId, sender(event)));
  ipcMain.handle('perfect:recheck', (event, stepId) => recheck(String(stepId), sender(event)));
}

module.exports = { registerPerfectHandlers, runPerfect, auditPersistence, PLAN };
