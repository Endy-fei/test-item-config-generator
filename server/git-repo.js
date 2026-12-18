const fs = require('fs')
const os = require('os')
const path = require('path')
const { httpError } = require('./http-error')
const { classifyUrl, loadEffectiveSettings } = require('./git-settings')
const { isAllowed, loadWhitelist, normalizeRelative } = require('./config-whitelist')
const { openSshRepo, testSshConnection } = require('./git-ssh')

let git = null
let http = null
try {
  git = require('isomorphic-git')
  http = require('isomorphic-git/http/node')
} catch {
  git = null
  http = null
}

const MAX_FILES = 200
const MAX_FILE_BYTES = 2 * 1024 * 1024
const MAX_TOTAL_BYTES = 4 * 1024 * 1024
const LOG_LIMIT = 500

function ensureGitLib() {
  if (!git || !http) throw httpError(500, '服务器未安装 Git 组件，无法操作仓库')
}

function scrub(text) {
  return String(text || '').replace(/-----BEGIN[\s\S]*?-----END[^\n]*/g, '[密钥已隐藏]').slice(0, 500)
}

function wrapGitError(err) {
  if (err && err.status) return err
  const status = err && err.response && err.response.status
  if (status === 401 || status === 403) return httpError(401, '仓库认证失败，请检查用户名和密钥')
  const raw = scrub(err && (err.stderr || err.message) || err)
  if (/authentication|authorization|401|403|Permission denied|认证/i.test(raw)) {
    return httpError(401, '仓库认证失败，请检查用户名和密钥')
  }
  if (/non-fast-forward|\[rejected\]|failed to push|not a simple fast-forward/i.test(raw)) {
    return httpError(409, '仓库已有新的提交，请刷新后再保存')
  }
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|unable to access|Could not resolve|getaddrinfo/i.test(raw)) {
    return httpError(502, '无法连接仓库，请检查地址和网络')
  }
  return httpError(502, `仓库操作失败：${raw}`)
}

let tail = Promise.resolve()
function withGitLock(fn) {
  const run = tail.then(fn, fn)
  tail = run.then(() => {}, () => {})
  return run
}

function gitRemoteUrl(target) {
  if (target.protocol === 'local') return target.url.replace(/\\/g, '/')
  return target.url
}

function makeAuth(settings, target) {
  if (target.protocol !== 'http' || settings.authType === 'none' || !settings.secret) return undefined
  const username = settings.username || 'git'
  return () => ({ username, password: settings.secret })
}

async function inspectIso(settings, target, onAuth) {
  ensureGitLib()
  const info = await git.getRemoteInfo({ http, url: target.url, onAuth })
  const heads = (info.refs && info.refs.heads) || {}
  const names = Object.keys(heads)
  if (!names.length) return { empty: true }
  if (!heads[settings.branch]) throw httpError(400, `远程仓库没有分支 ${settings.branch}`)
  return { empty: false }
}

function isoHandle(work, head, settings, onAuth, url) {
  return {
    dir: work,
    head,
    async listFiles(oid) {
      if (!oid) return []
      return git.listFiles({ fs, dir: work, ref: oid })
    },
    async readFile(oid, filepath) {
      const result = await git.readBlob({ fs, dir: work, oid, filepath })
      return Buffer.from(result.blob)
    },
    async log(limit) {
      if (!head) return []
      const commits = await git.log({ fs, dir: work, ref: settings.branch, depth: limit })
      return commits.map(entry => ({
        oid: entry.oid,
        message: entry.commit.message,
        authorName: entry.commit.author.name,
        authorEmail: entry.commit.author.email,
        authoredAt: new Date(entry.commit.author.timestamp * 1000).toISOString()
      }))
    },
    async commitIfNeeded({ message, authorName, authorEmail, root }) {
      const matrix = await git.statusMatrix({ fs, dir: work })
      const dirty = matrix.filter(([filepath, headStatus, workdir, stage]) => {
        if (filepath !== root && !filepath.startsWith(`${root}/`)) return false
        return !(headStatus === 1 && workdir === 1 && stage === 1)
      })
      if (!dirty.length) return null
      for (const [filepath, , workdir] of dirty) {
        if (workdir === 0) await git.remove({ fs, dir: work, filepath })
        else await git.add({ fs, dir: work, filepath })
      }
      return git.commit({
        fs,
        dir: work,
        message,
        author: { name: authorName, email: authorEmail }
      })
    },
    async push() {
      if (!url) return
      await git.push({
        fs,
        http,
        dir: work,
        remote: 'origin',
        url,
        ref: settings.branch,
        onAuth
      })
    }
  }
}

