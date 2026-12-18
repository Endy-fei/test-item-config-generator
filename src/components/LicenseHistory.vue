<template>
  <div class="page-shell" v-loading="loading">
    <div class="page-toolbar">
      <div>
        <h3>签发历史</h3>
        <p class="toolbar-sub">
          已加载 {{ filtered.length }} 条{{ keyword ? '（已筛选）' : '' }}{{ isAdmin ? '' : ' · 仅本人签发' }}{{ nextCursor && !keyword ? ' · 还有更多' : '' }}
        </p>
      </div>
      <div class="toolbar-actions">
        <el-input
          v-model="keyword"
          class="search"
          clearable
          :placeholder="isAdmin ? '客户 / 机器码 / 编号 / 签发人' : '客户 / 机器码 / 编号'"
        />
        <el-button @click="load">刷新</el-button>
      </div>
    </div>

    <div v-if="!filtered.length" class="empty-hint">暂无匹配的签发记录</div>

    <div v-else class="record-list">
      <article v-for="row in filtered" :key="row.licenseId + row.issuedAt" class="record-card">
        <header>
          <div>
            <h4>{{ row.customerName || '未填客户' }}</h4>
            <p class="time">{{ row.issuedAt }} · {{ row.issuedByName }}</p>
          </div>
          <span class="badge badge-item">许可证</span>
        </header>
        <div class="meta-grid">
          <div>
            <span>许可证编号</span>
            <b>{{ row.licenseId }}</b>
          </div>
          <div>
            <span>机器码</span>
            <b>{{ row.hardwareId }}</b>
          </div>
          <div>
            <span>版本</span>
            <b>{{ row.softwareVersion }}</b>
          </div>
          <div>
            <span>有效期</span>
            <b>{{ row.isPerpetual ? '永久' : row.expireDate }}</b>
          </div>
        </div>
        <p class="items">
          {{ row.authorizeAll ? '测试项：全部' : `测试项：${(row.authorizedTestItems || []).join('、') || '—'}` }}
          ；功能：{{ featureText(row) }}
        </p>
      </article>
    </div>
    <div v-if="nextCursor" class="more-row">
      <el-button :loading="loadingMore" @click="loadMore">加载更多</el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchLicenseHistory, type LicenseHistoryRecord } from '@/api/license'

const props = defineProps<{ userId: string; isAdmin?: boolean }>()

function featureText(row: LicenseHistoryRecord) {
  const names = []
  if (row.allowReportExport) names.push('报告导出')
  if (row.allowDataUpload) names.push('数据上传')
  return names.length ? names.join('、') : '无'
}
const loading = ref(false)
const loadingMore = ref(false)
const records = ref<LicenseHistoryRecord[]>([])
const keyword = ref('')
const nextCursor = ref<string | null>(null)
const PAGE = 50

const filtered = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return records.value.filter(row => {
    if (!q) return true
    const hay = [
      row.customerName,
      row.hardwareId,
      row.licenseId,
      row.issuedByName,
      row.softwareVersion,
      ...(row.authorizedTestItems || [])
    ].join(' ').toLowerCase()
    return hay.includes(q)
  })
})

async function load() {
  loading.value = true
  nextCursor.value = null
  try {
    const page = await fetchLicenseHistory(props.userId, { limit: PAGE })
    records.value = page.records
    nextCursor.value = page.nextCursor
  } catch (e: any) {
    ElMessage.error(e.message || '加载失败')
  } finally {
    loading.value = false
  }
}

async function loadMore() {
  if (!nextCursor.value) return
  loadingMore.value = true
  try {
    const page = await fetchLicenseHistory(props.userId, { limit: PAGE, cursor: nextCursor.value })
    records.value = records.value.concat(page.records)
    nextCursor.value = page.nextCursor
  } catch (e: any) {
    ElMessage.error(e.message || '加载失败')
  } finally {
    loadingMore.value = false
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

.filter-row {
  margin-bottom: 14px;
}

.time {
  margin: 4px 0 0;
  color: var(--ink-soft);
  font-size: 12px;
}

.items {
  margin: 12px 0 0;
  color: var(--ink-soft);
  font-size: 13px;
  word-break: break-all;
}

.more-row {
  display: flex;
  justify-content: center;
  margin: 16px 0 8px;
}

@media (max-width: 640px) {
  .search {
    width: 100%;
  }

  .meta-grid {
    grid-template-columns: 1fr;
  }
}
</style>
