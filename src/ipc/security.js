const fs = require('fs');
const path = require('path');
const os = require('os');
const { runCmd, runSudo } = require('./helpers');
const { runPrivileged } = require('./privileged');
const { installedProfiles } = require('./detect');
const scanCache = require('../cache/ScanCache');
const TTL = require('../cache/cache-config');

// ─── IPC: SECURITY SCAN ───
function registerSecurityHandlers(ipcMain, app) {
  ipcMain.handle('shield:scan', async () => {
    if (!scanCache.isStale('shield:scan')) return scanCache.get('shield:scan');
    try {
      const FW = '/usr/libexec/ApplicationFirewall/socketfilterfw';
      const home = os.homedir();

      const checks = [];

      // 1. FileVault
      const fv = runCmd('fdesetup status');
      checks.push({
        id: 'filevault',
        name: 'FileVault (Cifrado de disco)',
        category: 'critical',
        pass: fv.includes('On'),
        detail: fv,
        fixable: false,
      });

      // 2. SIP
      const sip = runCmd('csrutil status');
      checks.push({
        id: 'sip',
        name: 'System Integrity Protection',
        category: 'critical',
        pass: sip.includes('enabled'),
        detail: sip,
        fixable: false,
      });

      // 3. Gatekeeper
      const gk = runCmd('spctl --status');
      checks.push({
        id: 'gatekeeper',
        name: 'Gatekeeper',
        category: 'critical',
        pass: gk.includes('enabled'),
        detail: gk,
        fixable: !gk.includes('enabled'),
      });

      // 4. Firewall
      const fw = runCmd(`${FW} --getglobalstate`);
      checks.push({
        id: 'firewall',
        name: 'Firewall activo',
        category: 'critical',
        pass: fw.includes('enabled'),
        detail: fw,
        fixable: true,
      });

      // 5. Stealth Mode
      const stealth = runCmd(`${FW} --getstealthmode`);
      const stealthOn = stealth.toLowerCase().includes('enabled') || stealth.toLowerCase().includes('on');
      checks.push({
        id: 'stealth',
        name: 'Firewall Stealth Mode',
        category: 'high',
        pass: stealthOn,
        detail: stealth,
        fixable: !stealthOn,
      });

      // 6. Find My Mac
      const fmm = runCmd('defaults read /Library/Preferences/com.apple.FindMyMac FMMEnabled 2>/dev/null || echo "0"');
      checks.push({
        id: 'findmy',
        name: 'Find My Mac',
        category: 'high',
        pass: fmm.includes('1'),
        detail: fmm === '1' ? 'Activado' : 'Desactivado',
        fixable: false,
      });

      // 7. Auto-login OFF
      const autoLogin = runCmd('defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser 2>&1 || echo "__NOT_SET__"');
      const autoLoginOff = autoLogin.includes('does not exist') || autoLogin.includes('__NOT_SET__') || autoLogin.includes('Command failed') || autoLogin.includes('not exist');
      checks.push({
        id: 'autologin',
        name: 'Auto-login desactivado',
        category: 'high',
        pass: autoLoginOff,
        detail: autoLoginOff ? 'Desactivado (correcto)' : `Auto-login activo: ${autoLogin}`,
        fixable: !autoLoginOff,
      });

      // 8. DNS seguro
      const dns = runCmd('networksetup -getdnsservers Wi-Fi 2>/dev/null || echo "No Wi-Fi"');
      const dnsFirst = dns.split('\n')[0];
      const secureDns = ['1.1.1.1', '8.8.8.8', '9.9.9.9'].includes(dnsFirst);
      checks.push({
        id: 'dns',
        name: 'DNS seguro configurado',
        category: 'medium',
        pass: secureDns,
        detail: `DNS primario: ${dnsFirst}`,
        fixable: true,
      });

      // 9. Remote Management OFF
      const ardProcess = runCmd('pgrep -x ARDAgent 2>/dev/null || echo "NOT_RUNNING"');
      const ardOff = ardProcess.includes('NOT_RUNNING');
      checks.push({
        id: 'remotemgmt',
        name: 'Remote Management desactivado',
        category: 'high',
        pass: ardOff,
        detail: ardOff ? 'Desactivado (proceso no activo)' : 'ARDAgent en ejecución — riesgo de acceso remoto',
        fixable: false,
      });

      // 10. SSH config hardened
      const sshConfig = fs.existsSync(path.join(home, '.ssh', 'config'));
      let sshHardened = false;
      if (sshConfig) {
        const content = fs.readFileSync(path.join(home, '.ssh', 'config'), 'utf-8');
        sshHardened = content.includes('KexAlgorithms') || content.includes('ForwardAgent no');
      }
      checks.push({
        id: 'ssh',
        name: 'SSH config hardened',
        category: 'medium',
        pass: sshHardened,
        detail: sshHardened ? 'Config con restricciones de seguridad' : sshConfig ? 'Config sin hardening' : 'No existe ~/.ssh/config',
        fixable: false,
      });

      // 11. Auto-updates
      const autoUpdates = runCmd('defaults read /Library/Preferences/com.apple.SoftwareUpdate AutomaticCheckEnabled 2>/dev/null || echo "0"');
      checks.push({
        id: 'autoupdates',
        name: 'Actualizaciones automáticas',
        category: 'medium',
        pass: autoUpdates.includes('1'),
        detail: autoUpdates.includes('1') ? 'Activadas' : 'Desactivadas',
        fixable: true,
      });

      // 12. Password on wake
      const passWake = runCmd('defaults read com.apple.screensaver askForPassword 2>/dev/null || echo "0"');
      checks.push({
        id: 'passwake',
        name: 'Password on wake inmediato',
        category: 'high',
        pass: passWake.includes('1'),
        detail: passWake.includes('1') ? 'Activado' : 'Desactivado',
        fixable: true,
      });

      // 13. TeamViewer check
      const tvExists = fs.existsSync('/Applications/TeamViewer.app');
      checks.push({
        id: 'teamviewer',
        name: 'TeamViewer no instalado',
        category: 'critical',
        pass: !tvExists,
        detail: tvExists ? '⚠️ TeamViewer encontrado' : 'No encontrado',
        fixable: false,
      });

      // 14. Open ports
      const ports = runCmd('lsof -iTCP -sTCP:LISTEN -nP 2>/dev/null | grep -v "^COMMAND" | awk \'{print $1, $9}\' | sort -u | head -15');
      checks.push({
        id: 'ports',
        name: 'Puertos abiertos revisados',
        category: 'info',
        pass: true,
        detail: ports || 'No se detectaron puertos abiertos',
        fixable: false,
      });

      // 15. Screen lock
      const lockDelay = runCmd('defaults read com.apple.screensaver askForPasswordDelay 2>/dev/null || echo "999"');
      checks.push({
        id: 'lockdelay',
        name: 'Bloqueo de pantalla sin delay',
        category: 'medium',
        pass: parseInt(lockDelay) === 0,
        detail: parseInt(lockDelay) === 0 ? 'Inmediato (0 seg)' : `Delay: ${lockDelay} seg`,
        fixable: true,
      });

      // 16. Guest account
      const guest = runCmd('defaults read /Library/Preferences/com.apple.loginwindow GuestEnabled 2>/dev/null || echo "0"');
      const guestOff = !guest.trim().startsWith('1');
      checks.push({
        id: 'guest',
        name: 'Cuenta de invitado desactivada',
        category: 'medium',
        pass: guestOff,
        detail: guestOff ? 'Desactivada (correcto)' : 'Activada — cualquiera puede usar el Mac sin contraseña',
        fixable: !guestOff,
      });

      // 17. Proxy hijack (adware sets system proxies / PAC files)
      const proxy = runCmd('scutil --proxy 2>/dev/null');
      const proxyOn = /(HTTPEnable|HTTPSEnable|SOCKSEnable|ProxyAutoConfigEnable)\s*:\s*1/.test(proxy);
      checks.push({
        id: 'proxy',
        name: 'Sin proxy de sistema sospechoso',
        category: 'high',
        pass: !proxyOn,
        detail: proxyOn ? 'Hay un proxy/PAC configurado. Si no lo pusiste tú, revísalo en Ajustes > Red.' : 'Sin proxy configurado',
        fixable: false,
      });

      // 18. Configuration profiles (adware abuses them to lock browser settings)
      const profiles = runCmd('profiles list -verbose 2>/dev/null');
      const profileCount = installedProfiles(profiles).length;
      checks.push({
        id: 'profiles',
        name: 'Perfiles de configuración',
        category: 'info',
        pass: profileCount === 0,
        detail: profileCount === 0 ? 'Ninguno instalado' : `${profileCount} perfil(es) instalado(s). Revísalos en Ajustes > General > Gestión de dispositivos.`,
        fixable: false,
      });

      // 19. /etc/hosts tampering
      let hostsExtra = [];
      try {
        hostsExtra = fs.readFileSync('/etc/hosts', 'utf-8').split('\n')
          .map(l => l.trim())
          .filter(l => l && !l.startsWith('#'))
          .filter(l => !/^(127\.0\.0\.1|::1|255\.255\.255\.255|fe80::1%lo0)\s+(localhost|broadcasthost)\b/.test(l));
      } catch {}
      checks.push({
        id: 'hosts',
        name: 'Archivo hosts sin redirecciones',
        category: 'medium',
        pass: hostsExtra.length === 0,
        detail: hostsExtra.length === 0 ? 'Limpio' : `Entradas extra: ${hostsExtra.slice(0, 5).join(' | ')}`,
        fixable: false,
      });

      // 20. Remote Login / Screen Sharing listening
      const ssh = runCmd('lsof -nP -iTCP:22 -sTCP:LISTEN 2>/dev/null | wc -l').trim();
      const vnc = runCmd('lsof -nP -iTCP:5900 -sTCP:LISTEN 2>/dev/null | wc -l').trim();
      const remoteOn = parseInt(ssh) > 0 || parseInt(vnc) > 0;
      checks.push({
        id: 'remoteaccess',
        name: 'Acceso remoto (SSH / Compartir pantalla) cerrado',
        category: 'high',
        pass: !remoteOn,
        detail: remoteOn ? 'Hay un servicio de acceso remoto escuchando. Desactívalo en Ajustes > General > Compartir si no lo usas.' : 'Cerrado',
        fixable: false,
      });

      scanCache.set('shield:scan', checks, TTL['shield:scan']);
      return checks;
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── IPC: SECURITY FIX ───
  // Accepts check ids (never raw commands from the renderer). Root fixes are
  // batched into ONE privileged call → at most one password prompt (none with
  // passwordless mode). User-level fixes run as the user (writing them as root
  // would change root's preferences, not yours).
  ipcMain.handle('shield:fix', async (_, idOrIds) => {
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
    const PRIV = {
      firewall: 'firewall-on',
      stealth: 'stealth-on',
      gatekeeper: 'gatekeeper-on',
      autologin: 'autologin-off',
      autoupdates: 'autoupdates-on',
      guest: 'guest-off',
    };
    const USER = {
      passwake: 'defaults write com.apple.screensaver askForPassword -int 1 && defaults write com.apple.screensaver askForPasswordDelay -int 0',
      lockdelay: 'defaults write com.apple.screensaver askForPasswordDelay -int 0',
    };
    const results = {};
    try {
      for (const id of ids) {
        if (USER[id]) {
          const out = runCmd(USER[id]);
          results[id] = { success: !/error|failed/i.test(out), message: out || 'OK' };
        }
      }
      if (ids.includes('dns')) {
        // Changes network config → keep the explicit prompt (not in passwordless whitelist).
        const out = runSudo('networksetup -setdnsservers Wi-Fi 1.1.1.1 1.0.0.1 2606:4700:4700::1111 2606:4700:4700::1001');
        results.dns = { success: !out.startsWith('ERROR'), message: out };
      }
      const privIds = ids.filter((id) => PRIV[id]);
      if (privIds.length) {
        const r = await runPrivileged(privIds.map((id) => PRIV[id]));
        for (const id of privIds) {
          const x = r.results[PRIV[id]];
          results[id] = r.cancelled
            ? { success: false, message: 'Cancelado' }
            : { success: !!(x && x.ok), message: (x && x.output) || '' };
        }
      }
      for (const id of ids) if (!results[id]) results[id] = { success: false, message: 'Este ajuste no se puede corregir automáticamente' };
      scanCache.invalidate('shield:scan');
      if (!Array.isArray(idOrIds)) return results[idOrIds];
      return { success: Object.values(results).every((r) => r.success), results };
    } catch (e) {
      return { success: false, message: e.message };
    }
  });
}

module.exports = { registerSecurityHandlers };
