<template>
  <div class="page-shell">
    <div class="page-toolbar">
      <p class="toolbar-sub">{{ loading && !releases.length ? '正在读取软件' : `已发布 ${releases.length} 个软件` }}</p>
      <div class="toolbar-actions">
        <el-input v-model="keyword" class="search" clearable placeholder="搜索名称 / 版本 / 说明" />
        <el-button :disabled="loading" @click="load">刷新</el-button>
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
              <span>{{ row.publishedByName || '管理员' }}</span>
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
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchSoftwareDownloadUrl, fetchSoftwareReleases, type SoftwareRelease } from '@/api/software'
import FoldText from '@/components/FoldText.vue'
import { openSignedDownload } from '@/utils/download'
import { displayFileName, formatSize, formatTime } from '@/utils/format'

const props = defineProps<{ userId: string }>()
const loading = ref(false)
const downloadingId = ref('')
const startedId = ref('')
const keyword = ref('')
const releases = ref<SoftwareRelease[]>([])

const visible = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  if (!q) return releases.value
  return releases.value.filter(row =>
    [row.name, row.version, row.notes, row.fileName, row.publishedByName].join(' ').toLowerCase().includes(q)
  )
})

function downloadLabel(id: string) {
  if (downloadingId.value === id) return '准备下载'
  if (startedId.value === id) return '已开始'
  return '下载'
}

async function download(row: SoftwareRelease) {
  downloadingId.value = row.id
  startedId.value = ''
  try {
    const url = row.hasFile ? await fetchSoftwareDownloadUrl(props.userId, row.id) : row.downloadUrl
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

async function load() {
  loading.value = true
  try {
    releases.value = await fetchSoftwareReleases(props.userId)
  } catch (e: any) {
    ElMessage.error(e.message || '读取软件列表失败')
  } finally {
    loading.value = false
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

@media (max-width: 640px) {
  .search {
    width: 100%;
  }
}
</style>
