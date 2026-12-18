const { otsRead, otsWrite, otsListByPrefix } = require('./ots')

const HIST_PREFIX = 'h#'
const LEGACY_HISTORY_KEY = 'license-history.json'

function historyRowKey(record) {
  return `${HIST_PREFIX}${record.issuedAt}#${record.licenseId}`
}

function currentRowKey(hardwareId, softwareVersion) {
  return `cur#${encodeURIComponent(hardwareId)}#${encodeURIComponent(softwareVersion)}`
}

async function readCurrent(hardwareId, softwareVersion) {
  if (!hardwareId || !softwareVersion) return null
  return otsRead(currentRowKey(hardwareId, softwareVersion))
}

function sameDevice(record, hardwareId, softwareVersion) {
  return !!record && record.hardwareId === hardwareId && record.softwareVersion === softwareVersion
}

function laterRecord(a, b) {
  if (!a) return b || null
  if (!b) return a
  return String(a.issuedAt || '') >= String(b.issuedAt || '') ? a : b
}

async function readLatest(hardwareId, softwareVersion) {
  if (!hardwareId || !softwareVersion) return null
  await migrateHistoryIfNeeded()
  let fromHistory = null
  let cursor = null
  while (!fromHistory) {
    const page = await otsListByPrefix(HIST_PREFIX, {
      startAfter: cursor,
      limit: 100,
      backward: true
    })
    const items = page.items || []
    if (!items.length) break
    for (const item of items) {
      if (sameDevice(item && item.val, hardwareId, softwareVersion)) {
        fromHistory = item.val
        break
      }
    }
    if (fromHistory || !page.nextCursor) break
    cursor = page.nextCursor
  }
  const current = await readCurrent(hardwareId, softwareVersion)
  return laterRecord(fromHistory, current)
}

async function writeCurrent(record) {
  if (!record || !record.hardwareId || !record.softwareVersion || !record.licenseId) {
    throw new Error('当前授权缺少机器码、软件版本或许可证编号')
  }
  await otsWrite(currentRowKey(record.hardwareId, record.softwareVersion), record)
}

function filterRecordsForUser(records, user) {
  const list = records || []
  if (!user || user.isAdmin) return list
  return list.filter(r => r && r.issuedBy === user.id)
}

async function migrateHistoryIfNeeded() {
  const legacy = await otsRead(LEGACY_HISTORY_KEY)
  if (!legacy) return { migrated: 0 }
  if (legacy.migrated) return { migrated: 0 }
  const records = Array.isArray(legacy.records) ? legacy.records : []
  if (!records.length) {
    await otsWrite(LEGACY_HISTORY_KEY, {
      migrated: true,
      migratedAt: new Date().toISOString(),
      count: 0
    })
    return { migrated: 0 }
  }

  let migrated = 0
  for (const rec of records) {
    if (!rec || !rec.licenseId || !rec.issuedAt) continue
    const key = historyRowKey(rec)
    const existing = await otsRead(key)
    if (!existing) {
      await otsWrite(key, rec)
      migrated++
    }
  }
  await otsWrite(LEGACY_HISTORY_KEY, {
    migrated: true,
    migratedAt: new Date().toISOString(),
    count: records.length
  })
  console.log(`[history] 已迁移旧签发历史 ${migrated}/${records.length} 条为一行一条`)
  return { migrated, total: records.length }
}

async function appendHistory(record) {
  if (!record || !record.licenseId || !record.issuedAt) {
    throw new Error('签发历史缺少 licenseId 或 issuedAt')
  }
  await otsWrite(historyRowKey(record), record)
}

async function listHistoryPage({ issuedBy, limit, cursor } = {}) {
  await migrateHistoryIfNeeded()
  const pageSize = Math.min(Math.max(Number(limit) || 50, 1), 200)
  const records = []
  let scanCursor = cursor || null
  let lastKey = null

  while (records.length < pageSize) {
    const { items, nextCursor } = await otsListByPrefix(HIST_PREFIX, {
      startAfter: scanCursor,
      limit: 100,
      backward: true
    })
    if (!items.length) {
      lastKey = null
      break
    }
    for (const { key, val } of items) {
      lastKey = key
      if (!val) continue
      if (issuedBy && val.issuedBy !== issuedBy) continue
      records.push(val)
      if (records.length >= pageSize) break
    }
    if (records.length >= pageSize) break
    if (!nextCursor) {
      lastKey = null
      break
    }
    scanCursor = nextCursor
  }

  return {
    records,
    nextCursor: records.length >= pageSize ? lastKey : null
  }
}

async function listAllHistory(user) {
  const issuedBy = user && !user.isAdmin ? user.id : null
  const records = []
  let cursor
  do {
    const page = await listHistoryPage({ issuedBy, limit: 200, cursor })
    records.push(...page.records)
    cursor = page.nextCursor
  } while (cursor)
  return records
}

module.exports = {
  HIST_PREFIX,
  LEGACY_HISTORY_KEY,
  historyRowKey,
  currentRowKey,
  readCurrent,
  readLatest,
  writeCurrent,
  filterRecordsForUser,
  migrateHistoryIfNeeded,
  appendHistory,
  listHistoryPage,
  listAllHistory
}
