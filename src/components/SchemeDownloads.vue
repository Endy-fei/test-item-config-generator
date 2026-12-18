<template>
  <div class="page-shell">
    <div class="page-toolbar">
      <p class="toolbar-sub">{{ loading && !schemes.length ? '正在读取方案' : `已托管 ${schemes.length} 个检测方案` }}</p>
      <div class="toolbar-actions">
        <el-select v-model="category" class="category" clearable placeholder="全部分类">
          <el-option v-for="item in categories" :key="item" :label="item" :value="item" />
        </el-select>
        <el-input v-model="keyword" class="search" clearable placeholder="搜索名称 / 分类 / 文件名" />
        <el-button :disabled="loading" @click="load">刷新</el-button>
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
    <div v-else-if="!visible.length" class="empty-hint">{{ schemes.length ? '没有匹配的方案' : '还没有可下载的方案' }}</div>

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
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchSchemeDownloadUrl, fetchSchemePack, fetchSchemes, type SchemeFile } from '@/api/schemes'
import FoldText from '@/components/FoldText.vue'
import { openSignedDownload, saveBlob } from '@/utils/download'
import { displayFileName, formatSize, formatTime } from '@/utils/format'

const props = defineProps<{ userId: string }>()
const loading = ref(false)
const downloadingId = ref('')
const startedId = ref('')
const packing = ref(false)
const packText = ref('打包下载')
const keyword = ref('')
const category = ref('')
const selected = ref<string[]>([])
const schemes = ref<SchemeFile[]>([])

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
    schemes.value = await fetchSchemes(props.userId)
    const ids = new Set(schemes.value.map(row => row.id))
    selected.value = selected.value.filter(id => ids.has(id))
  } catch (e: any) {
    ElMessage.error(e.message || '读取方案列表失败')
  } finally {
    loading.value = false
  }
}

async function downloadPack() {
  if (!selected.value.length || packing.value) return
  packing.value = true
  packText.value = '正在准备'
  try {
    const pack = await fetchSchemePack(props.userId, selected.value, (done, total) => {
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
    const url = await fetchSchemeDownloadUrl(props.userId, row.id)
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

@media (max-width: 640px) {
  .search,
  .category {
    width: 100%;
  }
}
</style>
