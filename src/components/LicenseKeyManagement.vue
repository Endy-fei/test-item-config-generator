<template>
  <div class="page-shell" v-loading="loading">
    <div class="page-toolbar">
      <div>
        <h3>版本私钥</h3>
        <p class="toolbar-sub">{{ keys.length }} 个版本密钥，导出请妥善保管</p>
      </div>
      <div class="toolbar-actions">
        <el-button type="primary" @click="openGenerateDialog">生成新密钥</el-button>
        <el-button @click="openPasteDialog">粘贴导入</el-button>
        <el-button @click="triggerUpload">上传 .key</el-button>
        <input
          ref="fileInputRef"
          type="file"
          accept=".key"
          style="display: none"
          @change="onKeyFileSelected"
        />
      </div>
    </div>

    <div v-if="!keys.length" class="empty-hint">还没有密钥。可生成、粘贴导入或上传 .key 文件。</div>

    <div v-else class="record-list key-grid">
      <article v-for="row in keys" :key="row.version" class="record-card">
        <header>
          <div>
            <h4>版本 {{ row.version }}</h4>
            <p class="fp">{{ row.fingerprint || '无指纹' }}</p>
          </div>
          <span class="badge badge-item">RSA</span>
        </header>
        <div class="meta-grid">
          <div>
            <span>指纹摘要</span>
            <b>{{ shortFingerprint(row.fingerprint) }}</b>
          </div>
          <div>
            <span>更新时间</span>
            <b>{{ row.updatedAt || '—' }}</b>
          </div>
        </div>
        <div class="card-actions">
          <el-button size="small" @click="handleExportPrivate(row.version)">导出私钥</el-button>
          <el-button size="small" @click="handleDownloadPublic(row.version)">下载公钥</el-button>
          <el-button size="small" type="danger" @click="handleDelete(row)">删除</el-button>
        </div>
      </article>
    </div>

    <!-- 生成新密钥 -->
    <el-dialog v-model="generateVisible" title="生成新密钥" class="dialog-sm" width="92%">
      <el-form label-position="top">
        <el-form-item label="软件版本" required>
          <el-input v-model="generateVersion" placeholder="如 2.6.77" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="generateVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="confirmGenerate">生成</el-button>
      </template>
    </el-dialog>

    <!-- 粘贴导入 -->
    <el-dialog v-model="pasteVisible" title="粘贴导入私钥" class="dialog-md" width="92%">
      <el-form label-position="top">
        <el-form-item label="软件版本" required>
          <el-input v-model="pasteVersion" placeholder="如 2.6.77" />
        </el-form-item>
        <el-form-item label="RSA XML 私钥" required>
          <el-input
            v-model="pasteXml"
            type="textarea"
            :rows="8"
            placeholder="粘贴 &lt;RSAKeyValue&gt;...&lt;/RSAKeyValue&gt; 内容"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="pasteVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="confirmPasteImport">导入</el-button>
      </template>
    </el-dialog>
  </div>
</template>


<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  adminListLicenseKeys,
  adminGenerateLicenseKey,
  adminImportLicenseKey,
  adminDeleteLicenseKey,
  adminDownloadPrivateKey,
  adminDownloadPublicKey
} from '@/api/license'
import type { LicenseKeyInfo } from '@/types'

const props = defineProps<{ adminId: string }>()

const PRIVATE_KEY_FILE_RE = /^private_v(.+)\.key$/i

const loading = ref(true)
const submitting = ref(false)
const keys = ref<LicenseKeyInfo[]>([])
const generateVisible = ref(false)
const pasteVisible = ref(false)
const generateVersion = ref('')
const pasteVersion = ref('')
const pasteXml = ref('')
const fileInputRef = ref<HTMLInputElement>()

onMounted(loadKeys)

function shortFingerprint(fp: string): string {
  if (!fp) return '—'
  if (fp.length <= 16) return fp
  return `${fp.slice(0, 16)}…`
}

function isConflictError(e: unknown): boolean {
  return e instanceof Error && e.message.includes('版本已存在')
}

async function loadKeys() {
  loading.value = true
  try {
    keys.value = await adminListLicenseKeys(props.adminId)
  } catch (e: any) {
    ElMessage.error(e.message || '加载密钥列表失败')
  } finally {
    loading.value = false
  }
}

function openGenerateDialog() {
  generateVersion.value = ''
  generateVisible.value = true
}

function openPasteDialog() {
  pasteVersion.value = ''
  pasteXml.value = ''
  pasteVisible.value = true
}

function triggerUpload() {
  fileInputRef.value?.click()
}

