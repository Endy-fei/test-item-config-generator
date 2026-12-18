const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { otsRead, otsWrite, otsDelete, otsListByPrefix } = require('./ots')

const HISTORY_KEY = 'license-history.json'
const KEY_PREFIX = 'k#'
const KEY_META_KEY = 'license-keys-meta.json'
const KEYS_MIGRATED_KEY = 'license-keys-migrated.json'
const DOTNET_MAX = '9999-12-31T23:59:59.9999999'

function b64url(buf) {
  return minimalUnsigned(buf).toString('base64url')
}

function minimalUnsigned(buf) {
  const bytes = Buffer.from(buf)
  let i = 0
  while (i < bytes.length - 1 && bytes[i] === 0) i++
  return i === 0 ? bytes : bytes.subarray(i)
}

function padUnsigned(buf, length) {
  const bytes = Buffer.from(buf)
  if (bytes.length === length) return bytes
  if (bytes.length > length) {
    const stripped = minimalUnsigned(bytes)
    if (stripped.length === length) return stripped
    throw new Error(`RSA 字段长度 ${bytes.length} 无法对齐到 ${length}`)
  }
  const out = Buffer.alloc(length)
  bytes.copy(out, length - bytes.length)
  return out
}

function jwkToDotNetXml(jwk, { includePrivate = false } = {}) {
  const modulus = Buffer.from(jwk.n, 'base64url')
  const parts = [
    `<Modulus>${modulus.toString('base64')}</Modulus>`,
    `<Exponent>${Buffer.from(jwk.e, 'base64url').toString('base64')}</Exponent>`
  ]
  if (includePrivate) {
    const half = Math.floor((modulus.length + 1) / 2)
    const field = (value, length) => padUnsigned(Buffer.from(value, 'base64url'), length).toString('base64')
    parts.push(
      `<P>${field(jwk.p, half)}</P>`,
      `<Q>${field(jwk.q, half)}</Q>`,
      `<D>${field(jwk.d, modulus.length)}</D>`,
      `<DP>${field(jwk.dp, half)}</DP>`,
      `<DQ>${field(jwk.dq, half)}</DQ>`,
      `<InverseQ>${field(jwk.qi, half)}</InverseQ>`
    )
  }
  return `<RSAKeyValue>${parts.join('')}</RSAKeyValue>`
}

function canonicalDotNetRsaXml(xml) {
  const text = String(xml).trim()
  const read = (tag) => {
    const m = text.match(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i'))
    return m ? Buffer.from(m[1], 'base64') : null
  }
  const modulus = read('Modulus')
  if (!modulus || !read('D')) return text
  const half = Math.floor((modulus.length + 1) / 2)
  const widths = { D: modulus.length, P: half, Q: half, DP: half, DQ: half, InverseQ: half }
  let out = text
  for (const [tag, length] of Object.entries(widths)) {
    const raw = read(tag)
    if (!raw || raw.length === length) continue
    const padded = padUnsigned(raw, length).toString('base64')
    out = out.replace(new RegExp(`<${tag}>[^<]*</${tag}>`, 'i'), `<${tag}>${padded}</${tag}>`)
  }
  return out
}

function generateRsaKeyPairXml() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'jwk' },
    privateKeyEncoding: { type: 'pkcs8', format: 'jwk' }
  })
  return {
    privateXml: jwkToDotNetXml(privateKey, { includePrivate: true }),
    publicXml: jwkToDotNetXml(publicKey, { includePrivate: false })
  }
}

function fingerprintFromRsaXml(xml) {
  const m = String(xml).match(/<Modulus>([^<]+)<\/Modulus>/i)
  if (!m) throw new Error('RSA XML 缺少 <Modulus>')
  return crypto.createHash('sha256').update(m[1], 'utf8').digest('hex').toUpperCase()
}

function publicXmlFromPrivateXml(privateXml) {
  const get = (tag) => {
    const m = String(privateXml).match(new RegExp(`<${tag}>([^<]+)</${tag}>`, 'i'))
    if (!m) throw new Error(`RSA XML 缺少 <${tag}>`)
    return m[1]
  }
  return `<RSAKeyValue><Modulus>${get('Modulus')}</Modulus><Exponent>${get('Exponent')}</Exponent></RSAKeyValue>`
}

