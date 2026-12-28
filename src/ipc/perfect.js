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
//    positives are possible, the user decides in the Security panel.
//  • All root work goes in ONE privileged call → zero prompts with passwordless
//    mode, exactly one prompt without it.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCmdAsync, formatSize } = require('./helpers');
const { oldCachesCmd, oldLogsCmd } = require('./clean-old');
const { runPrivileged, helperStatus } = require('./privileged');
const { scanMalware } = require('./malware');
const { installedProfiles, scriptProblems } = require('./detect');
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

// ─── Main run ───
async function runPerfect(send) {
  const t0 = Date.now();
  const steps = PLAN.map((s) => ({ ...s, status: 'pending', detail: '' }));
  const emit = (id, status, detail = '', extra = {}) => {
    const s = steps.find((x) => x.id === id);
    Object.assign(s, { status, detail }, extra);
    send({ type: 'step', step: s });
  };
  send({ type: 'plan', steps });

  const summary = { freedBytes: 0, fixed: [], warnings: [], usedHelper: false, prompted: false };
  const H = home();

  const cleanStep = async (id, targets, cmd, timeout = 180000) => {
    emit(id, 'running');
    const before = await duBytes(targets);
    const r = await runCmdAsync(cmd, timeout);
    const after = await duBytes(targets);
    const freed = Math.max(0, before - after);
    summary.freedBytes += freed;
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
      const s = steps.find((x) => x.id === 'dev');
      emit('dev', 'done', `${s.detail} (${used.join(', ')})`, { freed: s.freed });
    }
  }

  // 5. Quick Look cache
  emit('quicklook', 'running');
  await runCmdAsync('qlmanage -r cache >/dev/null 2>&1; true');
  emit('quicklook', 'done', 'Regenerada');

  // 6. Privileged batch (one prompt at most)
  emit('privileged', 'running', 'Comprobando qué hace falta…');
  const before = await readSecurityState();
  const actions = ['flush-dns', 'purge-ram', 'clean-system-logs'];
  if (!before.firewall) actions.push('firewall-on');
  if (!before.stealth) actions.push('stealth-on');
  if (!before.gatekeeper) actions.push('gatekeeper-on');
  if (!before.autoupdates) actions.push('autoupdates-on');
  if (!before.guestOff) actions.push('guest-off');
  if (!before.autologinOff) actions.push('autologin-off');
  const st = await helperStatus();
  summary.usedHelper = !!(st.installed && !st.outdated);
  summary.prompted = !summary.usedHelper;
  emit('privileged', 'running', summary.usedHelper ? 'Modo sin contraseña: aplicando…' : 'Introduce tu contraseña una sola vez…');
  const pr = await runPrivileged(actions);
  if (pr.cancelled) {
    emit('privileged', 'skipped', 'Cancelaste la contraseña: se ha hecho todo lo demás');
    summary.warnings.push({ title: 'Ajustes de sistema sin aplicar', detail: 'Cancelaste la contraseña. Activa el "Modo sin contraseña" o vuelve a pulsar el botón.' });
  } else {
    const labels = {
      'firewall-on': 'Firewall activado', 'stealth-on': 'Modo sigiloso activado', 'gatekeeper-on': 'Gatekeeper activado',
      'autoupdates-on': 'Actualizaciones de seguridad automáticas', 'guest-off': 'Cuenta de invitado desactivada',
      'autologin-off': 'Inicio de sesión automático desactivado',
    };
    const ok = actions.filter((a) => pr.results[a] && pr.results[a].ok);
    const failed = actions.filter((a) => !(pr.results[a] && pr.results[a].ok));
    for (const a of ok) if (labels[a]) summary.fixed.push(labels[a]);
    emit('privileged', failed.length ? 'warning' : 'done',
      `${ok.length}/${actions.length} acciones aplicadas` + (failed.length ? ` · fallaron: ${failed.join(', ')}` : ''));
  }

  // 7. Screen lock (user preference → run as the user, not root)
  emit('screenlock', 'running');
  const ask = (await runCmdAsync('defaults read com.apple.screensaver askForPassword 2>/dev/null')).stdout.trim();
  const delay = (await runCmdAsync('defaults read com.apple.screensaver askForPasswordDelay 2>/dev/null')).stdout.trim();
  if (ask === '1' && delay === '0') {
    emit('screenlock', 'done', 'Ya estaba bien');
  } else {
    const w = await runCmdAsync('defaults write com.apple.screensaver askForPassword -int 1 && defaults write com.apple.screensaver askForPasswordDelay -int 0');
    if (w.ok) {
      summary.fixed.push('Contraseña inmediata al bloquear');
      emit('screenlock', 'done', 'Activado');
    } else {
      emit('screenlock', 'warning', 'No se pudo cambiar: ajústalo en Ajustes > Pantalla de bloqueo');
    }
  }

  // 8. Malware (report only)
  emit('malware', 'running', 'Escaneando…');
  const mw = await scanMalware();
  if (mw.error) {
    emit('malware', 'warning', `No se pudo completar: ${mw.error}`);
  } else if (mw.summary.total === 0) {
    emit('malware', 'done', `Limpio (${mw.stats.filesScanned} archivos revisados)`);
  } else {
    emit('malware', 'warning', `${mw.summary.total} amenaza(s) encontradas`, {
      findings: mw.threats.map((t) => ({ plist: t.path, reasons: [t.name, t.detail] })),
    });
    summary.warnings.push({ title: `${mw.summary.total} posible(s) amenaza(s)`, detail: 'Revísalas y ponlas en cuarentena desde el panel Seguridad (no se ha borrado nada).', panel: 'security' });
  }

  // 9. Persistence (KnockKnock-style audit, report only)
  emit('persistence', 'running');
  const pers = await auditPersistence();
  if (pers.findings.length === 0) {
    emit('persistence', 'done', `${pers.total} elementos revisados, nada raro`);
  } else {
    emit('persistence', 'warning', `${pers.findings.length} de ${pers.total} merecen un vistazo`, { findings: pers.findings });
    summary.warnings.push({
      title: `${pers.findings.length} elemento(s) de arranque sospechoso(s)`,
      detail: pers.findings.slice(0, 4).map((f) => `${path.basename(f.plist)}: ${f.reasons.join(', ')}`).join(' · '),
      panel: 'apps',
    });
  }

  // 10. Network hijacks
  emit('network', 'running');
  const net = [];
  const proxy = (await runCmdAsync('scutil --proxy')).stdout;
  if (/(HTTPEnable|HTTPSEnable|SOCKSEnable|ProxyAutoConfigEnable)\s*:\s*1/.test(proxy)) net.push('hay un proxy/PAC del sistema activo');
  try {
    const extra = fs.readFileSync('/etc/hosts', 'utf-8').split('\n').map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .filter((l) => !/^(127\.0\.0\.1|::1|255\.255\.255\.255|fe80::1%lo0)\s+(localhost|broadcasthost)\b/.test(l));
    if (extra.length) net.push(`/etc/hosts tiene ${extra.length} redirección(es)`);
  } catch {}
  const profiles = (await runCmdAsync('profiles list -verbose 2>/dev/null')).stdout;
  const nProfiles = installedProfiles(profiles).length;
  if (nProfiles) net.push(`${nProfiles} perfil(es) de configuración instalados`);
  if (net.length) {
    emit('network', 'warning', net.join(' · '));
    summary.warnings.push({ title: 'Revisa la configuración de red', detail: `${net.join(' · ')}. Si no lo configuraste tú, puede ser adware.` });
  } else {
    emit('network', 'done', 'Sin proxy, hosts limpio, sin perfiles');
  }

  // 10b. Data egress (report only: nothing is closed or blocked here)
  emit('egress', 'running', 'Mirando conexiones salientes…');
  let egressBad = 0;
  try {
    const eg = await egress.quickCheck();
    egressBad = eg.suspicious.length;
    if (egressBad) {
      emit('egress', 'warning', `${egressBad} proceso(s) con envíos sospechosos de ${eg.total} con conexión`);
      summary.warnings.push({
        title: `${egressBad} programa(s) envían datos de forma sospechosa`,
        detail: eg.suspicious.slice(0, 3).map((p) => `${p.name} → ${p.to.join(', ')}: ${p.reasons.join(', ')}`).join(' · ') +
          '. No se ha cerrado nada: revísalo en «Envíos de datos».',
        panel: 'egress',
      });
    } else {
      emit('egress', 'done', `${eg.total} proceso(s) con conexión, ninguno sospechoso` + (eg.review.length ? ` · ${eg.review.length} para revisar` : ''));
    }
  } catch (e) {
    emit('egress', 'skipped', `No se pudo revisar: ${e.message}`);
  }

  // 11. Pending macOS updates
  emit('updates', 'running', 'Consultando a Apple…');
  const su = await runCmdAsync('softwareupdate -l 2>&1', 120000);
  const labelsUpd = (su.stdout.match(/^\s*\* Label: (.+)$/gm) || []).map((l) => l.replace(/^\s*\* Label: /, ''));
  if (/No new software available/i.test(su.stdout)) {
    emit('updates', 'done', 'macOS al día');
  } else if (labelsUpd.length) {
    emit('updates', 'warning', `${labelsUpd.length} pendiente(s): ${labelsUpd.slice(0, 3).join(', ')}`);
    summary.warnings.push({ title: 'Actualizaciones de macOS pendientes', detail: `${labelsUpd.join(', ')}. Instálalas en Ajustes > General > Actualización de software: son la mejor defensa.` });
  } else {
    emit('updates', 'skipped', 'No se pudo consultar (¿sin conexión?)');
  }

  // 12. Final audit
  emit('audit', 'running');
  const after = await readSecurityState();
  const checks = [
    ['FileVault (cifrado del disco)', after.filevault, 'Actívalo en Ajustes > Privacidad y seguridad > FileVault. Protege tus datos si te roban el Mac.'],
    ['Protección de integridad (SIP)', after.sip, 'Está desactivada. Reactívala desde el modo de recuperación con "csrutil enable".'],
    ['Firewall', after.firewall, 'Actívalo desde el panel Firewall.'],
    ['Modo sigiloso', after.stealth, 'Actívalo desde el panel Firewall.'],
    ['Gatekeeper', after.gatekeeper, 'Actívalo desde el panel Seguridad.'],
    ['Actualizaciones automáticas', after.autoupdates, 'Actívalas en Ajustes > General > Actualización de software.'],
    ['Sin cuenta de invitado', after.guestOff, 'Desactívala en Ajustes > Usuarios y grupos.'],
    ['Sin inicio automático', after.autologinOff, 'Desactívalo en Ajustes > Usuarios y grupos.'],
  ];
  for (const [name, ok, how] of checks) {
    if (!ok && !summary.warnings.some((w) => w.title === name)) summary.warnings.push({ title: `${name}: desactivado`, detail: how });
  }
  const passed = checks.filter((c) => c[1]).length;
  const penalties = Math.min(30, summary.warnings.filter((w) => !checks.some((c) => w.title.startsWith(c[0]))).length * 5);
  // Suspicious data egress costs extra: 10 points per process, up to 30.
  const egressPenalty = Math.min(30, egressBad * 10);
  summary.score = Math.max(0, Math.round((passed / checks.length) * 100) - penalties - egressPenalty);
  emit('audit', 'done', `Puntuación: ${summary.score}/100`);

  scanCache.invalidateAll();
  summary.freedFormatted = formatSize(summary.freedBytes);
  summary.durationSec = Math.round((Date.now() - t0) / 1000);
  summary.steps = steps;
  send({ type: 'done', summary });
  return summary;
}

let running = false;
function registerPerfectHandlers(ipcMain) {
  ipcMain.handle('perfect:run', async (event) => {
    if (running) return { error: 'Ya se está ejecutando' };
    running = true;
    const send = (msg) => { try { if (!event.sender.isDestroyed()) event.sender.send('perfect:progress', msg); } catch {} };
    try {
      return await runPerfect(send);
    } catch (e) {
      send({ type: 'error', error: e.message });
      return { error: e.message };
    } finally {
      running = false;
    }
  });
}

module.exports = { registerPerfectHandlers, runPerfect, auditPersistence, PLAN };