async function confirmGenerate() {
  const version = generateVersion.value.trim()
  if (!version) {
    ElMessage.warning('请输入软件版本')
    return
  }

  submitting.value = true
  try {
    await doGenerate(version, false)
  } catch (e: any) {
    if (isConflictError(e)) {
      try {
        await ElMessageBox.confirm(
          `版本「${version}」的密钥已存在，是否覆盖？`,
          '确认覆盖',
          { confirmButtonText: '覆盖', cancelButtonText: '取消', type: 'warning' }
        )
        await doGenerate(version, true)
      } catch {
        return
      }
    } else {
      ElMessage.error(e.message || '生成失败')
    }
  } finally {
    submitting.value = false
  }
}

async function doGenerate(version: string, overwrite: boolean) {
  const result = await adminGenerateLicenseKey(props.adminId, { version, overwrite })
  ElMessage.success(`版本 ${result.version} 密钥已生成`)
  generateVisible.value = false
  await loadKeys()
}

async function confirmPasteImport() {
  const version = pasteVersion.value.trim()
  const rsaXml = pasteXml.value.trim()
  if (!version) {
    ElMessage.warning('请输入软件版本')
    return
  }
  if (!rsaXml.includes('RSAKeyValue')) {
    ElMessage.warning('请粘贴合法的 RSA XML 私钥')
    return
  }

  submitting.value = true
  try {
    await doImport(version, rsaXml, false)
  } catch (e: any) {
    if (isConflictError(e)) {
      try {
        await ElMessageBox.confirm(
          `版本「${version}」的密钥已存在，是否覆盖？`,
          '确认覆盖',
          { confirmButtonText: '覆盖', cancelButtonText: '取消', type: 'warning' }
        )
        await doImport(version, rsaXml, true)
      } catch {
        return
      }
    } else {
      ElMessage.error(e.message || '导入失败')
    }
  } finally {
    submitting.value = false
  }
}

async function doImport(version: string, rsaXml: string, overwrite: boolean) {
  await adminImportLicenseKey(props.adminId, { version, rsaXml, overwrite })
  ElMessage.success(`版本 ${version} 私钥已导入`)
  pasteVisible.value = false
  await loadKeys()
}

function parseKeyFileName(name: string): string | null {
  const m = name.match(PRIVATE_KEY_FILE_RE)
  return m ? m[1] : null
}

async function onKeyFileSelected(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  const version = parseKeyFileName(file.name)
  if (!version) {
    ElMessage.warning('文件名须符合 private_v{版本}.key 格式')
    return
  }

  let rsaXml: string
  try {
    rsaXml = await file.text()
  } catch {
    ElMessage.error('读取文件失败')
    return
  }

  if (!rsaXml.includes('RSAKeyValue')) {
    ElMessage.warning('文件内容不是合法的 RSA XML 私钥')
    return
  }

  submitting.value = true
  try {
    await doImport(version, rsaXml.trim(), false)
  } catch (err: any) {
    if (isConflictError(err)) {
      try {
        await ElMessageBox.confirm(
          `版本「${version}」的密钥已存在，是否覆盖？`,
          '确认覆盖',
          { confirmButtonText: '覆盖', cancelButtonText: '取消', type: 'warning' }
        )
        await doImport(version, rsaXml.trim(), true)
      } catch {
        return
      }
    } else {
      ElMessage.error(err.message || '导入失败')
    }
  } finally {
    submitting.value = false
  }
}

async function handleExportPrivate(version: string) {
  try {
    await adminDownloadPrivateKey(props.adminId, version)
    ElMessage.success('私钥已下载')
  } catch (e: any) {
    ElMessage.error(e.message || '导出失败')
  }
}

async function handleDownloadPublic(version: string) {
  try {
    await adminDownloadPublicKey(props.adminId, version)
    ElMessage.success('公钥已下载')
  } catch (e: any) {
    ElMessage.error(e.message || '下载失败')
  }
}

async function handleDelete(row: LicenseKeyInfo) {
  try {
    await ElMessageBox.confirm(
      `确定要删除版本「${row.version}」的密钥吗？此操作不可恢复。`,
      '确认删除',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }
    )
  } catch {
    return
  }

  try {
    await adminDeleteLicenseKey(props.adminId, row.version)
    ElMessage.success('密钥已删除')
    await loadKeys()
  } catch (e: any) {
    ElMessage.error(e.message || '删除失败')
  }
}
</script>

<style scoped>
.toolbar-sub {
  margin: 4px 0 0;
  color: var(--ink-soft);
  font-size: 13px;
}

.key-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
}

.fp {
  margin: 6px 0 0;
  font-family: ui-monospace, 'Cascadia Mono', Menlo, monospace;
  font-size: 11px;
  color: var(--ink-soft);
  word-break: break-all;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

@media (max-width: 640px) {
  .key-grid {
    grid-template-columns: 1fr;
  }

  .card-actions :deep(.el-button) {
    flex: 1;
  }
}
</style>