function isOssKeysConfigured() {
  const bucket = (process.env.LICENSEKEYSOSSBUCKET || process.env.LICENSE_KEYS_OSS_BUCKET || '').trim()
  const object = (process.env.LICENSEKEYSOSSOBJECT || process.env.LICENSE_KEYS_OSS_OBJECT || '').trim()
  return !!(bucket && object)
}

function createOssClient() {
  const bucket = (process.env.LICENSEKEYSOSSBUCKET || process.env.LICENSE_KEYS_OSS_BUCKET || '').trim()
  const object = (process.env.LICENSEKEYSOSSOBJECT || process.env.LICENSE_KEYS_OSS_OBJECT || '').trim()
  if (!bucket || !object) return null

  const accessKeyId = process.env.ALIBABA_CLOUD_ACCESS_KEY_ID
  const accessKeySecret = process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET
  if (!accessKeyId || !accessKeySecret) {
    console.warn('[license] OSS 指针已配置但缺少函数角色临时凭证，跳过 OSS')
    return null
  }

  let OSS
  try {
    OSS = require('ali-oss')
  } catch (e) {
    console.warn('[license] 未安装 ali-oss，跳过 OSS:', e.message)
    return null
  }

  const regionRaw = (process.env.LICENSEKEYSOSSREGION || process.env.OSS_REGION || 'cn-hangzhou').trim()
  const region = regionRaw.startsWith('oss-') ? regionRaw : `oss-${regionRaw}`

  return {
    client: new OSS({
      region,
      bucket,
      accessKeyId,
      accessKeySecret,
      stsToken: process.env.ALIBABA_CLOUD_SECURITY_TOKEN,
      authorizationV4: true
    }),
    bucket,
    object
  }
}

function keyRowKey(version) {
  return KEY_PREFIX + String(version)
}

function versionFromKeyRow(key) {
  return key.startsWith(KEY_PREFIX) ? key.slice(KEY_PREFIX.length) : null
}

async function listAllKeyRows() {
  const items = []
  let cursor
  do {
    const page = await otsListByPrefix(KEY_PREFIX, { startAfter: cursor, limit: 200, backward: false })
    items.push(...page.items)
    cursor = page.nextCursor
  } while (cursor)
  return items
}

async function loadKeyMapFromStore() {
  const map = {}
  const meta = {}
  for (const { key, val } of await listAllKeyRows()) {
    const ver = versionFromKeyRow(key)
    if (!ver || !val || !val.rsaXml) continue
    map[ver] = canonicalDotNetRsaXml(val.rsaXml)
    meta[ver] = { fingerprint: val.fingerprint || null, updatedAt: val.updatedAt || null }
  }
  return { map, meta }
}

/**
 * 将 OSS / 环境变量 / 本地 keys 目录中的私钥迁入 TableStore（一行一版本）。
 * 已有迁移标记则跳过；可重复执行，已存在的版本不会覆盖。
 */
async function migrateKeysIfNeeded() {
  const marker = await otsRead(KEYS_MIGRATED_KEY)
  if (marker && marker.migrated) return { migrated: 0, source: 'done' }

  const existing = await listAllKeyRows()
  const existingVers = new Set(existing.map(({ key }) => versionFromKeyRow(key)).filter(Boolean))

  let map = {}
  let source = null

  if (isOssKeysConfigured()) {
    try {
      if (createOssClient()) {
        const fromOss = await loadKeysFromOss()
        if (fromOss && Object.keys(fromOss).length) {
          map = fromOss
          source = 'oss'
        }
      } else {
        console.warn('[license] OSS 指针已配置但无凭证，跳过 OSS 迁移')
      }
    } catch (e) {
      console.warn('[license] 从 OSS 迁移私钥失败:', e.message)
    }
  }

  if (!Object.keys(map).length) {
    const fromEnv = normalizeKeyMap(loadKeysFromEnv())
    if (Object.keys(fromEnv).length) {
      map = fromEnv
      source = 'env'
    }
  }
  if (!Object.keys(map).length) {
    const fromLocal = normalizeKeyMap(loadKeysFromLocalDir())
    if (Object.keys(fromLocal).length) {
      map = fromLocal
      source = 'local'
    }
  }

  if (!Object.keys(map).length) {
    if (existingVers.size) {
      await otsWrite(KEYS_MIGRATED_KEY, {
        migrated: true,
        migratedAt: new Date().toISOString(),
        count: existingVers.size,
        source: 'store'
      })
    }
    return { migrated: 0, source: existingVers.size ? 'store' : null }
  }

  const oldMeta = await otsRead(KEY_META_KEY)
  const now = new Date().toISOString()
  let migrated = 0
  for (const [ver, xml] of Object.entries(map)) {
    if (existingVers.has(ver)) continue
    await otsWrite(keyRowKey(ver), {
      rsaXml: xml,
      fingerprint: fingerprintFromRsaXml(xml),
      updatedAt: (oldMeta && oldMeta[ver] && oldMeta[ver].updatedAt) || now
    })
    migrated++
  }
  await otsWrite(KEYS_MIGRATED_KEY, {
    migrated: true,
    migratedAt: now,
    count: existingVers.size + migrated,
    source
  })
  if (migrated) {
    console.log(`[license] 已将 ${migrated} 个版本私钥迁入 TableStore（来源 ${source}）`)
  }
  return { migrated, source }
}

