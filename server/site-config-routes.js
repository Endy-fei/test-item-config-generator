const express = require('express')
const { httpError } = require('./http-error')
const {
  getGitSettings,
  previewGitSettings,
  saveGitSettings,
  siteConfigStatus
} = require('./git-settings')
const { getWhitelist, saveWhitelist } = require('./config-whitelist')
const {
  testGitConnection,
  listDevices,
  readDevice,
  deviceHistory,
  diffDevice,
  commitDevice,
  rollbackDevice
} = require('./git-repo')

function actorOf(req) {
  const user = req.currentUser || {}
  return {
    id: user.id || '',
    name: user.name || user.id || '',
    employeeId: user.employeeId || user.id || ''
  }
}

function fail(res, err) {
  res.status(err.status || 500).json({ error: err.message || '服务器错误' })
}

function registerSiteConfig({ app, adminRouter, requireUser }) {
  adminRouter.get('/git-settings', async (req, res) => {
    try {
      res.json(await getGitSettings())
    } catch (err) { fail(res, err) }
  })

  adminRouter.put('/git-settings', async (req, res) => {
    try {
      res.json(await saveGitSettings(req.body || {}, actorOf(req)))
    } catch (err) { fail(res, err) }
  })

  adminRouter.post('/git-settings/test', async (req, res) => {
    try {
      const settings = await previewGitSettings(req.body || {})
      res.json(await testGitConnection(settings))
    } catch (err) { fail(res, err) }
  })

  adminRouter.get('/config-whitelist', async (req, res) => {
    try {
      res.json(await getWhitelist())
    } catch (err) { fail(res, err) }
  })

  adminRouter.put('/config-whitelist', async (req, res) => {
    try {
      res.json(await saveWhitelist(req.body || {}, actorOf(req)))
    } catch (err) { fail(res, err) }
  })

  const router = express.Router()
  router.use(requireUser)

  router.get('/status', async (req, res) => {
    try {
      res.json(await siteConfigStatus())
    } catch (err) { fail(res, err) }
  })

  router.get('/whitelist', async (req, res) => {
    try {
      const data = await getWhitelist()
      res.json({ version: data.version, entries: data.entries })
    } catch (err) { fail(res, err) }
  })

  router.get('/devices', async (req, res) => {
    try {
      res.json(await listDevices())
    } catch (err) { fail(res, err) }
  })

  router.get('/devices/:machineCode', async (req, res) => {
    try {
      res.json(await readDevice(req.params.machineCode))
    } catch (err) { fail(res, err) }
  })

  router.get('/devices/:machineCode/history', async (req, res) => {
    try {
      res.json(await deviceHistory(req.params.machineCode))
    } catch (err) { fail(res, err) }
  })

  router.get('/devices/:machineCode/diff', async (req, res) => {
    try {
      res.json(await diffDevice({
        machineCode: req.params.machineCode,
        from: req.query.from,
        to: req.query.to
      }))
    } catch (err) { fail(res, err) }
  })

  router.post('/devices/:machineCode/commit', async (req, res) => {
    try {
      if (!req.body || !Object.prototype.hasOwnProperty.call(req.body, 'baseCommit')) {
        throw httpError(400, '请先读取当前配置再提交')
      }
      res.json(await commitDevice({
        machineCode: req.params.machineCode,
        baseCommit: req.body.baseCommit,
        message: req.body.message,
        files: req.body.files,
        actor: actorOf(req)
      }))
    } catch (err) { fail(res, err) }
  })

  router.post('/devices/:machineCode/rollback', async (req, res) => {
    try {
      if (!req.body || !Object.prototype.hasOwnProperty.call(req.body, 'baseCommit')) {
        throw httpError(400, '请先读取当前配置再回退')
      }
      res.json(await rollbackDevice({
        machineCode: req.params.machineCode,
        commit: req.body.commit,
        baseCommit: req.body.baseCommit,
        message: req.body.message,
        actor: actorOf(req)
      }))
    } catch (err) { fail(res, err) }
  })

  app.use('/api/site-config', router)
}

module.exports = { registerSiteConfig }
