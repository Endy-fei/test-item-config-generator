const crypto = require('crypto')
const { otsRead, otsWrite, otsDelete } = require('./ots')
const { PUT_CONTENT_TYPE, deleteObject, objectSize, signPutUrl, signGetUrl } = require('./object-store')

const UPLOAD_PREFIX = 'file-upload/'
const UPLOAD_TTL_MS = 3 * 60 * 60 * 1000
const HARD_LIMIT = 1024 * 1024 * 1024

function fail(status, message) {
  const err = new Error(message)
  err.status = status
  throw err
}

function readSize(size) {
  const bytes = Number(size)
  if (!Number.isInteger(bytes) || bytes <= 0) fail(400, '文件是空的')
  if (bytes > HARD_LIMIT) fail(400, '文件不能超过 1GB')
  return bytes
}

async function issueUpload({ keyPrefix, fileName, size }) {
  const bytes = readSize(size)
  const id = `up-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
  const objectKey = `${keyPrefix}${id}/${fileName}`
  const key = `${UPLOAD_PREFIX}${id}`
  await otsWrite(key, {
    objectKey,
    fileName,
    size: bytes,
    exp: Date.now() + UPLOAD_TTL_MS
  })
  try {
    const uploadUrl = await signPutUrl(objectKey)
    return { ticket: id, uploadUrl, objectKey, contentType: PUT_CONTENT_TYPE }
  } catch (e) {
    await otsDelete(key)
    throw e
  }
}

async function takeUpload(ticket) {
  const id = String(ticket || '').trim()
  if (!/^up-[a-z0-9]+-[a-f0-9]{6}$/.test(id)) fail(400, '上传凭证无效')
  const key = `${UPLOAD_PREFIX}${id}`
  const row = await otsRead(key)
  if (!row || !row.objectKey) fail(400, '上传凭证无效')
  if (row.exp < Date.now()) {
    await otsDelete(key)
    await deleteObject(row.objectKey)
    fail(400, '上传凭证已过期，请重新选择文件')
  }
  let actual
  try {
    actual = await objectSize(row.objectKey)
  } catch (e) {
    if (e.status === 404) fail(400, '文件还没有上传完成')
    throw e
  }
  if (actual !== row.size) {
    await deleteObject(row.objectKey)
    await otsDelete(key)
    fail(400, '文件大小与上传不一致')
  }
  await otsDelete(key)
  return row
}

async function signedDownload(objectKey, fileName, expectedSize, incomplete) {
  let size
  try {
    size = await objectSize(objectKey)
  } catch (e) {
    if (e.status === 404) fail(404, incomplete)
    throw e
  }
  if (size !== expectedSize) fail(404, incomplete)
  return {
    url: await signGetUrl(objectKey, fileName),
    fileName
  }
}

module.exports = {
  issueUpload,
  takeUpload,
  signedDownload
}
