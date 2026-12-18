const fs = require('fs')
const path = require('path')

// ==================== 阿里云 TableStore ====================

let TableStore = null
try {
  TableStore = require('tablestore')
} catch {
  // tablestore 未安装时降级到本地文件存储
}

let client = null

function env(nameLetter, nameLegacy) {
  const v = process.env[nameLetter] || process.env[nameLegacy] || ''
  return String(v).trim()
}

function normalizeOtsEndpoint(ep) {
  if (!ep) return ''
  if (/^https?:\/\//i.test(ep)) return ep
  return `https://${ep}`
}

function getClient() {
  if (client) return client
  if (!TableStore) return null
  const inst = env('OTSINSTANCE', 'OTS_INSTANCE')
  const ep = normalizeOtsEndpoint(env('OTSENDPOINT', 'OTS_ENDPOINT'))
  if (!inst || !ep) return null
  try {
    client = new TableStore.Client({
      accessKeyId: process.env.ALIBABA_CLOUD_ACCESS_KEY_ID,
      secretAccessKey: process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET,
      stsToken: process.env.ALIBABA_CLOUD_SECURITY_TOKEN,
      endpoint: ep,
      instancename: inst
    })
    return client
  } catch (e) {
    console.error('OTS连接失败:', e.message)
    return null
  }
}

const TABLE = 'AppData'

function parseRowVal(row) {
  if (!row || !row.attributes) return null
  for (const col of row.attributes) {
    if (col.columnName === 'val') {
      const raw = col.columnValue
      const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw)
      return JSON.parse(text)
    }
  }
  return null
}

function parseRowKey(row) {
  if (!row || !row.primaryKey) return null
  for (const col of row.primaryKey) {
    if (col.name === 'dataKey') return col.value
  }
  return null
}

async function otsRead(key) {
  const c = getClient()
  if (!c) return null
  try {
    const resp = await c.getRow({
      tableName: TABLE,
      primaryKey: [{ dataKey: key }]
    })
    return parseRowVal(resp.row)
  } catch (e) {
    console.error(`OTS读取失败 [${key}]:`, e.message)
  }
  return null
}

async function otsWrite(key, data) {
  const c = getClient()
  if (!c) throw new Error('TableStore未配置')
  await c.putRow({
    tableName: TABLE,
    condition: new TableStore.Condition(TableStore.RowExistenceExpectation.IGNORE, null),
    primaryKey: [{ dataKey: key }],
    attributeColumns: [{ val: JSON.stringify(data) }]
  })
}

async function otsDelete(key) {
  const c = getClient()
  if (!c) throw new Error('TableStore未配置')
  await c.deleteRow({
    tableName: TABLE,
    condition: new TableStore.Condition(TableStore.RowExistenceExpectation.IGNORE, null),
    primaryKey: [{ dataKey: key }]
  })
}

function prefixEndKey(prefix) {
  return prefix + '\uffff'
}

async function otsListByPrefix(prefix, { startAfter, limit, backward } = {}) {
  const c = getClient()
  if (!c) return { items: [], nextCursor: null }
  const max = Math.min(Math.max(Number(limit) || 50, 1), 200)
  const items = []
  let inclusiveStart
  let exclusiveEnd
  const direction = backward ? TableStore.Direction.BACKWARD : TableStore.Direction.FORWARD

  if (backward) {
    inclusiveStart = [{ dataKey: startAfter || prefixEndKey(prefix) }]
    exclusiveEnd = [{ dataKey: prefix }]
  } else {
    inclusiveStart = [{ dataKey: startAfter || prefix }]
    exclusiveEnd = [{ dataKey: prefixEndKey(prefix) }]
  }

  let skipFirst = !!startAfter
  while (items.length < max) {
    const resp = await c.getRange({
      tableName: TABLE,
      direction,
      inclusiveStartPrimaryKey: inclusiveStart,
      exclusiveEndPrimaryKey: exclusiveEnd,
      limit: Math.min(max - items.length + (skipFirst ? 1 : 0), 200)
    })
    const rows = resp.rows || []
    for (const row of rows) {
      const key = parseRowKey(row)
      if (!key || !key.startsWith(prefix)) continue
      if (skipFirst && key === startAfter) {
        skipFirst = false
        continue
      }
      skipFirst = false
      items.push({ key, val: parseRowVal(row) })
      if (items.length >= max) break
    }
    if (items.length >= max) break
    if (!resp.nextStartPrimaryKey || !rows.length) break
    inclusiveStart = resp.nextStartPrimaryKey
    skipFirst = false
  }

  const nextCursor = items.length >= max ? items[items.length - 1].key : null
  return { items, nextCursor }
}

