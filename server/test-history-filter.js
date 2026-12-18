const assert = require('assert')
const { filterRecordsForUser } = require('./history-store')

const recs = [
  { licenseId: 'a', issuedBy: 'alice' },
  { licenseId: 'b', issuedBy: 'bob' },
  { licenseId: 'c', issuedBy: 'alice' }
]

assert.deepStrictEqual(
  filterRecordsForUser(recs, { id: 'admin', isAdmin: true }).map(r => r.licenseId),
  ['a', 'b', 'c']
)
assert.deepStrictEqual(
  filterRecordsForUser(recs, { id: 'alice', isAdmin: false }).map(r => r.licenseId),
  ['a', 'c']
)
assert.deepStrictEqual(
  filterRecordsForUser(recs, { id: 'carol', isAdmin: false }).map(r => r.licenseId),
  []
)
assert.deepStrictEqual(
  filterRecordsForUser([], { id: 'alice', isAdmin: false }),
  []
)

console.log('history filter OK')
