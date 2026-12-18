export interface SoftwareRelease {
  id: string
  name: string
  version: string
  fileName: string
  size: number
  hasFile: boolean
  downloadUrl: string
  notes: string
  publishedAt: string
  updatedAt: string
  publishedByName: string
}

export interface SoftwareReleaseInput {
  name: string
  version: string
  notes: string
  ticket?: string
}

function userHeaders(userId: string): Record<string, string> {
  return { 'Content-Type': 'application/json', 'X-User-Id': userId }
}

export async function fetchSoftwareReleases(userId: string): Promise<SoftwareRelease[]> {
  const resp = await fetch('/api/license/software-releases', { headers: userHeaders(userId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '读取软件列表失败')
  return data.releases || []
}

/** 只申请直传地址。真正上传在页面里带进度进行，选中文件后就可以开始。 */
export async function requestSoftwareUpload(adminId: string, file: File): Promise<{
  ticket: string
  uploadUrl: string
  contentType: string
}> {
  const resp = await fetch('/api/admin/software-releases/upload-ticket', {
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

export async function adminCreateSoftwareRelease(adminId: string, body: SoftwareReleaseInput): Promise<SoftwareRelease> {
  const resp = await fetch('/api/admin/software-releases', {
    method: 'POST',
    headers: userHeaders(adminId),
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '发布失败')
  return data
}

export async function adminUpdateSoftwareRelease(adminId: string, id: string, body: SoftwareReleaseInput): Promise<SoftwareRelease> {
  const resp = await fetch(`/api/admin/software-releases/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: userHeaders(adminId),
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '保存失败')
  return data
}

export async function adminDeleteSoftwareRelease(adminId: string, id: string): Promise<void> {
  const resp = await fetch(`/api/admin/software-releases/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: userHeaders(adminId)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '删除失败')
}

export async function fetchSoftwareDownloadUrl(userId: string, id: string): Promise<string> {
  const resp = await fetch(`/api/license/software-releases/${encodeURIComponent(id)}/file`, {
    headers: { 'X-User-Id': userId }
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.error || '下载失败')
  if (!data.url) throw new Error('下载失败')
  return data.url
}