async function openLocalRepo(settings, target) {
  ensureGitLib()
  const dir = target.url
  fs.mkdirSync(dir, { recursive: true })
  if (fs.existsSync(path.join(dir, 'HEAD')) && !fs.existsSync(path.join(dir, '.git'))) {
    throw httpError(400, '这个路径是裸仓库。本地调试请留空，或填写一个普通 Git 目录')
  }
  if (!fs.existsSync(path.join(dir, '.git', 'HEAD'))) {
    await git.init({ fs, dir, defaultBranch: settings.branch })
  }
  let head = null
  try {
    head = await git.resolveRef({ fs, dir, ref: `refs/heads/${settings.branch}` })
  } catch {
    head = null
  }
  let current = null
  try {
    current = await git.currentBranch({ fs, dir, fullname: false })
  } catch {
    current = null
  }
  if (current !== settings.branch) {
    if (!head) {
      await git.branch({ fs, dir, ref: settings.branch, checkout: true })
    } else {
      try {
        await git.checkout({ fs, dir, ref: settings.branch })
      } catch {
        throw httpError(400, `本地仓库没有分支 ${settings.branch}`)
      }
    }
  }
  return isoHandle(dir, head, settings, undefined, '')
}

async function openIsoRepo(settings, target, tmp) {
  ensureGitLib()
  const url = gitRemoteUrl(target)
  const work = path.join(tmp, 'work')
  const onAuth = makeAuth(settings, target)
  const state = await inspectIso(settings, target, onAuth)
  if (state.empty) {
    fs.mkdirSync(work, { recursive: true })
    await git.init({ fs, dir: work, defaultBranch: settings.branch })
    await git.addRemote({ fs, dir: work, remote: 'origin', url })
    return isoHandle(work, null, settings, onAuth, url)
  }
  await git.clone({
    fs,
    http,
    dir: work,
    url,
    ref: settings.branch,
    singleBranch: true,
    onAuth
  })
  const head = await git.resolveRef({ fs, dir: work, ref: 'HEAD' })
  return isoHandle(work, head, settings, onAuth, url)
}

async function openRepo(settings) {
  if (!settings.repoUrl) throw httpError(400, '请先由管理员配置 Git 仓库地址')
  const target = classifyUrl(settings.repoUrl, !!settings.localMode)
  if (!settings.localMode && target.protocol === 'local') {
    throw httpError(400, '生产环境请填写 HTTPS 或 SSH 远程仓库地址')
  }
  if (target.protocol === 'local') {
    const repo = await openLocalRepo(settings, target)
    repo.close = async () => {}
    return repo
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'site-cfg-'))
  try {
    const repo = target.protocol === 'ssh'
      ? await openSshRepo(settings, target, tmp)
      : await openIsoRepo(settings, target, tmp)
    repo.close = async () => fs.rmSync(tmp, { recursive: true, force: true })
    return repo
  } catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true })
    throw err
  }
}

async function locked(settings, fn) {
  return withGitLock(async () => {
    let repo
    try {
      repo = await openRepo(settings)
      return await fn(repo)
    } catch (err) {
      throw wrapGitError(err)
    } finally {
      if (repo && repo.close) await repo.close()
    }
  })
}

function normalizeMachine(code) {
  const value = String(code || '').trim()
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(value)) {
    throw httpError(400, '机器码需为 4 到 80 位字母、数字、下划线或连字符')
  }
  return value
}

function isOid(value) {
  return /^[0-9a-f]{40}$/i.test(String(value || ''))
}

function deviceRoot(settings, machineCode) {
  return `${settings.pathPrefix}/${machineCode}`
}

