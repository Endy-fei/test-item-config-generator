/**
 * 用 Let's Encrypt 给函数计算和 OSS 绑定同一张免费证书。
 * 日常 node deploy.js --update 不会进入这里。
 *
 * 证书和账户私钥写在本目录 .certs/，不进 ROS 栈。
 * 距到期不足 30 天会重新签发，否则只补绑定缺失的域名。
 */

const { spawnSync } = require('child_process')
const crypto = require('crypto')
const dns = require('dns').promises
const fs = require('fs')
const path = require('path')
const os = require('os')

const ROOT = __dirname
const CERT_DIR = path.join(ROOT, '.certs')
const RENEW_WITHIN_MS = 30 * 24 * 60 * 60 * 1000

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function runAliyun(args) {
  const result = spawnSync('aliyun', args, { encoding: 'utf8', windowsHide: true })
  const output = `${result.stdout || ''}\n${result.stderr || ''}`
  if (result.status !== 0) {
    const error = new Error(output.trim() || `aliyun ${args.join(' ')} 失败`)
    const action = output.match(/AuthAction:([^\s]+)/)
    if (action) error.action = action[1]
    if (/Forbidden\.RAM|NoPermission|not authorized/i.test(output)) error.code = 'FORBIDDEN'
    throw error
  }
  const text = (result.stdout || '').trim()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text }
  }
}

function zoneOf(host) {
  const labels = host.split('.').filter(Boolean)
  if (labels.length < 2) throw new Error(`域名无效: ${host}`)
  return labels.slice(-2).join('.')
}

function relativeName(fqdn, zone) {
  if (fqdn === zone) return '@'
  const suffix = `.${zone}`
  if (!fqdn.endsWith(suffix)) throw new Error(`${fqdn} 不在托管区 ${zone} 下`)
  return fqdn.slice(0, -suffix.length)
}

function ossBucketHost(bucket, region) {
  const name = region.replace(/^oss-/, '')
  return `${bucket}.oss-${name}.aliyuncs.com`
}

function readPem(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
}

function certificateExpiry(pem) {
  const match = String(pem).match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)
  if (!match) return null
  const parsed = new crypto.X509Certificate(match[0])
  return new Date(parsed.validTo)
}

function ensureDir() {
  fs.mkdirSync(CERT_DIR, { recursive: true })
}

async function assertAliyunDns(zone) {
  const resolver = new dns.Resolver()
  resolver.setServers(['223.5.5.5', '223.6.6.6'])
  let servers = []
  try {
    servers = await resolver.resolveNs(zone)
  } catch (error) {
    throw new Error(`查不到 ${zone} 的 DNS 服务器: ${error.message}`)
  }
  const ali = servers.some(item => /hichina\.com|alidns\.com|aliyun/i.test(item))
  if (!ali) throw new Error(`${zone} 的 DNS 不在阿里云（${servers.join(', ')}），无法自动写校验记录`)
}

function listRecords(zone, rr, type) {
  const data = runAliyun([
    'alidns', 'DescribeDomainRecords',
    '--DomainName', zone,
    '--RRKeyWord', rr,
    '--Type', type,
    '--PageSize', '100'
  ])
  const records = data.DomainRecords && data.DomainRecords.Record ? data.DomainRecords.Record : []
  return records.filter(item => item.RR === rr && item.Type === type)
}

function upsertRecord(zone, rr, type, value) {
  const existing = listRecords(zone, rr, type)
  const same = existing.find(item => item.Value === value)
  if (same) return same.RecordId
  if (type === 'CNAME' && existing[0]) {
    runAliyun([
      'alidns', 'UpdateDomainRecord',
      '--RecordId', existing[0].RecordId,
      '--RR', rr,
      '--Type', type,
      '--Value', value,
      '--TTL', '600'
    ])
    console.log(`  已更新解析 ${rr}.${zone} ${type}`)
    return existing[0].RecordId
  }
  const created = runAliyun([
    'alidns', 'AddDomainRecord',
    '--DomainName', zone,
    '--RR', rr,
    '--Type', type,
    '--Value', value,
    '--TTL', '600'
  ])
  console.log(`  已添加解析 ${rr}.${zone} ${type}`)
  return created.RecordId
}

function deleteRecord(recordId) {
  if (!recordId) return
  try {
    runAliyun(['alidns', 'DeleteDomainRecord', '--RecordId', String(recordId)])
  } catch (error) {
    const detail = error.message.split('\n').slice(0, 4).join(' ')
    console.log(`  删除解析记录 ${recordId} 失败: ${detail}`)
  }
}

