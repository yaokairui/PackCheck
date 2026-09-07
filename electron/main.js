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

ipcMain.handle('audit-image', async (event, imageBase64) => {
  try {
    const result = await performAudit(imageBase64)
    return { success: true, data: result }
  } catch (error) {
    return { success: false, error: error.message }
  }
})

async function performAudit(imageBase64) {
  const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY

  if (!DEEPSEEK_API_KEY) {
    throw new Error('未配置 DeepSeek API Key，请在环境变量中设置 DEEPSEEK_API_KEY')
  }

  const prompt = `你是大健康行业产品包装合规审核专家。请审核图片中的包装文字，检查：

**必查项（违规必须标出）：**
1. 广告法禁用词：国家级、最高级、最佳、第一、唯一、顶级、极致、绝对化用语
2. 虚假宣传：治疗、治愈、根治、彻底、立竿见影等医疗承诺
3. 医疗器械违规：未标注注册证号、生产许可证号、执行标准
4. 功效夸大：包治百病、药到病除、无效退款等

**建议项（优化建议）：**
1. 用词优化：更专业、更准确的表达
2. 排版建议：信息层级、可读性改进
3. 合规加分项：添加必要的安全提示、使用说明

请按以下 JSON 格式返回：
{
  "violations": [
    {"type": "必查项-广告法", "text": "原文", "issue": "问题描述", "suggestion": "建议替换为"}
  ],
  "suggestions": [
    {"type": "建议项-用词优化", "text": "原文", "suggestion": "优化建议"}
  ],
  "correctedText": "完整修正后的文本（可选）"
}`

  const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
    },
    body: JSON.stringify({
      model: 'deepseek-v4-flash-vision-exp',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } }
          ]
        }
      ],
      temperature: 0.3,
      max_tokens: 2000
    })
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`DeepSeek API 调用失败: ${response.status} ${error}`)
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
