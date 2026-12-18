const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-cfg-test-'))
process.env.OTS_DATA_DIR = dataDir
delete process.env.OTSINSTANCE
delete process.env.OTS_INSTANCE
delete process.env.OTSENDPOINT
delete process.env.OTS_ENDPOINT

const { buildSshCommand } = require('./git-ssh')
const { isAllowed, saveWhitelist } = require('./config-whitelist')
const {
  validateRepoAddress,
  getGitSettings,
  loadEffectiveSettings,
  saveGitSettings
} = require('./git-settings')
const { commitDevice, readDevice, deviceHistory, diffDevice, rollbackDevice, listDevices } = require('./git-repo')

const actor = { id: 'admin', name: '管理员', employeeId: 'A001' }

async function main() {
  const rejected = validateRepoAddress('D:/configs.git', { localMode: false })
  assert.strictEqual(rejected.ok, false)
  assert.strictEqual(validateRepoAddress('https://example.com/cfg.git', { localMode: false }).ok, true)
  assert.strictEqual(validateRepoAddress('git@codeup.aliyun.com:org/cfg.git', { localMode: false }).protocol, 'ssh')
  assert.strictEqual(validateRepoAddress('https://user:token@example.com/cfg.git', { localMode: false }).ok, false)

  const sshCmd = buildSshCommand('C:\\keys\\id', 'C:\\tmp\\known_hosts')
  assert.ok(sshCmd.includes('IdentitiesOnly=yes'))
  assert.ok(sshCmd.includes('C:/keys/id'))
  assert.ok(!sshCmd.includes('PRIVATE KEY'))

  const local = await loadEffectiveSettings()
  assert.strictEqual(local.usingLocalDefault, true)
  assert.strictEqual(path.basename(local.repoUrl), 'site-configs')

  await saveGitSettings({
    repoUrl: 'https://example.com/cfg.git',
    branch: 'main',
    pathPrefix: 'devices',
    authType: 'token',
    username: 'git',
    secret: 'token-value-1234',
    committerName: '测试',
    committerEmail: 'test@local'
  }, actor)
  const pub = await getGitSettings()
  assert.strictEqual(pub.secretConfigured, true)
  assert.strictEqual(pub.secretTail, '1234')
  assert.ok(!JSON.stringify(pub).includes('token-value'))
  await saveGitSettings({
    repoUrl: 'https://example.com/cfg.git',
    branch: 'dev',
    pathPrefix: 'devices',
    authType: 'token',
    username: 'git',
    committerName: '测试',
    committerEmail: 'test@local'
  }, actor)
  const kept = await loadEffectiveSettings()
  assert.strictEqual(kept.secret, 'token-value-1234')
  assert.strictEqual(kept.branch, 'dev')

  assert.strictEqual(isAllowed([{ path: 'config.ini', kind: 'file', enabled: true }], 'config.ini'), true)
  assert.strictEqual(isAllowed([{ path: 'ReportTemplates', kind: 'dir', enabled: true }], 'ReportTemplates/a/b.json'), true)
  assert.strictEqual(isAllowed([{ path: 'config.ini', kind: 'file', enabled: false }], 'config.ini'), false)
  await assert.rejects(() => saveWhitelist({ entries: [{ path: '../a.ini', kind: 'file', enabled: true }] }, actor))

  const bare = path.join(dataDir, 'explicit.git')
  await saveGitSettings({
    repoUrl: bare,
    branch: 'main',
    pathPrefix: 'devices',
    authType: 'none',
    committerName: '测试',
    committerEmail: 'test@local'
  }, actor)

  const contentA = 'IP=127.0.0.1\r\n名称=现场\r\n'
  const first = await commitDevice({
    machineCode: 'DEV1',
    baseCommit: null,
    message: '初始配置',
    files: [
      { path: 'config.ini', encoding: 'utf8', content: contentA },
      { path: 'notes.txt', encoding: 'utf8', content: 'skip' }
    ],
    actor
  })
  assert.strictEqual(first.committed, true)
  assert.deepStrictEqual(first.skipped, [{ path: 'notes.txt', reason: '不在白名单内' }])

  const readA = await readDevice('DEV1')
  assert.strictEqual(readA.files.length, 1)
  assert.strictEqual(readA.files[0].content, contentA)
  assert.strictEqual(readA.head, first.oid)

  const second = await commitDevice({
    machineCode: 'DEV1',
    baseCommit: first.oid,
    message: '修改网口',
    files: [{ path: 'config.ini', encoding: 'utf8', content: 'IP=10.0.0.2\r\n' }],
    actor
  })
  assert.strictEqual(second.committed, true)

  await assert.rejects(
    () => commitDevice({
      machineCode: 'DEV1',
      baseCommit: first.oid,
      message: '过期提交',
      files: [{ path: 'config.ini', encoding: 'utf8', content: 'stale' }],
      actor
    }),
    err => err.status === 409
  )

  const rolled = await rollbackDevice({
    machineCode: 'DEV1',
    commit: first.oid,
    baseCommit: second.oid,
    actor
  })
  assert.strictEqual(rolled.committed, true)
  const afterRollback = await readDevice('DEV1')
  assert.strictEqual(afterRollback.files[0].content, contentA)

  const history = await deviceHistory('DEV1')
  assert.strictEqual(history.records.length, 3)
  assert.strictEqual(history.records[0].message, `回退到 ${first.oid.slice(0, 8)}`)
  assert.strictEqual(history.records[0].authorEmail, 'A001.config@wisodm.com')
  assert.ok(history.records[0].whitelistVersion >= 1)

  await saveWhitelist({
    entries: [
      { path: 'config.ini', kind: 'file', enabled: true },
      { path: 'extra.txt', kind: 'file', enabled: true }
    ]
  }, actor)
  const withExtra = await commitDevice({
    machineCode: 'DEV1',
    baseCommit: rolled.oid,
    message: '增加额外文件',
    files: [
      { path: 'config.ini', encoding: 'utf8', content: contentA },
      { path: 'extra.txt', encoding: 'utf8', content: 'extra' }
    ],
    actor
  })
  assert.strictEqual(withExtra.committed, true)
  await saveWhitelist({
    entries: [{ path: 'config.ini', kind: 'file', enabled: true }]
  }, actor)
  const removedExtra = await commitDevice({
    machineCode: 'DEV1',
    baseCommit: withExtra.oid,
    message: '白名单收窄',
    files: [{ path: 'config.ini', encoding: 'utf8', content: contentA }],
    actor
  })
  assert.ok(removedExtra.removed.includes('extra.txt'))
  const onlyIni = await readDevice('DEV1')
  assert.deepStrictEqual(onlyIni.files.map(file => file.path), ['config.ini'])

  const diff = await diffDevice({
    machineCode: 'DEV1',
    from: withExtra.oid,
    to: removedExtra.oid
  })
  assert.ok(diff.files.some(file => file.path === 'extra.txt' && file.status === 'removed'))

  const dev2 = await commitDevice({
    machineCode: 'DEV2',
    baseCommit: removedExtra.oid,
    message: '第二台设备',
    files: [{ path: 'config.ini', encoding: 'utf8', content: 'dev2' }],
    actor
  })
  assert.strictEqual(dev2.committed, true)
  const dev1Again = await readDevice('DEV1')
  assert.strictEqual(dev1Again.files[0].content, contentA)
  const devices = await listDevices()
  assert.deepStrictEqual(devices.devices.map(item => item.machineCode), ['DEV1', 'DEV2'])

  await assert.rejects(() => commitDevice({
    machineCode: 'DEV1',
    baseCommit: dev2.oid,
    message: '非法路径',
    files: [{ path: '../config.ini', encoding: 'utf8', content: 'x' }],
    actor
  }))

  console.log('site-config OK')
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
