const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('safa', {
  run: (op, value) => ipcRenderer.invoke('safa:action', op, value)
});
