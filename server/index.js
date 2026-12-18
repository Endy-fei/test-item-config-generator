const express = require('express')
const path = require('path')
const { otsRead, otsWrite, otsInit } = require('./ots')
const {
  listVersions,
  generateLicense,
  assertCanRenew,
  loadDefaultTestItems,
  ensurePrivateKeyMap,
  loadPrivateKeyMapForWrite,
  listKeyInfos,
  savePrivateKeyMap,
  generateRsaKeyPairXml,
  publicXmlFromPrivateXml,
  migrateKeysIfNeeded
} = require('./license')
const {
  migrateHistoryIfNeeded,
  appendHistory,
  listHistoryPage,
  listAllHistory,
  readLatest,
  writeCurrent
} = require('./history-store')
const { findUserForLogin } = require('./auth-login')
const {
  listReleases,
  createUploadTicket,
  createRelease,
  updateRelease,
  deleteRelease,
  readReleaseDownload
} = require('./software-releases')
const {
  listSchemes,
  createSchemeUpload,
  createScheme,
  updateScheme,
  deleteScheme,
  packSchemes,
  readSchemeDownload
} = require('./scheme-library')
const { buildStoredZip } = require('./zip-store')
const { registerSiteConfig } = require('./site-config-routes')

const BATCH_LIMIT = 100

const app = express()
app.use(express.json({ limit: '16mb' }))

// ==================== 数据 ====================

const USERS_KEY = 'users.json'
const DEFAULT_TI_KEY = 'default-test-items.json'

function defaultUsers() {
  const uid = process.env.DEFAULTUSERID || process.env.DEFAULT_USER_ID || 'admin'
  // ROS ALIYUN::FC3::Function 环境变量不能含中文（会 unexpected EOF），云上常用 ASCII admin；本地/展示名回落为管理员
  let uname = process.env.DEFAULTUSERNAME || process.env.DEFAULT_USER_NAME || '管理员'
  if (uname === 'admin') uname = '管理员'
  const hash = process.env.DEFAULTPASSWORDHASH || process.env.DEFAULT_PASSWORD_HASH || '8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92'
  return {
    users: [{
      id: uid,
      name: uname,
      employeeId: uid,
      passwordHash: hash,
      isAdmin: true
    }]
  }
}

async function loadUsers() {
  let data = await otsRead(USERS_KEY)
  if (!data) {
    data = defaultUsers()
    await otsWrite(USERS_KEY, data)
  }
  return data
}

async function loadAuthorizableTestItems() {
  const seed = loadDefaultTestItems()
  let data = await otsRead(DEFAULT_TI_KEY)
  if (!data || !Array.isArray(data.items)) {
    data = { items: seed }
    await otsWrite(DEFAULT_TI_KEY, data)
    return data.items
  }

  const codes = new Set(data.items.map(it => String(it.Code)))
  const missing = seed.filter(it => !codes.has(String(it.Code)))
  let changed = missing.length > 0
  if (changed) data.items = data.items.concat(missing)

  const seedByCode = new Map(seed.map(it => [String(it.Code), it]))
  data.items = data.items.map(it => {
    const seedItem = seedByCode.get(String(it.Code))
    if (seedItem && it.Name === '由电源供电的时钟试验') {
      changed = true
      return { ...it, Name: seedItem.Name }
    }
    return it
  })

  if (changed) await otsWrite(DEFAULT_TI_KEY, data)
  return data.items
}

function validateAuthorizableItems(items) {
  if (!Array.isArray(items)) return 'items 必须是数组'
  const codes = new Set()
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (!it.Code || !it.Name || it.OrderIndex === undefined || it.OrderIndex === null) {
      return `第 ${i + 1} 项缺少 Code/Name/OrderIndex`
    }
    if (codes.has(it.Code)) return `重复 Code: ${it.Code}`
    codes.add(it.Code)
  }
  return null
}

async function requireUser(req, res, next) {
  try {
    const uid = req.headers['x-user-id']
    if (!uid) return res.status(401).json({ error: '未登录' })
    const data = await loadUsers()
    const user = (data.users || []).find(u => u.id === uid)
    if (!user) return res.status(401).json({ error: '用户不存在' })
    req.currentUser = user
    next()
  } catch (e) { res.status(500).json({ error: e.message }) }
}

