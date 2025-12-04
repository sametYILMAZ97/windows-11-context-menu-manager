const { contextBridge, ipcRenderer } = require('electron');

const api = {
  list: (filters) => ipcRenderer.invoke('ctx:list', filters),
  update: (payload) => ipcRenderer.invoke('ctx:update', payload),
  backup: (payload) => ipcRenderer.invoke('ctx:backup', payload),
  restore: () => ipcRenderer.invoke('ctx:restore')
};

contextBridge.exposeInMainWorld('ctx', api);
