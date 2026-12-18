const path = require('path')
const { otsRead, otsWrite, isLocalStorage, localDataDir } = require('./ots')
const { httpError } = require('./http-error')

const SETTINGS_KEY = 'git-settings.json'
const AUDIT_KEY = 'git-settings-audit.json'
const AUTH_TYPES = ['none', 'token', 'password', 'ssh']

function defaultLocalRepoPath() {
  return path.join(localDataDir(), 'site-configs')
}

function validateRepoAddress(repoUrl, { localMode }) {
  const url = String(repoUrl || '').trim()
  if (!url) {
    if (localMode) return { ok: true, protocol: 'local', url: '' }
    return { ok: false, error: '请填写 Git 仓库地址' }
  }
  if (/[\r\n\s]/.test(url)) return { ok: false, error: '仓库地址不能包含空白字符' }
  if (/^https?:\/\/[^/\s]+@/i.test(url)) {
    return { ok: false, error: '请把用户名和密钥填在认证信息里，不要写进仓库地址' }
  }
  if (/^https?:\/\//i.test(url)) return { ok: true, protocol: 'http', url }
  if (/^ssh:\/\//i.test(url) || /^git@/i.test(url)) return { ok: true, protocol: 'ssh', url }
  const isLocal = /^file:\/\//i.test(url) || path.win32.isAbsolute(url) || path.posix.isAbsolute(url)
  if (isLocal) {
    if (!localMode) return { ok: false, error: '生产环境请填写 HTTPS 或 SSH 远程仓库地址' }
    return { ok: true, protocol: 'local', url }
  }
  return { ok: false, error: '仓库地址需为 HTTPS、SSH，或本地绝对路径' }
}

function classifyUrl(repoUrl, localMode) {
  const checked = validateRepoAddress(repoUrl, { localMode })
  if (!checked.ok) throw httpError(400, checked.error)
  if (checked.protocol !== 'local') return { protocol: checked.protocol, url: checked.url }
  let localUrl = checked.url.replace(/^file:\/\//i, '')
  if (/^\/[A-Za-z]:/.test(localUrl)) localUrl = localUrl.slice(1)
  return { protocol: 'local', url: path.resolve(localUrl) }
}

function validateBranch(branch) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/.test(branch)) return '分支名称无效'
  if (branch.includes('..') || branch.endsWith('/') || branch.endsWith('.lock')) return '分支名称无效'
  return ''
}

function normalizePrefix(input) {
  const text = String(input || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!text || text.split('/').some(part => !part || part === '.' || part === '..')) {
    throw httpError(400, '目录前缀无效')
  }
  return text
}

function normalizeEmail(email) {
  const text = String(email || '').trim() || 'config@localhost'
  if (!/^[^\s@]+@[^\s@]+$/.test(text) || text.length > 120) throw httpError(400, '提交者邮箱无效')
  return text
}

function assertAuthMatches(next, localMode) {
  const checked = validateRepoAddress(next.repoUrl, { localMode })
  const protocol = next.repoUrl ? checked.protocol : (localMode ? 'local' : '')
  if (next.repoUrl && !checked.ok) throw httpError(400, checked.error)
  if (protocol === 'http' && next.authType === 'ssh') {
    throw httpError(400, 'HTTPS 仓库请使用访问令牌或用户名密码')
  }
  if (protocol === 'ssh' && next.authType !== 'ssh') {
    throw httpError(400, 'SSH 仓库请使用 SSH 私钥认证')
  }
  if (protocol === 'local' && next.authType === 'ssh') {
    throw httpError(400, '本地仓库不使用 SSH 私钥')
  }
  if (next.authType === 'token' && !next.secret) throw httpError(400, '请填写访问令牌')
  if (next.authType === 'password') {
    if (!next.username) throw httpError(400, '请填写用户名')
    if (!next.secret) throw httpError(400, '请填写密码')
  }
  if (next.authType === 'ssh' && (!next.secret || !next.secret.includes('PRIVATE KEY'))) {
    throw httpError(400, '请填写 SSH 私钥')
  }
}

async function loadStored() {
  return (await otsRead(SETTINGS_KEY)) || {}
}

async function loadAudit() {
  const data = await otsRead(AUDIT_KEY)
  return (data && data.entries) || []
}

function hydrate(stored) {
  const localMode = isLocalStorage()
  const savedRepoUrl = String(stored.repoUrl || '').trim()
  const usingLocalDefault = localMode && !savedRepoUrl
  return {
    repoUrl: usingLocalDefault ? defaultLocalRepoPath() : savedRepoUrl,
    savedRepoUrl,
    usingLocalDefault,
    localMode,
    branch: stored.branch || 'main',
    pathPrefix: stored.pathPrefix || 'devices',
    authType: stored.authType || 'none',
    username: stored.username || '',
    secret: stored.secret || '',
    committerName: stored.committerName || '配置管理',
    committerEmail: stored.committerEmail || 'config@localhost',
    updatedAt: stored.updatedAt || '',
    updatedBy: stored.updatedBy || '',
    updatedByName: stored.updatedByName || ''
  }
}

function toPublic(settings, audit) {
  const secret = settings.secret || ''
  const showTail = !!secret && settings.authType !== 'ssh' && secret.length >= 8
  return {
    repoUrl: settings.savedRepoUrl || '',
    effectiveRepoUrl: settings.usingLocalDefault ? settings.repoUrl : (settings.savedRepoUrl || ''),
    usingLocalDefault: !!settings.usingLocalDefault,
    localMode: !!settings.localMode,
    configured: !!settings.repoUrl,
    branch: settings.branch,
    pathPrefix: settings.pathPrefix,
    authType: settings.authType,
    username: settings.username,
    committerName: settings.committerName,
    committerEmail: settings.committerEmail,
    secretConfigured: !!secret,
    secretTail: showTail ? secret.slice(-4) : '',
    updatedAt: settings.updatedAt,
    updatedBy: settings.updatedBy,
    updatedByName: settings.updatedByName,
    audit: (audit || []).map(item => ({
      at: item.at,
      by: item.by,
      byName: item.byName,
      summary: item.summary
    }))
  }
}

function summarize(prev, next) {
  const parts = []
  if (String(prev.repoUrl || '') !== next.repoUrl) {
    parts.push(`仓库地址改为 ${next.repoUrl || '（空，使用本地调试仓库）'}`)
  }
  if ((prev.branch || 'main') !== next.branch) parts.push(`分支改为 ${next.branch}`)
  if ((prev.pathPrefix || 'devices') !== next.pathPrefix) parts.push(`目录前缀改为 ${next.pathPrefix}`)
  if ((prev.authType || 'none') !== next.authType) parts.push(`认证方式改为 ${next.authType}`)
  if (String(prev.username || '') !== next.username) parts.push('已更新用户名')
  if (String(prev.secret || '') !== String(next.secret || '')) {
    parts.push(next.secret ? '已更新密钥' : '已清除密钥')
  }
  if ((prev.committerName || '配置管理') !== next.committerName) parts.push('已更新提交者姓名')
  if ((prev.committerEmail || 'config@localhost') !== next.committerEmail) parts.push('已更新提交者邮箱')
  return parts.join('，') || '保存仓库配置'
}

async function buildStored(body) {
  const prev = await loadStored()
  const localMode = isLocalStorage()
  const repoUrl = String(body.repoUrl == null ? (prev.repoUrl || '') : body.repoUrl).trim()
  const checked = validateRepoAddress(repoUrl, { localMode })
  if (!checked.ok) throw httpError(400, checked.error)
  const branch = String(body.branch || prev.branch || 'main').trim()
  const branchError = validateBranch(branch)
  if (branchError) throw httpError(400, branchError)
  const pathPrefix = normalizePrefix(body.pathPrefix || prev.pathPrefix || 'devices')
  const authType = String(body.authType || (prev.authType || 'none'))
  if (!AUTH_TYPES.includes(authType)) throw httpError(400, '认证方式无效')
  const username = String(body.username == null ? (prev.username || '') : body.username).trim()
  const incoming = body.secret == null ? '' : String(body.secret).replace(/^\uFEFF/, '').trim()
  let secret = String(prev.secret || '')
  if (authType === 'none') secret = ''
  else if (body.clearSecret) secret = ''
  else if (incoming) secret = incoming
  else if (authType !== (prev.authType || 'none')) throw httpError(400, '切换认证方式时请重新填写密钥')
  if (secret.length > 64 * 1024) throw httpError(400, '密钥过长')
  const committerName = String(body.committerName || prev.committerName || '配置管理').trim() || '配置管理'
  if (committerName.length > 80) throw httpError(400, '提交者姓名过长')
  const committerEmail = normalizeEmail(body.committerEmail || prev.committerEmail || '')
  const next = { repoUrl, branch, pathPrefix, authType, username, secret, committerName, committerEmail }
  assertAuthMatches(next, localMode)
  return { prev, next }
}

async function getGitSettings() {
  return toPublic(hydrate(await loadStored()), await loadAudit())
}

async function loadEffectiveSettings() {
  return hydrate(await loadStored())
}

async function previewGitSettings(body) {
  const { next } = await buildStored(body || {})
  return hydrate({ ...next, updatedAt: '', updatedBy: '', updatedByName: '' })
}

async function saveGitSettings(body, actor) {
  const { prev, next } = await buildStored(body || {})
  const summary = summarize(prev, next)
  if (summary === '保存仓库配置' && prev.updatedAt) {
    return toPublic(hydrate(prev), await loadAudit())
  }
  const stored = {
    ...next,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.id,
    updatedByName: actor.name
  }
  await otsWrite(SETTINGS_KEY, stored)
  const audit = await loadAudit()
  audit.unshift({ at: stored.updatedAt, by: actor.id, byName: actor.name, summary })
  await otsWrite(AUDIT_KEY, { entries: audit.slice(0, 50) })
  return toPublic(hydrate(stored), audit.slice(0, 50))
}

async function siteConfigStatus() {
  const settings = await loadEffectiveSettings()
  let message = '当前使用已配置的仓库'
  if (!settings.repoUrl) message = '管理员尚未配置 Git 仓库，暂时不能提交现场配置'
  else if (settings.usingLocalDefault) message = '当前使用本机调试仓库，提交只写在运行这套服务的机器上'
  else if (!settings.localMode) message = '当前使用生产仓库'
  return {
    configured: !!settings.repoUrl,
    localMode: settings.localMode,
    usingLocalDefault: settings.usingLocalDefault,
    branch: settings.branch,
    pathPrefix: settings.pathPrefix,
    message
  }
}

module.exports = {
  AUTH_TYPES,
  validateRepoAddress,
  classifyUrl,
  getGitSettings,
  loadEffectiveSettings,
  previewGitSettings,
  saveGitSettings,
  siteConfigStatus,
  defaultLocalRepoPath
}
