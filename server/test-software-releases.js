const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const dataDir = path.join(os.tmpdir(), `ots-software-test-${Date.now()}`)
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
const { putObject, getObject } = require('./object-store')
const { createUploadTicket, createRelease, updateRelease, deleteRelease, listReleases, readReleaseDownload } = require('./software-releases')

async function publish(name, version, fileName, buffer, notes) {
  const ticket = await createUploadTicket({ fileName, size: buffer.length })
  await putObject(ticket.objectKey, buffer)
  const row = await createRelease({
    name,
    version,
    notes: notes || '',
    ticket: ticket.ticket
  }, { id: 'admin', name: '管理员' })
  return { row, objectKey: ticket.objectKey }
}

async function main() {
  await assert.rejects(() => createRelease({ name: '', ticket: 'up-x-abcdef' }, { id: 'admin' }), /软件名称/)
  await assert.rejects(() => createUploadTicket({ fileName: 'a.txt', size: 1 }), /安装包/)
  await assert.rejects(() => createUploadTicket({ fileName: 'a.zip', size: 0 }), /空的/)
  await assert.rejects(() => createUploadTicket({ fileName: 'big.zip', size: 1024 * 1024 * 1024 + 1 }), /1GB/)

  delete process.env.LICENSEKEYSOSSBUCKET
  delete process.env.LICENSE_KEYS_OSS_BUCKET
  await assert.rejects(() => createUploadTicket({ fileName: 'old.zip', size: 2 }), /OSS/)
  process.env.LICENSEKEYSOSSBUCKET = 'test-bucket'

  const missing = await createUploadTicket({ fileName: 'gone.zip', size: 1 })
  await assert.rejects(() => createRelease({ name: '检测软件', version: '1', notes: '', ticket: missing.ticket }, { id: 'admin' }), /还没有上传/)

  const mismatch = await createUploadTicket({ fileName: 'bad.zip', size: 4 })
  await putObject(mismatch.objectKey, Buffer.from('abc'))
  await assert.rejects(() => createRelease({ name: '检测软件', version: '1', notes: '', ticket: mismatch.ticket }, { id: 'admin' }), /不一致/)
  await assert.rejects(() => getObject(mismatch.objectKey), /文件不存在/)

  const olderBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff])
  const older = await publish('用电检测软件', '2.6.77', 'old.zip', olderBytes, '旧版说明')
  await new Promise(resolve => setTimeout(resolve, 5))
  const newerBytes = Buffer.from('MZ newer')
  const newer = await publish('用电检测软件', '2.6.78', 'setup.exe', newerBytes, '修复授权回显')

  const listed = await listReleases()
  assert.deepStrictEqual(listed.map(row => row.id), [newer.row.id, older.row.id])
  assert.strictEqual(listed[0].publishedByName, '管理员')
  assert.strictEqual(listed[0].hasFile, true)
  assert.strictEqual(listed[0].downloadUrl, '')
  assert.ok((await getObject(older.objectKey)).equals(olderBytes))

  const file = await readReleaseDownload(older.row.id)
  assert.strictEqual(file.fileName, 'old.zip')
  assert.ok(file.url.includes(encodeURIComponent('old.zip')))
  assert.ok(file.url.includes('response-content-disposition'))

  const renamed = await updateRelease(older.row.id, { name: '用电检测软件', version: '2.6.77', notes: '补充说明' })
  assert.strictEqual(renamed.notes, '补充说明')
  assert.strictEqual(renamed.size, olderBytes.length)
  assert.ok((await getObject(older.objectKey)).equals(olderBytes))

  const replaced = Buffer.from('MZ small')
  const next = await createUploadTicket({ fileName: 'setup.msi', size: replaced.length })
  await putObject(next.objectKey, replaced)
  await updateRelease(older.row.id, { name: '用电检测软件', version: '2.6.77', notes: '换包', ticket: next.ticket })
  const after = await readReleaseDownload(older.row.id)
  assert.strictEqual(after.fileName, 'setup.msi')
  assert.ok(after.url.includes(encodeURIComponent('setup.msi')))
  assert.ok((await getObject(next.objectKey)).equals(replaced))
  await assert.rejects(() => getObject(older.objectKey), /文件不存在/)

  await deleteRelease(newer.row.id)
  assert.deepStrictEqual((await listReleases()).map(row => row.id), [older.row.id])
  await assert.rejects(() => readReleaseDownload(newer.row.id), /软件不存在/)
  await assert.rejects(() => deleteRelease(newer.row.id), /软件不存在/)
  await assert.rejects(() => getObject(newer.objectKey), /文件不存在/)

  assert.strictEqual(fs.existsSync(path.join(dataDir, 'objects')), false)
  console.log('test-software-releases OK')
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    try { fs.rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  })