async function waitForTxt(fqdn, value) {
  const resolver = new dns.Resolver()
  resolver.setServers(['223.5.5.5', '223.6.6.6'])
  for (let attempt = 1; attempt <= 40; attempt += 1) {
    try {
      const rows = await resolver.resolveTxt(fqdn)
      if (rows.some(parts => parts.join('') === value)) return
    } catch { /* 记录尚未公开 */ }
    if (attempt === 1 || attempt % 5 === 0) console.log(`  等待 DNS 公开 ${fqdn} (${attempt}/40)`)
    await sleep(3000)
  }
  throw new Error(`校验记录没有在公网 DNS 出现: ${fqdn}`)
}

async function issueCertificate(domains, email) {
  const acme = require('acme-client')
  ensureDir()
  const accountFile = path.join(CERT_DIR, 'account.pem')
  let accountKey = readPem(accountFile)
  if (!accountKey) {
    accountKey = (await acme.crypto.createPrivateKey()).toString()
    fs.writeFileSync(accountFile, accountKey, { mode: 0o600 })
  }
  const client = new acme.Client({
    directoryUrl: acme.directory.letsencrypt.production,
    accountKey
  })
  const [key, csr] = await acme.crypto.createCsr({ altNames: domains })
  const created = []
  let cert
  try {
    cert = await client.auto({
    csr,
    email: email || undefined,
    termsOfServiceAgreed: true,
    challengePriority: ['dns-01'],
    skipChallengeVerification: true,
    challengeCreateFn: async (authz, challenge, keyAuthorization) => {
      const fqdn = `_acme-challenge.${authz.identifier.value}`
      const zone = zoneOf(authz.identifier.value)
      const recordId = upsertRecord(zone, relativeName(fqdn, zone), 'TXT', keyAuthorization)
      created.push(recordId)
      await waitForTxt(fqdn, keyAuthorization)
    },
    challengeRemoveFn: async (authz) => {
      const fqdn = `_acme-challenge.${authz.identifier.value}`
      const zone = zoneOf(authz.identifier.value)
      const records = listRecords(zone, relativeName(fqdn, zone), 'TXT')
      records.forEach(item => deleteRecord(item.RecordId))
    }
  })
  } finally {
    created.forEach(deleteRecord)
  }
  const certPem = cert.toString()
  const keyPem = key.toString()
  fs.writeFileSync(path.join(CERT_DIR, 'cert.pem'), certPem, { mode: 0o600 })
  fs.writeFileSync(path.join(CERT_DIR, 'privkey.pem'), keyPem, { mode: 0o600 })
  return { certPem, keyPem }
}

function loadOrIssue(domains, email, force) {
  const certPem = readPem(path.join(CERT_DIR, 'cert.pem'))
  const keyPem = readPem(path.join(CERT_DIR, 'privkey.pem'))
  const expiry = certificateExpiry(certPem)
  const fresh = expiry && expiry.getTime() - Date.now() > RENEW_WITHIN_MS
  if (!force && certPem && keyPem && fresh) {
    console.log(`  本地证书有效至 ${expiry.toISOString()}，不重新签发`)
    return Promise.resolve({ certPem, keyPem })
  }
  console.log('  向 Let\'s Encrypt 申请证书')
  return issueCertificate(domains, email)
}

function bindFunctionDomain(domain, certPem, keyPem) {
  const current = runAliyun(['fc', 'GET', `/2023-03-30/custom-domains/${domain}`])
  const routes = ((current.routeConfig && current.routeConfig.routes) || []).map(route => ({
    path: route.path,
    functionName: route.functionName,
    qualifier: route.qualifier || 'LATEST',
    methods: route.methods
  }))
  if (!routes.length) throw new Error(`函数计算域名 ${domain} 没有路由，请先在控制台绑好函数`)
  const body = {
    protocol: 'HTTP,HTTPS',
    certConfig: {
      certName: `${domain.replace(/[^a-z0-9]+/gi, '-')}-${Date.now()}`,
      certificate: certPem,
      privateKey: keyPem
    },
    routeConfig: { routes }
  }
  runAliyun(['fc', 'UpdateCustomDomain', '--domainName', domain, '--body', JSON.stringify(body)])
  console.log(`  函数计算域名已启用 HTTPS: ${domain}`)
  return routes[0].functionName
}

function bindOssDomain(bucket, region, domain, certPem, keyPem) {
  const target = ossBucketHost(bucket, region)
  const zone = zoneOf(domain)
  const regionId = region.replace(/^oss-/, '')
  upsertRecord(zone, relativeName(domain, zone), 'CNAME', target)
  const token = createCnameToken(bucket, regionId, domain)
  const proofName = `_dnsauth.${domain}`
  upsertRecord(zone, relativeName(proofName, zone), 'TXT', token)
  return waitForTxt(proofName, token).then(() => {
    putCname(bucket, regionId, domain, certPem, keyPem)
    console.log(`  对象存储域名已绑定: ${domain} -> ${target}`)
  })
}

