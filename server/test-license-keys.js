const assert = require('assert')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')

const dataDir = path.join(os.tmpdir(), `ots-keys-test-${Date.now()}`)
fs.mkdirSync(dataDir, { recursive: true })
process.env.OTS_DATA_DIR = dataDir
process.env.LICENSEKEYSOSSBUCKET = ''
process.env.LICENSEKEYSOSSOBJECT = ''
process.env.LICENSEPRIVATEKEYS = ''
process.env.LICENSE_PRIVATE_KEYS = ''

const {
  generateRsaKeyPairXml,
  fingerprintFromRsaXml,
  publicXmlFromPrivateXml,
  savePrivateKeyMap,
  ensurePrivateKeyMap,
  clearPrivateKeyCache,
  listKeyInfos,
  keyRowKey,
  parseDotNetRsaXml
} = require('./license')
const { otsRead, otsWrite } = require('./ots')

function componentLength(xml, tag) {
  const m = String(xml).match(new RegExp(`<${tag}>([^<]+)</${tag}>`, 'i'))
  assert.ok(m, tag)
  return Buffer.from(m[1], 'base64').length
}

function assertDotNetWidths(xml) {
  const modulus = componentLength(xml, 'Modulus')
  const half = Math.floor((modulus + 1) / 2)
  assert.strictEqual(componentLength(xml, 'D'), modulus)
  for (const tag of ['P', 'Q', 'DP', 'DQ', 'InverseQ']) {
    assert.strictEqual(componentLength(xml, tag), half, tag)
  }
  assert.ok(componentLength(xml, 'Exponent') < modulus)
}

async function main() {
  const testVer = '9.9.9-test'
  clearPrivateKeyCache()

  const { privateXml, publicXml } = generateRsaKeyPairXml()
  assert.ok(privateXml.includes('<RSAKeyValue>'))
  assert.ok(privateXml.includes('<D>'))
  assert.ok(publicXml.includes('<Modulus>'))
  assert.ok(!publicXml.includes('<D>'))
  assertDotNetWidths(privateXml)
  const signer = parseDotNetRsaXml(privateXml)
  const payload = Buffer.from('license')
  const signature = crypto.sign('sha256', payload, signer)
  assert.strictEqual(crypto.verify('sha256', payload, crypto.createPublicKey(signer), signature), true)

  const fp = fingerprintFromRsaXml(privateXml)
  assert.match(fp, /^[0-9A-F]{16,}$/)

  const pub2 = publicXmlFromPrivateXml(privateXml)
  assert.ok(pub2.includes('<Exponent>'))

  await savePrivateKeyMap({ [testVer]: privateXml })
  const row = await otsRead(keyRowKey(testVer))
  assert.ok(row)
  assert.strictEqual(row.rsaXml, privateXml)
  assert.strictEqual(row.fingerprint, fp)

  clearPrivateKeyCache()
  const map = await ensurePrivateKeyMap()
  assert.strictEqual(map[testVer], privateXml)

  const infos = await listKeyInfos()
  const hit = infos.find(i => i.version === testVer)
  assert.ok(hit)
  assert.strictEqual(hit.fingerprint, fp)

  let leadingZeroXml = null
  for (let i = 0; i < 64 && !leadingZeroXml; i++) {
    const xml = generateRsaKeyPairXml().privateXml
    assertDotNetWidths(xml)
    const d = Buffer.from(xml.match(/<D>([^<]+)<\/D>/)[1], 'base64')
    if (d[0] === 0) leadingZeroXml = xml
  }
  const sourceXml = leadingZeroXml || privateXml
  const shortXml = sourceXml.replace(/<D>([^<]+)<\/D>/, (_, b64) => {
    const bytes = Buffer.from(b64, 'base64')
    return `<D>${bytes.subarray(1).toString('base64')}</D>`
  })
  assert.ok(componentLength(shortXml, 'D') < componentLength(shortXml, 'Modulus'))
  await otsWrite(keyRowKey('short-d'), { rsaXml: shortXml, fingerprint: 'x', updatedAt: new Date().toISOString() })
  clearPrivateKeyCache()
  const reloaded = await ensurePrivateKeyMap()
  assertDotNetWidths(reloaded['short-d'])
  if (leadingZeroXml) {
    assert.strictEqual(reloaded['short-d'], leadingZeroXml)
    const restored = parseDotNetRsaXml(reloaded['short-d'])
    const restoredSig = crypto.sign('sha256', payload, restored)
    assert.strictEqual(crypto.verify('sha256', payload, crypto.createPublicKey(restored), restoredSig), true)
  }

  await savePrivateKeyMap({})
  clearPrivateKeyCache()
  const empty = await ensurePrivateKeyMap()
  assert.strictEqual(empty[testVer], undefined)
}

main()
  .then(() => {
    console.log('test-license-keys OK')
  })
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    try { fs.rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  })
