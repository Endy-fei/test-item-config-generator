/**
 * 测试项配置文件生成器 — 一键部署脚本
 *
 * 用法:
 *   node deploy.js [--update] [--bucket <桶名>] [--region <区域>]
 *   node deploy.js --certs [--bucket <桶名>] [--fc-domain <域名>] [--oss-domain <域名>]
 *
 * --certs                 用 Let's Encrypt 签发证书，绑定函数计算和 OSS 的 HTTPS 域名。不更新栈
 * --fc-domain             函数计算域名，默认 lic.myconjure.com
 * --oss-domain            对象存储域名，默认 files.lic.myconjure.com
 * --cert-email            Let's Encrypt 账户邮箱，可空
 * --license-keys <file>   私钥 JSON 或 private_vX.key（上传到 OSS 作为迁移源；运行时以 TableStore 为准）
 * --license-keys-object   OSS 对象路径，默认 secrets/license-private-keys.json
 *
 * 通过环境变量配置（优先级高于命令行参数）:
 *   BUCKET_NAME      OSS 存储桶名称（必填）
 *   OSS_REGION       区域，默认 cn-hangzhou
 *   STACK_NAME       ROS 栈名称，默认 config-app
 *   CUSTOM_DOMAIN    自定义域名（可选）
 *   DNS_ZONE_NAME    DNS 托管域名（可选）
 *   DNS_RR           DNS 主机记录（可选）
 *   RAM_ROLE_NAME    ROS 服务角色名称（可选）
 *   CODE_OBJECT      代码包路径，默认 code/app.zip
 *   DEFAULT_USER_ID  默认管理员工号，默认 admin
 *   DEFAULT_USER_NAME 默认管理员姓名，默认 admin
 *   LICENSE_PRIVATE_KEYS / LICENSEPRIVATEKEYS  直接传 JSON（将上传 OSS）
 *   LICENSE_PRIVATE_KEYS_FILE  私钥文件路径
 *   LICENSE_KEYS_OSS_OBJECT    私钥 OSS 对象路径
 */

const { execSync, spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const os = require('os')

// ==================== 配置 ====================

const args = parseArgs()
const config = {
  bucketName: process.env.BUCKET_NAME || args.bucket || '',
  ossRegion: process.env.OSS_REGION || args.region || 'cn-hangzhou',
  stackName: process.env.STACK_NAME || args.stack || 'config-app',
  codeObject: process.env.CODE_OBJECT || 'code/app.zip',
  defaultUserId: process.env.DEFAULT_USER_ID || 'admin',
  defaultUserName: process.env.DEFAULT_USER_NAME || args.defaultUserName || 'admin',
  customDomain: process.env.CUSTOM_DOMAIN || args.customDomain || '',
  dnsZoneName: process.env.DNS_ZONE_NAME || args.dnsZoneName || '',
  dnsRR: process.env.DNS_RR || args.dnsRR || '',
  ramRoleName: process.env.RAM_ROLE_NAME || args.ramRoleName || '',
  licenseKeysFile: process.env.LICENSE_PRIVATE_KEYS_FILE || args.licenseKeys || '',
  licenseKeysJson: process.env.LICENSE_PRIVATE_KEYS || process.env.LICENSEPRIVATEKEYS || '',
  licenseKeysObject: process.env.LICENSE_KEYS_OSS_OBJECT || args.licenseKeysObject || 'secrets/license-private-keys.json',
  update: process.env.UPDATE === 'true' || args.update || false,
  certs: args.certs || false,
  fcDomain: process.env.FC_DOMAIN || args.fcDomain || 'lic.myconjure.com',
  ossDomain: process.env.OSS_DOMAIN || args.ossDomain || 'files.lic.myconjure.com',
  certEmail: process.env.CERT_EMAIL || args.certEmail || ''
}

const ROOT_DIR = __dirname
const SERVER_DIR = path.join(ROOT_DIR, 'server')
const ZIP_FILE = path.join(ROOT_DIR, 'app.zip')
const TEMPLATE_FILE = path.join(ROOT_DIR, 'ros-template', 'template.json')

function parseArgs() {
  const args = {}
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--update' || argv[i] === '-u') {
      args.update = true
    } else if ((argv[i] === '--bucket' || argv[i] === '-b') && argv[i + 1]) {
      args.bucket = argv[++i]
    } else if ((argv[i] === '--region' || argv[i] === '-r') && argv[i + 1]) {
      args.region = argv[++i]
    } else if ((argv[i] === '--stack-name' || argv[i] === '--stack' || argv[i] === '-s') && argv[i + 1]) {
      args.stack = argv[++i]
    } else if (argv[i] === '--ram-role-name' && argv[i + 1]) {
      args.ramRoleName = argv[++i]
    } else if (argv[i] === '--custom-domain' && argv[i + 1]) {
      args.customDomain = argv[++i]
    } else if (argv[i] === '--dns-zone' && argv[i + 1]) {
      args.dnsZoneName = argv[++i]
    } else if (argv[i] === '--dns-rr' && argv[i + 1]) {
      args.dnsRR = argv[++i]
    } else if (argv[i] === '--license-keys' && argv[i + 1]) {
      args.licenseKeys = argv[++i]
    } else if (argv[i] === '--license-keys-object' && argv[i + 1]) {
      args.licenseKeysObject = argv[++i]
    } else if (argv[i] === '--certs') {
      args.certs = true
    } else if (argv[i] === '--fc-domain' && argv[i + 1]) {
      args.fcDomain = argv[++i]
    } else if (argv[i] === '--oss-domain' && argv[i + 1]) {
      args.ossDomain = argv[++i]
    } else if (argv[i] === '--cert-email' && argv[i + 1]) {
      args.certEmail = argv[++i]
    }
  }
  return args
}

