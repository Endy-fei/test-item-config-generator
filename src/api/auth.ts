import CryptoJS from 'crypto-js'
import type { User } from '@/types'

/**
 * SHA-256 hex。
 * 一律用 crypto-js：自定义域 HTTP 下无 crypto.subtle（非安全上下文），
 * 用 Web Crypto 会报 Cannot read properties of undefined (reading 'digest')。
 */
export async function sha256(message: string): Promise<string> {
  return CryptoJS.SHA256(message).toString(CryptoJS.enc.Hex)
}

function adminHeaders(adminId: string): Record<string, string> {
  return { 'Content-Type': 'application/json', 'X-User-Id': adminId }
}

// ========== 公开接口 ==========

export async function login(userId: string, password: string): Promise<User> {
  const passwordHash = await sha256(password)
  const resp = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, passwordHash })
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '登录失败')
  return data
}

export async function changePassword(userId: string, oldPassword: string, newPassword: string): Promise<void> {
  const oldHash = await sha256(oldPassword)
  const newHash = await sha256(newPassword)
  const resp = await fetch('/api/auth/change-pw', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, oldPasswordHash: oldHash, newPasswordHash: newHash })
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '修改密码失败')
}

// ========== 管理接口 ==========

export async function adminGetUsers(adminId: string): Promise<User[]> {
  const resp = await fetch('/api/admin/users', { headers: adminHeaders(adminId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '获取用户列表失败')
  return data
}

export async function adminCreateUser(adminId: string, user: {
  id: string; name: string; employeeId: string; password: string; isAdmin: boolean
}): Promise<User> {
  const passwordHash = await sha256(user.password)
  const resp = await fetch('/api/admin/users', {
    method: 'POST',
    headers: adminHeaders(adminId),
    body: JSON.stringify({ ...user, passwordHash, password: undefined })
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '创建用户失败')
  return data
}

export async function adminUpdateUser(adminId: string, userId: string, updates: {
  name?: string; employeeId?: string; password?: string; isAdmin?: boolean; passwordHash?: string
}): Promise<User> {
  const body: Record<string, any> = { ...updates }
  if (updates.password) {
    body.passwordHash = await sha256(updates.password)
    delete body.password
  }
  const resp = await fetch(`/api/admin/users/${userId}`, {
    method: 'PUT',
    headers: adminHeaders(adminId),
    body: JSON.stringify(body)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '更新用户失败')
  return data
}

export async function adminDeleteUser(adminId: string, userId: string): Promise<void> {
  const resp = await fetch(`/api/admin/users/${userId}`, {
    method: 'DELETE',
    headers: adminHeaders(adminId)
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '删除用户失败')
}

// ========== 数据导出 ==========

function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

export async function adminExportUsers(adminId: string): Promise<void> {
  const resp = await fetch('/api/admin/export/users', { headers: adminHeaders(adminId) })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || '导出失败')
  downloadJson(data, 'users.json')
}
