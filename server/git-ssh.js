const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')
const { httpError } = require('./http-error')

const GIT_CFG = [
  '-c', 'safe.directory=*',
  '-c', 'core.autocrlf=false',
  '-c', 'i18n.commitEncoding=utf-8',
  '-c', 'i18n.logOutputEncoding=utf-8'
]

function quoteArg(value) {
  return `"${String(value).replace(/\\/g, '/').replace(/"/g, '\\"')}"`
}

function buildSshCommand(keyPath, knownHostsPath) {
  return `ssh -i ${quoteArg(keyPath)} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=${quoteArg(knownHostsPath)}`
}

function execGit(args, { env, encoding } = {}) {
  return new Promise((resolve, reject) => {
    execFile('git', args, {
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
      encoding: encoding || 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true
    }, (err, stdout, stderr) => {
      if (err) {
        const error = new Error(String(stderr || err.message || 'git 命令失败').trim())
        error.code = err.code
        reject(error)
        return
      }
      resolve({ stdout, stderr })
    })
  })
}

function gitArgs(args) {
  return [...GIT_CFG, ...args]
}

async function hasGit() {
  try {
    await execGit(['--version'])
    return true
  } catch {
    return false
  }
}

function writeKey(dir, secret) {
  const keyPath = path.join(dir, 'id')
  const text = String(secret).endsWith('\n') ? String(secret) : `${secret}\n`
  fs.writeFileSync(keyPath, text, { mode: 0o600 })
  if (process.platform === 'win32' && process.env.USERNAME) {
    try {
      require('child_process').spawnSync('icacls', [
        keyPath,
        '/inheritance:r',
        '/grant:r',
        `${process.env.USERNAME}:(R)`
      ], { stdio: 'ignore', windowsHide: true })
    } catch {
      // ssh 会在权限不对时返回明确错误
    }
  }
  return keyPath
}

function sshEnv(keyPath, knownHostsPath) {
  return { GIT_SSH_COMMAND: buildSshCommand(keyPath, knownHostsPath) }
}

function parseLog(stdout) {
  return String(stdout || '').split('\x1e').map(chunk => {
    const body = chunk.replace(/^\n/, '').replace(/\n$/, '')
    if (!body.trim()) return null
    const parts = body.split('\x1f')
    if (parts.length < 5) return null
    const timestamp = Number(parts[3])
    return {
      oid: parts[0].trim(),
      authorName: parts[1],
      authorEmail: parts[2],
      authoredAt: Number.isFinite(timestamp) ? new Date(timestamp * 1000).toISOString() : '',
      message: parts.slice(4).join('\x1f').replace(/\n$/, '')
    }
  }).filter(Boolean)
}

async function openSshRepo(settings, target, tmp) {
  if (!(await hasGit())) {
    throw httpError(400, '当前运行环境没有 Git 命令，SSH 仓库无法使用。生产环境请改用 HTTPS 地址和访问令牌')
  }
  const keyPath = writeKey(tmp, settings.secret)
  const knownHosts = path.join(tmp, 'known_hosts')
  const env = sshEnv(keyPath, knownHosts)
  const work = path.join(tmp, 'work')
  const remote = await execGit(gitArgs(['ls-remote', '--heads', target.url, `refs/heads/${settings.branch}`]), { env })
  let head = null
  if (!String(remote.stdout || '').trim()) {
    fs.mkdirSync(work, { recursive: true })
    await execGit(gitArgs(['-C', work, 'init']), { env })
    await execGit(gitArgs(['-C', work, 'symbolic-ref', 'HEAD', `refs/heads/${settings.branch}`]), { env })
    await execGit(gitArgs(['-C', work, 'remote', 'add', 'origin', target.url]), { env })
  } else {
    await execGit(gitArgs(['clone', '--branch', settings.branch, '--single-branch', target.url, work]), { env })
    const rev = await execGit(gitArgs(['-C', work, 'rev-parse', 'HEAD']), { env })
    head = String(rev.stdout || '').trim()
  }

  return {
    dir: work,
    head,
    async listFiles(oid) {
      if (!oid) return []
      const listed = await execGit(gitArgs(['-C', work, 'ls-tree', '-r', '--name-only', oid]), { env })
      return String(listed.stdout || '').split('\n').map(line => line.trim()).filter(Boolean)
    },
    async readFile(oid, filepath) {
      const shown = await execGit(gitArgs(['-C', work, 'show', `${oid}:${filepath}`]), { env, encoding: 'buffer' })
      return Buffer.from(shown.stdout)
    },
    async log(limit) {
      if (!head) return []
      const logged = await execGit(gitArgs([
        '-C', work,
        'log',
        '-n', String(limit),
        '--format=%H%x1f%an%x1f%ae%x1f%at%x1f%B%x1e',
        settings.branch
      ]), { env })
      return parseLog(logged.stdout)
    },
    async commitIfNeeded({ message, authorName, authorEmail, root }) {
      const status = await execGit(gitArgs(['-C', work, 'status', '--porcelain', '--', root]), { env })
      if (!String(status.stdout || '').trim()) return null
      await execGit(gitArgs(['-C', work, 'add', '-A', '--', root]), { env })
      const msgFile = path.join(tmp, 'COMMIT_MSG')
      fs.writeFileSync(msgFile, message)
      await execGit(gitArgs([
        '-C', work,
        '-c', `user.name=${authorName}`,
        '-c', `user.email=${authorEmail}`,
        'commit',
        '-F', msgFile
      ]), { env })
      const rev = await execGit(gitArgs(['-C', work, 'rev-parse', 'HEAD']), { env })
      return String(rev.stdout || '').trim()
    },
    async push() {
      await execGit(gitArgs(['-C', work, 'push', 'origin', `HEAD:refs/heads/${settings.branch}`]), { env })
    }
  }
}

async function testSshConnection(settings, target) {
  if (!(await hasGit())) {
    throw httpError(400, '当前运行环境没有 Git 命令，SSH 仓库无法使用。生产环境请改用 HTTPS 地址和访问令牌')
  }
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'site-ssh-'))
  try {
    const keyPath = writeKey(tmp, settings.secret)
    const env = sshEnv(keyPath, path.join(tmp, 'known_hosts'))
    const remote = await execGit(gitArgs(['ls-remote', '--heads', target.url]), { env })
    const lines = String(remote.stdout || '').split('\n').map(line => line.trim()).filter(Boolean)
    const exists = lines.some(line => line.endsWith(`refs/heads/${settings.branch}`))
    if (lines.length && !exists) throw httpError(400, `远程仓库没有分支 ${settings.branch}`)
    return {
      ok: true,
      empty: lines.length === 0,
      branch: settings.branch,
      message: lines.length === 0
        ? '已连接远程仓库，还没有任何提交'
        : `已连接远程仓库，分支 ${settings.branch}`
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

module.exports = {
  buildSshCommand,
  openSshRepo,
  testSshConnection
}