// ==================== 工具函数 ====================

function run(cmd, options = {}) {
  const cwd = options.cwd || ROOT_DIR
  console.log(`\n> ${cmd}`)
  try {
    return execSync(cmd, {
      cwd,
      stdio: 'inherit',
      env: { ...process.env, ...(options.env || {}) },
      ...options
    })
  } catch (e) {
    console.error(`\n✗ 命令执行失败: ${cmd}`)
    process.exit(1)
  }
}

/**
 * 使用 spawnSync 执行命令（不经过 shell，避免命令行转义问题）
 * 适合需要传递复杂参数（如长 JSON）的场景
 * @param {string} cmd  可执行文件名，如 'aliyun'
 * @param {string[]} args  参数数组，每个参数独立传入
 * @param {{ cwd?: string, stdio?: string|string[], env?: object }} opts
 * @returns {object} spawnSync 的返回结果
 */
function runSpawn(cmd, args, opts = {}) {
  const cwd = opts.cwd || ROOT_DIR
  const stdio = opts.stdio || 'inherit'
  const env = { ...process.env, ...(opts.env || {}) }
  const failOK = opts.failOK || false
  // 日志中隐藏超长参数（如 --TemplateBody 的 JSON 内容），避免刷屏
  const labelArgs = args.map(a => a.length > 200 ? `[${a.length} chars]` : a)
  const label = `${cmd} ${labelArgs.join(' ')}`
  console.log(`\n> ${label}`)
  const result = spawnSync(cmd, args, { cwd, stdio, env, shell: false })
  if (result.status !== 0 && !failOK) {
    console.error(`\n✗ 命令执行失败: ${label}`)
    if (result.stderr) console.error(result.stderr.toString().trim())
    if (result.stdout) console.error(result.stdout.toString().trim())
    process.exit(1)
  }
  if (result.status !== 0 && failOK) {
    // failOK 模式：不退出，也不打 warn（如轮询时命令暂时失败是正常情况）
  }
  return result
}

