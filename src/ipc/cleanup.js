const fs = require('fs');
const path = require('path');
const os = require('os');
const { runCmd } = require('./helpers');
const { oldCachesCmd, oldLogsCmd, oldCachesBytesCmd, oldLogsBytesCmd, CACHES_DAYS, LOGS_DAYS } = require('./clean-old');
const scanCache = require('../cache/ScanCache');
const TTL = require('../cache/cache-config');

// ─── IPC: CLEANUP SCAN ───
function registerCleanupHandlers(ipcMain, app) {
  ipcMain.handle('cleanup:scan', async () => {
    if (!scanCache.isStale('cleanup:scan')) return scanCache.get('cleanup:scan');
    try {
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

      // Bytes de los archivos antiguos que se borrarían (no el tamaño de toda la carpeta).
      const oldBytes = (cmd) => parseInt(runCmd(cmd, 30000), 10) || 0;

      // 1. User Caches: solo archivos de más de CACHES_DAYS días (ver clean-old.js)
      const cacheDir = path.join(home, 'Library', 'Caches');
      const cacheSize = oldBytes(oldCachesBytesCmd(cacheDir));
      categories.push({
        id: 'caches',
        name: `Cachés de usuario de más de ${CACHES_DAYS} días`,
        icon: 'archive',
        path: cacheDir,
        size: cacheSize,
        sizeFormatted: formatSize(cacheSize),
        selected: true,
      });

      // 2. Logs: solo archivos de más de LOGS_DAYS días, nunca los que escriben las apps abiertas
      const logsDir = path.join(home, 'Library', 'Logs');
      const logsSize = oldBytes(oldLogsBytesCmd(logsDir));
      categories.push({
        id: 'logs',
        name: `Logs de más de ${LOGS_DAYS} días`,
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

      // 6. Docker
      let dockerSize = 0;
      let dockerName = 'Docker (no activo)';
      let dockerPath = 'Docker Desktop no está corriendo';
      const dockerCheck = runCmd('docker info 2>/dev/null | head -1');
      const dockerRunning = dockerCheck.includes('Client') || dockerCheck.includes('Server');
      if (dockerRunning) {
        const dfRaw = runCmd('docker system df --format "{{.Type}}:{{.Reclaimable}}" 2>/dev/null');
        if (dfRaw && !dfRaw.includes('ERROR')) {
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
        // Vaciar la Papelera no se puede deshacer: solo si la marcas tú.
        selected: false,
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

      scanCache.set('cleanup:scan', categories, TTL['cleanup:scan']);
      return categories;
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── IPC: CLEANUP EXECUTE ───
  ipcMain.handle('cleanup:clean', async (_, selectedIds) => {
    try {
      const home = os.homedir();
      const results = [];

      for (const id of selectedIds) {
        try {
          switch (id) {
            case 'caches':
              // Antes: rm -rf de todo ~/Library/Caches, también lo de las apps abiertas.
              runCmd(oldCachesCmd(path.join(home, 'Library', 'Caches')), 60000);
              results.push({ id, success: true });
              break;
            case 'logs':
              // Antes: rm -rf de todo ~/Library/Logs (18-dic vació los registros de Claude abierta).
              runCmd(oldLogsCmd(path.join(home, 'Library', 'Logs')), 30000);
              results.push({ id, success: true });
              break;
            case 'brew':
              runCmd('brew cleanup --prune=all -s 2>/dev/null', 30000);
              runCmd(`rm -rf "$(brew --cache 2>/dev/null)"/* 2>/dev/null`, 10000);
              results.push({ id, success: true });
              break;
            case 'xcode':
              runCmd(`find "${home}/Library/Developer/Xcode/DerivedData" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null`, 30000);
              results.push({ id, success: true });
              break;
            case 'npm':
              runCmd('npm cache clean --force 2>/dev/null', 30000);
              runCmd(`rm -rf "${home}/.npm/_cacache" 2>/dev/null`, 10000);
              results.push({ id, success: true });
              break;
            case 'docker':
              runCmd('docker container prune -f 2>/dev/null', 15000);
              runCmd('docker image prune -af 2>/dev/null', 30000);
              // Volumes are NOT pruned: they hold real data (databases, etc.).
              runCmd('docker builder prune -af 2>/dev/null', 30000);
              runCmd('docker system prune -af 2>/dev/null', 60000);
              results.push({ id, success: true });
              break;
            case 'trash': {
              runCmd(`osascript -e 'tell application "Finder"' -e 'try' -e 'empty trash' -e 'end try' -e 'end tell' 2>/dev/null`, 20000);
              runCmd(`bash -c 'rm -rf "${home}/.Trash/"* 2>/dev/null; rm -rf "${home}/.Trash/".??* 2>/dev/null; true'`, 30000);
              const uid = process.getuid ? String(process.getuid()) : runCmd('id -u').trim();
              runCmd(`bash -c 'for vol in /Volumes/*/; do tp="$vol.Trashes/${uid}"; [ -d "$tp" ] && rm -rf "$tp/"* "$tp/".??* 2>/dev/null; done; true'`, 15000);
              results.push({ id, success: true });
              break;
            }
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

      scanCache.invalidate('cleanup:scan'); // invalidate after clean
      return results;
    } catch (e) {
      return { error: e.message };
    }
  });
}

module.exports = { registerCleanupHandlers };
