export interface ApiConfig {
  port: number
  databaseUrl: string
  internalOrganizationId?: string
  internalUserId?: string
  auditStorageDir?: string
}

export interface AiEnvironmentConfig {
  baseUrl: string
  model: string
  apiKey: string
  customInstructions: string
  thinkingMode?: 'disabled' | 'enabled'
}

type ApiEnvironment = Readonly<Record<string, string | undefined>>

const DEFAULT_API_PORT = 4310
const DEFAULT_CORS_ORIGIN = 'http://localhost:5173'
export const DEFAULT_INTERNAL_ORGANIZATION_ID = '00000000-0000-0000-0000-000000000001'
export const DEFAULT_INTERNAL_USER_ID = '00000000-0000-0000-0000-000000000002'

export function loadApiConfig(env: ApiEnvironment): ApiConfig {
  const databaseUrl = env.DATABASE_URL?.trim()
  if (!databaseUrl) {
    throw new Error('DATABASE_URL must be configured')
  }

  const rawPort = env.API_PORT ?? String(DEFAULT_API_PORT)
  const port = Number(rawPort)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('API_PORT must be an integer between 1 and 65535')
  }

  return {
    port,
    databaseUrl,
    internalOrganizationId: env.INTERNAL_ORGANIZATION_ID?.trim() || DEFAULT_INTERNAL_ORGANIZATION_ID,
    internalUserId: env.INTERNAL_USER_ID?.trim() || DEFAULT_INTERNAL_USER_ID,
    auditStorageDir: env.AUDIT_STORAGE_DIR?.trim() || './data/audit-images',
  }
}

export function loadAiConfig(env: ApiEnvironment): AiEnvironmentConfig {
  const rawThinkingMode = env.AI_THINKING_MODE?.trim().toLowerCase()
  if (rawThinkingMode && rawThinkingMode !== 'unset' && rawThinkingMode !== 'disabled' && rawThinkingMode !== 'enabled') throw new Error('AI_THINKING_MODE must be disabled, enabled, or unset')
  return {
    baseUrl: env.AI_BASE_URL?.trim() || 'https://api.deepseek.com/v1',
    model: env.AI_MODEL?.trim() || 'deepseek-v4-flash-vision-exp',
    apiKey: env.AI_API_KEY?.trim() || '',
    customInstructions: env.AI_CUSTOM_INSTRUCTIONS?.trim() || '',
    ...(rawThinkingMode === 'disabled' || rawThinkingMode === 'enabled' ? { thinkingMode: rawThinkingMode } : {}),
  }
}

export function loadCorsOrigin(env: ApiEnvironment): string {
  return env.CORS_ORIGIN?.trim() || DEFAULT_CORS_ORIGIN
}
