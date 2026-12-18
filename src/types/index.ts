export interface User {
  id: string
  name: string
  employeeId: string
  isAdmin?: boolean
}

export interface UserWithPassword extends User {
  passwordHash: string
}

export interface UsersConfig {
  users: UserWithPassword[]
}

export interface LicenseKeyInfo {
  version: string
  fingerprint: string
  updatedAt: string | null
}
