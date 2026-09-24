export const SESSION_COOKIE_NAME = 'packcheck_session'

export interface SessionCookieOptions {
  maxAgeSeconds: number
  secure: boolean
}

export function parseSessionCookie(header: string | undefined): string | undefined {
  if (!header) return undefined
  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    if (part.slice(0, separator).trim() !== SESSION_COOKIE_NAME) continue
    const value = part.slice(separator + 1).trim()
    return value || undefined
  }
  return undefined
}

// Path=/api keeps the credential off any future non-/api route on the same host. SameSite=Lax is
// enough because every state-changing endpoint here is POST/PATCH/PUT, which Lax omits cross-site.
export function serializeSessionCookie(token: string, { maxAgeSeconds, secure }: SessionCookieOptions): string {
  return [
    `${SESSION_COOKIE_NAME}=${token}`,
    'HttpOnly',
    'Path=/api',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ')
}

export function clearedSessionCookie(secure: boolean): string {
  return serializeSessionCookie('', { maxAgeSeconds: 0, secure })
}
