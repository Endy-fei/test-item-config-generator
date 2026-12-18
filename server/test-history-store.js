const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const dataDir = path.join(os.tmpdir(), `ots-hist-test-${Date.now()}`)
fs.mkdirSync(dataDir, { recursive: true })
process.env.OTS_DATA_DIR = dataDir

const { otsWrite, otsRead } = require('./ots')
const {
  LEGACY_HISTORY_KEY,
  currentRowKey,
  historyRowKey,
  filterRecordsForUser,
  migrateHistoryIfNeeded,
  appendHistory,
  listHistoryPage,
  listAllHistory,
  readLatest
} = require('./history-store')

async function main() {
  const recs = [
    { licenseId: 'LIC-A', issuedBy: 'alice', issuedAt: '2026-08-03T00:00:00.000Z', customerName: '甲' },
    { licenseId: 'LIC-B', issuedBy: 'bob', issuedAt: '2026-08-02T00:00:00.000Z', customerName: '乙' },
    { licenseId: 'LIC-C', issuedBy: 'alice', issuedAt: '2026-08-01T00:00:00.000Z', customerName: '丙' }
  ]

  assert.deepStrictEqual(
    filterRecordsForUser(recs, { id: 'alice', isAdmin: false }).map(r => r.licenseId),
    ['LIC-A', 'LIC-C']
  )
  assert.strictEqual(filterRecordsForUser(recs, { id: 'admin', isAdmin: true }).length, 3)

  await otsWrite(LEGACY_HISTORY_KEY, { records: recs })
  const mig = await migrateHistoryIfNeeded()
  assert.strictEqual(mig.migrated, 3)
  const marker = await otsRead(LEGACY_HISTORY_KEY)
  assert.strictEqual(marker.migrated, true)
  const again = await migrateHistoryIfNeeded()
  assert.strictEqual(again.migrated, 0)

  for (const rec of recs) {
    const stored = await otsRead(historyRowKey(rec))
    assert.ok(stored)
    assert.strictEqual(stored.licenseId, rec.licenseId)
  }

  const newest = { licenseId: 'LIC-D', issuedBy: 'alice', issuedAt: '2026-08-04T00:00:00.000Z', customerName: '丁' }
  await appendHistory(newest)

  const all = await listAllHistory({ isAdmin: true })
  assert.deepStrictEqual(all.map(r => r.licenseId), ['LIC-D', 'LIC-A', 'LIC-B', 'LIC-C'])

  const mine = await listAllHistory({ id: 'alice', isAdmin: false })
  assert.deepStrictEqual(mine.map(r => r.licenseId), ['LIC-D', 'LIC-A', 'LIC-C'])

  const page1 = await listHistoryPage({ limit: 2 })
  assert.strictEqual(page1.records.length, 2)
  assert.ok(page1.nextCursor)
  const page2 = await listHistoryPage({ limit: 2, cursor: page1.nextCursor })
  assert.ok(page2.records.length >= 1)

  await appendHistory({
    licenseId: 'LIC-OLD',
    hardwareId: 'HW-1',
    softwareVersion: '2.6.77',
    issuedAt: '2020-01-01T00:00:00.000Z',
    expireDate: '2026-12-31T23:59:59.0000000',
    isPerpetual: false,
    authorizedTestItems: ['0001'],
    issuedBy: 'alice'
  })
  await appendHistory({
    licenseId: 'LIC-EXPIRED',
    hardwareId: 'HW-1',
    softwareVersion: '2.6.77',
    issuedAt: '2024-06-01T00:00:00.000Z',
    expireDate: '2024-12-31T23:59:59.0000000',
    isPerpetual: false,
    authorizedTestItems: ['0003'],
    issuedBy: 'alice'
  })
  await appendHistory({
    licenseId: 'LIC-OTHER',
    hardwareId: 'HW-2',
    softwareVersion: '2.6.77',
    issuedAt: '2025-01-01T00:00:00.000Z',
    issuedBy: 'alice'
  })
  const expiredLatest = await readLatest('HW-1', '2.6.77')
  assert.strictEqual(expiredLatest.licenseId, 'LIC-EXPIRED')

  await otsWrite(currentRowKey('HW-1', '2.6.77'), {
    licenseId: 'LIC-CUR',
    hardwareId: 'HW-1',
    softwareVersion: '2.6.77',
    issuedAt: '2023-01-01T00:00:00.000Z',
    authorizedTestItems: ['0009']
  })
  const historyWins = await readLatest('HW-1', '2.6.77')
  assert.strictEqual(historyWins.licenseId, 'LIC-EXPIRED')

  await otsWrite(currentRowKey('HW-1', '2.6.77'), {
    licenseId: 'LIC-CUR-NEW',
    hardwareId: 'HW-1',
    softwareVersion: '2.6.77',
    issuedAt: '2025-02-01T00:00:00.000Z',
    authorizedTestItems: ['0009']
  })
  const currentWins = await readLatest('HW-1', '2.6.77')
  assert.strictEqual(currentWins.licenseId, 'LIC-CUR-NEW')

  console.log('test-history-store OK')
}

main()
  .then(() => {})
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    try { fs.rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  })
