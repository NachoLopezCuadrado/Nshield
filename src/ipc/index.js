const { registerSecurityHandlers } = require('./security');
const { registerCleanupHandlers } = require('./cleanup');
const { registerOptimizerHandlers } = require('./optimizer');
const { registerAppsHandlers } = require('./apps');
const { registerStartupHandlers } = require('./startup');
const { registerMalwareHandlers } = require('./malware');
const { registerFirewallHandlers } = require('./firewall');
const { registerDefenseHandlers } = require('./defense');
const { registerPrivilegedHandlers } = require('./privileged');
const { registerPerfectHandlers } = require('./perfect');
const { registerEgressHandlers } = require('./egress');
const scanCache = require('../cache/ScanCache');

// ─── Register all IPC handlers ───
function registerAllHandlers(ipcMain, app) {
  registerSecurityHandlers(ipcMain, app);
  registerCleanupHandlers(ipcMain, app);
  registerOptimizerHandlers(ipcMain, app);
  registerAppsHandlers(ipcMain, app);
  registerStartupHandlers(ipcMain, app);
  registerMalwareHandlers(ipcMain, app);
  registerFirewallHandlers(ipcMain, app);
  registerDefenseHandlers(ipcMain, app);
  registerPrivilegedHandlers(ipcMain, app);
  registerPerfectHandlers(ipcMain, app);
  registerEgressHandlers(ipcMain, app);

  // ─── Cache control ───
  ipcMain.handle('cache:clear', async () => {
    scanCache.invalidateAll();
    return { success: true, message: 'Cache cleared' };
  });

  ipcMain.handle('cache:stats', async () => {
    return scanCache.getStats();
  });
}

module.exports = { registerAllHandlers };