function workPath(dir, repoRel) {
  const full = path.resolve(dir, ...String(repoRel).split('/'))
  const root = path.resolve(dir)
  if (full !== root && !full.startsWith(root + path.sep)) throw httpError(400, '路径越界')
  return full
}

function encodeBuffer(buf) {
  const binary = buf.includes(0)
  if (binary) {
    return { encoding: 'base64', content: buf.toString('base64'), size: buf.length, binary: true }
  }
  return { encoding: 'utf8', content: buf.toString('utf8'), size: buf.length, binary: false }
}

function decodeUploads(files) {
  if (!Array.isArray(files)) throw httpError(400, 'files 必须是数组')
  if (files.length > MAX_FILES) throw httpError(400, `一次最多提交 ${MAX_FILES} 个文件`)
  const desired = new Map()
  let total = 0
  for (const file of files) {
    const rel = normalizeRelative(file && file.path, { kind: 'file' })
    if (desired.has(rel)) throw httpError(400, `重复文件 ${rel}`)
    const encoding = file && file.encoding === 'base64' ? 'base64' : 'utf8'
    const content = String((file && file.content) || '')
    if (content.length > 8 * 1024 * 1024) throw httpError(400, `${rel} 过大`)
    const buf = encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8')
    if (buf.length > MAX_FILE_BYTES) throw httpError(400, `${rel} 超过 2MB`)
    total += buf.length
    if (total > MAX_TOTAL_BYTES) throw httpError(400, '本次提交合计超过 4MB')
    desired.set(rel, buf)
  }
  return desired
}

function commitText(machineCode, text, whitelistVersion, actorId) {
  const line = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200) || '更新现场配置'
  return `[${machineCode}] ${line}\n\nWhitelist-Version: ${whitelistVersion}\nActor: ${actorId || ''}\n`
}

function describeCommit(entry, machineCode) {
  const message = String(entry.message || '')
  const first = message.split('\n')[0]
  const tag = `[${machineCode}] `
  if (!first.startsWith(tag)) return null
  const versionLine = message.split('\n').find(line => line.startsWith('Whitelist-Version:'))
  const actorLine = message.split('\n').find(line => line.startsWith('Actor:'))
  const version = versionLine ? Number(versionLine.split(':')[1]) : null
  return {
    oid: entry.oid,
    message: first.slice(tag.length),
    authorName: entry.authorName,
    authorEmail: entry.authorEmail,
    authoredAt: entry.authoredAt,
    whitelistVersion: Number.isFinite(version) ? version : null,
    actorId: actorLine ? actorLine.slice('Actor:'.length).trim() : ''
  }
}

async function historyFromRepo(repo, machineCode, limit) {
  const raw = await repo.log(LOG_LIMIT)
  const records = []
  for (const entry of raw) {
    const item = describeCommit(entry, machineCode)
    if (!item) continue
    records.push(item)
    if (records.length >= limit) break
  }
  return { records, truncated: raw.length >= LOG_LIMIT }
}

async function readTree(repo, oid, root) {
  if (!oid) return []
  const names = await repo.listFiles(oid)
  const files = []
  for (const name of names) {
    if (!name.startsWith(`${root}/`)) continue
    const rel = name.slice(root.length + 1)
    if (!rel) continue
    const buf = await repo.readFile(oid, name)
    files.push({ path: rel, ...encodeBuffer(buf) })
  }
  files.sort((a, b) => a.path.localeCompare(b.path))
  return files
}

async function applySnapshot(repo, root, desired) {
  const names = repo.head ? await repo.listFiles(repo.head) : []
  const removed = []
  for (const name of names) {
    if (!name.startsWith(`${root}/`)) continue
    const rel = name.slice(root.length + 1)
    if (desired.has(rel)) continue
    fs.rmSync(workPath(repo.dir, name), { force: true })
    removed.push(rel)
  }
  for (const [rel, buf] of desired) {
    const dest = workPath(repo.dir, `${root}/${rel}`)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, buf)
  }
  return removed
}

