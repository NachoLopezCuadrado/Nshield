const fs = require('fs');
const path = require('path');
const os = require('os');
const { runCmd, formatSize } = require('./helpers');
const scanCache = require('../cache/ScanCache');
const TTL = require('../cache/cache-config');

// ─── IPC: APPS SCAN ───
function registerAppsHandlers(ipcMain, app) {
  ipcMain.handle('apps:scan', async () => {
    if (!scanCache.isStale('apps:scan')) return scanCache.get('apps:scan');
    try {
      const apps = [];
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
      apps.sort((a, b) => b.size - a.size);
      scanCache.set('apps:scan', apps, TTL['apps:scan']);
      return apps;
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── IPC: APPS UNINSTALL ───
  ipcMain.handle('apps:uninstall', async (_, appPaths) => {
    try {
      const results = [];
      for (const appPath of appPaths) {
        try {
          runCmd(`osascript -e 'tell application "Finder" to delete POSIX file "${appPath}"'`, 15000);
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
      scanCache.invalidate('apps:scan');
      return results;
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── IPC: BREW SCAN ───
  ipcMain.handle('brew:scan', async () => {
    try {
      const packages = [];
      const brewPath = runCmd('which brew');
      if (!brewPath || brewPath.includes('not found')) return packages;

      const formulae = runCmd('brew list --formula -1 2>/dev/null', 15000);
      if (formulae && formulae.length > 1) {
        const formulaeList = formulae.split('\n').filter(l => l.trim());
        const leavesOutput = runCmd('brew leaves 2>/dev/null', 10000);
        const leaves = new Set((leavesOutput || '').split('\n').filter(l => l.trim()));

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
            isOrphan: false,
            isLeaf,
          });
        }
      }

      const casks = runCmd('brew list --cask -1 2>/dev/null', 10000);
      if (casks && casks.length > 1) {
        const caskList = casks.split('\n').filter(l => l.trim());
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
      packages.sort((a, b) => b.size - a.size);
      return packages;
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── IPC: BREW UNINSTALL ───
  ipcMain.handle('brew:uninstall', async (_, pkgNames) => {
    try {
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
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── IPC: BREW CLEANUP ───
  ipcMain.handle('brew:cleanup', async () => {
    try {
      const steps = [];
      const autoremove = runCmd('brew autoremove 2>&1', 60000);
      steps.push({ step: 'autoremove', output: autoremove });

      const cleanup = runCmd('brew cleanup --prune=all -s 2>&1', 60000);
      steps.push({ step: 'cleanup', output: cleanup });

      const cacheSize = runCmd('du -sh $(brew --cache) 2>/dev/null | awk \'{print $1}\'', 5000);
      steps.push({ step: 'cache', output: cacheSize });

      return { success: true, steps, message: 'Homebrew optimizado: dependencias huérfanas eliminadas + caché limpiada' };
    } catch (e) {
      return { success: false, steps: [], message: e.message };
    }
  });
}

module.exports = { registerAppsHandlers };
