function findUserForLogin(users, identifier, passwordHash) {
  const loginId = String(identifier || '').trim()
  if (!loginId || !passwordHash) return null
  const list = users || []
  const user = list.find(u => u.id === loginId)
    || list.find(u => String(u.employeeId || '') === loginId)
  if (!user || user.passwordHash !== passwordHash) return null
  return user
}

module.exports = { findUserForLogin }
