// FC3 HTTP 触发器在 nodejs 运行时以「事件模式」调用：event 为 Buffer/JSON（version:v1），
// 查询参数在 queryParameters。serverless-http 4 对 version 2.0 只读 rawQueryString。

function parseEvent(event) {
  if (Buffer.isBuffer(event)) return JSON.parse(event.toString('utf8'))
  if (typeof event === 'string') return JSON.parse(event)
  return event
}

function queryParamsToRaw(params) {
  if (!params || typeof params !== 'object') return ''
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value == null) continue
    const values = Array.isArray(value) ? value : [value]
    for (const item of values) {
      if (item != null) search.append(key, String(item))
    }
  }
  return search.toString()
}

function rawQueryStringOf(event) {
  if (typeof event.rawQueryString === 'string' && event.rawQueryString.length > 0) {
    return event.rawQueryString.replace(/^\?/, '')
  }
  return queryParamsToRaw(event.queryParameters || event.queryStringParameters)
}

function normalizeFcEvent(event) {
  event = parseEvent(event)
  const rawQueryString = rawQueryStringOf(event)
  // 已是 API Gateway / serverless-http 可用形态
  if (event && (event.httpMethod || event.version === '2.0') && event.requestContext && event.requestContext.http) {
    if (!event.rawQueryString) event.rawQueryString = rawQueryString
    if (!event.queryStringParameters && event.queryParameters) {
      event.queryStringParameters = event.queryParameters
    }
    return event
  }
  const http = (event.requestContext && event.requestContext.http) || {}
  const method = http.method || event.httpMethod || 'GET'
  const path = event.rawPath || http.path || event.path || '/'
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString,
    headers: event.headers || {},
    queryStringParameters: event.queryParameters || event.queryStringParameters || null,
    requestContext: {
      http: {
        method,
        path,
        protocol: http.protocol || 'HTTP/1.1',
        sourceIp: http.sourceIp || '127.0.0.1'
      }
    },
    body: event.body == null ? null : event.body,
    isBase64Encoded: !!event.isBase64Encoded
  }
}

module.exports = { normalizeFcEvent }