// ==================== 本地文件存储（开发调试用） ====================

function dataDir() {
  return process.env.OTS_DATA_DIR || path.join(__dirname, 'data')
}

function encodeLocalKey(key) {
  return encodeURIComponent(key)
}

function decodeLocalKey(name) {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

function ensureDataDir() {
  const dir = dataDir()
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

function localPath(key) {
  return path.join(ensureDataDir(), encodeLocalKey(key))
}

function localRead(key) {
  try {
    const filePath = localPath(key)
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'))
    }
  } catch (e) {
    console.error(`本地读取失败 [${key}]:`, e.message)
  }
  return null
}

function localWrite(key, data) {
  try {
    fs.writeFileSync(localPath(key), JSON.stringify(data, null, 2), 'utf-8')
  } catch (e) {
    throw new Error(`本地写入失败 [${key}]: ${e.message}`)
  }
}

function localDelete(key) {
  const filePath = localPath(key)
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
}

function localListByPrefix(prefix, { startAfter, limit, backward } = {}) {
  const max = Math.min(Math.max(Number(limit) || 50, 1), 200)
  const dir = ensureDataDir()
  const keys = fs.readdirSync(dir)
    .map(decodeLocalKey)
    .filter(k => k.startsWith(prefix))
    .sort()
  if (backward) keys.reverse()

  let start = 0
  if (startAfter) {
    const i = keys.indexOf(startAfter)
    start = i >= 0 ? i + 1 : 0
  }
  const slice = keys.slice(start, start + max)
  const items = slice.map(key => ({ key, val: localRead(key) }))
  const nextCursor = start + slice.length < keys.length && slice.length
    ? slice[slice.length - 1]
    : null
  return { items, nextCursor }
}

// ==================== 统一接口（自动选择存储后端） ====================

let useLocal = null

function isLocalMode() {
  if (useLocal !== null) return useLocal
  const inst = process.env.OTSINSTANCE || process.env.OTS_INSTANCE
  const ep = process.env.OTSENDPOINT || process.env.OTS_ENDPOINT
  useLocal = !(inst && ep)
  if (useLocal) {
    console.log(`[OTS] OTS环境变量未配置，使用本地文件存储 (${dataDir()})`)
  } else {
    console.log('[OTS] 使用阿里云 TableStore 存储')
  }
  return useLocal
}

async function read(key) {
  if (isLocalMode()) return localRead(key)
  return await otsRead(key)
}

async function write(key, data) {
  if (isLocalMode()) return localWrite(key, data)
  return await otsWrite(key, data)
}

async function remove(key) {
  if (isLocalMode()) return localDelete(key)
  return await otsDelete(key)
}

async function listByPrefix(prefix, opts = {}) {
  if (isLocalMode()) return localListByPrefix(prefix, opts)
  return await otsListByPrefix(prefix, opts)
}

function init() {
  if (!isLocalMode()) {
    getClient()
  }
}

module.exports = {
  otsRead: read,
  otsWrite: write,
  otsDelete: remove,
  otsListByPrefix: listByPrefix,
  otsInit: init,
  isLocalStorage: isLocalMode,
  localDataDir: dataDir
}
