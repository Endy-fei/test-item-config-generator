<template>
  <div class="page-shell" v-loading="loading">
    <div class="page-toolbar">
      <div>
        <h3>Git 仓库</h3>
        <p class="toolbar-sub">地址、分支和认证只保存在服务端。密钥不会回传到页面。</p>
      </div>
      <div class="toolbar-actions">
        <el-button :loading="testing" @click="handleTest">测试连接</el-button>
        <el-button type="primary" :loading="saving" @click="handleSave">保存</el-button>
      </div>
    </div>

    <el-alert
      v-if="loaded && form.localMode && !form.repoUrl"
      type="info"
      :closable="false"
      :title="`未填写远程地址时，本地调试写入 ${effectiveRepoUrl}`"
      class="block-gap"
    />
    <el-alert
      v-else-if="loaded && !form.localMode"
      type="warning"
      :closable="false"
      title="生产环境请填写 HTTPS 或 SSH 远程仓库。本地磁盘路径不会被接受。"
      class="block-gap"
    />

    <div class="page-card">
      <el-form label-position="top">
        <el-form-item label="仓库地址">
          <el-input
            v-model="form.repoUrl"
            placeholder="https://codeup.aliyun.com/org/site-configs.git"
          />
        </el-form-item>
        <div class="form-row">
          <el-form-item label="分支">
            <el-input v-model="form.branch" placeholder="main" />
          </el-form-item>
          <el-form-item label="目录前缀">
            <el-input v-model="form.pathPrefix" placeholder="devices" />
          </el-form-item>
        </div>
        <el-form-item label="认证方式">
          <el-select v-model="form.authType" style="width: 100%">
            <el-option label="不认证" value="none" />
            <el-option label="访问令牌" value="token" />
            <el-option label="用户名和密码" value="password" />
            <el-option label="SSH 私钥" value="ssh" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="form.authType === 'password' || form.authType === 'token'" label="用户名">
          <el-input v-model="form.username" :placeholder="form.authType === 'token' ? '可留空，默认 git' : '仓库用户名'" />
        </el-form-item>
        <el-form-item v-if="form.authType !== 'none'" :label="secretLabel">
          <el-input
            v-if="form.authType !== 'ssh'"
            v-model="form.secret"
            type="password"
            show-password
            :placeholder="secretPlaceholder"
          />
          <el-input
            v-else
            v-model="form.secret"
            type="textarea"
            :rows="6"
            :placeholder="secretPlaceholder"
          />
          <div v-if="secretConfigured" class="secret-row">
            <span>已保存密钥{{ secretTail ? `，末尾 ${secretTail}` : '' }}</span>
            <el-button link type="danger" @click="clearStoredSecret">清除已保存的密钥</el-button>
          </div>
        </el-form-item>
        <el-form-item label="提交者姓名">
          <el-input v-model="form.committerName" placeholder="用户没有姓名时使用" />
          <p class="field-hint">姓名默认用当前登录用户。邮箱固定为「工号.config@wisodm.com」。</p>
        </el-form-item>
      </el-form>
    </div>

    <section v-if="audit.length" class="audit">
      <h4>变更记录</h4>
      <article v-for="item in audit" :key="item.at + item.summary" class="record-card">
        <header>
          <h4>{{ item.summary }}</h4>
          <span>{{ item.byName || item.by }}</span>
        </header>
        <p>{{ item.at }}</p>
      </article>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchGitSettings, saveGitSettings, testGitSettings } from '@/api/site-config'

const props = defineProps<{ adminId: string }>()

const loading = ref(true)
const saving = ref(false)
const testing = ref(false)
const loaded = ref(false)
const secretConfigured = ref(false)
const secretTail = ref('')
const clearSecret = ref(false)
const effectiveRepoUrl = ref('')
const audit = ref<{ at: string; by: string; byName: string; summary: string }[]>([])

const form = reactive({
  repoUrl: '',
  branch: 'main',
  pathPrefix: 'devices',
  authType: 'none',
  username: '',
  secret: '',
  committerName: '配置管理',
  committerEmail: 'config@localhost',
  localMode: true
})

const secretLabel = computed(() => (form.authType === 'ssh' ? 'SSH 私钥' : form.authType === 'password' ? '密码' : '访问令牌'))
const secretPlaceholder = computed(() => {
  if (clearSecret.value) return '保存后将清除已有密钥'
  if (secretConfigured.value) return '留空表示继续使用已保存的密钥'
  return form.authType === 'ssh' ? '粘贴 PEM 私钥' : '填写后保存'
})

function applySettings(data: Awaited<ReturnType<typeof fetchGitSettings>>) {
  form.repoUrl = data.repoUrl || ''
  form.branch = data.branch || 'main'
  form.pathPrefix = data.pathPrefix || 'devices'
  form.authType = data.authType || 'none'
  form.username = data.username || ''
  form.secret = ''
  form.committerName = data.committerName || '配置管理'
  form.committerEmail = data.committerEmail || 'config@localhost'
  form.localMode = !!data.localMode
  secretConfigured.value = !!data.secretConfigured
  secretTail.value = data.secretTail || ''
  clearSecret.value = false
  effectiveRepoUrl.value = data.effectiveRepoUrl || ''
  audit.value = data.audit || []
  loaded.value = true
}

async function load() {
  loading.value = true
  try {
    applySettings(await fetchGitSettings(props.adminId))
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '读取仓库配置失败')
  } finally {
    loading.value = false
  }
}

function payload() {
  return {
    repoUrl: form.repoUrl,
    branch: form.branch,
    pathPrefix: form.pathPrefix,
    authType: form.authType,
    username: form.username,
    secret: form.secret,
    clearSecret: clearSecret.value,
    committerName: form.committerName
  }
}

function clearStoredSecret() {
  clearSecret.value = true
  form.secret = ''
  secretConfigured.value = false
  secretTail.value = ''
}

async function handleSave() {
  saving.value = true
  try {
    applySettings(await saveGitSettings(props.adminId, payload()))
    ElMessage.success('已保存')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

async function handleTest() {
  testing.value = true
  try {
    const result = await testGitSettings(props.adminId, payload())
    ElMessage.success(result.message || '连接成功')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '连接失败')
  } finally {
    testing.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.toolbar-sub {
  margin: 4px 0 0;
  color: var(--ink-soft);
  font-size: 13px;
}

.block-gap {
  margin-bottom: 14px;
}

.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.field-hint {
  margin: 6px 0 0;
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.5;
}

.secret-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px;
  color: var(--ink-soft);
  font-size: 12px;
}

.audit {
  margin-top: 18px;
}

.audit h4 {
  margin: 0 0 10px;
}

.record-card {
  margin-bottom: 10px;
}

.record-card p {
  margin: 8px 0 0;
  color: var(--ink-soft);
  font-size: 12px;
}

@media (max-width: 720px) {
  .form-row {
    grid-template-columns: 1fr;
  }
}
</style>