async function persistKeyMapToOss(map) {
  const oss = createOssClient()
  if (!oss) throw new Error('OSS 未配置或不可用')
  const { client, bucket, object } = oss
  await client.put(object, Buffer.from(JSON.stringify(map, null, 2), 'utf8'))
  console.log(`[license] 已写入 OSS 私钥: oss://${bucket}/${object}，版本数=${Object.keys(map).length}`)
}

function persistKeyMapToLocalDir(map) {
  const dir = path.join(__dirname, 'keys')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  for (const name of fs.readdirSync(dir)) {
    if (/^private_v.+\.key$/i.test(name)) {
      fs.unlinkSync(path.join(dir, name))
    }
  }
  for (const [ver, xml] of Object.entries(map)) {
    fs.writeFileSync(path.join(dir, `private_v${ver}.key`), `${xml.trim()}\n`, 'utf8')
  }
}

/**
 * 保存私钥 map：完整覆盖写入 TableStore（一行一版本）。
 */
async function savePrivateKeyMap(map) {
  const normalized = normalizeKeyMap(map)
  const meta = {}
  const now = new Date().toISOString()
  const keep = new Set(Object.keys(normalized))
  for (const [ver, xml] of Object.entries(normalized)) {
    const fingerprint = fingerprintFromRsaXml(xml)
    meta[ver] = { updatedAt: now, fingerprint }
    await otsWrite(keyRowKey(ver), { rsaXml: xml, fingerprint, updatedAt: now })
  }
  for (const { key } of await listAllKeyRows()) {
    const ver = versionFromKeyRow(key)
    if (ver && !keep.has(ver)) await otsDelete(keyRowKey(ver))
  }
  await otsWrite(KEYS_MIGRATED_KEY, {
    migrated: true,
    migratedAt: now,
    count: keep.size,
    source: 'save'
  })
  clearPrivateKeyCache()
  return { map: normalized, meta }
}

function setKeyMetaReader() {
  // 指纹与更新时间已存在各版本行内，保留空实现以免旧调用方报错
}

async function listKeyInfos() {
  await migrateKeysIfNeeded()
  const { map, meta } = await loadKeyMapFromStore()
  const infos = []
  for (const [version, xml] of Object.entries(map)) {
    infos.push({
      version,
      fingerprint: meta[version]?.fingerprint || fingerprintFromRsaXml(xml),
      updatedAt: meta[version]?.updatedAt || null
    })
  }
  return infos.sort((a, b) => a.version.localeCompare(b.version))
}

function parseDotNetRsaXml(xml) {
  const get = (tag) => {
    const m = String(xml).match(new RegExp(`<${tag}>([^<]+)</${tag}>`, 'i'))
    if (!m) throw new Error(`RSA XML 缺少 <${tag}>`)
    return Buffer.from(m[1], 'base64')
  }
  const jwk = {
    kty: 'RSA',
    n: b64url(get('Modulus')),
    e: b64url(get('Exponent')),
    d: b64url(get('D')),
    p: b64url(get('P')),
    q: b64url(get('Q')),
    dp: b64url(get('DP')),
    dq: b64url(get('DQ')),
    qi: b64url(get('InverseQ'))
  }
  return crypto.createPrivateKey({ key: jwk, format: 'jwk' })
}

