import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import { createHash } from 'node:crypto'

import type { AiConnectionTestResponse, ServerAuditInput, ServerAuditResponse, AuditExtractionInput, AuditReviewInput } from './auditService.ts'
import type { AuditExtraction } from './auditExtraction.ts'
import type { AuditResult } from '../../../src/auditResult.ts'
import type { AuditTaskInput as StoredAuditTaskInput } from './auditHistory.ts'
import { AUDIT_FEEDBACK_ERROR_TYPES, type AuditFeedbackStore } from './auditFeedback.ts'
import type { AuditHistoryListOptions, AuditHistoryStatusFilter, AuditTaskHistoryListOptions, AuditTaskHistoryStatusFilter, AuditHistoryStore } from './auditHistory.ts'
import type { RuleInput, RulePatch, RuleStore } from './rules.ts'
import { readAuditImage, storeAuditImage } from './auditImageStorage.ts'
import { setExtractionContentFingerprint } from './auditFieldValidation.ts'
import { normalizeEmail } from './accounts.ts'
import { clearedSessionCookie, parseSessionCookie, serializeSessionCookie } from './cookie.ts'
import { registerAuthGuard, requireAuth, scopeFor } from './auth.ts'
import type { AppAuthDependencies } from './auth.ts'
import type { InviteListItem } from './inviteCodes.ts'
import type { RateLimiter } from './rateLimit.ts'

export const MAX_AUDIT_IMAGE_BYTES = 30 * 1024 * 1024
export const MAX_IMAGE_BASE64_LENGTH = Math.ceil(MAX_AUDIT_IMAGE_BYTES / 3) * 4
export const MAX_BODY_LENGTH = 48 * 1024 * 1024
export const MAX_AUDIT_TASK_FILES = 12
const DEFAULT_CORS_ORIGIN = 'http://localhost:5173'
const PACKAGED_ELECTRON_ORIGIN = 'null'

function detectedImageMimeType(imageBase64: string): string | undefined {
  const header = Buffer.from(imageBase64.slice(0, 24), 'base64')
  if (header.length >= 8 &&
    header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47 &&
    header[4] === 0x0d && header[5] === 0x0a && header[6] === 0x1a && header[7] === 0x0a) return 'image/png'
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'image/jpeg'
  if (header.length >= 6 &&
    header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46 &&
    ((header[3] === 0x38 && header[4] === 0x37 && header[5] === 0x61) ||
      (header[3] === 0x38 && header[4] === 0x39 && header[5] === 0x61))) return 'image/gif'
  if (header.length >= 12 &&
    header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 &&
    header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50) return 'image/webp'
  return undefined
}

function validateTaskFile(value: unknown): { imageBase64: string; mimeType: string; originalFilename: string; detectedMimeType: string; fileSize: number; contentFingerprint: string } | undefined {
  if (!value || typeof value !== 'object') return undefined
  const file = value as Record<string, unknown>
  const imageBase64 = typeof file.imageBase64 === 'string' ? file.imageBase64.trim() : ''
  const mimeType = typeof file.mimeType === 'string' ? file.mimeType.trim().toLowerCase() : ''
  if (!imageBase64 || imageBase64.length > MAX_IMAGE_BASE64_LENGTH || imageBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) return undefined
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(mimeType)) return undefined
  const detected = detectedImageMimeType(imageBase64)
  if (!detected) return undefined
  const contentFingerprint = createHash('sha256').update(Buffer.from(imageBase64, 'base64')).digest('hex')
  return { imageBase64, mimeType, detectedMimeType: detected, originalFilename: typeof file.originalFilename === 'string' && file.originalFilename.trim() ? file.originalFilename.trim().slice(0, 255) : '未命名文件', fileSize: Math.floor((imageBase64.length * 3) / 4) - (imageBase64.endsWith('==') ? 2 : imageBase64.endsWith('=') ? 1 : 0), contentFingerprint }
}

export interface AuditService {
  audit(input: ServerAuditInput): Promise<ServerAuditResponse>
  extractAuditImage?: (input: AuditExtractionInput) => Promise<AuditExtraction>
  reviewAuditExtractions?: (input: AuditReviewInput) => Promise<AuditResult>
  testConnection?: () => Promise<AiConnectionTestResponse>
}

export interface AppDependencies {
  checkDatabase: () => Promise<boolean>
  closeDatabase?: () => Promise<void>
  audit?: AuditService
  history?: AuditHistoryStore
  feedback?: AuditFeedbackStore
  rules?: RuleStore
  corsOrigin?: string
  auditStorageDir?: string
  auth: AppAuthDependencies
  /** Shared across login and register; falls back to a permissive limiter for tests. */
  loginLimiter?: RateLimiter
}

