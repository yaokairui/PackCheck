export interface AuditInput {
  imageBase64: string
  mimeType: string
  originalFilename?: string
}

export type AuditMode = 'document' | 'comparison'
export type SalesChannel = 'online' | 'offline' | 'unspecified'
export type AuditLifecyclePhase = 'created' | 'recognition' | 'review' | 'completed' | 'failed' | 'interrupted'

export interface AuditSourceFile {
  imageBase64: string
  mimeType: string
  originalFilename: string
}

export interface AuditTaskInput {
  auditMode: AuditMode
  productName?: string
  customerName?: string
  salesChannel: SalesChannel
  referenceFiles: AuditSourceFile[]
  packageFiles: AuditSourceFile[]
}

export interface AuditResponse {
  success: boolean
  data?: unknown
  error?: string
  historyId?: string
}

export interface AuditTaskResponse extends AuditResponse {
  batchId?: string
  status?: 'pending'
  fileCount?: number
}

export interface AuditGateway {
  audit(input: AuditInput): Promise<AuditResponse>
  auditTask?(input: AuditTaskInput): Promise<AuditTaskResponse>
}
