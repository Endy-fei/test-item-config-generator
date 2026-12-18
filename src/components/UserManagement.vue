<template>
  <div class="page-shell" v-loading="loading">
    <div class="page-toolbar">
      <div>
        <h3>用户管理</h3>
        <p class="toolbar-sub">{{ users.length }} 个账号 · {{ adminCount }} 名管理员</p>
      </div>
      <div class="toolbar-actions">
        <el-input v-model="keyword" class="search" clearable placeholder="搜索姓名 / 工号 / 登录ID" />
        <el-button type="primary" @click="handleAdd">新增用户</el-button>
        <el-button @click="handleExport">导出 JSON</el-button>
      </div>
    </div>

    <div v-if="!visibleUsers.length" class="empty-hint">没有匹配的用户</div>

    <div v-else class="record-list user-grid">
      <article v-for="row in visibleUsers" :key="row.id" class="record-card person-card">
        <header class="person-head">
          <span class="avatar">{{ (row.name || row.id).slice(0, 1) }}</span>
          <div class="who">
            <h4>{{ row.name }}</h4>
            <p>{{ row.id }} · 工号 {{ row.employeeId }}</p>
          </div>
          <span class="badge" :class="row.isAdmin ? 'badge-admin' : 'badge-user'">
            {{ row.isAdmin ? '管理员' : '签发员' }}
          </span>
        </header>
        <div class="card-actions">
          <el-button size="small" @click="handleEdit(row)">编辑资料</el-button>
          <el-button size="small" @click="handleResetPassword(row)">重置密码</el-button>
          <el-button size="small" type="danger" :disabled="row.id === adminId" @click="handleDelete(row)">
            删除
          </el-button>
        </div>
      </article>
    </div>

    <el-dialog v-model="dialogVisible" :title="isEdit ? '编辑用户' : '新增用户'" class="dialog-sm" width="92%">
      <el-form :model="form" label-position="top">
        <el-form-item label="登录ID" required>
          <el-input v-model="form.id" :disabled="isEdit" placeholder="如 admin" />
        </el-form-item>
        <el-form-item label="姓名" required>
          <el-input v-model="form.name" placeholder="如 张三" />
        </el-form-item>
        <el-form-item label="工号" required>
          <el-input v-model="form.employeeId" placeholder="如 0001" />
        </el-form-item>
        <el-form-item v-if="!isEdit" label="初始密码" required>
          <el-input v-model="form.password" placeholder="至少6位" show-password />
        </el-form-item>
        <el-form-item label="角色">
          <div class="seg-switch">
            <button type="button" :class="{ on: !form.isAdmin }" @click="form.isAdmin = false">签发员</button>
            <button type="button" :class="{ on: form.isAdmin }" @click="form.isAdmin = true">管理员</button>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="confirmSubmit">确定</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="resetPwVisible" title="重置密码" class="dialog-sm" width="92%">
      <el-form label-position="top">
        <el-form-item label="新密码" required>
          <el-input v-model="newPassword" placeholder="至少6位" show-password />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="resetPwVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="confirmResetPassword">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { adminGetUsers, adminCreateUser, adminUpdateUser, adminDeleteUser, sha256, adminExportUsers } from '@/api/auth'
import type { User } from '@/types'

const props = defineProps<{ adminId: string }>()

const loading = ref(true)
const submitting = ref(false)
const users = ref<User[]>([])
const keyword = ref('')
const dialogVisible = ref(false)
const resetPwVisible = ref(false)
const isEdit = ref(false)
const editingUserId = ref('')
const newPassword = ref('')

const form = reactive({ id: '', name: '', employeeId: '', password: '', isAdmin: false })

const adminCount = computed(() => users.value.filter(u => u.isAdmin).length)

const visibleUsers = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  if (!q) return users.value
  return users.value.filter(u =>
    [u.id, u.name, u.employeeId].some(v => String(v || '').toLowerCase().includes(q))
  )
})

onMounted(loadUsers)

async function loadUsers() {
  try {
    users.value = await adminGetUsers(props.adminId)
  } catch (e: any) {
    ElMessage.error(e.message || '加载用户列表失败')
  } finally {
    loading.value = false
  }
}

