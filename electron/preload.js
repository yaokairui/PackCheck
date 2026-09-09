const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  auditImage: (imageBase64, apiConfig, mimeType) => ipcRenderer.invoke('audit-image', imageBase64, apiConfig, mimeType),
  testAiConnection: (apiConfig) => ipcRenderer.invoke('test-ai-connection', apiConfig)
})
