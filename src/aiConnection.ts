import type { AiConnectionConfig } from './aiConfigValidation.ts'

export type AiConnectionError = 'authentication_error' | 'quota_error' | 'timeout_error' | 'empty_response' | 'parse_error' | 'request_error'
export type AiConnectionResult =
  | { success: true; apiKeyValid: true; providerReachable: true }
  | { success: false; error: AiConnectionError }

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export function providerErrorFromStatus(status: number): AiConnectionError {
  if (status === 401 || status === 403) return 'authentication_error'
  if (status === 402 || status === 429) return 'quota_error'
  if (status === 408 || status === 504) return 'timeout_error'
  return 'request_error'
}

export async function testAiConnection(config: AiConnectionConfig, fetchImpl: FetchLike = fetch): Promise<AiConnectionResult> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10_000)
  try {
    const response = await fetchImpl(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        temperature: 0,
        max_tokens: 10,
      }),
      signal: controller.signal,
    })
    if (!response.ok) return { success: false, error: providerErrorFromStatus(response.status) }
    let payload: { choices?: Array<{ message?: { content?: unknown } }> }
    try { payload = await response.json() } catch { return { success: false, error: 'parse_error' } }
    if (!Array.isArray(payload.choices) || payload.choices.length === 0) return { success: false, error: 'empty_response' }
    return { success: true, apiKeyValid: true, providerReachable: true }
  } catch (error) {
    return { success: false, error: error instanceof DOMException && error.name === 'AbortError' ? 'timeout_error' : 'request_error' }
  } finally {
    clearTimeout(timeout)
  }
}

export function testConfiguredAiConnection(config: AiConnectionConfig): Promise<AiConnectionResult> {
  const electronApi = (window as Window & { electronAPI?: { testAiConnection?: (value: AiConnectionConfig) => Promise<AiConnectionResult> } }).electronAPI
  if (electronApi?.testAiConnection) return electronApi.testAiConnection(config)
  return testAiConnection(config)
}