function loadKeysFromEnv() {
  let raw = process.env.LICENSEPRIVATEKEYS || process.env.LICENSE_PRIVATE_KEYS || ''
  if (!raw || !raw.trim() || raw.trim() === '{}') return {}
  raw = raw.trim()
  // 云上部署用 base64 注入，避免 RSA XML 的 < > 破坏 ROS/FC API JSON
  if (raw.startsWith('b64:')) {
    raw = Buffer.from(raw.slice(4), 'base64').toString('utf8')
  } else if (!raw.startsWith('{') && /^[A-Za-z0-9+/=]+$/.test(raw) && raw.length > 8) {
    try {
      const decoded = Buffer.from(raw, 'base64').toString('utf8')
      if (decoded.startsWith('{')) raw = decoded
    } catch { /* keep raw */ }
  }
  const obj = JSON.parse(raw)
  if (typeof obj !== 'object' || Array.isArray(obj)) throw new Error('LICENSEPRIVATEKEYS 必须是 JSON 对象')
  return obj
}

function loadKeysFromLocalDir() {
  const dir = path.join(__dirname, 'keys')
  if (!fs.existsSync(dir)) return {}
  const map = {}
  for (const name of fs.readdirSync(dir)) {
    const m = name.match(/^private_v(.+)\.key$/i)
    if (!m) continue
    map[m[1]] = fs.readFileSync(path.join(dir, name), 'utf-8').trim()
  }
  return map
}

function normalizeKeyMap(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {}
  const map = {}
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && v.includes('RSAKeyValue')) map[k] = canonicalDotNetRsaXml(v.trim())
  }
  return map
}

async function loadKeysFromOss() {
  const oss = createOssClient()
  if (!oss) return null
  const { client, bucket, object } = oss

  try {
    const result = await client.get(object)
    const body = result.content
    const text = Buffer.isBuffer(body) ? body.toString('utf8') : String(body)
    const parsed = JSON.parse(text)
    const map = normalizeKeyMap(parsed)
    console.log(`[license] 已从 OSS 加载私钥: oss://${bucket}/${object}，版本数=${Object.keys(map).length}`)
    return map
  } catch (e) {
    const code = e.code || e.name || ''
    const status = e.status || e.statusCode
    if (code === 'NoSuchKey' || status === 404) {
      console.log(`[license] OSS 私钥对象不存在: oss://${bucket}/${object}，视为空 map`)
      return {}
    }
    console.error(`[license] 读取 OSS 私钥失败 (${code}):`, e.message)
    throw new Error(`读取 OSS 私钥失败 (${code}): ${e.message}`)
  }
}

/**
 * 管理端写入前加载完整 key map（TableStore）。
 */
async function loadPrivateKeyMapForWrite() {
  return ensurePrivateKeyMap()
}

let _keyCache = null
let _keyLoadPromise = null

function clearPrivateKeyCache() {
  _keyCache = null
  _keyLoadPromise = null
}

/**
 * 加载私钥 map：以 TableStore 为准。若尚无 k# 行，则从 OSS / env / 本地目录迁移一次。
 */
async function ensurePrivateKeyMap() {
  if (_keyCache) return _keyCache
  if (_keyLoadPromise) return _keyLoadPromise

  _keyLoadPromise = (async () => {
    await migrateKeysIfNeeded()
    const { map } = await loadKeyMapFromStore()
    _keyCache = map
    return _keyCache
  })()

  try {
    return await _keyLoadPromise
  } catch (e) {
    _keyLoadPromise = null
    throw e
  }
}

async function listVersions() {
  return Object.keys(await ensurePrivateKeyMap()).sort()
}

async function getPrivateKey(version) {
  const map = await ensurePrivateKeyMap()
  const xml = map[version]
  if (!xml) {
    const err = new Error(`该版本未配置私钥: ${version}`)
    err.code = 'NO_KEY'
    throw err
  }
  return parseDotNetRsaXml(xml)
}

function formatLocalDateTime(d) {
  const pad = (n, w = 2) => String(n).padStart(w, '0')
  const y = d.getFullYear()
  const mo = pad(d.getMonth() + 1)
  const day = pad(d.getDate())
  const h = pad(d.getHours())
  const mi = pad(d.getMinutes())
  const s = pad(d.getSeconds())
  const ms = String(d.getMilliseconds()).padEnd(7, '0').slice(0, 7)
  return `${y}-${mo}-${day}T${h}:${mi}:${s}.${ms}`
}

