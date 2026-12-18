const assert = require('assert')
const { findUserForLogin } = require('./auth-login')

const HASH_A = 'hash-a'
const HASH_B = 'hash-b'
const users = [
  { id: 'admin', name: '管理员', employeeId: 'admin', passwordHash: HASH_A },
  { id: 'zhangsan', name: '张三', employeeId: '0001', passwordHash: HASH_B }
]

assert.strictEqual(findUserForLogin(users, 'admin', HASH_A).id, 'admin')
assert.strictEqual(findUserForLogin(users, 'zhangsan', HASH_B).id, 'zhangsan')
assert.strictEqual(findUserForLogin(users, '0001', HASH_B).id, 'zhangsan')
assert.strictEqual(findUserForLogin(users, '  0001  ', HASH_B).id, 'zhangsan')

assert.strictEqual(findUserForLogin(users, 'admin', HASH_B), null)
assert.strictEqual(findUserForLogin(users, '0001', HASH_A), null)
assert.strictEqual(findUserForLogin(users, 'nobody', HASH_A), null)
assert.strictEqual(findUserForLogin(users, '', HASH_A), null)
assert.strictEqual(findUserForLogin(users, 'admin', ''), null)
assert.strictEqual(findUserForLogin([], 'admin', HASH_A), null)

const clash = [
  { id: '0001', name: '优先登录ID', employeeId: 'x', passwordHash: HASH_A },
  { id: 'other', name: '工号同名', employeeId: '0001', passwordHash: HASH_B }
]
assert.strictEqual(findUserForLogin(clash, '0001', HASH_A).id, '0001')
assert.strictEqual(findUserForLogin(clash, '0001', HASH_B), null)

console.log('test-auth-login OK')