function authorOf(settings, actor) {
  const employeeId = String((actor && (actor.employeeId || actor.id)) || '').trim()
  if (!employeeId || /[\s@<>]/.test(employeeId)) {
    throw httpError(400, '当前用户工号无法作为提交邮箱')
  }
  return {
    authorName: (actor && actor.name) || settings.committerName || '配置管理',
    authorEmail: `${employeeId}.config@wisodm.com`
  }
}

async function testGitConnection(settings) {
  return withGitLock(async () => {
    try {
      if (!settings.repoUrl) throw httpError(400, '请先填写 Git 仓库地址')
      const target = classifyUrl(settings.repoUrl, !!settings.localMode)
      if (!settings.localMode && target.protocol === 'local') {
        throw httpError(400, '生产环境请填写 HTTPS 或 SSH 远程仓库地址')
      }
      if (target.protocol === 'ssh') return await testSshConnection(settings, target)
      if (target.protocol === 'local') {
        const repo = await openLocalRepo(settings, target)
        return {
          ok: true,
          empty: !repo.head,
          branch: settings.branch,
          message: repo.head ? `已连接本地仓库，分支 ${settings.branch}` : '已连接本地仓库，还没有任何提交'
        }
      }
      const state = await inspectIso(settings, target, makeAuth(settings, target))
      const where = target.protocol === 'local' ? '本地仓库' : '远程仓库'
      return {
        ok: true,
        empty: state.empty,
        branch: settings.branch,
        message: state.empty ? `已连接${where}，还没有任何提交` : `已连接${where}，分支 ${settings.branch}`
      }
    } catch (err) {
      throw wrapGitError(err)
    }
  })
}

async function listDevices() {
  const settings = await loadEffectiveSettings()
  return locked(settings, async repo => {
    const names = repo.head ? await repo.listFiles(repo.head) : []
    const prefix = `${settings.pathPrefix}/`
    const counts = new Map()
    for (const name of names) {
      if (!name.startsWith(prefix)) continue
      const rest = name.slice(prefix.length)
      const slash = rest.indexOf('/')
      if (slash <= 0) continue
      const code = rest.slice(0, slash)
      counts.set(code, (counts.get(code) || 0) + 1)
    }
    return {
      head: repo.head,
      devices: [...counts.entries()]
        .map(([machineCode, fileCount]) => ({ machineCode, fileCount }))
        .sort((a, b) => a.machineCode.localeCompare(b.machineCode))
    }
  })
}

async function readDevice(machineCode) {
  const code = normalizeMachine(machineCode)
  const settings = await loadEffectiveSettings()
  const whitelist = await loadWhitelist()
  return locked(settings, async repo => {
    const files = await readTree(repo, repo.head, deviceRoot(settings, code))
    for (const file of files) file.allowed = isAllowed(whitelist.entries, file.path)
    const history = await historyFromRepo(repo, code, 1)
    return {
      machineCode: code,
      head: repo.head,
      deviceHead: history.records[0] ? history.records[0].oid : null,
      whitelistVersion: whitelist.version,
      files
    }
  })
}

async function deviceHistory(machineCode) {
  const code = normalizeMachine(machineCode)
  const settings = await loadEffectiveSettings()
  return locked(settings, async repo => {
    const history = await historyFromRepo(repo, code, 100)
    return { head: repo.head, truncated: history.truncated, records: history.records }
  })
}

function diffMaps(left, right) {
  const before = new Map(left.map(file => [file.path, file]))
  const after = new Map(right.map(file => [file.path, file]))
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort()
  const files = []
  for (const filePath of paths) {
    const oldFile = before.get(filePath)
    const newFile = after.get(filePath)
    if (oldFile && newFile && oldFile.encoding === newFile.encoding && oldFile.content === newFile.content) continue
    const binary = !!((oldFile && oldFile.binary) || (newFile && newFile.binary))
    const item = {
      path: filePath,
      status: !oldFile ? 'added' : !newFile ? 'removed' : 'modified',
      binary
    }
    if (!binary) {
      item.before = oldFile && oldFile.content.length <= 100000 ? oldFile.content : ''
      item.after = newFile && newFile.content.length <= 100000 ? newFile.content : ''
      item.truncated = !!((oldFile && oldFile.content.length > 100000) || (newFile && newFile.content.length > 100000))
    }
    files.push(item)
  }
  return files
}

