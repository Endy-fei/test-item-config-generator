<template>
  <div class="page-shell">
    <div class="page-toolbar">
      <p class="toolbar-sub">{{ loading && !schemes.length ? '正在读取方案' : `已托管 ${schemes.length} 个 · 登录用户可在方案下载中获取` }}</p>
      <div class="toolbar-actions">
        <el-select v-model="category" class="category" clearable placeholder="全部分类">
          <el-option v-for="item in categories" :key="item" :label="item" :value="item" />
        </el-select>
        <el-input v-model="keyword" class="search" clearable placeholder="搜索名称 / 分类 / 文件名" />
        <el-button type="primary" @click="openCreate">上传方案</el-button>
      </div>
    </div>

    <div v-if="schemes.length" class="pick-bar">
      <el-checkbox
        :model-value="allVisibleSelected"
        :indeterminate="someVisibleSelected"
        :disabled="!visible.length || packing"
        @change="toggleVisible"
      >全选当前结果</el-checkbox>
      <span class="pick-count">{{ selected.length ? `已选 ${selected.length} 个` : '勾选方案后可以一起打包' }}</span>
      <el-button type="primary" :disabled="!selected.length || packing" @click="downloadPack">{{ packText }}</el-button>
    </div>

    <div v-if="loading && !schemes.length" class="empty-hint">正在读取方案</div>
    <div v-else-if="!visible.length" class="empty-hint">{{ schemes.length ? '没有匹配的方案' : '还没有上传方案' }}</div>

    <div v-else class="record-list">
      <article v-for="row in visible" :key="row.id" class="record-card">
        <header>
          <div class="card-main">
            <el-checkbox
              :model-value="selected.includes(row.id)"
              :disabled="packing"
              @change="(value: boolean | string | number) => toggleOne(row.id, value === true)"
            />
            <div>
              <h4>{{ row.name }}</h4>
              <p class="meta-bits">
                <span>{{ row.category }}</span>
                <span>{{ formatSize(row.size) }}</span>
                <span>{{ formatTime(row.publishedAt) }}</span>
                <span>{{ row.publishedByName || '管理员' }}</span>
              </p>
              <p class="file-name" :title="row.fileName">{{ displayFileName(row.fileName) }}</p>
            </div>
          </div>
          <button class="download-link" type="button" :disabled="downloadingId === row.id" @click="download(row)">
            {{ downloadLabel(row.id) }}
          </button>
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
      :title="editingId ? '编辑方案' : '上传方案'"
      class="dialog-md"
      width="92%"
      :close-on-click-modal="!publishing"
      :close-on-press-escape="!publishing"
      :before-close="onBeforeClose"
    >
      <el-form :model="form" label-position="top">
        <el-form-item label="方案名称" required>
          <el-input v-model="form.name" maxlength="80" placeholder="如 单相表出厂方案" />
        </el-form-item>
        <el-form-item label="分类" required>
          <el-select v-model="form.category" filterable allow-create default-first-option placeholder="选择或输入，如 单相表">
            <el-option v-for="item in categories" :key="item" :label="item" :value="item" />
          </el-select>
        </el-form-item>
        <el-form-item :label="editingId ? '更换文件' : '方案文件'" :required="!editingId">
          <FilePicker
            accept=".xlsx,.xls,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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
        <el-form-item label="说明">
          <el-input v-model="form.notes" type="textarea" :rows="4" maxlength="2000" show-word-limit placeholder="给下载的人看的说明，可以不填" />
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
  adminCreateScheme,
  adminDeleteScheme,
  adminUpdateScheme,
  fetchSchemeDownloadUrl,
  fetchSchemePack,
  fetchSchemes,
  requestSchemeUpload,
  type SchemeFile
} from '@/api/schemes'
import FilePicker from '@/components/FilePicker.vue'
import FoldText from '@/components/FoldText.vue'
import { isAbortError, useDirectUpload } from '@/utils/directUpload'
import { openSignedDownload, saveBlob } from '@/utils/download'
import { displayFileName, formatSize, formatTime } from '@/utils/format'

const MAX_BYTES = 8 * 1024 * 1024

const props = defineProps<{ adminId: string }>()
const loading = ref(false)
const publishing = ref(false)
const downloadingId = ref('')
const startedId = ref('')
const packing = ref(false)
const packText = ref('打包下载')
const keyword = ref('')
const category = ref('')
const selected = ref<string[]>([])
const schemes = ref<SchemeFile[]>([])
const dialogVisible = ref(false)
const editingId = ref('')
const keptFileName = ref('')
const form = reactive({
  name: '',
  category: '',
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
  (next) => requestSchemeUpload(props.adminId, next),
  (next) => {
    if (!/\.xlsx?$/i.test(next.name)) return '请上传 Excel 方案文件（.xlsx 或 .xls）'
    if (next.size > MAX_BYTES) return '方案文件不能超过 8MB'
    if (!next.size) return '方案文件是空的'
    return ''
  }
)

const categories = computed(() =>
  [...new Set(schemes.value.map(row => row.category).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'zh'))
)

const visible = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return schemes.value.filter(row => {
    if (category.value && row.category !== category.value) return false
    if (!q) return true
    return [row.name, row.category, row.fileName, row.notes, row.publishedByName].join(' ').toLowerCase().includes(q)
  })
})