function checkCmd(name, helpUrl) {
  try {
    execSync(`${name} --version`, { stdio: 'pipe' })
    console.log(`  ✓ ${name}`)
    return true
  } catch {
    console.error(`  ✗ ${name} 未安装`)
    if (helpUrl) console.error(`    安装指引: ${helpUrl}`)
    return false
  }
}

/** 跨平台 sleep（毫秒），必须配合 await 使用 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function checkEnv() {
  console.log('\n========== 环境检查 ==========')
  let ok = true

  // Node.js
  const nodeVer = process.version
  const major = parseInt(nodeVer.slice(1).split('.')[0])
  if (major >= 18) {
    console.log(`  ✓ Node.js ${nodeVer}`)
  } else {
    console.error(`  ✗ Node.js ${nodeVer} (需要 >= 18)`)
    ok = false
  }

  // pnpm
  ok = checkCmd('pnpm', 'https://pnpm.io/installation') && ok

  // 阿里云 CLI（3.x 内置 ossutil）
  ok = checkCmd('aliyun', 'https://help.aliyun.com/zh/cli/') && ok

  // ossutil：aliyun CLI 3.x 内置（aliyun ossutil），也可独立安装
  // 注意：aliyun oss 子命令已废弃（官方提示"请使用 aliyun ossutil"）
  const hasBuiltinOssutil = (() => {
    try { execSync('aliyun ossutil version', { stdio: 'pipe' }); return true } catch { return false }
  })()
  const hasStandaloneOssutil = (() => {
    try { execSync('ossutil version', { stdio: 'pipe' }); return true } catch { return false }
  })()
  if (hasBuiltinOssutil) {
    console.log('  ✓ ossutil (内置于 aliyun CLI 3.x)')
  } else if (hasStandaloneOssutil) {
    console.log('  ✓ ossutil (独立安装)')
  } else {
    console.error('  ✗ ossutil 未安装，请安装 aliyun CLI 3.x（已内置）或参考 https://help.aliyun.com/zh/oss/developer-reference/install-and-configure-ossutil 安装独立版本')
    ok = false
  }

  // 必填参数
  if (!config.bucketName) {
    console.error('  ✗ BUCKET_NAME 未设置（通过环境变量或 --bucket 参数）')
    ok = false
  } else {
    console.log(`  ✓ BUCKET_NAME = ${config.bucketName}`)
  }

  if (!ok) {
    console.error('\n请先安装缺失的依赖，然后重新运行本脚本。')
    process.exit(1)
  }
  console.log('环境检查通过 ✓')
}

// 获取可用的 ossutil 命令
// 优先级：aliyun ossutil (CLI 3.x 内置，推荐) > ossutil (独立安装)
// 注意：aliyun oss 已废弃，不使用
function getOssutilCmd() {
  try { execSync('aliyun ossutil version', { stdio: 'pipe' }); return 'aliyun ossutil' } catch {}
  try { execSync('ossutil version', { stdio: 'pipe' }); return 'ossutil' } catch {}
  throw new Error('OSS 上传工具未安装，请安装 aliyun CLI 3.x（已内置 ossutil）或独立安装 ossutil')
}

// ==================== 构建步骤 ====================

function installDeps() {
  console.log('\n========== 安装依赖 ==========')
  run('pnpm install')
}

function buildFrontend() {
  console.log('\n========== 构建前端 ==========')
  run('pnpm build-only')
}

function installServerDeps() {
  console.log('\n========== 安装服务端依赖 ==========')
  run('npm install --ignore-scripts', { cwd: SERVER_DIR })
}

/**
 * 打包应用（跨平台）
 * 为避免额外依赖，使用系统自带工具：
 *   - Windows: PowerShell Compress-Archive（Win10+ 内置）
 *   - Linux/macOS: zip 命令
 */
