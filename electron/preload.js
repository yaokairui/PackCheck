const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  auditImage: (imageBase64) => ipcRenderer.invoke('audit-image', imageBase64)
})
