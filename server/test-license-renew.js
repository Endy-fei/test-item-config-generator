const assert = require('assert')
const { assertCanRenew } = require('./license')

function rejects(fn) {
  assert.throws(fn, /请重新读取/)
}

const current = {
  licenseId: 'LIC-1',
  authorizeAll: false,
  authorizedTestItems: ['0003', '0005']
}

assertCanRenew(null, { previousLicenseId: '', authorizeAll: false, authorizedTestItems: ['0003'] })
assertCanRenew(current, {
  previousLicenseId: 'LIC-1',
  authorizeAll: false,
  authorizedTestItems: ['0003', '0005', '1019']
})
assertCanRenew(current, { previousLicenseId: 'LIC-1', authorizeAll: true, authorizedTestItems: [] })
assertCanRenew(current, {
  previousLicenseId: 'LIC-1',
  authorizeAll: false,
  authorizedTestItems: ['0003']
})
assertCanRenew(
  { licenseId: 'LIC-1', authorizeAll: true, authorizedTestItems: [] },
  { previousLicenseId: 'LIC-1', authorizeAll: false, authorizedTestItems: ['0003'] }
)

rejects(() => assertCanRenew(current, {
  previousLicenseId: 'LIC-OLD',
  authorizeAll: false,
  authorizedTestItems: ['0003', '0005']
}))
rejects(() => assertCanRenew(null, {
  previousLicenseId: 'LIC-1',
  authorizeAll: false,
  authorizedTestItems: ['0003']
}))

console.log('test-license-renew OK')