function packageApp() {
  console.log('\n========== 打包应用 ==========')
  require('./server/sync-default-test-items').syncDefaultTestItems()
  if (fs.existsSync(ZIP_FILE)) {
    fs.unlinkSync(ZIP_FILE)
  }

  if (os.platform() === 'win32') {
    // Windows：CreateFromDirectory / Compress-Archive 会写入反斜杠路径，FC(Linux) 无法解压 → CreateFunction unexpected EOF
    const tmpDir = path.join(os.tmpdir(), 'fc-deploy-' + Date.now())
    fs.mkdirSync(tmpDir, { recursive: true })
    try {
      execSync(
        `robocopy "${SERVER_DIR}" "${tmpDir}" /E /XD "${path.join(SERVER_DIR, 'data')}" "${path.join(SERVER_DIR, 'keys')}" > nul || exit 0`,
        { stdio: 'pipe', shell: 'cmd.exe' }
      )
      const zipPathPs = ZIP_FILE.replace(/'/g, "''")
      const tmpDirPs = tmpDir.replace(/'/g, "''")
      const ps = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path '${zipPathPs}') { Remove-Item '${zipPathPs}' -Force }
$zip = [System.IO.Compression.ZipFile]::Open('${zipPathPs}', 'Create')
try {
  $root = (Resolve-Path '${tmpDirPs}').Path.TrimEnd('\\')
  Get-ChildItem -LiteralPath $root -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($root.Length + 1).Replace('\\', '/')
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal)
  }
} finally { $zip.Dispose() }
`
      const psFile = path.join(os.tmpdir(), 'fc-zip-' + Date.now() + '.ps1')
      fs.writeFileSync(psFile, ps, 'utf8')
      try {
        execSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${psFile}"`, { stdio: 'inherit' })
      } finally {
        try { fs.unlinkSync(psFile) } catch { /* ignore */ }
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  } else {
    // Linux/macOS
    execSync(`cd "${SERVER_DIR}" && zip -r "${ZIP_FILE}" . -x "data/*" -x "keys/*"`, { stdio: 'inherit', shell: '/bin/bash' })
  }

  const size = (fs.statSync(ZIP_FILE).size / 1024 / 1024).toFixed(1)
  console.log(`  包大小: ${size} MB`)
}

function uploadToOss() {
  console.log('\n========== 上传到 OSS ==========')
  const ossutil = getOssutilCmd()

  // 创建桶（忽略已存在的错误）
  try {
    execSync(`${ossutil} mb oss://${config.bucketName} --region ${config.ossRegion}`, { stdio: 'pipe' })
  } catch { /* 桶已存在 */ }

  run(`${ossutil} cp "${ZIP_FILE}" oss://${config.bucketName}/${config.codeObject} --region ${config.ossRegion} -f`)
}

/**
 * 解析 --license-keys / 环境变量。
 * 返回 { keys, mergeWithExisting }；无输入返回 null。
 * - 单把 private_vX.key / 裸 RSA XML：mergeWithExisting=true（先拉 OSS 再合并，避免抹掉其它版本）
 * - 完整 JSON 对象：整对象覆盖（视为权威全量）
 */
function resolveLicenseKeysObject() {
  let json = config.licenseKeysJson
  if (config.licenseKeysFile) {
    json = fs.readFileSync(config.licenseKeysFile, 'utf-8').trim()
  }
  if (!json) return null

  let mergeWithExisting = false
  if (json.startsWith('<RSAKeyValue')) {
    mergeWithExisting = true
    const m = (config.licenseKeysFile || '').match(/private_v(.+)\.key$/i)
    const ver = m ? m[1] : '2.6.77'
    json = JSON.stringify({ [ver]: json })
  }

  const parsed = JSON.parse(json)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    console.error('✗ LICENSE_PRIVATE_KEYS 必须是 JSON 对象 { "版本": "<RSAKeyValue>..." }')
    process.exit(1)
  }
  const versions = Object.keys(parsed).filter((k) => typeof parsed[k] === 'string' && parsed[k].includes('RSAKeyValue'))
  if (!versions.length) {
    console.error('✗ 私钥 JSON 中没有有效的 RSAKeyValue 条目')
    process.exit(1)
  }
  console.log(`  私钥版本: ${versions.sort().join(', ')}（共 ${versions.length} 个）${mergeWithExisting ? '；单文件模式将与 OSS 现有版本合并' : '；JSON 模式将整对象覆盖 OSS'}`)
  return { keys: parsed, mergeWithExisting }
}