// ==================== 公开接口 ====================

app.post('/api/auth/login', async (req, res) => {
  try {
    const { userId, passwordHash } = req.body
    const data = await loadUsers()
    const user = findUserForLogin(data.users, userId, passwordHash)
    if (!user) return res.status(401).json({ error: '用户名或密码错误' })
    res.json({ id: user.id, name: user.name, employeeId: user.employeeId, isAdmin: user.isAdmin })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

app.post('/api/auth/change-pw', async (req, res) => {
  try {
    const { userId, oldPasswordHash, newPasswordHash } = req.body
    if (!userId || !oldPasswordHash || !newPasswordHash) return res.status(400).json({ error: '参数不完整' })
    const data = await loadUsers()
    const user = data.users.find(u => u.id === userId)
    if (!user) return res.status(404).json({ error: '用户不存在' })
    if (user.passwordHash !== oldPasswordHash) return res.status(401).json({ error: '当前密码错误' })
    user.passwordHash = newPasswordHash
    await otsWrite(USERS_KEY, data)
    res.json({ message: '密码修改成功' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// ==================== 管理接口 ====================

const adminRouter = express.Router()
adminRouter.use(async (req, res, next) => {
  try {
    const uid = req.headers['x-user-id']
    if (!uid) return res.status(401).json({ error: '未登录' })
    const data = await loadUsers()
    const user = (data.users || []).find(u => u.id === uid)
    if (!user || !user.isAdmin) return res.status(403).json({ error: '无管理员权限' })
    req.currentUser = user
    next()
  } catch (e) { res.status(500).json({ error: e.message }) }
})

registerSiteConfig({ app, adminRouter, requireUser })

// 用户管理
adminRouter.get('/users', async (req, res) => {
  try {
    const data = await loadUsers()
    res.json(data.users.map(u => ({ id: u.id, name: u.name, employeeId: u.employeeId, isAdmin: u.isAdmin })))
  } catch (e) { res.status(500).json({ error: e.message }) }
})

adminRouter.post('/users', async (req, res) => {
  try {
    const b = req.body
    const nu = { id: b.id, name: b.name, employeeId: b.employeeId, passwordHash: b.passwordHash, isAdmin: b.isAdmin || false }
    if (!nu.id || !nu.name || !nu.passwordHash) return res.status(400).json({ error: '缺少必填字段' })
    const data = await loadUsers()
    if (data.users.some(u => u.id === nu.id)) return res.status(409).json({ error: '用户ID已存在' })
    data.users.push(nu)
    await otsWrite(USERS_KEY, data)
    const { passwordHash, ...result } = nu
    res.status(201).json(result)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

adminRouter.put('/users/:id', async (req, res) => {
  try {
    const data = await loadUsers()
    const user = data.users.find(u => u.id === req.params.id)
    if (!user) return res.status(404).json({ error: '用户不存在' })
    for (const f of ['name', 'employeeId', 'passwordHash', 'isAdmin']) {
      if (f in req.body) user[f] = req.body[f]
    }
    await otsWrite(USERS_KEY, data)
    const { passwordHash, ...result } = user
    res.json(result)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

adminRouter.delete('/users/:id', async (req, res) => {
  try {
    const aid = req.headers['x-user-id']
    const tid = req.params.id
    if (tid === aid) return res.status(400).json({ error: '不能删除自己' })
    const data = await loadUsers()
    const n = data.users.length
    data.users = data.users.filter(u => u.id !== tid)
    if (data.users.length === n) return res.status(404).json({ error: '用户不存在' })
    await otsWrite(USERS_KEY, data)
    res.json({ message: '用户已删除' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// 数据导出
adminRouter.get('/export/:type', async (req, res) => {
  try {
    const t = req.params.type
    if (t === 'users') return res.json(await loadUsers())
    res.status(400).json({ error: '不支持的导出类型' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

adminRouter.get('/license-history', async (req, res) => {
  try { res.json({ records: await listAllHistory(req.currentUser || { isAdmin: true }) }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

async function currentAdmin(req) {
  const data = await loadUsers()
  return (data.users || []).find(u => u.id === req.headers['x-user-id']) || { id: req.headers['x-user-id'], name: '' }
}

adminRouter.post('/software-releases/upload-ticket', async (req, res) => {
  try {
    res.json(await createUploadTicket(req.body || {}))
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.post('/software-releases', async (req, res) => {
  try {
    const row = await createRelease(req.body || {}, await currentAdmin(req))
    res.status(201).json(row)
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.put('/software-releases/:id', async (req, res) => {
  try {
    const row = await updateRelease(req.params.id, req.body || {}, await currentAdmin(req))
    res.json(row)
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.delete('/software-releases/:id', async (req, res) => {
  try {
    await deleteRelease(req.params.id)
    res.json({ message: '已删除' })
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.post('/schemes/upload-ticket', async (req, res) => {
  try {
    res.json(await createSchemeUpload(req.body || {}))
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.post('/schemes', async (req, res) => {
  try {
    const row = await createScheme(req.body || {}, await currentAdmin(req))
    res.status(201).json(row)
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.put('/schemes/:id', async (req, res) => {
  try {
    const row = await updateScheme(req.params.id, req.body || {})
    res.json(row)
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.delete('/schemes/:id', async (req, res) => {
  try {
    await deleteScheme(req.params.id)
    res.json({ message: '已删除' })
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.get('/license-keys', async (req, res) => {
  try { res.json({ keys: await listKeyInfos() }) }
  catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.put('/license-keys', async (req, res) => {
  try {
    const version = String(req.body?.version || '').trim()
    const rsaXml = String(req.body?.rsaXml || '').trim()
    const overwrite = !!req.body?.overwrite
    if (!version || !rsaXml.includes('RSAKeyValue')) {
      return res.status(400).json({ error: '需要 version 与合法 rsaXml' })
    }
    const map = { ...(await loadPrivateKeyMapForWrite()) }
    if (map[version] && !overwrite) {
      return res.status(409).json({ error: '版本已存在，确认覆盖请传 overwrite:true' })
    }
    map[version] = rsaXml
    await savePrivateKeyMap(map)
    res.json({ message: '已保存', version })
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.post('/license-keys/generate', async (req, res) => {
  try {
    const version = String(req.body?.version || '').trim()
    const overwrite = !!req.body?.overwrite
    if (!version) return res.status(400).json({ error: '需要 version' })
    const map = { ...(await loadPrivateKeyMapForWrite()) }
    if (map[version] && !overwrite) {
      return res.status(409).json({ error: '版本已存在，确认覆盖请传 overwrite:true' })
    }
    const { privateXml, publicXml } = generateRsaKeyPairXml()
    map[version] = privateXml
    await savePrivateKeyMap(map)
    res.json({ message: '已生成', version, publicXml })
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.delete('/license-keys/:version', async (req, res) => {
  try {
    const version = req.params.version
    const map = { ...(await loadPrivateKeyMapForWrite()) }
    if (!map[version]) return res.status(404).json({ error: '版本不存在' })
    delete map[version]
    await savePrivateKeyMap(map)
    res.json({ message: '已删除', version })
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.get('/license-keys/:version/private', async (req, res) => {
  try {
    const map = await ensurePrivateKeyMap()
    const xml = map[req.params.version]
    if (!xml) return res.status(404).json({ error: '版本不存在' })
    res.json({ version: req.params.version, rsaXml: xml, fileName: `private_v${req.params.version}.key` })
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.get('/license-keys/:version/public', async (req, res) => {
  try {
    const map = await ensurePrivateKeyMap()
    const xml = map[req.params.version]
    if (!xml) return res.status(404).json({ error: '版本不存在' })
    const publicXml = publicXmlFromPrivateXml(xml)
    res.json({ version: req.params.version, publicXml, fileName: `public_v${req.params.version}.key` })
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

adminRouter.get('/default-test-items', async (req, res) => {
  try { res.json({ items: await loadAuthorizableTestItems() }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

adminRouter.put('/default-test-items', async (req, res) => {
  try {
    const items = req.body?.items
    const err = validateAuthorizableItems(items)
    if (err) return res.status(400).json({ error: err })
    const normalized = items.map(it => ({
      Code: String(it.Code).trim(),
      Name: String(it.Name).trim(),
      JCtype: Number(it.JCtype) || 0,
      OrderIndex: Number(it.OrderIndex)
    }))
    await otsWrite(DEFAULT_TI_KEY, { items: normalized })
    res.json({ message: '已保存', count: normalized.length })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// ==================== 许可证接口 ====================

const licenseRouter = express.Router()
licenseRouter.use(requireUser)

licenseRouter.get('/versions', async (req, res) => {
  try { res.json({ versions: await listVersions() }) }
  catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

licenseRouter.get('/software-releases', async (req, res) => {
  try { res.json({ releases: await listReleases() }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

licenseRouter.get('/software-releases/:id/file', async (req, res) => {
  try {
    res.json(await readReleaseDownload(req.params.id))
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

licenseRouter.get('/schemes', async (req, res) => {
  try { res.json({ schemes: await listSchemes(req.query.category) }) }
  catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

licenseRouter.post('/schemes/pack', async (req, res) => {
  try {
    res.json(await packSchemes((req.body || {}).ids))
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

licenseRouter.get('/schemes/:id/file', async (req, res) => {
  try {
    res.json(await readSchemeDownload(req.params.id))
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

licenseRouter.get('/history', async (req, res) => {
  try {
    const issuedBy = req.currentUser.isAdmin ? null : req.currentUser.id
    const limit = req.query.limit != null ? Number(req.query.limit) : null
    if (limit == null) {
      return res.json({ records: await listAllHistory(req.currentUser) })
    }
    const page = await listHistoryPage({
      issuedBy,
      limit,
      cursor: req.query.cursor ? String(req.query.cursor) : null
    })
    res.json(page)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

licenseRouter.get('/default-test-items', async (req, res) => {
  try { res.json(await loadAuthorizableTestItems()) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

licenseRouter.get('/current', async (req, res) => {
  try {
    const hardwareId = String(req.query.hardwareId ?? '').trim()
    const softwareVersion = String(req.query.softwareVersion ?? '').trim()
    if (!hardwareId || !softwareVersion) {
      return res.status(400).json({ error: '请提供机器码和软件版本' })
    }
    const record = await readLatest(hardwareId, softwareVersion)
    res.json({ record: record || null })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

licenseRouter.post('/issue', async (req, res) => {
  try {
    const b = req.body || {}
    const hardwareId = String(b.hardwareId ?? '').trim()
    const customerName = String(b.customerName ?? '').trim()
    const softwareVersion = String(b.softwareVersion ?? '').trim()
    if (!hardwareId || !customerName || !softwareVersion) {
      return res.status(400).json({ error: '请填写机器码、客户名称、软件版本' })
    }
    if (!b.isPerpetual && !b.expireDate) {
      return res.status(400).json({ error: '请选择到期日或勾选永久' })
    }
    const authorizeAll = !!b.authorizeAll
    const items = Array.isArray(b.authorizedTestItems) ? b.authorizedTestItems.map(x => String(x)) : []
    const allowReportExport = !!b.allowReportExport
    const allowDataUpload = !!b.allowDataUpload
    if (!authorizeAll && items.length === 0) {
      return res.status(400).json({ error: '请勾选要授权的测试项，或勾选授权全部' })
    }
    const current = await readLatest(hardwareId, softwareVersion)
    try {
      assertCanRenew(current, {
        previousLicenseId: String(b.previousLicenseId ?? '').trim()
      })
    } catch (e) {
      return res.status(e.status || 400).json({ error: e.message })
    }
    let versions
    try {
      versions = await listVersions()
    } catch (e) {
      return res.status(e.status || 500).json({ error: e.message })
    }
    if (!versions.length) return res.status(503).json({ error: '未配置任何私钥' })
    let result
    try {
      result = await generateLicense({
        hardwareId,
        customerName,
        softwareVersion,
        isPerpetual: !!b.isPerpetual,
        expireDate: b.expireDate,
        authorizeAll,
        authorizedTestItems: items,
        allowReportExport,
        allowDataUpload
      })
    } catch (e) {
      if (e.code === 'NO_KEY') return res.status(400).json({ error: e.message })
      throw e
    }
    const issuedAt = new Date().toISOString()
    await writeCurrent({
      licenseId: result.payload.LicenseId,
      hardwareId: result.payload.HardwareId,
      customerName: result.payload.CustomerName,
      softwareVersion: result.payload.SoftwareVersion,
      isPerpetual: result.payload.IsPerpetual,
      expireDate: result.payload.ExpireDate,
      authorizeAll: result.payload.AuthorizeAll,
      authorizedTestItems: result.payload.AuthorizedTestItems,
      allowReportExport: result.payload.AllowReportExport,
      allowDataUpload: result.payload.AllowDataUpload,
      issuedAt
    })
    await appendHistory({
      licenseId: result.payload.LicenseId,
      type: 'license',
      hardwareId: result.payload.HardwareId,
      customerName: result.payload.CustomerName,
      softwareVersion: result.payload.SoftwareVersion,
      isPerpetual: result.payload.IsPerpetual,
      expireDate: result.payload.ExpireDate,
      authorizeAll: result.payload.AuthorizeAll,
      authorizedTestItems: result.payload.AuthorizedTestItems,
      allowReportExport: result.payload.AllowReportExport,
      allowDataUpload: result.payload.AllowDataUpload,
      issuedBy: req.currentUser.id,
      issuedByName: req.currentUser.name,
      issuedAt
    })
    res.json({ fileName: result.fileName, content: result.content, licenseId: result.payload.LicenseId })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

function normalizeHardwareIds(list) {
  const seen = new Set()
  const ids = []
  for (const item of Array.isArray(list) ? list : []) {
    const id = String(item ?? '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

function safeFilePart(value) {
  return String(value).replace(/[\\/:*?"<>|\s]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 48)
}

function batchLicenseFileName(customerName, softwareVersion, hardwareId, index) {
  const order = String(index + 1).padStart(3, '0')
  const tail = safeFilePart(hardwareId).slice(-12) || order
  return `license_${safeFilePart(customerName)}_${safeFilePart(softwareVersion)}_${order}_${tail}.lic`
}

licenseRouter.post('/issue-batch', async (req, res) => {
  try {
    const b = req.body || {}
    const customerName = String(b.customerName ?? '').trim()
    const softwareVersion = String(b.softwareVersion ?? '').trim()
    const hardwareIds = normalizeHardwareIds(b.hardwareIds)
    if (!hardwareIds.length || !customerName || !softwareVersion) {
      return res.status(400).json({ error: '请填写机器码、客户名称、软件版本' })
    }
    if (hardwareIds.length > BATCH_LIMIT) {
      return res.status(400).json({ error: `一次最多授权 ${BATCH_LIMIT} 台` })
    }
    if (!b.isPerpetual && !b.expireDate) {
      return res.status(400).json({ error: '请选择到期日或勾选永久' })
    }
    const authorizeAll = !!b.authorizeAll
    const items = Array.isArray(b.authorizedTestItems) ? b.authorizedTestItems.map(x => String(x)) : []
    const allowReportExport = !!b.allowReportExport
    const allowDataUpload = !!b.allowDataUpload
    if (!authorizeAll && items.length === 0) {
      return res.status(400).json({ error: '请勾选要授权的测试项，或勾选授权全部' })
    }
    let versions
    try {
      versions = await listVersions()
    } catch (e) {
      return res.status(e.status || 500).json({ error: e.message })
    }
    if (!versions.length) return res.status(503).json({ error: '未配置任何私钥' })

    const files = []
    const failed = []
    for (let i = 0; i < hardwareIds.length; i++) {
      const hardwareId = hardwareIds[i]
      try {
        const result = await generateLicense({
          hardwareId,
          customerName,
          softwareVersion,
          isPerpetual: !!b.isPerpetual,
          expireDate: b.expireDate,
          authorizeAll,
          authorizedTestItems: items,
          allowReportExport,
          allowDataUpload
        })
        const issuedAt = new Date().toISOString()
        const record = {
          licenseId: result.payload.LicenseId,
          hardwareId: result.payload.HardwareId,
          customerName: result.payload.CustomerName,
          softwareVersion: result.payload.SoftwareVersion,
          isPerpetual: result.payload.IsPerpetual,
          expireDate: result.payload.ExpireDate,
          authorizeAll: result.payload.AuthorizeAll,
          authorizedTestItems: result.payload.AuthorizedTestItems,
          allowReportExport: result.payload.AllowReportExport,
          allowDataUpload: result.payload.AllowDataUpload,
          issuedAt
        }
        await writeCurrent(record)
        await appendHistory({
          ...record,
          type: 'license',
          issuedBy: req.currentUser.id,
          issuedByName: req.currentUser.name
        })
        files.push({
          hardwareId,
          fileName: batchLicenseFileName(customerName, softwareVersion, hardwareId, i),
          content: result.content,
          licenseId: result.payload.LicenseId
        })
      } catch (e) {
        failed.push({ hardwareId, error: e.message || '签发失败' })
        if (e.code === 'NO_KEY') break
      }
    }
    if (!files.length) {
      return res.status(400).json({
        error: failed[0] ? `${failed[0].hardwareId}：${failed[0].error}` : '批量签发失败',
        failed
      })
    }
    const zip = buildStoredZip(files.map(file => ({ fileName: file.fileName, content: file.content })))
    res.json({
      zipFileName: `licenses_${safeFilePart(customerName)}_${safeFilePart(softwareVersion)}.zip`,
      zipBase64: zip.toString('base64'),
      files: files.map(file => ({
        hardwareId: file.hardwareId,
        fileName: file.fileName,
        licenseId: file.licenseId
      })),
      failed
    })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

app.use('/api/license', licenseRouter)

app.use('/api/admin', adminRouter)

// ==================== 前端静态文件 ====================

const publicDir = path.join(__dirname, 'public')
app.use(express.static(publicDir, {
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store')
    }
  }
}))
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next()
  const indexHtml = path.join(publicDir, 'index.html')
  res.setHeader('Cache-Control', 'no-store')
  res.sendFile(indexHtml, (err) => {
    if (!err) return
    if (res.headersSent) return
    if (err.code === 'ENOENT') return res.status(404).end()
    next(err)
  })
})

// ==================== 启动 / 导出 ====================

// 本地开发时自动监听端口
if (require.main === module) {
  const PORT = process.env.PORT || 19000
  otsInit()
  Promise.all([migrateHistoryIfNeeded(), migrateKeysIfNeeded()]).catch((e) => {
    console.warn('startup migrate failed:', e.message)
  }).finally(() => {
    app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`))
  })
}

// FC3 HTTP 触发器在 nodejs 运行时以「事件模式」调用：event 为 Buffer/JSON（version:v1），
// 需返回 { statusCode, headers, body }。经典 (req, res).send 模式不适用。
const serverless = require('serverless-http')
const { normalizeFcEvent } = require('./fc-event')
const expressHandler = serverless(app, {
  binary: [
    'application/octet-stream',
    'application/zip',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/*',
    'font/*'
  ]
})

exports.handler = async (event, context) => {
  const normalized = normalizeFcEvent(event)
  console.log('FC event', normalized.requestContext.http.method, normalized.rawPath)
  return expressHandler(normalized, context)
}

exports.initializer = async (context) => {
  otsInit()
  try {
    const hist = await migrateHistoryIfNeeded()
    const keys = await migrateKeysIfNeeded()
    const map = await ensurePrivateKeyMap()
    console.log(
      `FC instance initialized, license versions=${Object.keys(map).length}` +
      `, historyMigrated=${hist.migrated}` +
      `, keysMigrated=${keys.migrated}`
    )
  } catch (e) {
    console.warn('license preload failed:', e.message)
    console.log('FC instance initialized')
  }
}
