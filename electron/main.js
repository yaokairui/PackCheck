const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')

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
    const result = await performAudit(imageBase64, apiConfig, mimeType)
    return { success: true, data: result }
  } catch (error) {
    return { success: false, error: error.message }
  }
})

async function performAudit(imageBase64, apiConfig, mimeType = 'image/png') {
  const { baseUrl, apiKey, model, prompt } = apiConfig

  if (!apiKey) {
    throw new Error('未配置 API Key，请在设置中填写')
  }

  if (!prompt || !prompt.trim()) {
    throw new Error('审核 Prompt 不能为空，请在设置中填写')
  }

  const apiUrl = `${baseUrl.replace(/\/$/, '')}/chat/completions`

  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } }
          ]
        }
      ],
      temperature: 0.3,
      max_tokens: 2000
    })
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`API 调用失败 (${response.status}): ${error}`)
  }

  const data = await response.json()
  const content = data.choices[0].message.content

  try {
    return JSON.parse(content)
  } catch {
    return {
      violations: [],
      suggestions: [],
      rawResponse: content
    }
  }
}