function downloadExistingLicenseKeysFromOss() {
  const ossutil = getOssutilCmd()
  const object = config.licenseKeysObject
  const tmp = path.join(os.tmpdir(), `license-keys-existing-${Date.now()}.json`)
  try {
    execSync(
      `${ossutil} cp oss://${config.bucketName}/${object} "${tmp}" --region ${config.ossRegion} -f`,
      { stdio: 'pipe' }
    )
    const text = fs.readFileSync(tmp, 'utf-8').trim()
    if (!text) return {}
    const parsed = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return parsed
  } catch {
    console.log('  （OSS 尚无私钥对象或下载失败，按空 map 合并）')
    return {}
  } finally {
    try { fs.unlinkSync(tmp) } catch { /* ignore */ }
  }
}

function uploadLicenseKeysToOss(resolved) {
  if (!resolved) return false
  console.log('\n========== 上传私钥到 OSS ==========')
  const ossutil = getOssutilCmd()
  const object = config.licenseKeysObject

  let keysObj = resolved.keys
  if (resolved.mergeWithExisting) {
    const existing = downloadExistingLicenseKeysFromOss()
    const before = Object.keys(existing).filter((k) => typeof existing[k] === 'string' && existing[k].includes('RSAKeyValue'))
    keysObj = { ...existing, ...resolved.keys }
    const after = Object.keys(keysObj).filter((k) => typeof keysObj[k] === 'string' && keysObj[k].includes('RSAKeyValue'))
    console.log(`  合并: OSS 原有 ${before.length} 版本 → 上传 ${after.length} 版本`)
  }

  const tmp = path.join(os.tmpdir(), `license-keys-${Date.now()}.json`)
  fs.writeFileSync(tmp, JSON.stringify(keysObj), 'utf-8')
  try {
    run(`${ossutil} cp "${tmp}" oss://${config.bucketName}/${object} --region ${config.ossRegion} -f`)
    console.log(`  ✓ oss://${config.bucketName}/${object}`)
  } finally {
    try { fs.unlinkSync(tmp) } catch { /* ignore */ }
  }
  return true
}

