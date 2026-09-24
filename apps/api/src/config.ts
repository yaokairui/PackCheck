export interface ApiConfig {
  port: number
  databaseUrl: string
  internalOrganizationId?: string
  seedAdminUserId?: string
  auditStorageDir?: string
  sessionTtlDays?: number
  cookieSecure?: boolean
  bootstrapAdmin?: { email: string; password: string; displayName?: string }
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
export const DEFAULT_SESSION_TTL_DAYS = 14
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

  const rawTtl = env.SESSION_TTL_DAYS?.trim() || String(DEFAULT_SESSION_TTL_DAYS)
  const sessionTtlDays = Number(rawTtl)
  if (!Number.isInteger(sessionTtlDays) || sessionTtlDays < 1 || sessionTtlDays > 180) {
    throw new Error('SESSION_TTL_DAYS must be an integer between 1 and 180')
  }

  const bootstrapEmail = env.BOOTSTRAP_ADMIN_EMAIL?.trim()
  const bootstrapPassword = env.BOOTSTRAP_ADMIN_PASSWORD
  const bootstrapDisplayName = env.BOOTSTRAP_ADMIN_NAME?.trim()

  return {
    port,
    databaseUrl,
    internalOrganizationId: env.INTERNAL_ORGANIZATION_ID?.trim() || DEFAULT_INTERNAL_ORGANIZATION_ID,
    seedAdminUserId: env.INTERNAL_USER_ID?.trim() || DEFAULT_INTERNAL_USER_ID,
    auditStorageDir: env.AUDIT_STORAGE_DIR?.trim() || './data/audit-images',
    sessionTtlDays,
    // The deployed host is HTTPS, so Secure is the safe default; local http dev sets COOKIE_SECURE=false,
    // because a Secure cookie is silently dropped over http and would look like a broken login.
    cookieSecure: env.COOKIE_SECURE?.trim().toLowerCase() !== 'false',
    ...(bootstrapEmail && bootstrapPassword ? { bootstrapAdmin: { email: bootstrapEmail, password: bootstrapPassword, ...(bootstrapDisplayName ? { displayName: bootstrapDisplayName } : {}) } } : {}),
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
