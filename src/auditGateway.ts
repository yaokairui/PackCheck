import type { APIConfig } from './apiConfig.ts'
import type { AuditGateway, AuditResponse } from './auditContract.ts'
import { auditImage } from './auditImage.ts'

export type AuditTransport = (
  imageBase64: string,
  config: APIConfig,
  mimeType: string,
) => Promise<AuditResponse>

export function createLegacyAuditGateway(
  config: APIConfig,
  transport: AuditTransport = auditImage,
): AuditGateway {
  return {
    audit: ({ imageBase64, mimeType }) => transport(imageBase64, config, mimeType),
  }
}
