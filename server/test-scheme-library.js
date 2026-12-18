const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const dataDir = path.join(os.tmpdir(), `ots-scheme-test-${Date.now()}`)
fs.mkdirSync(dataDir, { recursive: true })
process.env.OTS_DATA_DIR = dataDir
delete process.env.OTSINSTANCE
delete process.env.OTS_INSTANCE
delete process.env.OTSENDPOINT
delete process.env.OTS_ENDPOINT
delete process.env.LICENSEKEYSOSSBUCKET
delete process.env.LICENSE_KEYS_OSS_BUCKET
delete process.env.ALIBABA_CLOUD_ACCESS_KEY_ID
delete process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET

require('./test-oss-memory')
const { otsRead } = require('./ots')
const { putObject, getObject } = require('./object-store')
const { createSchemeUpload, createScheme, updateScheme, deleteScheme, listSchemes, packSchemes, readSchemeDownload } = require('./scheme-library')

async function publish(name, fileName, buffer, notes, category) {
  const ticket = await createSchemeUpload({ fileName, size: buffer.length })
  await putObject(ticket.objectKey, buffer)
  const row = await createScheme({
    name,
    category: category || '单相',
    notes: notes || '',
    ticket: ticket.ticket
  }, { id: 'admin', name: '管理员' })
  return { row, objectKey: ticket.objectKey }
}

async function main() {
  await assert.rejects(() => createScheme({ name: '', category: '单相', ticket: 'up-x-abcdef' }, { id: 'admin' }), /方案名称/)
  await assert.rejects(() => createScheme({ name: '方案', category: '', ticket: 'up-x-abcdef' }, { id: 'admin' }), /分类/)
  await assert.rejects(() => createSchemeUpload({ fileName: 'a.txt', size: 1 }), /Excel/)
  await assert.rejects(() => createSchemeUpload({ fileName: 'big.xlsx', size: 8 * 1024 * 1024 + 1 }), /8MB/)

  const olderBytes = Buffer.alloc(600 * 1024, 7)
  olderBytes[0] = 1
  olderBytes[olderBytes.length - 1] = 9
  const older = await publish('单相方案', '单相.xlsx', olderBytes, '第一版', '单相')
  await new Promise(resolve => setTimeout(resolve, 5))
  const newerBytes = Buffer.from([0x50, 0x4b, 0x00, 0xff, 0xfe])
  const newer = await publish('三相方案', '三相.xls', newerBytes, '', '三相')

  const listed = await listSchemes()
  assert.deepStrictEqual(listed.map(row => row.id), [newer.row.id, older.row.id])
  assert.strictEqual(listed[0].publishedByName, '管理员')
  assert.strictEqual(listed[0].category, '三相')
  assert.strictEqual(listed[0].contentBase64, undefined)
  assert.strictEqual(listed[1].size, olderBytes.length)
  assert.deepStrictEqual((await listSchemes('三相')).map(row => row.id), [newer.row.id])

  const sameName = Buffer.from('PK twin')
  const twin = await publish('三相副本', '三相.xls', sameName, '', '三相')
  const packed = await packSchemes([newer.row.id, twin.row.id, older.row.id])
  assert.strictEqual(packed.fileName, '检测方案.zip')
  assert.deepStrictEqual(packed.files.map(file => file.fileName), ['三相/三相.xls', `三相/三相_${twin.row.id}.xls`, '单相/单相.xlsx'])
  assert.ok(packed.files[0].url.includes(encodeURIComponent('三相.xls')))
  const oneCategory = await packSchemes([newer.row.id])
  assert.strictEqual(oneCategory.fileName, '三相.zip')
  await assert.rejects(() => packSchemes([]), /选择/)
  await assert.rejects(() => packSchemes(Array.from({ length: 31 }, (_, i) => `x${i}`)), /最多/)
  await deleteScheme(twin.row.id)

  const olderFile = await readSchemeDownload(older.row.id)
  assert.strictEqual(olderFile.fileName, '单相.xlsx')
  assert.ok(olderFile.url.includes(encodeURIComponent('单相.xlsx')))
  assert.ok((await getObject(older.objectKey)).equals(olderBytes))

  const renamed = await updateScheme(older.row.id, { name: '单相方案修订', category: '单相表', notes: '只改说明' })
  assert.strictEqual(renamed.name, '单相方案修订')
  assert.strictEqual(renamed.category, '单相表')
  assert.strictEqual(renamed.publishedAt, older.row.publishedAt)
  assert.strictEqual(renamed.size, olderBytes.length)
  assert.ok((await getObject(older.objectKey)).equals(olderBytes))

  const replaced = Buffer.from('PK small')
  const next = await createSchemeUpload({ fileName: '替换.xls', size: replaced.length })
  await putObject(next.objectKey, replaced)
  await updateScheme(older.row.id, { name: '单相方案修订', category: '单相表', notes: '换文件', ticket: next.ticket })
  const afterReplace = await readSchemeDownload(older.row.id)
  assert.strictEqual(afterReplace.fileName, '替换.xls')
  assert.ok((await getObject(next.objectKey)).equals(replaced))
  await assert.rejects(() => getObject(older.objectKey), /文件不存在/)
  assert.strictEqual(await otsRead(`scheme-file/${older.row.id}/1`), null)

  await deleteScheme(newer.row.id)
  const left = await listSchemes()
  assert.deepStrictEqual(left.map(row => row.id), [older.row.id])
  await assert.rejects(() => readSchemeDownload(newer.row.id), /方案不存在/)
  await assert.rejects(() => deleteScheme(newer.row.id), /方案不存在/)
  assert.strictEqual(await otsRead(`scheme-file/${newer.row.id}/0`), null)

  assert.strictEqual(fs.existsSync(path.join(dataDir, 'objects')), false)
  console.log('test-scheme-library OK')
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    try { fs.rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  })
