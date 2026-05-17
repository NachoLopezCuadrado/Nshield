const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { execSync, exec } = require('child_process');
const fs = require('fs');
const os = require('os');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: '#0a0a0f',
    vibrancy: 'under-window',
    visualEffectState: 'active',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    show: false,
  });

  // Dev or production
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, 'build', 'index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
}

// ─── Helper: run shell command safely ───
const SHELL_ENV = {
  ...process.env,
  PATH: `/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${process.env.PATH || ''}`,
};

function runCmd(cmd, timeout = 10000) {
  try {
    return execSync(cmd, {
      encoding: 'utf-8',
      timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: SHELL_ENV,
    }).trim();
  } catch (e) {
    return e.stderr ? e.stderr.trim() : e.message;
  }
}

function runSudo(cmd) {
  try {
    return execSync(`osascript -e 'do shell script "${cmd.replace(/"/g, '\\"')}" with administrator privileges'`, {
      encoding: 'utf-8',
      timeout: 30000,
    }).trim();
  } catch (e) {
    return `ERROR: ${e.message}`;
  }
}

// ─── Helper: format bytes to human-readable ───
function formatSize(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

// ─── IPC: SECURITY SCAN ───
ipcMain.handle('shield:scan', async () => {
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
    fixable: false,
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
    fixCmd: `${FW} --setglobalstate on`,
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
    fixCmd: `${FW} --setstealthmode on`,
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
    fixCmd: 'defaults delete /Library/Preferences/com.apple.loginwindow autoLoginUser',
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
    fixCmd: 'networksetup -setdnsservers Wi-Fi 1.1.1.1 1.0.0.1 2606:4700:4700::1111 2606:4700:4700::1001',
  });

  // 9. Remote Management OFF
  // launchctl always loads the ARD agent on macOS — check if the process is actually running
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
    fixCmd: 'defaults write /Library/Preferences/com.apple.SoftwareUpdate AutomaticCheckEnabled -bool true',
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
    fixCmd: 'defaults write com.apple.screensaver askForPassword -int 1 && defaults write com.apple.screensaver askForPasswordDelay -int 0',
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
    fixCmd: 'defaults write com.apple.screensaver askForPasswordDelay -int 0',
  });

  return checks;
});

// ─── IPC: SECURITY FIX ───
ipcMain.handle('shield:fix', async (_, fixCmd) => {
  try {
    const result = runSudo(fixCmd);
    return { success: !result.startsWith('ERROR'), message: result };
  } catch (e) {
    return { success: false, message: e.message };
  }
});