function deployRos() {
  console.log('\n========== ROS 部署 ==========')

  // 1. 非敏感参数写入模板 Default（避免 CLI 传参问题）；私钥绝不写入模板
  const templateJson = JSON.parse(fs.readFileSync(TEMPLATE_FILE, 'utf-8'))
  const overrides = {
    BucketName: config.bucketName,
    CodeObjectName: config.codeObject,
    DefaultUserName: config.defaultUserName,
    DefaultUserId: config.defaultUserId,
    LicenseKeysOssObject: config.licenseKeysObject,
    OssRegion: config.ossRegion
  }
  const hostPath = path.join(ROOT_DIR, '.certs', 'oss-public-host')
  const ossPublicHost = fs.existsSync(hostPath) ? fs.readFileSync(hostPath, 'utf8').trim() : ''
  if (ossPublicHost) overrides.OssPublicHost = ossPublicHost
  if (config.customDomain) {
    overrides.CustomDomain = config.customDomain
    overrides.DnsZoneName = config.dnsZoneName
    overrides.DnsRR = config.dnsRR
  }
  for (const [key, val] of Object.entries(overrides)) {
    if (templateJson.Parameters[key]) {
      templateJson.Parameters[key].Default = val
    }
  }
  // 私钥走 OSS；环境变量 LICENSEPRIVATEKEYS 保持空对象回退
  if (templateJson.Parameters.LicensePrivateKeys) {
    templateJson.Parameters.LicensePrivateKeys.Default = '{}'
  }

  const tmpTemplatePath = path.join(os.tmpdir(), 'ros-deploy-template-' + Date.now() + '.json')
  fs.writeFileSync(tmpTemplatePath, JSON.stringify(templateJson), 'utf-8')

  // DeployTimestamp 强制刷新函数配置（清空进程内密钥缓存 / 拉新代码）
  // Parameters：显式清空内联私钥；OSS 指针已在模板 Default
  const rosParameters = [
    { ParameterKey: 'DeployTimestamp', ParameterValue: String(Date.now()) },
    { ParameterKey: 'LicensePrivateKeys', ParameterValue: '{}' },
    { ParameterKey: 'LicenseKeysOssObject', ParameterValue: config.licenseKeysObject },
    { ParameterKey: 'OssRegion', ParameterValue: config.ossRegion }
  ]
  if (ossPublicHost) {
    rosParameters.push({ ParameterKey: 'OssPublicHost', ParameterValue: ossPublicHost })
  }

  if (!config._licenseKeysUploaded) {
    if (!config.update) {
      console.log('  （未提供私钥：请确认 OSS 上已有 secrets JSON，或使用 --license-keys）')
    } else {
      console.log('  （未提供 --license-keys：不覆盖 OSS 私钥对象，仅刷新函数配置）')
    }
  }

  const templateBody = fs.readFileSync(tmpTemplatePath, 'utf-8')
  try {
    const rosArgs = [
      'ros',
      config.update ? 'UpdateStack' : 'CreateStack',
      '--TemplateBody', templateBody,
      '--RegionId', config.ossRegion
    ]
    if (config.update) {
      // UpdateStack 要求 StackId（本 CLI 不接受 StackName）
      const list = runSpawn('aliyun', [
        'ros', 'ListStacks',
        '--RegionId', config.ossRegion,
        '--StackName.1', config.stackName,
        '--PageNumber', '1',
        '--PageSize', '5'
      ], { stdio: 'pipe', failOK: true })
      const listOut = (list.stdout || Buffer.from('')).toString('utf-8').trim()
      let stackId = ''
      try {
        const parsed = JSON.parse(listOut)
        const stacks = parsed.Stacks || parsed.StackSummaries || []
        stackId = (stacks[0] && stacks[0].StackId) || ''
      } catch { /* ignore */ }
      if (!stackId) {
        console.error(`✗ 未找到栈: ${config.stackName}`)
        process.exit(1)
      }
      console.log(`  StackId: ${stackId}`)
      rosArgs.push('--StackId', stackId)
    } else {
      rosArgs.push('--StackName', config.stackName)
    }
    rosParameters.forEach((p, i) => {
      const n = i + 1
      rosArgs.push(`--Parameters.${n}.ParameterKey`, p.ParameterKey)
      rosArgs.push(`--Parameters.${n}.ParameterValue`, p.ParameterValue)
    })
    if (config.ramRoleName) {
      rosArgs.push('--RamRoleName', config.ramRoleName)
    }

    runSpawn('aliyun', rosArgs)
  } finally {
    try { fs.unlinkSync(tmpTemplatePath) } catch { /* ignore */ }
  }
}

/**
 * 轮询等待栈操作完成。
 * 使用 ListStacks 按名称查找栈（GetStack 要求 --StackId，不接受名称），
 * 解析 Status 字段判断是否完成。
 */
