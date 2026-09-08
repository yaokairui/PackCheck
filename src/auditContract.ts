export interface AuditInput {
  imageBase64: string
  mimeType: string
  originalFilename?: string
}

export interface AuditResponse {
  success: boolean
  data?: unknown
  error?: string
}

export interface AuditGateway {
  audit(input: AuditInput): Promise<AuditResponse>
}
