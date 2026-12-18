<template>
  <div class="page-shell">
    <div class="page-toolbar">
      <p class="toolbar-sub">{{ loading && !releases.length ? '正在读取软件' : `已发布 ${releases.length} 个 · 登录用户可在软件下载中查看` }}</p>
      <div class="toolbar-actions">
        <el-input v-model="keyword" class="search" clearable placeholder="搜索名称 / 版本 / 说明" />
        <el-button type="primary" @click="openCreate">发布软件</el-button>
      </div>
    </div>

    <div v-if="loading && !releases.length" class="empty-hint">正在读取软件</div>
    <div v-else-if="!visible.length" class="empty-hint">{{ keyword ? '没有匹配的软件' : '还没有发布软件' }}</div>

    <div v-else class="record-list">
      <article v-for="row in visible" :key="row.id" class="record-card">
        <header>
          <div>
            <h4>{{ row.name }}<span v-if="row.version"> {{ row.version }}</span></h4>
            <p class="meta-bits">
              <span v-if="row.hasFile">{{ displayFileName(row.fileName) }} · {{ formatSize(row.size) }}</span>
              <span v-else-if="row.downloadUrl">外部安装包</span>
              <span v-else>还没有安装包</span>
              <span>{{ formatTime(row.publishedAt) }}</span>
            </p>
          </div>
          <button
            v-if="row.hasFile || row.downloadUrl"
            class="download-link"
            type="button"
            :disabled="downloadingId === row.id"
            @click="download(row)"
          >{{ downloadLabel(row.id) }}</button>
        </header>
        <FoldText :text="row.notes" />
        <div class="card-actions">
          <el-button size="small" @click="openEdit(row)">编辑</el-button>
          <el-button size="small" type="danger" @click="remove(row)">删除</el-button>
        </div>
      </article>
    </div>

    <el-dialog
      v-model="dialogVisible"
      :title="editingId ? '编辑软件' : '发布软件'"
      class="dialog-md"
      width="92%"
      :close-on-click-modal="!publishing"
      :close-on-press-escape="!publishing"
      :before-close="onBeforeClose"
    >
      <el-form :model="form" label-position="top">
        <el-form-item label="软件名称" required>
          <el-input v-model="form.name" maxlength="80" placeholder="如 用电检测软件" />
        </el-form-item>
        <el-form-item label="版本号">
          <el-input v-model="form.version" maxlength="40" placeholder="如 2.6.78" />
        </el-form-item>
        <el-form-item :label="editingId ? '更换安装包' : '安装包'" :required="!editingId">
          <FilePicker
            accept=".zip,.exe,.msi,.7z"
            :hint="fileHint"
            :file-name="file?.name || ''"
            :status="uploadStatus"
            :progress="progress"
            :error="uploadError"
            :disabled="publishing"
            @pick="pick"
            @clear="resetUpload"
          />
        </el-form-item>
        <el-form-item label="更新说明">
          <el-input v-model="form.notes" type="textarea" :rows="6" maxlength="4000" show-word-limit placeholder="本次更新内容，可以边写边等上传" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="publishing" @click="closeDialog">取消</el-button>
        <el-button type="primary" :disabled="publishing" @click="save">{{ submitLabel }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  adminCreateSoftwareRelease,
  adminDeleteSoftwareRelease,
  adminUpdateSoftwareRelease,
  fetchSoftwareDownloadUrl,
  fetchSoftwareReleases,
  requestSoftwareUpload,
  type SoftwareRelease
} from '@/api/software'
import FilePicker from '@/components/FilePicker.vue'
import FoldText from '@/components/FoldText.vue'
import { isAbortError, useDirectUpload } from '@/utils/directUpload'
import { openSignedDownload } from '@/utils/download'
import { displayFileName, formatSize, formatTime } from '@/utils/format'

const props = defineProps<{ adminId: string }>()
const MAX_BYTES = 1024 * 1024 * 1024

const loading = ref(false)
const publishing = ref(false)
const downloadingId = ref('')
const startedId = ref('')
const keyword = ref('')
const releases = ref<SoftwareRelease[]>([])
const dialogVisible = ref(false)
const editingId = ref('')
const keptFileName = ref('')
const form = reactive({
  name: '',
  version: '',
  notes: ''
})

const {
  file,
  progress,
  error: uploadError,
  uploading,
  pick,
  reset: resetUpload,
  readyTicket
} = useDirectUpload(
  (next) => requestSoftwareUpload(props.adminId, next),
  (next) => {
    if (!/\.(zip|exe|msi|7z)$/i.test(next.name)) return '请上传安装包（.zip、.exe、.msi 或 .7z）'
    if (next.size > MAX_BYTES) return '安装包不能超过 1GB'
    if (!next.size) return '安装包是空的'
    return ''
  }
)

