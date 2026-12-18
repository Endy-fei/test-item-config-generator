const crypto = require('crypto')
const path = require('path')
const { otsRead, otsWrite, otsDelete } = require('./ots')
const { putObject, deleteObject } = require('./object-store')
const { issueUpload, takeUpload, signedDownload } = require('./direct-files')

const LIBRARY_KEY = 'scheme-library.json'
const MAX_FILE_BYTES = 8 * 1024 * 1024
const PACK_LIMIT = 30
const PACK_BYTES = 32 * 1024 * 1024

function fail(status, message) {
  const err = new Error(message)
  err.status = status
  throw err
}

function chunkKey(id, index) {
  return `scheme-file/${id}/${index}`
}

function schemeObjectKey(id, fileName) {
  return `library/schemes/${id}/${fileName}`
}

function safeFileName(name) {
  const base = path.basename(String(name || '').replace(/\\/g, '/')).replace(/["\r\n]/g, '').trim()
  if (!/\.xlsx?$/i.test(base)) fail(400, '请上传 Excel 方案文件（.xlsx 或 .xls）')
  if (base.length > 180) fail(400, '文件名过长')
  return base
}

function readNameNotes(body) {
  const name = String(body.name ?? '').trim()
  const category = String(body.category ?? '').trim()
  const notes = String(body.notes ?? '').trim()
  if (!name) fail(400, '请填写方案名称')
  if (name.length > 80) fail(400, '方案名称过长')
  if (!category) fail(400, '请填写分类')
  if (category.length > 40) fail(400, '分类名称过长')
  if (notes.length > 2000) fail(400, '说明过长')
  return { name, category, notes }
}

function categoryFolder(category) {
  const text = String(category || '未分类').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim()
  return (text || '未分类').slice(0, 40)
}

function byPublishedDesc(a, b) {
  return String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''))
}

function publicScheme(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category || '未分类',
    fileName: row.fileName,
    size: row.size,
    notes: row.notes || '',
    publishedAt: row.publishedAt,
    updatedAt: row.updatedAt,
    publishedByName: row.publishedByName || ''
  }
}

function actorOf(actor) {
  return {
    publishedBy: actor && actor.id ? actor.id : '',
    publishedByName: actor && (actor.name || actor.id) ? (actor.name || actor.id) : ''
  }
}

async function loadSchemes() {
  const data = await otsRead(LIBRARY_KEY)
  const schemes = data && Array.isArray(data.schemes) ? data.schemes : []
  return schemes.slice().sort(byPublishedDesc)
}

async function saveSchemes(schemes) {
  await otsWrite(LIBRARY_KEY, { schemes })
}

async function deleteChunksFrom(id, start, end) {
  for (let i = start; i < end; i++) {
    await otsDelete(chunkKey(id, i))
  }
}

async function listSchemes(category) {
  const rows = (await loadSchemes()).map(publicScheme)
  const wanted = String(category ?? '').trim()
  if (!wanted) return rows
  return rows.filter(row => row.category === wanted)
}

async function createSchemeUpload(body) {
  const input = body || {}
  const fileName = safeFileName(input.fileName)
  const size = Number(input.size)
  if (!Number.isInteger(size) || size <= 0) fail(400, '方案文件是空的')
  if (size > MAX_FILE_BYTES) fail(400, '方案文件不能超过 8MB')
  return issueUpload({ keyPrefix: 'library/schemes/', fileName, size })
}

async function takeSchemeUpload(ticket) {
  try {
    return await takeUpload(ticket)
  } catch (e) {
    if (e.status === 400 && e.message === '上传凭证已过期，请重新选择文件') fail(400, '上传凭证已过期，请重新选择方案文件')
    if (e.status === 400 && e.message === '文件还没有上传完成') fail(400, '方案文件还没有上传完成')
    if (e.status === 400 && e.message === '文件大小与上传不一致') fail(400, '方案文件大小与上传不一致')
    throw e
  }
}