// ─── IPC: CLEANUP SCAN ───
ipcMain.handle('cleanup:scan', async () => {
  const home = os.homedir();
  const categories = [];

  const getSize = (dir) => {
    try {
      if (!fs.existsSync(dir)) return 0;
      const result = runCmd(`du -sk "${dir}" 2>/dev/null | awk '{print $1}'`);
      return parseInt(result) * 1024 || 0;
    } catch {
      return 0;
    }
  };

  const formatSize = (bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  // 1. User Caches
  const cacheDir = path.join(home, 'Library', 'Caches');
  const cacheSize = getSize(cacheDir);
  categories.push({
    id: 'caches',
    name: 'Cachés de Usuario',
    icon: 'archive',
    path: cacheDir,
    size: cacheSize,
    sizeFormatted: formatSize(cacheSize),
    selected: true,
  });

  // 2. System Logs
  const logsDir = path.join(home, 'Library', 'Logs');
  const logsSize = getSize(logsDir);
  categories.push({
    id: 'logs',
    name: 'Logs del Sistema',
    icon: 'file-text',
    path: logsDir,
    size: logsSize,
    sizeFormatted: formatSize(logsSize),
    selected: true,
  });

  // 3. Brew Cache
  const brewCache = runCmd('brew --cache 2>/dev/null || echo ""');
  const brewSize = brewCache ? getSize(brewCache) : 0;
  categories.push({
    id: 'brew',
    name: 'Homebrew Cache',
    icon: 'beer',
    path: brewCache,
    size: brewSize,
    sizeFormatted: formatSize(brewSize),
    selected: true,
    cleanCmd: 'brew cleanup --prune=all -s',
  });

  // 4. Xcode DerivedData
  const xcodeDir = path.join(home, 'Library', 'Developer', 'Xcode', 'DerivedData');
  const xcodeSize = getSize(xcodeDir);
  categories.push({
    id: 'xcode',
    name: 'Xcode DerivedData',
    icon: 'code',
    path: xcodeDir,
    size: xcodeSize,
    sizeFormatted: formatSize(xcodeSize),
    selected: xcodeSize > 0,
  });

  // 5. npm Cache
  const npmDir = path.join(home, '.npm', '_cacache');
  const npmSize = getSize(npmDir);
  categories.push({
    id: 'npm',
    name: 'npm Cache',
    icon: 'package',
    path: npmDir,
    size: npmSize,
    sizeFormatted: formatSize(npmSize),
    selected: true,
    cleanCmd: 'npm cache clean --force',
  });

  // 6. Docker — measure real reclaimable space, NOT the VM disk file
  let dockerSize = 0;
  let dockerName = 'Docker (no activo)';
  let dockerPath = 'Docker Desktop no está corriendo';
  const dockerCheck = runCmd('docker info 2>/dev/null | head -1');
  const dockerRunning = dockerCheck.includes('Client') || dockerCheck.includes('Server');
  if (dockerRunning) {
    // Parse reclaimable bytes from `docker system df`
    // Output format: "TYPE  TOTAL  ACTIVE  SIZE  RECLAIMABLE"
    const dfRaw = runCmd('docker system df --format "{{.Type}}:{{.Reclaimable}}" 2>/dev/null');
    if (dfRaw && !dfRaw.includes('ERROR')) {
      // Parse lines like "Images:1.2GB (100%)" or "Build Cache:500MB"
      const lines = dfRaw.split('\n');
      let totalBytes = 0;
      for (const line of lines) {
        const match = line.match(/:([0-9.]+)\s*(B|KB|kB|MB|GB|TB)/i);
        if (match) {
          const val = parseFloat(match[1]);
          const unit = match[2].toUpperCase();
          const multipliers = { B: 1, KB: 1024, MB: 1024*1024, GB: 1024*1024*1024, TB: 1024*1024*1024*1024 };
          totalBytes += val * (multipliers[unit] || 1);
        }
      }
      dockerSize = Math.round(totalBytes);
    }
    dockerName = 'Docker (imágenes, containers, cache)';
    dockerPath = 'Espacio real recuperable de imágenes, containers, build cache y volúmenes';
  }
  categories.push({
    id: 'docker',
    name: dockerName,
    icon: 'container',
    path: dockerPath,
    size: dockerSize,
    sizeFormatted: formatSize(dockerSize),
    selected: false,
  });

  // 7. Trash
  const trashDir = path.join(home, '.Trash');
  const trashSize = getSize(trashDir);
  categories.push({
    id: 'trash',
    name: 'Papelera',
    icon: 'trash-2',
    path: trashDir,
    size: trashSize,
    sizeFormatted: formatSize(trashSize),
    selected: true,
  });

  // 8. Downloads .dmg/.pkg/.zip
  const dlDir = path.join(home, 'Downloads');
  const dlOld = runCmd(`find "${dlDir}" -maxdepth 1 \\( -name "*.dmg" -o -name "*.pkg" -o -name "*.zip" \\) -mtime +30 2>/dev/null | wc -l`);
  const dlSize = parseInt(runCmd(`find "${dlDir}" -maxdepth 1 \\( -name "*.dmg" -o -name "*.pkg" -o -name "*.zip" \\) -mtime +30 -exec du -ck {} + 2>/dev/null | tail -1 | awk '{print $1}'`) || '0') * 1024;
  categories.push({
    id: 'downloads',
    name: `Downloads antiguos (${dlOld.trim()} archivos)`,
    icon: 'download',
    path: dlDir,
    size: dlSize,
    sizeFormatted: formatSize(dlSize),
    selected: false,
    cleanCmd: `find "${dlDir}" -maxdepth 1 \\( -name "*.dmg" -o -name "*.pkg" -o -name "*.zip" \\) -mtime +30 -delete`,
  });

  // 9. DS_Store files
  const dsCount = runCmd(`find "${home}" -name .DS_Store -maxdepth 5 2>/dev/null | wc -l`);
  categories.push({
    id: 'dsstore',
    name: `.DS_Store (${dsCount.trim()} archivos)`,
    icon: 'file-x',
    path: home,
    size: parseInt(dsCount) * 4096,
    sizeFormatted: formatSize(parseInt(dsCount) * 4096),
    selected: true,
    cleanCmd: `find "${home}" -name .DS_Store -maxdepth 5 -delete 2>/dev/null`,
  });

  // 10. Mail Downloads
  const mailDir = path.join(home, 'Library', 'Mail', 'Downloads');
  const mailSize = getSize(mailDir);
  categories.push({
    id: 'mail',
    name: 'Mail Attachments Cache',
    icon: 'mail',
    path: mailDir,
    size: mailSize,
    sizeFormatted: formatSize(mailSize),
    selected: true,
  });

  return categories;
});

// ─── IPC: CLEANUP EXECUTE ───
ipcMain.handle('cleanup:clean', async (_, selectedIds) => {
  const home = os.homedir();
  const results = [];

  for (const id of selectedIds) {
    try {
      switch (id) {
        case 'caches':
          // Delete contents of each subdirectory, more reliable than glob
          runCmd(`find "${home}/Library/Caches" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null`, 30000);
          results.push({ id, success: true });
          break;
        case 'logs':
          runCmd(`find "${home}/Library/Logs" -mindepth 1 -exec rm -rf {} + 2>/dev/null`, 15000);
          results.push({ id, success: true });
          break;
        case 'brew':
          runCmd('brew cleanup --prune=all -s 2>/dev/null', 30000);
          // Also nuke the cache dir directly
          runCmd(`rm -rf "$(brew --cache 2>/dev/null)"/* 2>/dev/null`, 10000);
          results.push({ id, success: true });
          break;
        case 'xcode':
          runCmd(`find "${home}/Library/Developer/Xcode/DerivedData" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null`, 30000);
          results.push({ id, success: true });
          break;
        case 'npm':
          runCmd('npm cache clean --force 2>/dev/null', 30000);
          // Also nuke directly
          runCmd(`rm -rf "${home}/.npm/_cacache" 2>/dev/null`, 10000);
          results.push({ id, success: true });
          break;
        case 'docker':
          // Thorough Docker cleanup: containers, images, volumes, build cache
          runCmd('docker container prune -f 2>/dev/null', 15000);
          runCmd('docker image prune -af 2>/dev/null', 30000);
          runCmd('docker volume prune -af 2>/dev/null', 15000);
          runCmd('docker builder prune -af 2>/dev/null', 30000);
          runCmd('docker system prune -af --volumes 2>/dev/null', 60000);
          results.push({ id, success: true });
          break;
        case 'trash':
          runCmd(`find "${home}/.Trash" -mindepth 1 -exec rm -rf {} + 2>/dev/null`, 30000);
          results.push({ id, success: true });
          break;
        case 'downloads':
          runCmd(`find "${home}/Downloads" -maxdepth 1 \\( -name "*.dmg" -o -name "*.pkg" -o -name "*.zip" \\) -mtime +30 -delete 2>/dev/null`);
          results.push({ id, success: true });
          break;
        case 'dsstore':
          runCmd(`find "${home}" -name .DS_Store -maxdepth 5 -delete 2>/dev/null`);
          results.push({ id, success: true });
          break;
        case 'mail':
          runCmd(`find "${home}/Library/Mail/Downloads" -mindepth 1 -exec rm -rf {} + 2>/dev/null`);
          results.push({ id, success: true });
          break;
        default:
          results.push({ id, success: false });
      }
    } catch (e) {
      results.push({ id, success: false, error: e.message });
    }
  }

  return results;
});

// ─── IPC: OPTIMIZER STATS ───
ipcMain.handle('optimizer:stats', async () => {
  const cpuModel = runCmd('sysctl -n machdep.cpu.brand_string 2>/dev/null || echo "Apple Silicon"');
  const totalMem = parseInt(runCmd('sysctl -n hw.memsize 2>/dev/null || echo "0"'));
  const vmStat = runCmd('vm_stat');

  // Parse vm_stat
  const pageSize = 16384; // Apple Silicon page size
  const freeMatch = vmStat.match(/Pages free:\s+(\d+)/);
  const activeMatch = vmStat.match(/Pages active:\s+(\d+)/);
  const inactiveMatch = vmStat.match(/Pages inactive:\s+(\d+)/);
  const wiredMatch = vmStat.match(/Pages wired down:\s+(\d+)/);
  const compressedMatch = vmStat.match(/Pages occupied by compressor:\s+(\d+)/);

  const freePages = freeMatch ? parseInt(freeMatch[1]) : 0;
  const activePages = activeMatch ? parseInt(activeMatch[1]) : 0;
  const inactivePages = inactiveMatch ? parseInt(inactiveMatch[1]) : 0;
  const wiredPages = wiredMatch ? parseInt(wiredMatch[1]) : 0;
  const compressedPages = compressedMatch ? parseInt(compressedMatch[1]) : 0;

  const usedMem = (activePages + wiredPages + compressedPages) * pageSize;
  const memPercent = Math.round((usedMem / totalMem) * 100);

  // Disk usage — APFS container (df only shows System volume, not real usage)
  // diskutil apfs list gives the real container-level used/free matching "About This Mac"
  const apfsInfo = runCmd('diskutil apfs list | head -20');
  let diskTotal = '0', diskUsed = '0', diskFree = '0', diskPercent = 0;
  const capMatch = apfsInfo.match(/Size \(Capacity Ceiling\):\s+([\d.]+)\s+\w+\s+\(([\d.]+)\s+GB\)/);
  const usedMatch2 = apfsInfo.match(/Capacity In Use By Volumes:\s+([\d.]+)\s+\w+\s+\(([\d.]+)\s+GB\)\s+\(([\d.]+)% used\)/);
  const freeMatch2 = apfsInfo.match(/Capacity Not Allocated:\s+([\d.]+)\s+\w+\s+\(([\d.]+)\s+GB\)/);
  if (capMatch && usedMatch2 && freeMatch2) {
    diskTotal = capMatch[2] + ' GB';
    diskUsed = usedMatch2[2] + ' GB';
    diskFree = freeMatch2[2] + ' GB';
    diskPercent = Math.round(parseFloat(usedMatch2[3]));
  }

  // Top processes by memory (macOS-compatible: ps -eo with -r flag for sorting)
  // Get more than needed so we can filter out ourselves
  const topProcs = runCmd('ps -eo pid,pcpu,pmem,comm -r | head -20 | tail -19');
  const processes = topProcs.split('\n').map(line => {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) return null;
    const pid = parts[0];
    const cpu = parseFloat(parts[1]);
    const mem = parseFloat(parts[2]);
    const fullPath = parts.slice(3).join(' ');
    const nameMatch = fullPath.match(/\/([^/]+?)(?:\.app|$)/);
    const name = nameMatch ? nameMatch[1] : fullPath.split('/').pop();
    return { pid, cpu, mem, name };
  }).filter(Boolean)
    // Filter out N Shield / Electron Helper processes
    .filter(p => !p.name.includes('N Shield') && !p.name.includes('Electron') && p.name !== 'Electron Helper')
    .slice(0, 5);

  // Uptime
  const uptime = runCmd('uptime');

  // macOS version
  const macosVersion = runCmd('sw_vers -productVersion');
  const macosName = runCmd('sw_vers -productName');

  return {
    cpu: cpuModel,
    totalMem,
    usedMem,
    memPercent,
    disk: { total: diskTotal, used: diskUsed, free: diskFree, percent: diskPercent },
    processes,
    uptime: uptime.trim(),
    macos: `${macosName} ${macosVersion}`,
  };
});

