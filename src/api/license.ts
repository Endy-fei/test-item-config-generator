import type { LicenseKeyInfo } from '@/types'

export interface LicenseIssueResult {
  fileName: string
  content: string
}

export interface LicenseHistoryRecord {
  licenseId: string
  type: string
  hardwareId: string
  customerName: string
  softwareVersion: string
  isPerpetual: boolean
  expireDate: string
  authorizeAll: boolean
  authorizedTestItems: string[]
  /** 是否允许导出检定报告。旧记录没有该字段时视为未授权。 */
  allowReportExport?: boolean
  /** 是否允许数据上传。旧记录没有该字段时视为未授权。 */
  allowDataUpload?: boolean
  issuedBy: string
  issuedByName: string
  issuedAt: string
}

export interface CurrentLicenseRecord {
  licenseId: string
  hardwareId: string
  customerName: string
  softwareVersion: string
  isPerpetual: boolean
  expireDate: string
  authorizeAll: boolean
  authorizedTestItems: string[]
  /** 是否允许导出检定报告。旧记录没有该字段时视为未授权。 */
  allowReportExport?: boolean
  /** 是否允许数据上传。旧记录没有该字段时视为未授权。 */
  allowDataUpload?: boolean
}

export interface DefaultTestItem {
  Code: string
  Name: string
  JCtype?: number
  OrderIndex: number
}

function userHeaders(userId: string): Record<string, string> {
  return { 'Content-Type': 'application/json', 'X-User-Id': userId }
}

export function downloadText(content: string, fileName: string) {
  const blob = new Blob([content], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = fileName
  a.click()
  URL.revokeObjectURL(a.href)
}

export function downloadBase64(base64: string, fileName: string, mime = 'application/zip') {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const blob = new Blob([bytes], { type: mime })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = fileName
  a.click()
  URL.revokeObjectURL(a.href)
}

export interface BatchLicenseFile {
  hardwareId: string
  fileName: string
  licenseId: string
}

export interface BatchLicenseResult {
  zipFileName: string
  zipBase64: string
  files: BatchLicenseFile[]
  failed: { hardwareId: string; error: string }[]
}

export async function fetchLicenseVersions(userId: string): Promise<string[]> {
  const resp = await fetch('/api/license/versions', { headers: userHeaders(userId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '获取版本列表失败')
  return data.versions || []
}

export async function fetchDefaultTestItems(userId: string): Promise<DefaultTestItem[]> {
  const resp = await fetch('/api/license/default-test-items', { headers: userHeaders(userId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '获取测试项失败')
  return data
}

export async function fetchCurrentLicense(
  userId: string,
  hardwareId: string,
  softwareVersion: string
): Promise<CurrentLicenseRecord | null> {
  const q = new URLSearchParams({ hardwareId, softwareVersion })
  const resp = await fetch(`/api/license/current?${q}`, { headers: userHeaders(userId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '读取上次授权失败')
  return data.record || null
}

export async function issueLicense(userId: string, body: {
  hardwareId: string
  customerName: string
  softwareVersion: string
  isPerpetual: boolean
  expireDate?: string
  authorizeAll: boolean
  authorizedTestItems: string[]
  allowReportExport: boolean
  allowDataUpload: boolean
  previousLicenseId?: string
}): Promise<LicenseIssueResult> {
  const resp = await fetch('/api/license/issue', {
    method: 'POST',
    headers: userHeaders(userId),
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '签发失败')
  downloadText(data.content, data.fileName)
  return data
}

export async function issueLicenseBatch(userId: string, body: {
  hardwareIds: string[]
  customerName: string
  softwareVersion: string
  isPerpetual: boolean
  expireDate?: string
  authorizeAll: boolean
  authorizedTestItems: string[]
  allowReportExport: boolean
  allowDataUpload: boolean
}): Promise<BatchLicenseResult> {
  const resp = await fetch('/api/license/issue-batch', {
    method: 'POST',
    headers: userHeaders(userId),
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) {
    const failed = Array.isArray(data.failed) ? data.failed : []
    const detail = failed.length
      ? failed.map((item: { hardwareId: string; error: string }) => `${item.hardwareId}：${item.error}`).join('；')
      : (data.error || '批量签发失败')
    throw new Error(detail)
  }
  return {
    zipFileName: data.zipFileName,
    zipBase64: data.zipBase64,
    files: data.files || [],
    failed: data.failed || []
  }
}

export async function fetchLicenseHistory(
  userId: string,
  opts?: { limit?: number; cursor?: string }
): Promise<{ records: LicenseHistoryRecord[]; nextCursor: string | null }> {
  const q = new URLSearchParams()
  if (opts?.limit != null) q.set('limit', String(opts.limit))
  if (opts?.cursor) q.set('cursor', opts.cursor)
  const qs = q.toString()
  const resp = await fetch(`/api/license/history${qs ? `?${qs}` : ''}`, { headers: userHeaders(userId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '获取历史失败')
  return { records: data.records || [], nextCursor: data.nextCursor || null }
}

// ========== 管理接口 ==========

export async function adminListLicenseKeys(adminId: string): Promise<LicenseKeyInfo[]> {
  const resp = await fetch('/api/admin/license-keys', { headers: userHeaders(adminId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '获取密钥列表失败')
  return data.keys || []
}

export async function adminImportLicenseKey(adminId: string, body: {
  version: string
  rsaXml: string
  overwrite?: boolean
}): Promise<void> {
  const resp = await fetch('/api/admin/license-keys', {
    method: 'PUT',
    headers: userHeaders(adminId),
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '导入私钥失败')
}

export async function adminGenerateLicenseKey(adminId: string, body: {
  version: string
  overwrite?: boolean
}): Promise<{ publicXml: string; version: string }> {
  const resp = await fetch('/api/admin/license-keys/generate', {
    method: 'POST',
    headers: userHeaders(adminId),
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '生成密钥失败')
  return { publicXml: data.publicXml, version: data.version }
}

export async function adminDeleteLicenseKey(adminId: string, version: string): Promise<void> {
  const resp = await fetch(`/api/admin/license-keys/${encodeURIComponent(version)}`, {
    method: 'DELETE',
    headers: userHeaders(adminId)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '删除密钥失败')
}

export async function adminDownloadPrivateKey(adminId: string, version: string): Promise<void> {
  const resp = await fetch(`/api/admin/license-keys/${encodeURIComponent(version)}/private`, {
    headers: userHeaders(adminId)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '下载私钥失败')
  downloadText(data.rsaXml, data.fileName)
}

export async function adminDownloadPublicKey(adminId: string, version: string): Promise<void> {
  const resp = await fetch(`/api/admin/license-keys/${encodeURIComponent(version)}/public`, {
    headers: userHeaders(adminId)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '下载公钥失败')
  downloadText(data.publicXml, data.fileName)
}

export async function adminGetDefaultTestItems(adminId: string): Promise<DefaultTestItem[]> {
  const resp = await fetch('/api/admin/default-test-items', { headers: userHeaders(adminId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '获取可授权项失败')
  return data.items || []
}

export async function adminSaveDefaultTestItems(adminId: string, items: DefaultTestItem[]): Promise<void> {
  const resp = await fetch('/api/admin/default-test-items', {
    method: 'PUT',
    headers: userHeaders(adminId),
    body: JSON.stringify({ items })
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '保存可授权项失败')
}
