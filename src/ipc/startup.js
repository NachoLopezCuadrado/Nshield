const fs = require('fs');
const path = require('path');
const os = require('os');
const { runCmd, runSudo, runCmdAsync, shq } = require('./helpers');
const { runAsAdmin } = require('./privileged');

// Stops a startup item and renames it to `.plist.disabled`, so it can be turned
// back on from Aplicaciones › Inicio. Nothing is deleted.
async function disableStartupItem(plist) {
  const target = `${plist}.disabled`;
  if (!fs.existsSync(plist)) return { success: false, message: 'Ese elemento ya no existe' };
  if (fs.existsSync(target)) return { success: false, message: 'Ya hay una copia desactivada de ese elemento' };
  if (plist.startsWith(os.homedir() + path.sep)) {
    await runCmdAsync(`launchctl unload ${shq(plist)} 2>/dev/null; true`);
    try { fs.renameSync(plist, target); } catch (e) { return { success: false, message: e.message }; }
  } else {
    const r = await runAsAdmin(`launchctl unload ${shq(plist)} 2>/dev/null; mv -n ${shq(plist)} ${shq(target)}`,
      'N Shield quiere desactivar un programa que se arranca solo.');
    if (r.cancelled) return { success: false, cancelled: true, message: 'Cancelado' };
    // Agents run in the user's session, which root's launchctl doesn't reach.
    if (!fs.existsSync(plist)) await runCmdAsync(`launchctl remove ${shq(path.basename(plist, '.plist'))} 2>/dev/null; true`);
  }
  return fs.existsSync(plist)
    ? { success: false, message: 'No se pudo desactivar' }
    : { success: true, message: `${path.basename(plist)} desactivado` };
}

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

module.exports = { registerStartupHandlers, disableStartupItem };
