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
});