// ─── IPC: OPTIMIZER RUN ───
ipcMain.handle('optimizer:run', async (_, action) => {
  try {
    switch (action) {
      case 'flush-dns':
        runSudo('dscacheutil -flushcache && killall -HUP mDNSResponder');
        return { success: true, message: 'DNS cache flushed' };
      case 'purge-ram':
        runSudo('purge');
        return { success: true, message: 'RAM liberada' };
      case 'rebuild-spotlight':
        runSudo('mdutil -E /');
        return { success: true, message: 'Spotlight rebuild iniciado' };
      case 'rebuild-launchservices':
        runCmd('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -kill -r -domain local -domain system -domain user');
        return { success: true, message: 'Launch Services rebuilt' };
      case 'speed-dock':
        runCmd('defaults write com.apple.dock autohide-delay -float 0 && defaults write com.apple.dock autohide-time-modifier -float 0.3 && killall Dock');
        return { success: true, message: 'Dock optimizado' };
      case 'speed-animations':
        runCmd('defaults write NSGlobalDomain NSWindowResizeTime -float 0.1');
        return { success: true, message: 'Animaciones aceleradas' };
      case 'disable-dashboard':
        runCmd('defaults write com.apple.dashboard mcx-disabled -bool true && killall Dock 2>/dev/null');
        return { success: true, message: 'Dashboard desactivado' };
      default:
        return { success: false, message: 'Acción desconocida' };
    }
  } catch (e) {
    return { success: false, message: e.message };
  }
});

