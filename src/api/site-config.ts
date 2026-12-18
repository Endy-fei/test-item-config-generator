export interface GitAuditItem {
  at: string
  by: string
  byName: string
  summary: string
}

export interface GitSettings {
  repoUrl: string
  effectiveRepoUrl: string
  usingLocalDefault: boolean
  localMode: boolean
  configured: boolean
  branch: string
  pathPrefix: string
  authType: 'none' | 'token' | 'password' | 'ssh' | string
  username: string
  committerName: string
  committerEmail: string
  secretConfigured: boolean
  secretTail: string
  updatedAt: string
  updatedBy: string
  updatedByName: string
  audit: GitAuditItem[]
}

export interface GitSettingsInput {
  repoUrl: string
  branch: string
  pathPrefix: string
  authType: string
  username: string
  secret?: string
  clearSecret?: boolean
  committerName: string
  committerEmail?: string
}

export interface WhitelistEntry {
  path: string
  kind: 'file' | 'dir'
  enabled: boolean
}

export interface WhitelistSettings {
  version: number
  entries: WhitelistEntry[]
  updatedAt: string
  updatedBy: string
  updatedByName: string
  audit: GitAuditItem[]
}

export interface SiteFile {
  path: string
  encoding: 'utf8' | 'base64'
  content: string
  size: number
  binary?: boolean
  allowed?: boolean
}

export interface SiteStatus {
  configured: boolean
  localMode: boolean
  usingLocalDefault: boolean
  branch: string
  pathPrefix: string
  message: string
}

export interface DeviceSummary {
  machineCode: string
  fileCount: number
}

export interface HistoryRecord {
  oid: string
  message: string
  authorName: string
  authorEmail: string
  authoredAt: string
  whitelistVersion: number | null
  actorId: string
}

export interface DiffFile {
  path: string
  status: 'added' | 'removed' | 'modified'
  binary: boolean
  before?: string
  after?: string
  truncated?: boolean
}

function headers(userId: string): Record<string, string> {
  return { 'Content-Type': 'application/json', 'X-User-Id': userId }
}

async function readJson<T>(resp: Response): Promise<T> {
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error((data as { error?: string }).error || `请求失败 (${resp.status})`)
  return data as T
}

export function pathAllowed(entries: WhitelistEntry[], rel: string): boolean {
  const text = rel.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
  return entries.some(entry => {
    if (!entry.enabled) return false
    if (entry.kind === 'dir') return text === entry.path || text.startsWith(`${entry.path}/`)
    return text === entry.path
  })
}

export async function fetchGitSettings(adminId: string): Promise<GitSettings> {
  const resp = await fetch('/api/admin/git-settings', { headers: headers(adminId) })
  return readJson(resp)
}

export async function saveGitSettings(adminId: string, body: GitSettingsInput): Promise<GitSettings> {
  const resp = await fetch('/api/admin/git-settings', {
    method: 'PUT',
    headers: headers(adminId),
    body: JSON.stringify(body)
  })
  return readJson(resp)
}

export async function testGitSettings(adminId: string, body: GitSettingsInput): Promise<{ ok: boolean; message: string }> {
  const resp = await fetch('/api/admin/git-settings/test', {
    method: 'POST',
    headers: headers(adminId),
    body: JSON.stringify(body)
  })
  return readJson(resp)
}

export async function fetchWhitelist(adminId: string): Promise<WhitelistSettings> {
  const resp = await fetch('/api/admin/config-whitelist', { headers: headers(adminId) })
  return readJson(resp)
}

export async function saveWhitelist(adminId: string, entries: WhitelistEntry[]): Promise<WhitelistSettings> {
  const resp = await fetch('/api/admin/config-whitelist', {
    method: 'PUT',
    headers: headers(adminId),
    body: JSON.stringify({ entries })
  })
  return readJson(resp)
}

export async function fetchSiteStatus(userId: string): Promise<SiteStatus> {
  const resp = await fetch('/api/site-config/status', { headers: headers(userId) })
  return readJson(resp)
}

export async function fetchSiteWhitelist(userId: string): Promise<{ version: number; entries: WhitelistEntry[] }> {
  const resp = await fetch('/api/site-config/whitelist', { headers: headers(userId) })
  return readJson(resp)
}

export async function fetchDevices(userId: string): Promise<{ head: string | null; devices: DeviceSummary[] }> {
  const resp = await fetch('/api/site-config/devices', { headers: headers(userId) })
  return readJson(resp)
}

export async function fetchDevice(userId: string, machineCode: string): Promise<{
  machineCode: string
  head: string | null
  deviceHead: string | null
  whitelistVersion: number
  files: SiteFile[]
}> {
  const resp = await fetch(`/api/site-config/devices/${encodeURIComponent(machineCode)}`, { headers: headers(userId) })
  return readJson(resp)
}

export async function fetchDeviceHistory(userId: string, machineCode: string): Promise<{
  head: string | null
  truncated: boolean
  records: HistoryRecord[]
}> {
  const resp = await fetch(`/api/site-config/devices/${encodeURIComponent(machineCode)}/history`, { headers: headers(userId) })
  return readJson(resp)
}

export async function fetchDeviceDiff(userId: string, machineCode: string, from: string, to: string): Promise<{ files: DiffFile[] }> {
  const query = new URLSearchParams({ from, to })
  const resp = await fetch(`/api/site-config/devices/${encodeURIComponent(machineCode)}/diff?${query}`, { headers: headers(userId) })
  return readJson(resp)
}

export async function commitDevice(userId: string, machineCode: string, body: {
  baseCommit: string | null
  message: string
  files: { path: string; encoding: string; content: string }[]
}): Promise<{
  committed: boolean
  head: string | null
  message: string
  skipped: { path: string; reason: string }[]
  removed: string[]
}> {
  const resp = await fetch(`/api/site-config/devices/${encodeURIComponent(machineCode)}/commit`, {
    method: 'POST',
    headers: headers(userId),
    body: JSON.stringify(body)
  })
  return readJson(resp)
}

export async function rollbackDevice(userId: string, machineCode: string, body: {
  commit: string
  baseCommit: string | null
}): Promise<{ committed: boolean; message: string; omitted: string[] }> {
  const resp = await fetch(`/api/site-config/devices/${encodeURIComponent(machineCode)}/rollback`, {
    method: 'POST',
    headers: headers(userId),
    body: JSON.stringify(body)
  })
  return readJson(resp)
}
