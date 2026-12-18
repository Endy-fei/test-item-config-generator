const assert = require('assert')
require('./sync-default-test-items').syncDefaultTestItems()
const { otsInit, otsRead, otsWrite } = require('./ots')

const KEY = 'default-test-items.json'

async function main() {
  otsInit()
  const seed = require('./DefaultTestItems.json')
  await otsWrite(KEY, { items: seed })
  const loaded = await otsRead(KEY)
  assert.ok(Array.isArray(loaded.items))
  assert.ok(loaded.items.length > 0)
  assert.ok(loaded.items[0].Code)
  console.log('test-default-items OK', loaded.items.length)
}

main().catch((e) => { console.error(e); process.exit(1) })