function handleAdd() {
  isEdit.value = false
  Object.assign(form, { id: '', name: '', employeeId: '', password: '', isAdmin: false })
  dialogVisible.value = true
}

function handleEdit(user: User) {
  isEdit.value = true
  editingUserId.value = user.id
  Object.assign(form, { id: user.id, name: user.name, employeeId: user.employeeId, password: '', isAdmin: user.isAdmin })
  dialogVisible.value = true
}

async function confirmSubmit() {
  if (!form.id || !form.name || !form.employeeId) {
    ElMessage.warning('请填写完整信息')
    return
  }
  if (!isEdit.value && (!form.password || form.password.length < 6)) {
    ElMessage.warning('初始密码不少于6位')
    return
  }

  submitting.value = true
  try {
    if (isEdit.value) {
      await adminUpdateUser(props.adminId, editingUserId.value, {
        name: form.name, employeeId: form.employeeId, isAdmin: form.isAdmin
      })
      ElMessage.success('用户已更新')
    } else {
      await adminCreateUser(props.adminId, {
        id: form.id, name: form.name, employeeId: form.employeeId,
        password: form.password, isAdmin: form.isAdmin
      })
      ElMessage.success('用户已创建')
    }
    dialogVisible.value = false
    await loadUsers()
  } catch (e: any) {
    ElMessage.error(e.message || '操作失败')
  } finally {
    submitting.value = false
  }
}

function handleResetPassword(user: User) {
  editingUserId.value = user.id
  newPassword.value = ''
  resetPwVisible.value = true
}

async function confirmResetPassword() {
  if (!newPassword.value || newPassword.value.length < 6) {
    ElMessage.warning('密码不少于6位')
    return
  }
  submitting.value = true
  try {
    const hash = await sha256(newPassword.value)
    await adminUpdateUser(props.adminId, editingUserId.value, { passwordHash: hash })
    ElMessage.success('密码已重置')
    resetPwVisible.value = false
  } catch (e: any) {
    ElMessage.error(e.message || '重置失败')
  } finally {
    submitting.value = false
  }
}

async function handleDelete(user: User) {
  try {
    await ElMessageBox.confirm(
      `确定要删除用户「${user.name}（${user.employeeId}）」吗？此操作不可恢复。`,
      '确认删除',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }
    )
  } catch { return }
  try {
    await adminDeleteUser(props.adminId, user.id)
    ElMessage.success('用户已删除')
    await loadUsers()
  } catch (e: any) {
    ElMessage.error(e.message || '删除失败')
  }
}

async function handleExport() {
  try {
    await adminExportUsers(props.adminId)
    ElMessage.success('已导出 users.json，请上传到 OSS 桶根目录')
  } catch (e: any) {
    ElMessage.error(e.message || '导出失败')
  }
}
</script>

<style scoped>
.toolbar-sub {
  margin: 4px 0 0;
  color: var(--ink-soft);
  font-size: 13px;
}

.page-shell .page-toolbar {
  align-items: center;
}

.page-shell .toolbar-actions {
  flex: 0 0 auto;
  flex-wrap: nowrap;
  justify-content: flex-end;
}

.toolbar-actions :deep(.el-button) {
  margin: 0;
}

.search {
  width: 220px;
}

.user-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
  align-items: stretch;
}

.person-card {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.person-head {
  align-items: center;
  gap: 12px;
  margin-bottom: 0;
}

.who {
  flex: 1;
  min-width: 0;
}

.who h4,
.who p {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.who h4 {
  line-height: 1.3;
}

.who p {
  margin: 2px 0 0;
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.4;
}

.avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--brass-soft);
  color: var(--forest);
  font-weight: 700;
  flex-shrink: 0;
}

.card-actions {
  display: flex;
  gap: 8px;
  margin-top: auto;
  padding-top: 14px;
}

.card-actions :deep(.el-button) {
  flex: 1;
  margin: 0;
}

@media (max-width: 640px) {
  .page-shell .toolbar-actions {
    flex-wrap: wrap;
    width: 100%;
  }

  .search {
    width: 100%;
  }

  .user-grid {
    grid-template-columns: 1fr;
  }
}
</style>
