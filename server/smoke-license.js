const {
  generateLicense,
  verifyLicenseContent,
  getPrivateKey,
  listVersions
} = require('./license')

function decodePayload(content) {
  return JSON.parse(Buffer.from(JSON.parse(content).Data, 'base64').toString('utf8'))
}

async function main() {
  const versions = await listVersions()
  console.log('versions:', versions)
  if (!versions.length) {
    console.error('无私钥')
    process.exit(1)
  }
  const ver = versions[0]
  const issued = await generateLicense({
    hardwareId: 'SMOKE-HW-001',
    customerName: '冒烟客户',
    softwareVersion: ver,
    isPerpetual: false,
    expireDate: '2027-12-31',
    authorizeAll: false,
    authorizedTestItems: ['0003', '0004']
  })
  const ok = verifyLicenseContent(issued.content, await getPrivateKey(ver))
  const payload = decodePayload(issued.content)
  console.log('verify:', ok, issued.fileName, 'items=', payload.AuthorizedTestItems.join(','))
  if (!ok) process.exit(1)
  if (payload.AuthorizeAll !== false || !payload.LicenseId || payload.LicenseType) {
    console.error('载荷字段不正确', payload)
    process.exit(1)
  }
  console.log('SMOKE OK')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