const PUBLIC_USER_FIELDS = (user: { id: string; email: string; displayName: string; role: string; status: string; lastLoginAt?: string; createdAt?: string }) => ({
  id: user.id,
  email: user.email,
  displayName: user.displayName,
  role: user.role,
  status: user.status,
  ...(user.lastLoginAt ? { lastLoginAt: user.lastLoginAt } : {}),
  ...(user.createdAt ? { createdAt: user.createdAt } : {}),
})

const PUBLIC_INVITE_FIELDS = (invite: InviteListItem): InviteListItem => ({
  id: invite.id,
  ...(invite.label ? { label: invite.label } : {}),
  role: invite.role,
  state: invite.state,
  ...(invite.usedByEmail ? { usedByEmail: invite.usedByEmail } : {}),
  createdAt: invite.createdAt,
  ...(invite.expiresAt ? { expiresAt: invite.expiresAt } : {}),
})

export async function createApp(deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: MAX_BODY_LENGTH })
  const configuredOrigins = (deps.corsOrigin?.split(',') ?? [DEFAULT_CORS_ORIGIN])
    .map(origin => origin.trim())
    .filter(Boolean)
  const corsOrigins = new Set([...configuredOrigins, PACKAGED_ELECTRON_ORIGIN])

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin
    if (origin && !corsOrigins.has(origin)) {
      return reply.code(403).send({ success: false, error: 'CORS origin denied' })
    }

    if (origin) {
      reply.header('Access-Control-Allow-Origin', origin)
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, OPTIONS')
      reply.header('Access-Control-Allow-Headers', 'Content-Type')
      reply.header('Vary', 'Origin')
    }

    if (request.method === 'OPTIONS' && request.url.startsWith('/api/')) {
      if (!origin) {
        return reply.code(403).send({ success: false, error: 'CORS origin denied' })
      }
      return reply.code(204).send()
    }
  })

  // Registered after CORS so a mismatched Origin is still rejected first, and before every route so
  // nothing depends on a handler remembering to check.
  registerAuthGuard(app, deps.auth)

  const sessionCookie = (token: string) => serializeSessionCookie(token, {
    maxAgeSeconds: Math.floor(deps.auth.ttlMs / 1000),
    secure: deps.auth.cookieSecure,
  })
  const loginTooFast = (request: FastifyRequest, email: string) =>
    Boolean(deps.loginLimiter && !deps.loginLimiter.check(`${request.ip}:${email.toLowerCase()}`))

  app.post('/api/auth/register', { config: { access: 'public' } }, async (request, reply) => {
    const body = request.body
    if (!body || typeof body !== 'object') return reply.code(400).send({ success: false, error: '请填写邀请码、邮箱和密码' })
    const input = body as Record<string, unknown>
    const inviteCode = typeof input.inviteCode === 'string' ? input.inviteCode.trim() : ''
    const email = typeof input.email === 'string' ? normalizeEmail(input.email) : ''
    const password = typeof input.password === 'string' ? input.password : ''
    if (!inviteCode || inviteCode.length > 64 || !email || email.length > 254) return reply.code(400).send({ success: false, error: '请填写邀请码、邮箱和密码' })
    const policyProblem = deps.auth.passwords.policy(password, email)
    if (policyProblem) return reply.code(400).send({ success: false, error: policyProblem })
    if (loginTooFast(request, email)) return reply.code(429).send({ success: false, error: '尝试过于频繁，请稍后再试' })

    const displayName = typeof input.displayName === 'string' && input.displayName.trim()
      ? input.displayName.trim().slice(0, 100)
      : email.split('@')[0]
    const passwordHash = await deps.auth.passwords.hash(password)
    const result = await deps.auth.accounts.register({ inviteCode, email, displayName, passwordHash })
    // Used, revoked and expired all collapse to one message so the endpoint cannot be used to probe
    // which codes are still live.
    if (result.kind === 'code-unavailable') return reply.code(410).send({ success: false, error: '邀请码无效或已被使用' })
    if (result.kind === 'email-taken') return reply.code(409).send({ success: false, error: '该邮箱已注册' })

    const session = await deps.auth.sessions.create({ organizationId: result.organizationId, userId: result.user.id })
    return reply.code(201).header('set-cookie', sessionCookie(session.token))
      .send({ success: true, data: { user: PUBLIC_USER_FIELDS(result.user) } })
  })

  app.post('/api/auth/login', { config: { access: 'public' } }, async (request, reply) => {
    const body = request.body
    if (!body || typeof body !== 'object') return reply.code(400).send({ success: false, error: '请输入邮箱和密码' })
    const input = body as Record<string, unknown>
    const email = typeof input.email === 'string' ? normalizeEmail(input.email) : ''
    const password = typeof input.password === 'string' ? input.password : ''
    if (!email || email.length > 254 || !password || password.length > 400) return reply.code(400).send({ success: false, error: '请输入邮箱和密码' })
    if (loginTooFast(request, email)) return reply.code(429).send({ success: false, error: '尝试过于频繁，请稍后再试' })

    const record = await deps.auth.accounts.findForLogin(email)
    // An unknown address still pays for one derivation, so response time does not reveal which
    // emails exist, and both failures return a byte-identical body.
    if (!record) {
      await deps.auth.passwords.verifyWithDummy(password)
      return reply.code(401).send({ success: false, error: '邮箱或密码不正确' })
    }
    if (!await deps.auth.passwords.verify(password, record.passwordHash)) {
      return reply.code(401).send({ success: false, error: '邮箱或密码不正确' })
    }
    if (record.status !== 'active') return reply.code(403).send({ success: false, error: '账号已被停用' })

    const session = await deps.auth.sessions.create({ organizationId: record.organizationId, userId: record.userId })
    await deps.auth.sessions.markLogin(record.userId)
    return reply.code(200).header('set-cookie', sessionCookie(session.token)).send({
      success: true,
      data: { user: { id: record.userId, email: record.email, displayName: record.displayName, role: record.role, status: record.status } },
    })
  })

  // Public by declaration, but resolves the session itself so a cold start gets our 401 shape rather
  // than the guard's, and the SPA can tell "not logged in" apart from "request failed".
  app.get('/api/auth/me', { config: { access: 'public' } }, async (request, reply) => {
    const token = parseSessionCookie(request.headers.cookie)
    const session = token ? await deps.auth.sessions.lookup(token) : undefined
    if (!session) return reply.code(401).send({ success: false, error: '请先登录' })
    if (session.status !== 'active') return reply.code(403).send({ success: false, error: '账号已被停用' })
    const user = await deps.auth.accounts.findById(session.userId)
    if (!user) return reply.code(401).send({ success: false, error: '请先登录' })
    return reply.code(200).send({ success: true, data: { user: PUBLIC_USER_FIELDS(user) } })
  })

  app.post('/api/auth/logout', { config: { access: 'public' } }, async (request, reply) => {
    const token = parseSessionCookie(request.headers.cookie)
    if (token) await deps.auth.sessions.revokeByToken(token)
    return reply.code(204).header('set-cookie', clearedSessionCookie(deps.auth.cookieSecure)).send()
  })

  app.post('/api/auth/password', async (request, reply) => {
    const auth = requireAuth(request)
    const input = (request.body ?? {}) as Record<string, unknown>
    const currentPassword = typeof input.currentPassword === 'string' ? input.currentPassword : ''
    const newPassword = typeof input.newPassword === 'string' ? input.newPassword : ''
    if (!currentPassword || !newPassword) return reply.code(400).send({ success: false, error: '请输入当前密码和新密码' })

    const user = await deps.auth.accounts.findById(auth.userId)
    const credential = await deps.auth.accounts.getCredential(auth.userId)
    if (!user || !credential) return reply.code(401).send({ success: false, error: '请先登录' })
    if (!await deps.auth.passwords.verify(currentPassword, credential.passwordHash)) {
      return reply.code(400).send({ success: false, error: '当前密码不正确' })
    }
    const policyProblem = deps.auth.passwords.policy(newPassword, user.email)
    if (policyProblem) return reply.code(400).send({ success: false, error: policyProblem })

    await deps.auth.accounts.updatePassword(user.id, await deps.auth.passwords.hash(newPassword))
    // Other devices are dropped, but this request keeps its own session so the user is not bounced.
    const current = parseSessionCookie(request.headers.cookie)
    const currentSession = current ? await deps.auth.sessions.lookup(current) : undefined
    await deps.auth.sessions.revokeForUser(user.id, currentSession?.sessionId)
    return reply.code(204).send()
  })

  app.get('/api/admin/invites', { config: { access: 'admin' } }, async (_request, reply) => {
    const items = (await deps.auth.invites.list()).map(PUBLIC_INVITE_FIELDS)
    return reply.code(200).send({ success: true, data: { items } })
  })

  app.post('/api/admin/invites', { config: { access: 'admin' } }, async (request, reply) => {
    const auth = requireAuth(request)
    const input = (request.body ?? {}) as Record<string, unknown>
    const role = input.role === 'admin' ? 'admin' : 'member'
    const label = typeof input.label === 'string' ? input.label.trim().slice(0, 100) : ''
    const rawExpiry = input.expiresInDays
    const expiresInDays = rawExpiry === undefined || rawExpiry === null || rawExpiry === '' ? undefined : Number(rawExpiry)
    if (expiresInDays !== undefined && (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 365)) {
      return reply.code(400).send({ success: false, error: '有效期必须是 1 到 365 天之间的整数' })
    }
    // The plaintext code is returned exactly once here; it is not disclosed by the list endpoint.
    const created = await deps.auth.invites.create({ label, role, ...(expiresInDays ? { expiresInDays } : {}), createdBy: auth.userId })
    return reply.code(201).send({ success: true, data: created })
  })

  app.post('/api/admin/invites/:id/revoke', { config: { access: 'admin' } }, async (request, reply) => {
    const { id } = request.params as { id?: string }
    if (!id || id.length > 100) return reply.code(400).send({ success: false, error: 'Invalid invite id' })
    const outcome = await deps.auth.invites.revoke(id)
    if (outcome === 'missing') return reply.code(404).send({ success: false, error: '邀请码不存在' })
    if (outcome === 'unavailable') return reply.code(409).send({ success: false, error: '该邀请码已被使用，无法撤销' })
    return reply.code(204).send()
  })

  app.get('/api/admin/users', { config: { access: 'admin' } }, async (_request, reply) => {
    return reply.code(200).send({ success: true, data: { items: (await deps.auth.accounts.listUsers()).map(PUBLIC_USER_FIELDS) } })
  })

  app.patch('/api/admin/users/:id', { config: { access: 'admin' } }, async (request, reply) => {
    const auth = requireAuth(request)
    const { id } = request.params as { id?: string }
    if (!id || id.length > 100) return reply.code(400).send({ success: false, error: 'Invalid user id' })
    const input = (request.body ?? {}) as Record<string, unknown>
    const status = input.status
    const role = input.role
    if (status !== undefined && status !== 'active' && status !== 'disabled') return reply.code(400).send({ success: false, error: 'Invalid user status' })
    if (role !== undefined && role !== 'admin' && role !== 'member') return reply.code(400).send({ success: false, error: 'Invalid user role' })
    if (status === undefined && role === undefined) return reply.code(400).send({ success: false, error: '没有需要修改的内容' })
    if (id === auth.userId && (status === 'disabled' || role === 'member')) {
      return reply.code(400).send({ success: false, error: '不能停用或降级自己的账号' })
    }

    const updated = await deps.auth.accounts.updateUser(id, {
      ...(status !== undefined ? { status: status as 'active' | 'disabled' } : {}),
      ...(role !== undefined ? { role: role as 'admin' | 'member' } : {}),
    })
    if (!updated) return reply.code(404).send({ success: false, error: '账号不存在' })
    // A live cookie would otherwise keep the old role or a disabled account working for the full TTL.
    await deps.auth.sessions.revokeForUser(id)
    return reply.code(200).send({ success: true, data: PUBLIC_USER_FIELDS(updated) })
  })

  app.get('/api/health', { config: { access: 'public' } }, async (_request, reply) => {
    try {
      const healthy = await deps.checkDatabase()
      if (healthy) {
        return reply.code(200).send({ status: 'ok', database: 'ok' })
      }
    } catch {
      // A failed database check is represented by the degraded response below.
    }

    return reply.code(503).send({ status: 'degraded', database: 'error' })
  })

  app.post('/api/ai/test', { config: { access: 'admin' } }, async (_request, reply) => {
    if (!deps.audit?.testConnection) return reply.code(503).send({ success: false, error: 'request_error' })
    const result = await deps.audit.testConnection()
    return reply.code(result.success ? 200 : 502).send(result)
  })

  // The rule library is the company's compliance know-how, so it is admin-only end to end. Audits
  // still apply it: the prompt is assembled server-side from rules.list() without the client reading it.
  app.get('/api/rules', { config: { access: 'admin' } }, async (_request, reply) => {
    if (!deps.rules) return reply.code(503).send({ success: false, error: 'Rule store unavailable' })
    return reply.code(200).send({ success: true, data: { items: await deps.rules.list() } })
  })

  app.post('/api/rules', { config: { access: 'admin' } }, async (request, reply) => {
    if (!deps.rules) return reply.code(503).send({ success: false, error: 'Rule store unavailable' })
    const body = request.body
    if (!body || typeof body !== 'object') return reply.code(400).send({ success: false, error: 'Invalid rule input' })
    const input = body as Partial<RuleInput>
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const instruction = typeof input.instruction === 'string' ? input.instruction.trim() : ''
    if (!name || !instruction || (input.severity !== 'required' && input.severity !== 'suggestion')) {
      return reply.code(400).send({ success: false, error: 'Rule name, instruction and severity are required' })
    }
    const rule = await deps.rules.create({ name, instruction, severity: input.severity, enabled: input.enabled !== false, builtin: false })
    return reply.code(201).send({ success: true, data: rule })
  })

  app.patch('/api/rules/:id', { config: { access: 'admin' } }, async (request, reply) => {
    if (!deps.rules) return reply.code(503).send({ success: false, error: 'Rule store unavailable' })
    const { id } = request.params as { id?: string }
    if (!id || id.length > 200) return reply.code(400).send({ success: false, error: 'Invalid rule id' })
    const body = request.body
    if (!body || typeof body !== 'object') return reply.code(400).send({ success: false, error: 'Invalid rule input' })
    const input = body as Partial<RulePatch>
    if (!Number.isInteger(input.version) || Number(input.version) < 1) {
      return reply.code(400).send({ success: false, error: 'Rule version is required' })
    }
    const patch: RulePatch = { version: Number(input.version) }
    if (input.name !== undefined) {
      if (typeof input.name !== 'string' || !input.name.trim()) return reply.code(400).send({ success: false, error: 'Rule name cannot be empty' })
      patch.name = input.name.trim()
    }
    if (input.instruction !== undefined) {
      if (typeof input.instruction !== 'string' || !input.instruction.trim()) return reply.code(400).send({ success: false, error: 'Rule instruction cannot be empty' })
      patch.instruction = input.instruction.trim()
    }
    if (input.severity !== undefined) {
      if (input.severity !== 'required' && input.severity !== 'suggestion') return reply.code(400).send({ success: false, error: 'Invalid rule severity' })
      patch.severity = input.severity
    }
    if (input.enabled !== undefined) {
      if (typeof input.enabled !== 'boolean') return reply.code(400).send({ success: false, error: 'Rule enabled must be boolean' })
      patch.enabled = input.enabled
    }
    const updated = await deps.rules.update(id, patch)
    if (updated && 'conflict' in updated) return reply.code(409).send({ success: false, error: 'Rule was changed by another user' })
    if (!updated) return reply.code(404).send({ success: false, error: 'Rule not found' })
    return reply.code(200).send({ success: true, data: updated })
  })

  app.post('/api/audits', async (request, reply) => {
    // Captured once so the background continuation records the task under the user who asked for it.
    const scope = scopeFor(requireAuth(request), false)
    const body = request.body
    if (!body || typeof body !== 'object') {
      return reply.code(400).send({ success: false, error: 'Invalid audit input' })
    }

    const input = body as Partial<ServerAuditInput>
    if ('auditMode' in body || 'referenceFiles' in body || 'packageFiles' in body) {
      const task = body as Partial<StoredAuditTaskInput> & { referenceFiles?: unknown; packageFiles?: unknown }
      const auditMode = task.auditMode
      const salesChannel = task.salesChannel ?? 'unspecified'
      if (auditMode !== 'document' && auditMode !== 'comparison') return reply.code(400).send({ success: false, error: 'Invalid audit mode' })
      if (salesChannel !== 'online' && salesChannel !== 'offline' && salesChannel !== 'unspecified') return reply.code(400).send({ success: false, error: 'Invalid sales channel' })
      const references = Array.isArray(task.referenceFiles) ? task.referenceFiles : []
      const packages = Array.isArray(task.packageFiles) ? task.packageFiles : []
      if (references.length < 1 || (auditMode === 'comparison' && packages.length < 1)) return reply.code(400).send({ success: false, error: auditMode === 'comparison' ? 'Comparison audits require reference and package files' : 'Document audits require a reference file' })
      if (references.length + packages.length > MAX_AUDIT_TASK_FILES) return reply.code(413).send({ success: false, error: 'Too many audit files' })
      if (typeof task.productName === 'string' && task.productName.trim().length > 200) return reply.code(400).send({ success: false, error: 'Product name is too long' })
      if (typeof task.customerName === 'string' && task.customerName.trim().length > 200) return reply.code(400).send({ success: false, error: 'Customer name is too long' })
      const validated = [...references.map(file => ({ file, inputRole: 'reference' as const })), ...packages.map(file => ({ file, inputRole: 'package' as const }))].map(item => ({ ...item, validated: validateTaskFile(item.file) }))
      if (validated.some(item => !item.validated)) return reply.code(400).send({ success: false, error: 'Invalid audit file' })
      const files = validated.map(item => ({ originalFilename: item.validated!.originalFilename, mediaType: item.validated!.detectedMimeType, fileSize: item.validated!.fileSize, inputRole: item.inputRole }))
      const productName = typeof task.productName === 'string' ? task.productName.trim() || undefined : undefined
      const customerName = typeof task.customerName === 'string' ? task.customerName.trim() || undefined : undefined
      if (!deps.audit?.extractAuditImage || !deps.audit.reviewAuditExtractions || !deps.history?.recordTask || !deps.history.markTaskProcessing || !deps.history.markItemProcessing || !deps.history.saveItemExtraction || !deps.history.completeTask || !deps.history.failTask || !deps.history.failTaskAndRemainingItems) return reply.code(503).send({ success: false, error: 'Audit task processing unavailable' })
      const auditService = deps.audit!
      const historyStore = deps.history!
      const extractAuditImage = auditService.extractAuditImage!
      const reviewAuditExtractions = auditService.reviewAuditExtractions!
      const recordTask = historyStore.recordTask!
      const markTaskProcessing = historyStore.markTaskProcessing!
      const markItemProcessing = historyStore.markItemProcessing!
      const saveItemExtraction = historyStore.saveItemExtraction!
      const completeTask = historyStore.completeTask!
      const failTask = historyStore.failTask!
      const failTaskAndRemainingItems = historyStore.failTaskAndRemainingItems!
      let history: Awaited<ReturnType<NonNullable<typeof deps.history.recordTask>>>
      try {
        const storedFiles = deps.auditStorageDir ? await Promise.all(validated.map(async (item, index) => ({ ...files[index], ...(await storeAuditImage(deps.auditStorageDir!, Buffer.from(item.validated!.imageBase64, 'base64'))) }))) : files
        history = await recordTask({ auditMode, productName, customerName, salesChannel, files: storedFiles, response: { success: true, data: {} } }, scope)
      } catch { return reply.code(500).send({ success: false, error: 'Audit task persistence failed' }) }
      void (async () => {
        try {
        await markTaskProcessing(history.batchId, scope)
        const extractions: AuditExtraction[] = []
        for (const identity of history.items) {
          const item = validated[identity.inputIndex]
          if (!item || item.inputRole !== identity.inputRole) throw new Error('task_input_mapping_error')
          await markItemProcessing(identity.id, scope)
          try {
            const extraction = await extractAuditImage({ imageBase64: item.validated!.imageBase64, mimeType: item.validated!.detectedMimeType, originalFilename: item.validated!.originalFilename, role: identity.inputRole })
            setExtractionContentFingerprint(extraction, item.validated!.contentFingerprint)
            await saveItemExtraction(identity.id, extraction, scope)
            extractions.push(extraction)
          } catch (error) {
            const safeError = error instanceof Error ? error.message : 'request_error'
            await failTaskAndRemainingItems(history.batchId, identity.id, safeError, scope)
            return
          }
        }
        try {
          await historyStore.setTaskReview?.(history.batchId, scope)
          const result = await reviewAuditExtractions({ auditMode, productName, customerName, salesChannel, extractions })
          if (result.overallStatus !== 'passed' && result.overallStatus !== 'needs_review' && result.overallStatus !== 'blocked') throw new Error('audit_result_parse_error')
          await completeTask(history.batchId, result, result.overallStatus, scope)
          return
        } catch (error) {
          await failTask(history.batchId, error instanceof Error ? error.message : 'audit_result_parse_error', scope)
          return
        }
      } catch (error) {
        try { await failTask(history.batchId, 'internal_error', scope) } catch { /* Preserve the safe HTTP response. */ }
        return
      }
      })()
      return reply.code(202).send({ success: true, batchId: history.batchId, status: 'pending', fileCount: files.length })
    }
    const imageBase64 = typeof input.imageBase64 === 'string' ? input.imageBase64.trim() : ''
    const mimeType = typeof input.mimeType === 'string' ? input.mimeType.trim().toLowerCase() : ''
    const validBase64 = imageBase64.length > 0 && imageBase64.length <= MAX_IMAGE_BASE64_LENGTH &&
      imageBase64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)
    const validMimeType = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(mimeType)

    if (!validBase64 || !validMimeType) {
      return reply.code(400).send({ success: false, error: 'Invalid audit input' })
    }
    const detectedMimeType = detectedImageMimeType(imageBase64)
    if (!detectedMimeType) {
      return reply.code(400).send({ success: false, error: 'Invalid audit input' })
    }

    const originalFilename = typeof input.originalFilename === 'string' && input.originalFilename.trim()
      ? input.originalFilename.trim().slice(0, 255)
      : '未命名文件'
    const auditInput: ServerAuditInput = {
      imageBase64,
      mimeType: detectedMimeType,
      ...(typeof input.originalFilename === 'string' && input.originalFilename.trim() ? { originalFilename } : {}),
    }
    const result = deps.audit
      ? await deps.audit.audit(auditInput)
      : { success: false, error: 'Audit service unavailable' }

    if (deps.history) {
      try {
        const history = await deps.history.record({
          originalFilename,
          mediaType: detectedMimeType,
          fileSize: Math.floor((imageBase64.length * 3) / 4) - (imageBase64.endsWith('==') ? 2 : imageBase64.endsWith('=') ? 1 : 0),
          response: result,
        }, scope)
        return reply.code(result.success ? 200 : 502).send({ ...result, historyId: history.id })
      } catch {
        return reply.code(500).send({ success: false, error: 'Audit history persistence failed' })
      }
    }

    return reply.code(result.success ? 200 : 502).send(result)
  })

  app.get('/api/audit-tasks', async (request, reply) => {
    if (!deps.history?.listTasks) return reply.code(503).send({ success: false, error: 'Audit task history unavailable' })
    const query = request.query as Record<string, unknown>
    const page = Number(query.page ?? '1'); const pageSize = Number(query.pageSize ?? '20')
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) return reply.code(400).send({ success: false, error: 'Invalid pagination' })
    const search = typeof query.search === 'string' ? query.search.trim() : undefined
    if (search && search.length > 100) return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    const status = (typeof query.status === 'string' ? query.status : 'all') as AuditTaskHistoryStatusFilter
    if (!['all', 'pending', 'processing', 'completed', 'failed'].includes(status)) return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    const taskOptions: AuditTaskHistoryListOptions = { page, pageSize, ...(search ? { search } : {}), status }
    return reply.code(200).send({ success: true, data: await deps.history.listTasks(taskOptions, scopeFor(requireAuth(request), query.scope !== 'mine')) })
  })

  app.get('/api/audit-tasks/:id', async (request, reply) => {
    if (!deps.history?.getTask) return reply.code(503).send({ success: false, error: 'Audit task history unavailable' })
    const { id } = request.params as { id?: string }
    if (!id || id.length > 100) return reply.code(400).send({ success: false, error: 'Invalid audit task id' })
    // By-id access follows the same allowance as the list: a privileged caller may open anyone's task,
    // a member is narrowed to their own and gets 404 rather than 403 so ids do not leak.
    const task = await deps.history.getTask(id, scopeFor(requireAuth(request), true))
    return task ? reply.code(200).send({ success: true, data: task }) : reply.code(404).send({ success: false, error: 'Audit task not found' })
  })

  app.patch('/api/audit-tasks/:id', async (request, reply) => {
    if (!deps.history?.patchTaskDisplayName) return reply.code(503).send({ success: false, error: 'Audit task history unavailable' })
    const { id } = request.params as { id?: string }; const body = request.body
    if (!id || id.length > 100 || !body || typeof body !== 'object') return reply.code(400).send({ success: false, error: 'Invalid audit task input' })
    const input = body as Record<string, unknown>
    if (Object.keys(input).some(key => key !== 'productName')) return reply.code(400).send({ success: false, error: 'Only product name can be edited' })
    if (input.productName !== null && typeof input.productName !== 'string') return reply.code(400).send({ success: false, error: 'Invalid product name' })
    const value = typeof input.productName === 'string' ? input.productName.trim() : null
    if (value && value.length > 200) return reply.code(400).send({ success: false, error: 'Product name is too long' })
    const task = await deps.history.patchTaskDisplayName(id, value || null, scopeFor(requireAuth(request), true))
    return task ? reply.code(200).send({ success: true, data: task }) : reply.code(404).send({ success: false, error: 'Audit task not found' })
  })

  app.get('/api/audit-tasks/:batchId/items/:itemId/:kind', async (request, reply) => {
    if (!deps.history?.getTask || !deps.auditStorageDir) return reply.code(503).send({ success: false, error: 'Audit image storage unavailable' })
    const { batchId, itemId, kind } = request.params as { batchId?: string; itemId?: string; kind?: string }
    if (kind !== 'image' && kind !== 'thumbnail') return reply.code(404).send({ success: false, error: 'Image not found' })
    // Both lookups are scoped, so a leaked image URL is useless without a session that owns the row.
    const scope = scopeFor(requireAuth(request), true)
    const task = await deps.history.getTask(batchId ?? '', scope); const item = task?.items.find(value => value.id === itemId)
    if (!item || !item.imageAvailable) return reply.code(404).send({ success: false, error: 'Image not found' })
    const keys = await deps.history.getImageKeys?.(itemId!, scope)
    const key = kind === 'thumbnail' ? keys?.thumbnailStorageKey : keys?.storageKey
    if (!key) return reply.code(404).send({ success: false, error: 'Image not found' })
    const bytes = await readAuditImage(deps.auditStorageDir, key)
    return bytes ? reply.type(kind === 'thumbnail' ? 'image/jpeg' : item.mediaType).header('Cache-Control', 'private, max-age=3600').send(bytes) : reply.code(404).send({ success: false, error: 'Image not found' })
  })

  app.get('/api/audits', async (request, reply) => {
    if (!deps.history) return reply.code(503).send({ success: false, error: 'Audit history unavailable' })
    const query = request.query as Record<string, unknown>
    const page = Number(query.page ?? '1')
    const pageSize = Number(query.pageSize ?? '20')
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return reply.code(400).send({ success: false, error: 'Invalid pagination' })
    }
    if (query.search !== undefined && typeof query.search !== 'string') {
      return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    }
    if (query.status !== undefined && typeof query.status !== 'string') {
      return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    }
    const search = typeof query.search === 'string' ? query.search.trim() : ''
    const status = (typeof query.status === 'string' ? query.status : 'all') as AuditHistoryStatusFilter
    if (search.length > 100 || !['all', 'completed', 'failed'].includes(status)) {
      return reply.code(400).send({ success: false, error: 'Invalid history filters' })
    }
    const options: AuditHistoryListOptions = { page, pageSize, status }
    if (search) options.search = search
    return reply.code(200).send({ success: true, data: await deps.history.list(options, scopeFor(requireAuth(request), query.scope !== 'mine')) })
  })

  app.get('/api/audits/:id', async (request, reply) => {
    if (!deps.history) return reply.code(503).send({ success: false, error: 'Audit history unavailable' })
    const { id } = request.params as { id?: string }
    if (!id || id.length > 100) return reply.code(400).send({ success: false, error: 'Invalid audit id' })
    const scope = scopeFor(requireAuth(request), true)
    const item = await deps.history.get(id, scope)
    if (!item) return reply.code(404).send({ success: false, error: 'Audit history item not found' })
    const feedback = deps.feedback ? await deps.feedback.get(id, scope) : null
    return reply.code(200).send({ success: true, data: { ...item, feedback } })
  })

  app.put('/api/audits/:id/feedback', async (request, reply) => {
    if (!deps.feedback) return reply.code(503).send({ success: false, error: 'Audit feedback unavailable' })
    const { id } = request.params as { id?: string }
    if (!id || id.length > 100) return reply.code(400).send({ success: false, error: 'Invalid audit id' })
    const body = request.body
    if (!body || typeof body !== 'object') return reply.code(400).send({ success: false, error: 'Invalid feedback input' })
    const input = body as Record<string, unknown>
    if (typeof input.isCorrect !== 'boolean') return reply.code(400).send({ success: false, error: 'Feedback correctness is required' })
    const errorType = input.errorType === null || input.errorType === undefined ? null : input.errorType
    const validErrorType = typeof errorType === 'string' && AUDIT_FEEDBACK_ERROR_TYPES.includes(errorType as never)
    if ((input.isCorrect && errorType !== null) || (!input.isCorrect && !validErrorType)) {
      return reply.code(400).send({ success: false, error: 'Feedback error type is invalid' })
    }
    const comment = input.comment === undefined ? '' : input.comment
    if (typeof comment !== 'string' || comment.length > 2000) {
      return reply.code(400).send({ success: false, error: 'Feedback comment is invalid' })
    }
    // Feedback is always self-scoped: even an admin records their own judgement, never somebody
    // else's audit result.
    const feedback = await deps.feedback.upsert(id, {
      isCorrect: input.isCorrect,
      errorType: errorType as typeof AUDIT_FEEDBACK_ERROR_TYPES[number] | null,
      comment: comment.trim(),
    }, scopeFor(requireAuth(request), false))
    if (!feedback) return reply.code(404).send({ success: false, error: 'Completed audit not found' })
    return reply.code(200).send({ success: true, data: feedback })
  })

  if (deps.closeDatabase) {
    app.addHook('onClose', async () => {
      await deps.closeDatabase?.()
    })
  }

  return app
}
