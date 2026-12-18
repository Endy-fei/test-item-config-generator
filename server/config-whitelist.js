const { otsRead, otsWrite } = require('./ots')
const { httpError } = require('./http-error')

const KEY = 'config-whitelist.json'
const AUDIT_KEY = 'config-whitelist-audit.json'

function defaultEntries() {
  return [
    ['config.ini', 'file'],
    ['factorData.ini', 'file'],
    ['Meter.config', 'file'],
    ['User.config', 'file'],
    ['OnlyOffice.json', 'file'],
    ['ReportCustomData.json', 'file'],
    ['ReportTemplateBindings.json', 'file'],
    ['plugins.config.json', 'file'],
    ['PointSortRules.json', 'file'],
    ['ReportTemplates', 'dir']
  ].map(([entryPath, kind]) => ({ path: entryPath, kind, enabled: true }))
}

function normalizeRelative(input, { kind }) {
  let text = String(input || '').trim().replace(/\\/g, '/')
  if (kind === 'dir') text = text.replace(/\/+$/, '')
  text = text.replace(/^\.\/+/, '').replace(/^\/+/, '')
  if (!text) throw httpError(400, '路径不能为空')
  if (/^[A-Za-z]:/.test(text)) throw httpError(400, '请填写配置目录内的相对路径')
  if (kind === 'file' && text.endsWith('/')) throw httpError(400, '文件路径不要以斜杠结尾')
  const parts = text.split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || part === '.git')) {
    throw httpError(400, '路径无效')
  }
  if (text.length > 200) throw httpError(400, '路径过长')
  return parts.join('/')
}

function normalizeEntries(entries) {
  if (!Array.isArray(entries)) throw httpError(400, '白名单必须是数组')
  if (entries.length > 200) throw httpError(400, '白名单最多 200 条')
  const seen = new Set()
  return entries.map(entry => {
    const kind = entry && entry.kind === 'dir' ? 'dir' : entry && entry.kind === 'file' ? 'file' : ''
    if (!kind) throw httpError(400, '规则类型只能是文件或目录')
    const entryPath = normalizeRelative(entry.path, { kind })
    const key = `${kind}:${entryPath}`
    if (seen.has(key)) throw httpError(400, `重复规则 ${entryPath}`)
    seen.add(key)
    return { path: entryPath, kind, enabled: entry.enabled !== false }
  })
}

function isAllowed(entries, relPath) {
  const rel = normalizeRelative(relPath, { kind: 'file' })
  return (entries || []).some(entry => {
    if (!entry.enabled) return false
    if (entry.kind === 'dir') return rel === entry.path || rel.startsWith(`${entry.path}/`)
    return rel === entry.path
  })
}

async function loadAudit() {
  const data = await otsRead(AUDIT_KEY)
  return (data && data.entries) || []
}

async function loadWhitelist() {
  let data = await otsRead(KEY)
  if (!data || !Array.isArray(data.entries)) {
    data = {
      version: 1,
      entries: defaultEntries(),
      updatedAt: '',
      updatedBy: '',
      updatedByName: ''
    }
    await otsWrite(KEY, data)
  }
  return data
}

function toPublic(data, audit) {
  return {
    version: data.version || 1,
    entries: data.entries || [],
    updatedAt: data.updatedAt || '',
    updatedBy: data.updatedBy || '',
    updatedByName: data.updatedByName || '',
    audit: audit || []
  }
}

function summarize(prev, next) {
  const keyOf = entry => `${entry.kind}:${entry.path}`
  const prevMap = new Map(prev.map(entry => [keyOf(entry), entry]))
  const nextMap = new Map(next.map(entry => [keyOf(entry), entry]))
  const parts = []
  for (const [key, entry] of nextMap) {
    const old = prevMap.get(key)
    if (!old) parts.push(`增加 ${entry.path}`)
    else if (!!old.enabled !== !!entry.enabled) parts.push(`${entry.enabled ? '启用' : '停用'} ${entry.path}`)
  }
  for (const [key, entry] of prevMap) {
    if (!nextMap.has(key)) parts.push(`删除 ${entry.path}`)
  }
  return parts.join('，').slice(0, 500) || '更新白名单'
}

async function getWhitelist() {
  const data = await loadWhitelist()
  return toPublic(data, await loadAudit())
}

async function saveWhitelist(body, actor) {
  const entries = normalizeEntries(body && body.entries)
  const prev = await loadWhitelist()
  if (JSON.stringify(prev.entries) === JSON.stringify(entries)) {
    return toPublic(prev, await loadAudit())
  }
  const next = {
    version: Number(prev.version || 1) + 1,
    entries,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.id,
    updatedByName: actor.name
  }
  await otsWrite(KEY, next)
  const audit = await loadAudit()
  audit.unshift({
    at: next.updatedAt,
    by: actor.id,
    byName: actor.name,
    summary: `版本 ${next.version}：${summarize(prev.entries || [], entries)}`
  })
  await otsWrite(AUDIT_KEY, { entries: audit.slice(0, 50) })
  return toPublic(next, audit.slice(0, 50))
}

module.exports = {
  defaultEntries,
  normalizeRelative,
  isAllowed,
  loadWhitelist,
  getWhitelist,
  saveWhitelist
}
