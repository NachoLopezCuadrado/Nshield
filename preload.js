const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('macshield', {
  // "Dejar perfecto" (one-click)
  perfectRun: () => ipcRenderer.invoke('perfect:run'),
  perfectState: () => ipcRenderer.invoke('perfect:state'),
  perfectFix: (fixId) => ipcRenderer.invoke('perfect:fix', fixId),
  perfectRecheck: (stepId) => ipcRenderer.invoke('perfect:recheck', stepId),
  onPerfectProgress: (cb) => {
    const listener = (_, msg) => cb(msg);
    ipcRenderer.on('perfect:progress', listener);
    return () => ipcRenderer.removeListener('perfect:progress', listener);
  },

  // Passwordless mode (root helper with fixed actions)
  privStatus: () => ipcRenderer.invoke('priv:status'),
  privInstall: () => ipcRenderer.invoke('priv:install'),
  privUninstall: () => ipcRenderer.invoke('priv:uninstall'),

  // Security
  securityScan: () => ipcRenderer.invoke('shield:scan'),
  securityFix: (checkIds) => ipcRenderer.invoke('shield:fix', checkIds),

  // Cleanup
  cleanupScan: () => ipcRenderer.invoke('cleanup:scan'),
  cleanupClean: (selectedIds) => ipcRenderer.invoke('cleanup:clean', selectedIds),

  // Optimizer
  optimizerStats: () => ipcRenderer.invoke('optimizer:stats'),
  optimizerRun: (action) => ipcRenderer.invoke('optimizer:run', action),
  optimizerProcesses: () => ipcRenderer.invoke('optimizer:processes'),
  optimizerKill: (pid) => ipcRenderer.invoke('optimizer:kill', pid),

  // Apps
  appsScan: () => ipcRenderer.invoke('apps:scan'),
  appsUninstall: (appPaths) => ipcRenderer.invoke('apps:uninstall', appPaths),

  // Brew
  brewScan: () => ipcRenderer.invoke('brew:scan'),
  brewUninstall: (pkgNames) => ipcRenderer.invoke('brew:uninstall', pkgNames),
  brewCleanup: () => ipcRenderer.invoke('brew:cleanup'),

  // Startup
  startupScan: () => ipcRenderer.invoke('startup:scan'),
  startupToggle: (itemPath, enable) => ipcRenderer.invoke('startup:toggle', itemPath, enable),

  // Malware Scan
  malwareScan: () => ipcRenderer.invoke('malware:scan'),
  malwareQuarantine: (filePaths) => ipcRenderer.invoke('malware:quarantine', filePaths),
  malwareUpdateDatabase: () => ipcRenderer.invoke('malware:update-database'),

  // Firewall & Network
  firewallStatus: () => ipcRenderer.invoke('firewall:status'),
  firewallAutoConfigure: () => ipcRenderer.invoke('firewall:auto-configure'),
  firewallToggle: (enable) => ipcRenderer.invoke('firewall:toggle', enable),
  firewallStealth: (enable) => ipcRenderer.invoke('firewall:stealth', enable),
  firewallBlockAll: (enable) => ipcRenderer.invoke('firewall:blockall', enable),
  firewallRule: (opts) => ipcRenderer.invoke('firewall:rule', opts),
  firewallConnections: () => ipcRenderer.invoke('firewall:connections'),
  firewallPorts: () => ipcRenderer.invoke('firewall:ports'),
  firewallNetworkInfo: () => ipcRenderer.invoke('firewall:network-info'),

  // Active Defense
  defenseStatus: () => ipcRenderer.invoke('defense:status'),
  defenseStart: () => ipcRenderer.invoke('defense:start'),
  defenseStop: () => ipcRenderer.invoke('defense:stop'),
  defenseSetLevel: (level) => ipcRenderer.invoke('defense:set-level', level),
  defenseClear: () => ipcRenderer.invoke('defense:clear'),

  // Data egress monitor ("Envíos de datos")
  egressScan: () => ipcRenderer.invoke('egress:scan'),
  egressSettings: () => ipcRenderer.invoke('egress:settings'),
  egressSetSettings: (patch) => ipcRenderer.invoke('egress:set-settings', patch),
  egressTrust: (opts) => ipcRenderer.invoke('egress:trust', opts),
  egressUntrust: (opts) => ipcRenderer.invoke('egress:untrust', opts),
  egressKill: (pid) => ipcRenderer.invoke('egress:kill', pid),
  egressReveal: (pid) => ipcRenderer.invoke('egress:reveal', pid),
  egressHistory: (pid) => ipcRenderer.invoke('egress:history', pid),

  // Cache control
  cacheClear: () => ipcRenderer.invoke('cache:clear'),
  cacheStats: () => ipcRenderer.invoke('cache:stats'),
});
