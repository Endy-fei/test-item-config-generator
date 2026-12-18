const assert = require('assert')
const { execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { buildStoredZip } = require('./zip-store')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'liczip-'))
const zipPath = path.join(dir, 'licenses.zip')
const first = 'license_测试单位_2.6.77_001_HW1.lic'
const second = 'license_测试单位_2.6.77_002_HW2.lic'
fs.writeFileSync(zipPath, buildStoredZip([
  { fileName: first, content: '{"n":1}' },
  { fileName: second, content: '{"n":2}' }
]))

const extract = path.join(dir, 'out')
fs.mkdirSync(extract)
execFileSync('tar', ['-xf', zipPath, '-C', extract])
assert.strictEqual(fs.readFileSync(path.join(extract, first), 'utf8'), '{"n":1}')
assert.strictEqual(fs.readFileSync(path.join(extract, second), 'utf8'), '{"n":2}')
fs.rmSync(dir, { recursive: true, force: true })
console.log('test-zip-store OK')
