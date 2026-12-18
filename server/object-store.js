const URL_EXPIRES_SEC = 3 * 60 * 60

let corsReady = false

function fail(status, message) {
  const err = new Error(message)
  err.status = status
  throw err
}

function bucketName() {
  return (process.env.LICENSEKEYSOSSBUCKET || process.env.LICENSE_KEYS_OSS_BUCKET || '').trim()
}

const PUT_CONTENT_TYPE = 'application/octet-stream'

function encodeOssPath(path) {
  return path.split('/').map(part => {
    return encodeURIComponent(part).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
  }).join('/')
}

// 签名按 OSS 规则编码括号等字符。url.format 不会编码它们，浏览器按原样请求时签名对不上，OSS 返回 403。
function alignSignedPath(raw) {
  const queryAt = raw.indexOf('?')
  const pathEnd = queryAt >= 0 ? queryAt : raw.length
  const originEnd = raw.indexOf('/', raw.indexOf('//') + 2)
  if (originEnd < 0 || originEnd >= pathEnd) return raw
  const path = decodeURIComponent(raw.slice(originEnd, pathEnd))
  return raw.slice(0, originEnd) + encodeOssPath(path) + raw.slice(pathEnd)
}

function ossCredentials() {
  if (!bucketName() || !process.env.ALIBABA_CLOUD_ACCESS_KEY_ID || !process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET) {
    fail(503, '未配置 OSS，无法保存文件')
  }
  const regionRaw = (process.env.LICENSEKEYSOSSREGION || process.env.OSS_REGION || 'cn-hangzhou').trim()
  return {
    region: regionRaw.startsWith('oss-') ? regionRaw : `oss-${regionRaw}`,
    bucket: bucketName(),
    secure: true,
    accessKeyId: process.env.ALIBABA_CLOUD_ACCESS_KEY_ID,
    accessKeySecret: process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET,
    stsToken: process.env.ALIBABA_CLOUD_SECURITY_TOKEN,
    authorizationV4: true
  }
}

// 对外下载地址的主机名。空则签名仍指向桶的默认域名。
function publicHost() {
  return (process.env.LICENSEKEYSOSSHOST || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')
}

function createOssClient() {
  const OSS = require('ali-oss')
  return new OSS(ossCredentials())
}

// 签名必须用对外域名生成。事后改主机名会使 V4 签名失效。
function createSigningClient() {
  const host = publicHost()
  if (!host) return createOssClient()
  const OSS = require('ali-oss')
  return new OSS({ ...ossCredentials(), endpoint: host, cname: true })
}

function allowsBrowserPut(rules) {
  return (rules || []).some(rule => {
    const methods = [].concat(rule.allowedMethod || []).map(String)
    const origins = [].concat(rule.allowedOrigin || []).map(String)
    const headers = [].concat(rule.allowedHeader || []).map(String)
    return methods.includes('PUT') && origins.includes('*') && (headers.includes('*') || headers.includes('Content-Type'))
  })
}

// 安装包由浏览器直传 OSS。桶若还没放开 PUT，补一条跨域规则，已有规则保留。
async function ensureBrowserCors() {
  if (corsReady) return
  const client = createOssClient()
  const bucket = bucketName()
  let rules = []
  try {
    const current = await client.getBucketCORS(bucket)
    rules = current && Array.isArray(current.rules) ? current.rules : []
  } catch (e) {
    if (e.status !== 404 && e.code !== 'NoSuchCORSConfiguration') throw e
  }
  if (allowsBrowserPut(rules)) {
    corsReady = true
    return
  }
  const next = rules
    .map(rule => ({
      allowedOrigin: rule.allowedOrigin,
      allowedMethod: rule.allowedMethod,
      allowedHeader: rule.allowedHeader,
      exposeHeader: rule.exposeHeader,
      maxAgeSeconds: rule.maxAgeSeconds
    }))
    .filter(rule => rule.allowedOrigin && rule.allowedMethod)
  next.push({
    allowedOrigin: '*',
    allowedMethod: ['GET', 'PUT', 'HEAD'],
    allowedHeader: '*',
    exposeHeader: 'ETag',
    maxAgeSeconds: 600
  })
  await client.putBucketCORS(bucket, next)
  corsReady = true
}

async function putObject(key, buffer) {
  await createOssClient().put(key, buffer)
}

async function getObject(key) {
  try {
    const result = await createOssClient().get(key)
    return result.content
  } catch (e) {
    if (e.status === 404 || e.code === 'NoSuchKey') fail(404, '文件不存在')
    throw e
  }
}

async function deleteObject(key) {
  if (!key) return
  try {
    await createOssClient().delete(key)
  } catch (e) {
    if (e.status === 404 || e.code === 'NoSuchKey') return
    throw e
  }
}

async function objectSize(key) {
  let meta
  try {
    meta = await createOssClient().getObjectMeta(key)
  } catch (e) {
    if (e.status === 404 || e.code === 'NoSuchKey') fail(404, '文件不存在')
    throw e
  }
  const headers = meta && meta.res && meta.res.headers ? meta.res.headers : {}
  const size = Number(headers['content-length'] || headers['Content-Length'])
  if (!Number.isFinite(size)) fail(404, '文件不存在')
  return size
}

// 浏览器上传 File 会自带 MIME。签名里的 Content-Type 必须和实际上传一致，否则 OSS 返回 403。
async function signPutUrl(key) {
  await ensureBrowserCors()
  const url = await createSigningClient().signatureUrlV4('PUT', URL_EXPIRES_SEC, {
    headers: { 'content-type': PUT_CONTENT_TYPE }
  }, key)
  return alignSignedPath(url)
}

async function signGetUrl(key, fileName) {
  const encoded = encodeURIComponent(fileName)
  const ascii = String(fileName || 'download').replace(/[^\x20-\x7E]/g, '_')
  const disposition = `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
  const url = await createSigningClient().signatureUrlV4('GET', URL_EXPIRES_SEC, {
    queries: { 'response-content-disposition': disposition }
  }, key)
  return alignSignedPath(url)
}

module.exports = {
  PUT_CONTENT_TYPE,
  putObject,
  getObject,
  deleteObject,
  objectSize,
  signPutUrl,
  signGetUrl
}