// ─── IPC: APPS SCAN ───
ipcMain.handle('apps:scan', async () => {
  const apps = [];
  try {
    const lsOutput = runCmd('ls -1d /Applications/*.app 2>/dev/null', 15000);
    if (!lsOutput || lsOutput.length < 3) return apps;
    const appPaths = lsOutput.split('\n').filter(l => l.trim().endsWith('.app'));
    for (const fullPath of appPaths) {
      const name = path.basename(fullPath, '.app');
      let sizeBytes = 0;
      try {
        const sizeOut = runCmd('du -sk "' + fullPath + '" 2>/dev/null', 10000);
        const m = sizeOut ? sizeOut.match(/^(\d+)/) : null;
        sizeBytes = m ? parseInt(m[1]) * 1024 : 0;
      } catch {}
      let isSystem = false;
      try {
        const bundleId = runCmd(`defaults read "${fullPath}/Contents/Info" CFBundleIdentifier 2>/dev/null`);
        isSystem = bundleId.startsWith('com.apple.');
      } catch { isSystem = false; }
      apps.push({
        name,
        path: fullPath,
        size: sizeBytes,
        sizeFormatted: formatSize(sizeBytes),
        isSystem,
      });
    }
  } catch (e) { /* ignore */ }
  apps.sort((a, b) => b.size - a.size);
  return apps;
});