async function waitForStackComplete() {
  console.log('\n========== 等待栈创建完成 ==========')
  const maxRetries = 90  // 最多约 3 分钟（OTS+FC 创建可能较慢）
  for (let i = 0; i < maxRetries; i++) {
    try {
      // ListStacks 按栈名过滤（参数名为 StackName.n；本 CLI 默认即输出 JSON）
      const spawnResult = runSpawn('aliyun', [
        'ros', 'ListStacks',
        '--RegionId', config.ossRegion,
        '--StackName.1', config.stackName,
        '--PageNumber', '1',
        '--PageSize', '10'
      ], { stdio: 'pipe', failOK: true })
      const output = (spawnResult.stdout || Buffer.from('')).toString('utf-8').trim()
      if (!output) {
        if (i === 0) console.log('  正在等待栈初始化...')
        await sleep(2000)
        continue
      }
      const result = JSON.parse(output)

      // 实际返回字段为 Stacks（部分文档写作 StackSummaries）
      const stacks = result.Stacks || result.StackSummaries || result?.Body?.Stacks || []
      if (stacks.length === 0) {
        if (i === 0) console.log('  正在等待栈初始化...')
        await sleep(2000)
        continue
      }

      const s = stacks[0].Status || ''
      const stackId = stacks[0].StackId || ''
      console.log(`  栈状态: ${s} (${i + 1}/${maxRetries})`)

      if (s === 'CREATE_COMPLETE' || s === 'UPDATE_COMPLETE') return { Status: s, StackId: stackId }
      if (s.includes('FAILED') || s.includes('ROLLBACK')) {
        console.error(`\n✗ 栈操作失败: ${s}`)
        console.error(`  原因: ${stacks[0].StatusReason || '（无详情）'}`)
        if (stacks[0].OperationInfo) {
          console.error(`  详情: ${JSON.stringify(stacks[0].OperationInfo)}`)
        }
        process.exit(1)
      }
    } catch (e) {
      // ListStacks 可能暂时返回错误（栈尚未注册），继续轮询
      if (i === 0) console.log('  正在等待栈初始化...')
    }
    await sleep(2000)
  }
  console.error('\n✗ 等待栈操作超时，请手动查看栈状态')
  process.exit(1)
}


function showResult() {
  console.log('\n========== 部署完成 ==========')
  if (config.customDomain) {
    console.log(`\n  自定义域名: http://${config.customDomain}`)
  }
  console.log(`\n查看栈状态:`)
  console.log(`  aliyun ros ListStacks --RegionId ${config.ossRegion} --Name "${config.stackName}"`)
  console.log(`\n默认登录账号: ${config.defaultUserId} / 123456`)
  if (config.customDomain && !config.dnsZoneName) {
    console.log(`\n[提示] 请手动将 ${config.customDomain} CNAME 解析到 ROS 栈输出的 CnameTarget 地址`)
    console.log(`  查看方式: aliyun ros ListStacks --RegionId ${config.ossRegion} --Name "${config.stackName}" --output json`)
  }
}

// ==================== 主流程 ====================

async function main() {
  if (config.certs) {
    await require('./certs').run(config)
    return
  }
  console.log('========================================')
  console.log('  测试项配置文件生成器 — 一键部署')
  console.log('========================================')
  console.log(`  桶名:     ${config.bucketName || '(未设置)'}`)
  console.log(`  区域:     ${config.ossRegion}`)
  console.log(`  栈名:     ${config.stackName}`)
  console.log(`  模式:     ${config.update ? '更新已有栈' : '新建栈'}`)
  if (config.customDomain) {
    console.log(`  域名:     ${config.customDomain}`)
    if (config.dnsZoneName) console.log(`  DNS:      ${config.dnsRR}.${config.dnsZoneName}`)
  }
  console.log('========================================')

  checkEnv()
  installDeps()
  buildFrontend()
  installServerDeps()
  packageApp()
  uploadToOss()
  const keysObj = resolveLicenseKeysObject()
  config._licenseKeysUploaded = uploadLicenseKeysToOss(keysObj)
  deployRos()
  await waitForStackComplete()
  // 注意：自定义域名绑定（FcCustomDomain）已通过 ROS 模板统一管理，
  // 当 CustomDomain 参数不为空时，ROS 会在同一个栈里自动创建 ALIYUN::FC3::CustomDomain 资源，
  // 无需在此额外调用 UpdateStack。
  showResult()
}

main().catch(e => {
  console.error('\n部署失败:', e.message)
  process.exit(1)
})
