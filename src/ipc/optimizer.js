const { runCmd, runSudo } = require('./helpers');
const { runPrivileged } = require('./privileged');

// ─── IPC: OPTIMIZER STATS ───
function registerOptimizerHandlers(ipcMain, app) {
  ipcMain.handle('optimizer:stats', async () => {
    try {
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

      // Disk usage — APFS container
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

      // Top processes by memory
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
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── IPC: OPTIMIZER RUN ───
  ipcMain.handle('optimizer:run', async (_, action) => {
    try {
      switch (action) {
        case 'flush-dns': {
          const r = await runPrivileged(['flush-dns']);
          return { success: r.success, message: r.cancelled ? 'Cancelado' : r.success ? 'Caché DNS vaciada' : 'No se pudo vaciar la caché DNS' };
        }
        case 'purge-ram': {
          const r = await runPrivileged(['purge-ram']);
          return { success: r.success, message: r.cancelled ? 'Cancelado' : r.success ? 'RAM liberada' : 'No se pudo liberar la RAM' };
        }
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

  // ─── IPC: PROCESSES LIST ───
  ipcMain.handle('optimizer:processes', async () => {
    try {
      const raw = runCmd('ps -eo pid,pcpu,rss,comm --sort=-rss 2>/dev/null | head -41 | tail -40', 10000);
      const SYSTEM_BLACKLIST = new Set([
        'kernel_task','launchd','WindowServer','loginwindow','UserEventAgent',
        'distnoted','cfprefsd','usbd','bluetoothd','symptomsd','mDNSResponder',
        'coreaudiod','hidd','powerd','notifyd','sharingd','secinitd','trustd',
        'syslogd','opendirectoryd','sandboxd','iconservicesd','coreduetd',
        'spindump','mdworker','mdworker_shared','mds','mds_stores','Spotlight',
        'N Shield','Electron Helper','nshield',
      ]);

      const processes = raw.split('\n').map(line => {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 4) return null;
        const pid  = parseInt(parts[0]);
        const cpu  = parseFloat(parts[1]);
        const rss  = parseInt(parts[2]);
        const fullPath = parts.slice(3).join(' ');
        const name = fullPath.split('/').pop().replace(/\s+/g, ' ').trim();
        if (!pid || !name || rss < 1024) return null;
        return { pid, cpu, rss, ramMB: Math.round(rss / 1024), name };
      })
        .filter(Boolean)
        .filter(p => {
          const n = p.name.toLowerCase();
          return !Array.from(SYSTEM_BLACKLIST).some(bl => n.includes(bl.toLowerCase()));
        })
        .slice(0, 20);

      return { success: true, processes };
    } catch (e) {
      return { success: false, processes: [], error: e.message };
    }
  });

  // ─── IPC: KILL PROCESS ───
  ipcMain.handle('optimizer:kill', async (_, pid) => {
    try {
      if (!pid || isNaN(pid)) return { success: false, message: 'PID inválido' };
      runCmd(`kill -15 ${pid} 2>/dev/null || true`);
      await new Promise(r => setTimeout(r, 800));
      try {
        runCmd(`kill -0 ${pid} 2>/dev/null`);
        runCmd(`kill -9 ${pid} 2>/dev/null || true`);
      } catch {}
      return { success: true, message: `Proceso ${pid} terminado` };
    } catch (e) {
      return { success: false, message: e.message };
    }
  });
}

module.exports = { registerOptimizerHandlers };