function endOfDay(dateStr) {
  // dateStr: YYYY-MM-DD → 当天 23:59:59（对齐 Form1）
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + 1)
  d.setSeconds(d.getSeconds() - 1)
  return formatLocalDateTime(d)
}

function generateLicenseId() {
  const day = new Date()
  const y = day.getFullYear()
  const m = String(day.getMonth() + 1).padStart(2, '0')
  const d = String(day.getDate()).padStart(2, '0')
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase()
  return `LIC-${y}${m}${d}-${hex}`
}

function signPayload(payload, privateKey) {
  const json = JSON.stringify(payload)
  const dataBytes = Buffer.from(json, 'utf8')
  const signature = crypto.sign('sha256', dataBytes, {
    key: privateKey,
    padding: crypto.constants.RSA_PKCS1_PADDING
  })
  return JSON.stringify({
    Data: dataBytes.toString('base64'),
    Signature: signature.toString('base64')
  }, null, 2)
}

function verifyLicenseContent(licenseContent, privateKey) {
  // 自检：用同一私钥对应公钥验签（冒烟用）
  const pub = crypto.createPublicKey(privateKey)
  const obj = JSON.parse(licenseContent)
  const dataBytes = Buffer.from(obj.Data, 'base64')
  const sig = Buffer.from(obj.Signature, 'base64')
  return crypto.verify('sha256', dataBytes, {
    key: pub,
    padding: crypto.constants.RSA_PKCS1_PADDING
  }, sig)
}

function buildLicensePayload({ hardwareId, customerName, softwareVersion, isPerpetual, expireDate, authorizeAll, authorizedTestItems, allowReportExport, allowDataUpload }) {
  const nowStr = formatLocalDateTime(new Date())
  return {
    LicenseId: generateLicenseId(),
    HardwareId: hardwareId,
    CustomerName: customerName,
    SoftwareVersion: softwareVersion,
    IssueDate: nowStr,
    ActivationDate: nowStr,
    ExpireDate: isPerpetual ? DOTNET_MAX : endOfDay(expireDate),
    IsPerpetual: !!isPerpetual,
    AuthorizeAll: !!authorizeAll,
    AuthorizedTestItems: authorizeAll ? [] : (authorizedTestItems || []),
    AllowReportExport: !!allowReportExport,
    AllowDataUpload: !!allowDataUpload
  }
}

function assertCanRenew(current, { previousLicenseId }) {
  if (!current) {
    if (previousLicenseId) {
      const err = new Error('未找到上次授权，请重新读取')
      err.status = 409
      throw err
    }
    return
  }
  if (!previousLicenseId || previousLicenseId !== current.licenseId) {
    const err = new Error('这台设备的授权已更新，请重新读取后再签发')
    err.status = 409
    throw err
  }
}

async function generateLicense(input) {
  const key = await getPrivateKey(input.softwareVersion)
  const payload = buildLicensePayload(input)
  const content = signPayload(payload, key)
  const fileName = `license_${payload.CustomerName}_${payload.SoftwareVersion}.lic`
  return { fileName, content, payload }
}

function loadDefaultTestItems() {
  const { syncDefaultTestItems } = require('./sync-default-test-items')
  const p = syncDefaultTestItems()
  return JSON.parse(fs.readFileSync(p, 'utf-8'))
}

module.exports = {
  HISTORY_KEY,
  KEY_PREFIX,
  listVersions,
  generateLicense,
  assertCanRenew,
  loadDefaultTestItems,
  verifyLicenseContent,
  getPrivateKey,
  parseDotNetRsaXml,
  generateLicenseId,
  ensurePrivateKeyMap,
  loadPrivateKeyMapForWrite,
  clearPrivateKeyCache,
  jwkToDotNetXml,
  generateRsaKeyPairXml,
  fingerprintFromRsaXml,
  publicXmlFromPrivateXml,
  isOssKeysConfigured,
  createOssClient,
  persistKeyMapToOss,
  persistKeyMapToLocalDir,
  savePrivateKeyMap,
  setKeyMetaReader,
  listKeyInfos,
  migrateKeysIfNeeded,
  keyRowKey
}
