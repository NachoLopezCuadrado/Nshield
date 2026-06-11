const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('macshield', {
  // Security
  securityScan: () => ipcRenderer.invoke('shield:scan'),
  securityFix: (fixCmd) => ipcRenderer.invoke('shield:fix', fixCmd),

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

  // Cache control
  cacheClear: () => ipcRenderer.invoke('cache:clear'),
  cacheStats: () => ipcRenderer.invoke('cache:stats'),
});