async function createScheme(body, actor) {
  const input = body || {}
  const meta = readNameNotes(input)
  const uploaded = await takeSchemeUpload(input.ticket)
  const now = new Date().toISOString()
  const id = `sch-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
  const who = actorOf(actor)
  const row = {
    id,
    name: meta.name,
    category: meta.category,
    notes: meta.notes,
    fileName: uploaded.fileName,
    size: uploaded.size,
    objectKey: uploaded.objectKey,
    publishedAt: now,
    updatedAt: now,
    publishedBy: who.publishedBy,
    publishedByName: who.publishedByName
  }
  const schemes = await loadSchemes()
  schemes.push(row)
  schemes.sort(byPublishedDesc)
  try {
    await saveSchemes(schemes)
  } catch (e) {
    await deleteObject(uploaded.objectKey)
    throw e
  }
  return publicScheme(row)
}

async function updateScheme(id, body) {
  const input = body || {}
  const schemes = await loadSchemes()
  const index = schemes.findIndex(row => row.id === id)
  if (index < 0) fail(404, '方案不存在')
  const existing = schemes[index]
  const meta = readNameNotes(input)
  let next = {
    ...existing,
    name: meta.name,
    category: meta.category,
    notes: meta.notes,
    updatedAt: new Date().toISOString()
  }
  let uploaded = null
  if (input.ticket) {
    uploaded = await takeSchemeUpload(input.ticket)
    if (existing.chunkCount) await deleteChunksFrom(id, 0, existing.chunkCount)
    next = {
      ...next,
      fileName: uploaded.fileName,
      size: uploaded.size,
      objectKey: uploaded.objectKey,
      chunkCount: 0
    }
  }
  schemes[index] = next
  schemes.sort(byPublishedDesc)
  try {
    await saveSchemes(schemes)
  } catch (e) {
    if (uploaded) await deleteObject(uploaded.objectKey)
    throw e
  }
  if (uploaded && existing.objectKey && existing.objectKey !== uploaded.objectKey) {
    await deleteObject(existing.objectKey)
  }
  return publicScheme(next)
}

async function deleteScheme(id) {
  const schemes = await loadSchemes()
  const row = schemes.find(item => item.id === id)
  if (!row) fail(404, '方案不存在')
  await saveSchemes(schemes.filter(item => item.id !== id))
  if (row.objectKey) await deleteObject(row.objectKey)
  await deleteChunksFrom(id, 0, row.chunkCount || 0)
}

function zipEntryName(row, used) {
  const folder = categoryFolder(row.category)
  const base = row.fileName
  let name = `${folder}/${base}`
  if (used.has(name.toLowerCase())) {
    const ext = path.extname(base)
    const stem = path.basename(base, ext)
    name = `${folder}/${stem}_${row.id}${ext}`
  }
  used.add(name.toLowerCase())
  return name
}

async function ensureStoredObject(row) {
  if (row.objectKey) return row
  const parts = []
  for (let i = 0; i < (row.chunkCount || 0); i++) {
    const chunk = await otsRead(chunkKey(row.id, i))
    if (!chunk || typeof chunk.data !== 'string') fail(404, '方案文件不完整')
    parts.push(Buffer.from(chunk.data, 'base64'))
  }
  const buffer = Buffer.concat(parts)
  if (!buffer.length || buffer.length !== row.size) fail(404, '方案文件不完整')
  const objectKey = schemeObjectKey(row.id, row.fileName)
  await putObject(objectKey, buffer)
  await deleteChunksFrom(row.id, 0, row.chunkCount || 0)
  const schemes = await loadSchemes()
  const index = schemes.findIndex(item => item.id === row.id)
  if (index >= 0) {
    schemes[index] = { ...schemes[index], objectKey, chunkCount: 0 }
    await saveSchemes(schemes)
  }
  return { ...row, objectKey, chunkCount: 0 }
}

async function packSchemes(ids) {
  const unique = [...new Set((Array.isArray(ids) ? ids : []).map(id => String(id || '').trim()).filter(Boolean))]
  if (!unique.length) fail(400, '请选择要下载的方案')
  if (unique.length > PACK_LIMIT) fail(400, `一次最多打包 ${PACK_LIMIT} 个方案`)
  const byId = new Map((await loadSchemes()).map(row => [row.id, row]))
  const picked = unique.map(id => {
    const row = byId.get(id)
    if (!row) fail(404, '有方案不存在或已删除')
    return row
  })
  const total = picked.reduce((sum, row) => sum + (row.size || 0), 0)
  if (total > PACK_BYTES) fail(400, '所选方案合计超过 32MB')
  const used = new Set()
  const files = []
  for (const row of picked) {
    const stored = await ensureStoredObject(row)
    const link = await signedDownload(stored.objectKey, stored.fileName, stored.size, '方案文件不完整')
    files.push({ fileName: zipEntryName(row, used), url: link.url })
  }
  const categories = [...new Set(picked.map(row => categoryFolder(row.category)))]
  return {
    fileName: `${categories.length === 1 ? categories[0] : '检测方案'}.zip`,
    files
  }
}

async function readSchemeDownload(id) {
  const row = (await loadSchemes()).find(item => item.id === id)
  if (!row) fail(404, '方案不存在')
  const stored = await ensureStoredObject(row)
  return signedDownload(stored.objectKey, stored.fileName, stored.size, '方案文件不完整')
}

module.exports = {
  LIBRARY_KEY,
  listSchemes,
  createSchemeUpload,
  createScheme,
  updateScheme,
  deleteScheme,
  packSchemes,
  readSchemeDownload
}
