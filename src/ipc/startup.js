const fs = require('fs');
const path = require('path');
const os = require('os');
const { runCmd, runSudo } = require('./helpers');

// ─── IPC: STARTUP SCAN ───
function registerStartupHandlers(ipcMain, app) {
  ipcMain.handle('startup:scan', async () => {
    try {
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
      items.sort((a, b) => {
        if (a.scope !== b.scope) return a.scope === 'usuario' ? -1 : 1;
        return a.label.localeCompare(b.label);
      });
      return items;
    } catch (e) {
      return { error: e.message };
    }
  });

  // ─── IPC: STARTUP TOGGLE ───
  ipcMain.handle('startup:toggle', async (_, itemPath, enable) => {
    try {
      if (enable) {
        const newPath = itemPath.replace('.plist.disabled', '.plist');
        if (itemPath !== newPath) {
          const dir = path.dirname(itemPath);
          if (dir.startsWith(os.homedir())) {
            fs.renameSync(itemPath, newPath);
          } else {
            runSudo(`mv "${itemPath}" "${newPath}"`);
          }
        }
        const label = path.basename(newPath, '.plist');
        runCmd(`launchctl load "${newPath}" 2>/dev/null`);
      } else {
        const label = path.basename(itemPath, '.plist');
        runCmd(`launchctl unload "${itemPath}" 2>/dev/null`);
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
}

module.exports = { registerStartupHandlers };