async function diffDevice({ machineCode, from, to }) {
  const code = normalizeMachine(machineCode)
  if (!isOid(from) || !isOid(to)) throw httpError(400, '请选择两次提交')
  const settings = await loadEffectiveSettings()
  return locked(settings, async repo => {
    const root = deviceRoot(settings, code)
    const left = await readTree(repo, from, root)
    const right = await readTree(repo, to, root)
    return { from, to, files: diffMaps(left, right) }
  })
}

async function commitDevice({ machineCode, baseCommit, message, files, actor }) {
  const code = normalizeMachine(machineCode)
  if (baseCommit != null && baseCommit !== '' && !isOid(baseCommit)) throw httpError(400, 'baseCommit 无效')
  const uploads = decodeUploads(files || [])
  const settings = await loadEffectiveSettings()
  const whitelist = await loadWhitelist()
  const allowed = new Map()
  const skipped = []
  for (const [rel, buf] of uploads) {
    if (isAllowed(whitelist.entries, rel)) allowed.set(rel, buf)
    else skipped.push({ path: rel, reason: '不在白名单内' })
  }
  const expected = baseCommit || null
  return locked(settings, async repo => {
    if ((repo.head || null) !== expected) throw httpError(409, '仓库已有新的提交，请刷新后再保存')
    const root = deviceRoot(settings, code)
    const removed = await applySnapshot(repo, root, allowed)
    const oid = await repo.commitIfNeeded({
      message: commitText(code, message, whitelist.version, actor && actor.id),
      ...authorOf(settings, actor),
      root
    })
    if (oid) {
      await repo.push()
      console.log(`[site-config] ${code} ${oid} by ${(actor && actor.id) || ''}`)
    }
    return {
      committed: !!oid,
      oid: oid || repo.head,
      head: oid || repo.head,
      skipped,
      removed,
      whitelistVersion: whitelist.version,
      message: oid ? '已提交' : '内容没有变化'
    }
  })
}

async function rollbackDevice({ machineCode, commit, baseCommit, message, actor }) {
  const code = normalizeMachine(machineCode)
  if (!isOid(commit)) throw httpError(400, '请选择要回退的提交')
  if (baseCommit != null && baseCommit !== '' && !isOid(baseCommit)) throw httpError(400, 'baseCommit 无效')
  const settings = await loadEffectiveSettings()
  const whitelist = await loadWhitelist()
  const expected = baseCommit || null
  return locked(settings, async repo => {
    if ((repo.head || null) !== expected) throw httpError(409, '仓库已有新的提交，请刷新后再保存')
    const history = await historyFromRepo(repo, code, LOG_LIMIT)
    if (!history.records.some(item => item.oid === commit)) throw httpError(400, '该提交不属于此机器码')
    const root = deviceRoot(settings, code)
    const oldFiles = await readTree(repo, commit, root)
    const desired = new Map()
    const omitted = []
    for (const file of oldFiles) {
      if (!isAllowed(whitelist.entries, file.path)) {
        omitted.push(file.path)
        continue
      }
      const buf = file.encoding === 'base64'
        ? Buffer.from(file.content, 'base64')
        : Buffer.from(file.content, 'utf8')
      desired.set(file.path, buf)
    }
    const removed = await applySnapshot(repo, root, desired)
    const oid = await repo.commitIfNeeded({
      message: commitText(code, message || `回退到 ${commit.slice(0, 8)}`, whitelist.version, actor && actor.id),
      ...authorOf(settings, actor),
      root
    })
    if (oid) {
      await repo.push()
      console.log(`[site-config] rollback ${code} ${oid} by ${(actor && actor.id) || ''}`)
    }
    return {
      committed: !!oid,
      oid: oid || repo.head,
      head: oid || repo.head,
      omitted,
      removed,
      message: oid ? '已回退' : '回退后的内容和当前一致'
    }
  })
}

module.exports = {
  testGitConnection,
  listDevices,
  readDevice,
  deviceHistory,
  diffDevice,
  commitDevice,
  rollbackDevice
}