// ─── IPC: BREW SCAN ───
ipcMain.handle('brew:scan', async () => {
  const packages = [];
  try {
    const brewPath = runCmd('which brew');
    if (!brewPath || brewPath.includes('not found')) return packages;

    // Get all formulae in one shot
    const formulae = runCmd('brew list --formula -1 2>/dev/null', 15000);
    if (formulae && formulae.length > 1) {
      const formulaeList = formulae.split('\n').filter(l => l.trim());

      // brew leaves = top-level packages (NOT dependencies of anything)
      // Everything NOT in leaves is a dependency → NOT orphan
      const leavesOutput = runCmd('brew leaves 2>/dev/null', 10000);
      const leaves = new Set((leavesOutput || '').split('\n').filter(l => l.trim()));

      // Bulk size: get all cellar sizes at once
      const cellarBase = runCmd('brew --cellar 2>/dev/null', 3000);
      const duOutput = runCmd(`du -sk ${cellarBase}/*/ 2>/dev/null`, 30000);
      const sizeMap = {};
      if (duOutput) {
        for (const line of duOutput.split('\n')) {
          const m = line.match(/^(\d+)\t(.+)$/);
          if (m) {
            const pkg = m[2].split('/').filter(Boolean).pop();
            sizeMap[pkg] = (parseInt(m[1]) || 0) * 1024;
          }
        }
      }

      for (const f of formulaeList) {
        const isLeaf = leaves.has(f);
        packages.push({
          name: f,
          type: 'formula',
          size: sizeMap[f] || 0,
          sizeFormatted: formatSize(sizeMap[f] || 0),
          usedBy: isLeaf ? [] : ['(dependencia)'],
          isOrphan: false, // leaves are user-installed, deps are needed
          isLeaf,
        });
      }
    }

    // Casks
    const casks = runCmd('brew list --cask -1 2>/dev/null', 10000);
    if (casks && casks.length > 1) {
      const caskList = casks.split('\n').filter(l => l.trim());
      // Bulk size for casks
      const duCasks = runCmd('du -sk /opt/homebrew/Caskroom/*/ 2>/dev/null', 15000);
      const caskSizeMap = {};
      if (duCasks) {
        for (const line of duCasks.split('\n')) {
          const m = line.match(/^(\d+)\t(.+)$/);
          if (m) {
            const pkg = m[2].split('/').filter(Boolean).pop();
            caskSizeMap[pkg] = (parseInt(m[1]) || 0) * 1024;
          }
        }
      }
      for (const c of caskList) {
        packages.push({
          name: c,
          type: 'cask',
          size: caskSizeMap[c] || 0,
          sizeFormatted: formatSize(caskSizeMap[c] || 0),
          usedBy: [],
          isOrphan: false,
          isLeaf: true,
        });
      }
    }
  } catch (e) { /* ignore */ }
  packages.sort((a, b) => b.size - a.size);
  return packages;
});

