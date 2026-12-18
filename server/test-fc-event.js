const assert = require('assert')
const URL = require('url')
const { normalizeFcEvent } = require('./fc-event')

function requestUrl(event) {
  return URL.format({
    pathname: event.rawPath,
    search: event.rawQueryString
  })
}

const fcEvent = {
  version: 'v1',
  rawPath: '/api/license/current',
  headers: { host: 'example.fcapp.run' },
  queryParameters: {
    hardwareId: 'XuofNCAxuUvp6Yg31dBYH0yki6ZhDRYf',
    softwareVersion: '2.6.77'
  },
  body: '',
  isBase64Encoded: false,
  requestContext: {
    http: {
      method: 'GET',
      path: '/api/license/current',
      protocol: 'HTTP/1.1',
      sourceIp: '1.2.3.4'
    }
  }
}

const normalized = normalizeFcEvent(JSON.stringify(fcEvent))
assert.strictEqual(normalized.version, '2.0')
assert.strictEqual(normalized.requestContext.http.method, 'GET')
const url = requestUrl(normalized)
assert.strictEqual(
  url,
  '/api/license/current?hardwareId=XuofNCAxuUvp6Yg31dBYH0yki6ZhDRYf&softwareVersion=2.6.77'
)

const buffered = normalizeFcEvent(Buffer.from(JSON.stringify(fcEvent)))
assert.ok(requestUrl(buffered).includes('softwareVersion=2.6.77'))

const special = normalizeFcEvent({
  version: 'v1',
  rawPath: '/api/license/current',
  queryParameters: { hardwareId: 'ab+cd/ef=', softwareVersion: ['2.6.78'] },
  requestContext: { http: { method: 'GET', path: '/api/license/current' } }
})
assert.strictEqual(
  requestUrl(special),
  '/api/license/current?hardwareId=ab%2Bcd%2Fef%3D&softwareVersion=2.6.78'
)

const preserved = normalizeFcEvent({
  version: 'v1',
  rawPath: '/api/license/history',
  rawQueryString: 'limit=20&cursor=abc',
  queryParameters: { limit: '1' },
  requestContext: { http: { method: 'GET', path: '/api/license/history' } }
})
assert.strictEqual(requestUrl(preserved), '/api/license/history?limit=20&cursor=abc')

const alreadyV2 = normalizeFcEvent({
  version: '2.0',
  rawPath: '/api/license/current',
  rawQueryString: '',
  queryParameters: {
    hardwareId: 'HW1',
    softwareVersion: '2.6.77'
  },
  headers: {},
  requestContext: { http: { method: 'GET', path: '/api/license/current' } }
})
assert.strictEqual(
  requestUrl(alreadyV2),
  '/api/license/current?hardwareId=HW1&softwareVersion=2.6.77'
)

const noQuery = normalizeFcEvent({
  version: 'v1',
  rawPath: '/api/license/versions',
  requestContext: { http: { method: 'GET', path: '/api/license/versions' } }
})
assert.strictEqual(requestUrl(noQuery), '/api/license/versions')

console.log('test-fc-event OK')