const allVisibleSelected = computed(() =>
  visible.value.length > 0 && visible.value.every(row => selected.value.includes(row.id))
)

const someVisibleSelected = computed(() => {
  const count = visible.value.filter(row => selected.value.includes(row.id)).length
  return count > 0 && count < visible.value.length
})

const fileHint = computed(() => {
  if (editingId.value && keptFileName.value) {
    return `现在是 ${displayFileName(keptFileName.value)}。拖入新文件会替换；不选则保留。选中后马上开始上传。`
  }
  return '拖入检测软件导出的方案文件，或点击选择。仅接受 .xlsx / .xls，不超过 8MB。选中后马上开始上传。'
})

const uploadStatus = computed(() => {
  if (!file.value || progress.value == null) return ''
  if (progress.value >= 1) return '已上传，保存时不用再传'
  return `${formatSize(file.value.size * progress.value)} / ${formatSize(file.value.size)}`
})

const submitLabel = computed(() => {
  if (publishing.value && uploading.value) return `上传中 ${Math.round((progress.value || 0) * 100)}%`
  if (publishing.value) return '正在保存'
  return editingId.value ? '保存' : '上传'
})

function toggleOne(id: string, on: boolean) {
  const next = new Set(selected.value)
  if (on) next.add(id)
  else next.delete(id)
  selected.value = [...next]
}

function toggleVisible(value: unknown) {
  const on = value === true
  const next = new Set(selected.value)
  for (const row of visible.value) {
    if (on) next.add(row.id)
    else next.delete(row.id)
  }
  selected.value = [...next]
}

function downloadLabel(id: string) {
  if (downloadingId.value === id) return '准备下载'
  if (startedId.value === id) return '已开始'
  return '下载'
}

async function load() {
  loading.value = true
  try {
    schemes.value = await fetchSchemes(props.adminId)
    const ids = new Set(schemes.value.map(row => row.id))
    selected.value = selected.value.filter(id => ids.has(id))
  } catch (e: any) {
    ElMessage.error(e.message || '读取方案列表失败')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingId.value = ''
  keptFileName.value = ''
  form.name = ''
  form.category = category.value
  form.notes = ''
  resetUpload()
  dialogVisible.value = true
}

function openEdit(row: SchemeFile) {
  editingId.value = row.id
  keptFileName.value = row.fileName
  form.name = row.name
  form.category = row.category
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

async function save() {
  if (!form.name.trim()) {
    ElMessage.warning('请填写方案名称')
    return
  }
  if (!form.category.trim()) {
    ElMessage.warning('请填写分类')
    return
  }
  if (!editingId.value && !file.value) {
    ElMessage.warning('请选择方案文件')
    return
  }
  if (uploadError.value && file.value) {
    ElMessage.warning(uploadError.value)
    return
  }
  publishing.value = true
  try {
    const body: { name: string, category: string, notes: string, ticket?: string } = {
      name: form.name.trim(),
      category: form.category.trim(),
      notes: form.notes.trim()
    }
    if (file.value) body.ticket = await readyTicket()
    if (editingId.value) {
      await adminUpdateScheme(props.adminId, editingId.value, body)
      ElMessage.success('已保存')
    } else {
      await adminCreateScheme(props.adminId, body)
      ElMessage.success('已上传')
    }
    resetUpload()
    dialogVisible.value = false
    await load()
  } catch (e: any) {
    if (!isAbortError(e)) ElMessage.error(e.message || '保存失败')
  } finally {
    publishing.value = false
  }
}

async function downloadPack() {
  if (!selected.value.length || packing.value) return
  packing.value = true
  packText.value = '正在准备'
  try {
    const pack = await fetchSchemePack(props.adminId, selected.value, (done, total) => {
      packText.value = done >= total ? '正在打包' : `正在下载 ${done + 1}/${total}`
    })
    saveBlob(pack.blob, pack.fileName)
    ElMessage.success('压缩包已开始下载')
  } catch (e: any) {
    ElMessage.error(e.message || '打包下载失败')
  } finally {
    packing.value = false
    packText.value = '打包下载'
  }
}

async function download(row: SchemeFile) {
  downloadingId.value = row.id
  startedId.value = ''
  try {
    const url = await fetchSchemeDownloadUrl(props.adminId, row.id)
    openSignedDownload(url)
    startedId.value = row.id
    ElMessage.success('已开始下载')
    window.setTimeout(() => {
      if (startedId.value === row.id) startedId.value = ''
    }, 2000)
  } catch (e: any) {
    ElMessage.error(e.message || '下载失败')
  } finally {
    downloadingId.value = ''
  }
}

async function remove(row: SchemeFile) {
  try {
    await ElMessageBox.confirm(`删除「${row.name}」后，用户将不能再下载这份方案。`, '删除方案', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  try {
    await adminDeleteScheme(props.adminId, row.id)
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

.category {
  width: 160px;
}

.card-main {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  min-width: 0;
}

.card-main h4 {
  word-break: break-word;
}

.card-actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

@media (max-width: 640px) {
  .search,
  .category {
    width: 100%;
  }
}
</style>