const fileHint = computed(() => {
  if (editingId.value) {
    const current = keptFileName.value ? displayFileName(keptFileName.value) : '当前安装包'
    return `现在是 ${current}。拖入新文件会替换；不选则保留。选中后马上开始上传，填写说明时不用干等。`
  }
  return '拖入安装包，或点击选择。仅接受 .zip / .exe / .msi / .7z，不超过 1GB。选中后马上开始上传，发布时只补剩下的部分。'
})

const uploadStatus = computed(() => {
  if (!file.value || progress.value == null) return ''
  if (progress.value >= 1) return '已上传，发布时不用再传'
  return `${formatSize(file.value.size * progress.value)} / ${formatSize(file.value.size)}`
})

const submitLabel = computed(() => {
  if (publishing.value && uploading.value) return `上传中 ${Math.round((progress.value || 0) * 100)}%`
  if (publishing.value) return editingId.value ? '正在保存' : '正在发布'
  return editingId.value ? '保存' : '发布'
})

const visible = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  if (!q) return releases.value
  return releases.value.filter(row =>
    [row.name, row.version, row.notes, row.fileName].join(' ').toLowerCase().includes(q)
  )
})

function downloadLabel(id: string) {
  if (downloadingId.value === id) return '准备下载'
  if (startedId.value === id) return '已开始'
  return '下载'
}

async function load() {
  loading.value = true
  try {
    releases.value = await fetchSoftwareReleases(props.adminId)
  } catch (e: any) {
    ElMessage.error(e.message || '读取软件列表失败')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingId.value = ''
  keptFileName.value = ''
  form.name = ''
  form.version = ''
  form.notes = ''
  resetUpload()
  dialogVisible.value = true
}

function openEdit(row: SoftwareRelease) {
  editingId.value = row.id
  keptFileName.value = row.hasFile ? row.fileName : (row.downloadUrl ? '外部安装包' : '')
  form.name = row.name
  form.version = row.version
  form.notes = row.notes
  resetUpload()
  dialogVisible.value = true
}

function closeDialog() {
  if (publishing.value) return
  resetUpload()
  dialogVisible.value = false
}

function onBeforeClose(done: () => void) {
  if (publishing.value) return
  resetUpload()
  done()
}

async function download(row: SoftwareRelease) {
  downloadingId.value = row.id
  startedId.value = ''
  try {
    const url = row.hasFile ? await fetchSoftwareDownloadUrl(props.adminId, row.id) : row.downloadUrl
    if (!url) throw new Error('下载失败')
    openSignedDownload(url)
    startedId.value = row.id
    ElMessage.success('已开始下载，请看浏览器的下载栏')
    window.setTimeout(() => {
      if (startedId.value === row.id) startedId.value = ''
    }, 2000)
  } catch (e: any) {
    ElMessage.error(e.message || '下载失败')
  } finally {
    downloadingId.value = ''
  }
}

async function save() {
  if (!form.name.trim()) {
    ElMessage.warning('请填写软件名称')
    return
  }
  if (!editingId.value && !file.value) {
    ElMessage.warning('请选择安装包')
    return
  }
  if (uploadError.value && file.value) {
    ElMessage.warning(uploadError.value)
    return
  }
  publishing.value = true
  try {
    const body: { name: string, version: string, notes: string, ticket?: string } = {
      name: form.name.trim(),
      version: form.version.trim(),
      notes: form.notes.trim()
    }
    if (file.value) body.ticket = await readyTicket()
    if (editingId.value) await adminUpdateSoftwareRelease(props.adminId, editingId.value, body)
    else await adminCreateSoftwareRelease(props.adminId, body)
    ElMessage.success(editingId.value ? '已保存' : '已发布')
    resetUpload()
    dialogVisible.value = false
    await load()
  } catch (e: any) {
    if (!isAbortError(e)) ElMessage.error(e.message || '保存失败')
  } finally {
    publishing.value = false
  }
}

async function remove(row: SoftwareRelease) {
  try {
    await ElMessageBox.confirm(`删除「${row.name}」后，用户将不能再看到这条发布。`, '删除软件', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  try {
    await adminDeleteSoftwareRelease(props.adminId, row.id)
    ElMessage.success('已删除')
    await load()
  } catch (e: any) {
    ElMessage.error(e.message || '删除失败')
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

.search {
  width: min(280px, 100%);
}

.card-actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

@media (max-width: 640px) {
  .search {
    width: 100%;
  }
}
</style>