// ─── IPC: BREW UNINSTALL ───
ipcMain.handle('brew:uninstall', async (_, pkgNames) => {
  const results = [];
  for (const pkg of pkgNames) {
    try {
      const output = runCmd(`brew uninstall --force ${pkg} 2>&1`, 30000);
      results.push({ name: pkg, success: !output.includes('Error'), message: output });
    } catch (e) {
      results.push({ name: pkg, success: false, message: e.message });
    }
  }
  return results;
});

// ─── IPC: BREW CLEANUP (autoremove + cleanup) ───
ipcMain.handle('brew:cleanup', async () => {
  const steps = [];
  try {
    // 1. Remove unused dependencies
    const autoremove = runCmd('brew autoremove 2>&1', 60000);
    steps.push({ step: 'autoremove', output: autoremove });

    // 2. Clean old versions and cache
    const cleanup = runCmd('brew cleanup --prune=all -s 2>&1', 60000);
    steps.push({ step: 'cleanup', output: cleanup });

    // 3. Get freed cache size
    const cacheSize = runCmd('du -sh $(brew --cache) 2>/dev/null | awk \'{print $1}\'', 5000);
    steps.push({ step: 'cache', output: cacheSize });

    return { success: true, steps, message: 'Homebrew optimizado: dependencias huérfanas eliminadas + caché limpiada' };
  } catch (e) {
    return { success: false, steps, message: e.message };
  }
});

