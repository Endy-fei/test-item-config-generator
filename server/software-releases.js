const crypto = require('crypto')
const path = require('path')
const { otsRead, otsWrite } = require('./ots')
const { deleteObject } = require('./object-store')
const { issueUpload, takeUpload, signedDownload } = require('./direct-files')

const RELEASES_KEY = 'software-releases.json'
const MAX_PACKAGE_BYTES = 1024 * 1024 * 1024

function fail(status, message) {
  const err = new Error(message)
  err.status = status
  throw err
}

function safePackageName(name) {
  const base = path.basename(String(name || '').replace(/\\/g, '/')).replace(/["\r\n]/g, '').trim()
  if (!/\.(zip|exe|msi|7z)$/i.test(base)) fail(400, '请上传安装包（.zip、.exe、.msi 或 .7z）')
  if (base.length > 180) fail(400, '文件名过长')
  return base
}

function readPackageSize(size) {
  const bytes = Number(size)
  if (!Number.isInteger(bytes) || bytes <= 0) fail(400, '安装包是空的')
  if (bytes > MAX_PACKAGE_BYTES) fail(400, '安装包不能超过 1GB')
  return bytes
}

function readMeta(body) {
  const name = String(body.name ?? '').trim()
  const version = String(body.version ?? '').trim()
  const notes = String(body.notes ?? '').trim()
  if (!name) fail(400, '请填写软件名称')
  if (name.length > 80) fail(400, '软件名称过长')
  if (version.length > 40) fail(400, '版本号过长')
  if (notes.length > 4000) fail(400, '更新说明过长')
  return { name, version, notes }
}

function byPublishedDesc(a, b) {
  return String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''))
}

function publicRelease(row) {
  return {
    id: row.id,
    name: row.name,
    version: row.version || '',
    fileName: row.fileName || '',
    size: row.size || 0,
    hasFile: !!row.objectKey,
    downloadUrl: row.objectKey ? '' : (row.downloadUrl || ''),
    notes: row.notes || '',
    publishedAt: row.publishedAt,
    updatedAt: row.updatedAt,
    publishedByName: row.publishedByName || ''
  }
}

async function loadReleases() {
  const data = await otsRead(RELEASES_KEY)
  const releases = data && Array.isArray(data.releases) ? data.releases : []
  return releases.slice().sort(byPublishedDesc)
}

async function saveReleases(releases) {
  await otsWrite(RELEASES_KEY, { releases })
}

async function listReleases() {
  return (await loadReleases()).map(publicRelease)
}

async function createUploadTicket(body) {
  const input = body || {}
  const fileName = safePackageName(input.fileName)
  const size = readPackageSize(input.size)
  return issueUpload({ keyPrefix: 'library/software/', fileName, size })
}

async function consumeUploadTicket(ticket) {
  try {
    return await takeUpload(ticket)
  } catch (e) {
    if (e.status === 400 && e.message === '上传凭证已过期，请重新选择文件') fail(400, '上传凭证已过期，请重新选择安装包')
    if (e.status === 400 && e.message === '文件还没有上传完成') fail(400, '安装包还没有上传完成')
    if (e.status === 400 && e.message === '文件大小与上传不一致') fail(400, '安装包大小与上传不一致')
    throw e
  }
}

async function createRelease(body, actor) {
  const input = body || {}
  const meta = readMeta(input)
  const uploaded = await consumeUploadTicket(input.ticket)
  const now = new Date().toISOString()
  const id = `sw-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
  const row = {
    id,
    name: meta.name,
    version: meta.version,
    notes: meta.notes,
    fileName: uploaded.fileName,
    size: uploaded.size,
    objectKey: uploaded.objectKey,
    publishedAt: now,
    updatedAt: now,
    publishedBy: actor && actor.id ? actor.id : '',
    publishedByName: actor && (actor.name || actor.id) ? (actor.name || actor.id) : ''
  }
  const releases = await loadReleases()
  releases.push(row)
  releases.sort(byPublishedDesc)
  try {
    await saveReleases(releases)
  } catch (e) {
    await deleteObject(uploaded.objectKey)
    throw e
  }
  return publicRelease(row)
}

async function updateRelease(id, body) {
  const input = body || {}
  const releases = await loadReleases()
  const index = releases.findIndex(row => row.id === id)
  if (index < 0) fail(404, '软件不存在')
  const existing = releases[index]
  const meta = readMeta(input)
  let next = {
    ...existing,
    name: meta.name,
    version: meta.version,
    notes: meta.notes,
    updatedAt: new Date().toISOString()
  }
  let uploaded = null
  if (input.ticket) {
    uploaded = await consumeUploadTicket(input.ticket)
    next = {
      ...next,
      fileName: uploaded.fileName,
      size: uploaded.size,
      objectKey: uploaded.objectKey,
      downloadUrl: ''
    }
  }
  releases[index] = next
  releases.sort(byPublishedDesc)
  try {
    await saveReleases(releases)
  } catch (e) {
    if (uploaded) await deleteObject(uploaded.objectKey)
    throw e
  }
  if (uploaded && existing.objectKey && existing.objectKey !== uploaded.objectKey) {
    await deleteObject(existing.objectKey)
  }
  return publicRelease(next)
}

async function deleteRelease(id) {
  const releases = await loadReleases()
  const row = releases.find(item => item.id === id)
  if (!row) fail(404, '软件不存在')
  await saveReleases(releases.filter(item => item.id !== id))
  if (row.objectKey) await deleteObject(row.objectKey)
}

async function readReleaseDownload(id) {
  const row = (await loadReleases()).find(item => item.id === id)
  if (!row) fail(404, '软件不存在')
  if (!row.objectKey) fail(404, '该软件没有上传安装包')
  return signedDownload(row.objectKey, row.fileName, row.size, '安装包不完整')
}

module.exports = {
  RELEASES_KEY,
  listReleases,
  createUploadTicket,
  createRelease,
  updateRelease,
  deleteRelease,
  readReleaseDownload
}
