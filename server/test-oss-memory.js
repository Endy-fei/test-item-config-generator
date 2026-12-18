const Module = require('module')

const memory = new Map()
const originalLoad = Module._load

Module._load = function (request, parent, isMain) {
  if (request === 'ali-oss') {
    function FakeOSS() {
      return {
        async put(key, body) {
          memory.set(key, Buffer.from(body))
        },
        async get(key) {
          if (!memory.has(key)) {
            const err = new Error('NoSuchKey')
            err.status = 404
            err.code = 'NoSuchKey'
            throw err
          }
          return { content: Buffer.from(memory.get(key)) }
        },
        async delete(key) {
          memory.delete(key)
        },
        async getObjectMeta(key) {
          if (!memory.has(key)) {
            const err = new Error('NoSuchKey')
            err.status = 404
            err.code = 'NoSuchKey'
            throw err
          }
          return { res: { headers: { 'content-length': String(memory.get(key).length) } } }
        },
        async signatureUrlV4(method, expires, request, objectName) {
          const query = new URLSearchParams({ method, expires: String(expires) })
          const queries = request && request.queries ? request.queries : {}
          Object.keys(queries).forEach(name => query.set(name, String(queries[name])))
          return `https://oss.example/${encodeURIComponent(objectName)}?${query}`
        },
        async getBucketCORS() {
          const err = new Error('NoSuchCORSConfiguration')
          err.status = 404
          err.code = 'NoSuchCORSConfiguration'
          throw err
        },
        async putBucketCORS() {}
      }
    }
    return FakeOSS
  }
  return originalLoad.call(this, request, parent, isMain)
}

process.env.LICENSEKEYSOSSBUCKET = 'test-bucket'
process.env.ALIBABA_CLOUD_ACCESS_KEY_ID = 'test-ak'
process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'test-sk'
delete process.env.ALIBABA_CLOUD_SECURITY_TOKEN