// ─── IPC: APPS UNINSTALL ───
ipcMain.handle('apps:uninstall', async (_, appPaths) => {
  const results = [];
  for (const appPath of appPaths) {
    try {
      // Move to trash using Finder (safer)
      runCmd(`osascript -e 'tell application "Finder" to delete POSIX file "${appPath}"'`, 15000);
      // Also clean app support data
      const appName = path.basename(appPath, '.app');
      const home = os.homedir();
      const supportDirs = [
        `${home}/Library/Application Support/${appName}`,
        `${home}/Library/Caches/${appName}`,
        `${home}/Library/Preferences/com.${appName.toLowerCase()}.*`,
        `${home}/Library/Saved Application State/com.${appName.toLowerCase()}.*`,
      ];
      for (const dir of supportDirs) {
        runCmd(`rm -rf ${dir} 2>/dev/null`);
      }
      results.push({ path: appPath, success: true });
    } catch (e) {
      results.push({ path: appPath, success: false, error: e.message });
    }
  }
  return results;
});

// ─── IPC: STARTUP SCAN ───
ipcMain.handle('startup:scan', async () => {
  const home = os.homedir();
  const dirs = [
    { path: `${home}/Library/LaunchAgents`, scope: 'usuario' },
    { path: '/Library/LaunchAgents', scope: 'sistema' },
    { path: '/Library/LaunchDaemons', scope: 'sistema' },
  ];
  const items = [];
  for (const dir of dirs) {
    try {
      if (!fs.existsSync(dir.path)) continue;
      const files = fs.readdirSync(dir.path);
      for (const file of files) {
        if (!file.endsWith('.plist') && !file.endsWith('.plist.disabled')) continue;
        const fullPath = path.join(dir.path, file);
        const disabled = file.endsWith('.plist.disabled');
        const label = file.replace('.plist.disabled', '').replace('.plist', '');
        // Try to read the plist for the Label and Program
        let program = '';
        try {
          const plistContent = runCmd(`defaults read "${fullPath}" Program 2>/dev/null || defaults read "${fullPath}" ProgramArguments 2>/dev/null | head -2 | tail -1`);
          program = plistContent.replace(/[",\s]/g, '').split('/').pop() || '';
        } catch (e) { /* ignore */ }
        items.push({
          id: fullPath,
          label,
          file,
          path: fullPath,
          scope: dir.scope,
          enabled: !disabled,
          program,
        });
      }
    } catch (e) { /* skip protected dirs */ }
  }
  // Sort: user items first, then by label
  items.sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === 'usuario' ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
  return items;
});

// ─── IPC: STARTUP TOGGLE ───
ipcMain.handle('startup:toggle', async (_, itemPath, enable) => {
  try {
    if (enable) {
      // Rename .plist.disabled -> .plist
      const newPath = itemPath.replace('.plist.disabled', '.plist');
      if (itemPath !== newPath) {
        const dir = path.dirname(itemPath);
        if (dir.startsWith(os.homedir())) {
          fs.renameSync(itemPath, newPath);
        } else {
          runSudo(`mv "${itemPath}" "${newPath}"`);
        }
      }
      // Load it
      const label = path.basename(newPath, '.plist');
      runCmd(`launchctl load "${newPath}" 2>/dev/null`);
    } else {
      // Unload first
      const label = path.basename(itemPath, '.plist');
      runCmd(`launchctl unload "${itemPath}" 2>/dev/null`);
      // Rename .plist -> .plist.disabled
      const newPath = itemPath + '.disabled';
      const dir = path.dirname(itemPath);
      if (dir.startsWith(os.homedir())) {
        fs.renameSync(itemPath, newPath);
      } else {
        runSudo(`mv "${itemPath}" "${newPath}"`);
      }
    }
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});
app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
