import type { UploadTicket } from '@/utils/directUpload'
import { buildStoredZip } from '@/utils/storedZip'

export interface SchemeFile {
  id: string
  name: string
  category: string
  fileName: string
  size: number
  notes: string
  publishedAt: string
  updatedAt: string
  publishedByName: string
}

export interface SchemeInput {
  name: string
  category: string
  notes: string
  ticket?: string
}

function userHeaders(userId: string): Record<string, string> {
  return { 'Content-Type': 'application/json', 'X-User-Id': userId }
}

async function readError(resp: Response, fallback: string) {
  const data = await resp.json().catch(() => ({}))
  throw new Error(data.error || fallback)
}

export async function fetchSchemes(userId: string): Promise<SchemeFile[]> {
  const resp = await fetch('/api/license/schemes', { headers: userHeaders(userId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '读取方案列表失败')
  return data.schemes || []
}

export async function requestSchemeUpload(adminId: string, file: File): Promise<UploadTicket> {
  const resp = await fetch('/api/admin/schemes/upload-ticket', {
    method: 'POST',
    headers: userHeaders(adminId),
    body: JSON.stringify({ fileName: file.name, size: file.size })
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '申请上传失败')
  return {
    ticket: data.ticket,
    uploadUrl: data.uploadUrl,
    contentType: data.contentType || 'application/octet-stream'
  }
}

export async function adminCreateScheme(adminId: string, body: SchemeInput): Promise<SchemeFile> {
  const resp = await fetch('/api/admin/schemes', {
    method: 'POST',
    headers: userHeaders(adminId),
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '上传失败')
  return data
}

export async function adminUpdateScheme(adminId: string, id: string, body: SchemeInput): Promise<SchemeFile> {
  const resp = await fetch(`/api/admin/schemes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: userHeaders(adminId),
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '保存失败')
  return data
}

export async function adminDeleteScheme(adminId: string, id: string): Promise<void> {
  const resp = await fetch(`/api/admin/schemes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: userHeaders(adminId)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '删除失败')
}

export async function fetchSchemeDownloadUrl(userId: string, id: string): Promise<string> {
  const resp = await fetch(`/api/license/schemes/${encodeURIComponent(id)}/file`, {
    headers: { 'X-User-Id': userId }
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.error || '下载失败')
  if (!data.url) throw new Error('下载失败')
  return data.url
}

async function readRemote(url: string) {
  let resp: Response
  try {
    resp = await fetch(url)
  } catch {
    throw new Error('方案文件下载失败，请确认对象存储已允许浏览器读取')
  }
  if (!resp.ok) throw new Error('方案文件下载失败')
  return new Uint8Array(await resp.arrayBuffer())
}

export async function fetchSchemePack(
  userId: string,
  ids: string[],
  onProgress?: (done: number, total: number) => void
): Promise<{ blob: Blob, fileName: string }> {
  const resp = await fetch('/api/license/schemes/pack', {
    method: 'POST',
    headers: userHeaders(userId),
    body: JSON.stringify({ ids })
  })
  if (!resp.ok) await readError(resp, '打包下载失败')
  const data = await resp.json()
  const files = Array.isArray(data.files) ? data.files : []
  const packed = []
  for (let i = 0; i < files.length; i++) {
    onProgress?.(i, files.length)
    packed.push({ fileName: files[i].fileName, content: await readRemote(files[i].url) })
  }
  onProgress?.(files.length, files.length)
  return {
    blob: buildStoredZip(packed),
    fileName: data.fileName || '检测方案.zip'
  }
}