function createCnameToken(bucket, regionId, domain) {
  const file = path.join(os.tmpdir(), `oss-token-${Date.now()}.json`)
  fs.writeFileSync(file, JSON.stringify({ Cname: { Domain: domain } }))
  try {
    const result = spawnSync('aliyun', [
      'ossutil', 'api', 'create-cname-token',
      '--bucket', bucket,
      '--region', regionId,
      '--cname-configuration', `file://${file.replace(/\\/g, '/')}`
    ], { encoding: 'utf8', windowsHide: true })
    if (result.status !== 0) {
      throw new Error(`${result.stderr || result.stdout || '申请域名归属校验失败'}`.trim())
    }
    const match = String(result.stdout).match(/<Token>([^<]+)<\/Token>/)
    if (!match) throw new Error('域名归属校验没有返回 Token')
    return match[1]
  } finally {
    fs.unlinkSync(file)
  }
}

function putCname(bucket, regionId, domain, certPem, keyPem) {
  const body = {
    Cname: {
      Domain: domain,
      CertificateConfiguration: {
        Certificate: certPem,
        PrivateKey: keyPem,
        Force: true
      }
    }
  }
  const file = path.join(os.tmpdir(), `oss-cname-${Date.now()}.json`)
  fs.writeFileSync(file, JSON.stringify(body))
  try {
    const result = spawnSync('aliyun', [
      'ossutil', 'api', 'put-cname',
      '--bucket', bucket,
      '--region', regionId,
      '--cname-configuration', `file://${file.replace(/\\/g, '/')}`
    ], { encoding: 'utf8', windowsHide: true })
    if (result.status !== 0) {
      throw new Error(`${result.stderr || result.stdout || 'OSS 绑定域名失败'}`.trim())
    }
  } finally {
    fs.unlinkSync(file)
  }
}

function rememberHost(host) {
  ensureDir()
  fs.writeFileSync(path.join(CERT_DIR, 'oss-public-host'), `${host}\n`)
}

function updateFunctionHost(functionName, host) {
  const current = runAliyun(['fc', 'GET', `/2023-03-30/functions/${functionName}`])
  const environmentVariables = { ...(current.environmentVariables || {}), LICENSEKEYSOSSHOST: host }
  runAliyun(['fc', 'UpdateFunction', '--functionName', functionName, '--body', JSON.stringify({ environmentVariables })])
  console.log(`  函数 ${functionName} 的签名域名已设为 ${host}`)
}

async function run(config) {
  if (!config.bucketName) throw new Error('请传 --bucket')
  const domains = [config.fcDomain, config.ossDomain]
  const zone = zoneOf(config.fcDomain)
  console.log('========================================')
  console.log('  免费证书：Let\'s Encrypt')
  console.log(`  函数域名: ${config.fcDomain}`)
  console.log(`  存储域名: ${config.ossDomain}`)
  console.log(`  桶:       ${config.bucketName}`)
  console.log('========================================')
  await assertAliyunDns(zone)
  try {
    listRecords(zone, '_acme-challenge', 'TXT')
  } catch (error) {
    if (error.code === 'FORBIDDEN') {
      throw new Error(`当前阿里云身份不能改 DNS（缺少 ${error.action || 'alidns 权限'}）。请用主账号在访问控制里授权后再执行。`)
    }
    throw error
  }
  let issued
  try {
    issued = await loadOrIssue(domains, config.certEmail, false)
  } catch (error) {
    if (error.code === 'FORBIDDEN') {
      throw new Error(`当前阿里云身份不能改 DNS（缺少 ${error.action || 'alidns 权限'}）。请用主账号在访问控制里授权后再执行。`)
    }
    throw error
  }
  const functionName = bindFunctionDomain(config.fcDomain, issued.certPem, issued.keyPem)
  await bindOssDomain(config.bucketName, config.ossRegion, config.ossDomain, issued.certPem, issued.keyPem)
  rememberHost(config.ossDomain)
  updateFunctionHost(functionName, config.ossDomain)
  const expiry = certificateExpiry(issued.certPem)
  console.log(`\n证书有效至 ${expiry ? expiry.toISOString() : '未知'}`)
  console.log('下次日常更新会保留这个对象存储域名。请再执行 update-prod.ps1，让函数用新代码按该域名签名。')
}

module.exports = { run }
