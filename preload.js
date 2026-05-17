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
});
