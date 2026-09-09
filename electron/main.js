const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const { createAiProviderClient } = require('./aiProvider')

const aiProviderClient = createAiProviderClient()

let mainWindow

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  const isDev = !app.isPackaged
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(createWindow)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

ipcMain.handle('audit-image', async (event, imageBase64, apiConfig, mimeType) => {
  try {
    const result = await aiProviderClient.performAudit(imageBase64, apiConfig, mimeType)
    return { success: true, data: result }
  } catch (error) {
    return { success: false, error: error.message }
  }
})

ipcMain.handle('test-ai-connection', async (_event, apiConfig) => aiProviderClient.testConnection(apiConfig))
