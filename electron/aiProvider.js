function providerUrl(baseUrl) {
  return `${baseUrl.replace(/\/$/, '')}/chat/completions`
}

function createAiProviderClient(fetchImpl = fetch, requestTimeoutMs = 30_000) {
  async function withTimeout(operation) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMs)
    try {
      return await operation(controller.signal)
    } finally {
      clearTimeout(timeout)
    }
  }

  async function testConnection(apiConfig) {
    const { baseUrl, apiKey, model } = apiConfig
    try {
      return await withTimeout(async signal => {
        const response = await fetchImpl(providerUrl(baseUrl), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
          body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with OK.' }], temperature: 0, max_tokens: 10 }),
          signal
        })
        if (response.status === 401 || response.status === 403) return { success: false, error: 'authentication_error' }
        if (response.status === 402 || response.status === 429) return { success: false, error: 'quota_error' }
        if (response.status === 408 || response.status === 504) return { success: false, error: 'timeout_error' }
        if (!response.ok) return { success: false, error: 'request_error' }
        let data
        try { data = await response.json() } catch { return { success: false, error: 'parse_error' } }
        if (!Array.isArray(data.choices) || data.choices.length === 0) return { success: false, error: 'empty_response' }
        return { success: true, apiKeyValid: true, providerReachable: true }
      })
    } catch (error) {
      return { success: false, error: error?.name === 'AbortError' ? 'timeout_error' : 'request_error' }
    }
  }

  async function performAudit(imageBase64, apiConfig, mimeType = 'image/png') {
    const { baseUrl, apiKey, model, prompt } = apiConfig
    if (!apiKey) throw new Error('未配置 API Key，请在设置中填写')
    if (!prompt || !prompt.trim()) throw new Error('审核 Prompt 不能为空，请在设置中填写')

    try {
      return await withTimeout(async signal => {
        const response = await fetchImpl(providerUrl(baseUrl), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } }
            ] }],
            temperature: 0.3,
            max_tokens: 2000
          }),
          signal
        })
        if (response.status === 401 || response.status === 403) throw new Error('authentication_error')
        if (response.status === 402 || response.status === 429) throw new Error('quota_error')
        if (response.status === 408 || response.status === 504) throw new Error('timeout_error')
        if (response.status === 400) {
          const body = await response.text()
          if (/does not support image|image.+not supported|vision.+not supported/i.test(body)) throw new Error('vision_model_required')
        }
        if (!response.ok) throw new Error('request_error')
        let data
        try { data = await response.json() } catch { throw new Error('parse_error') }
        const content = data.choices?.[0]?.message?.content
        if (!content) throw new Error('empty_response')
        try { return JSON.parse(content) } catch { return { violations: [], suggestions: [], rawResponse: content } }
      })
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error('timeout_error')
      throw error
    }
  }

  return { testConnection, performAudit }
}

module.exports = { createAiProviderClient }
