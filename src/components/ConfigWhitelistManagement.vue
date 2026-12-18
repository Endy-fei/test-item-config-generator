<template>
  <div class="page-shell" v-loading="loading">
    <div class="page-toolbar">
      <div>
        <h3>配置白名单</h3>
        <p class="toolbar-sub">只有启用的规则能进入仓库。版本 {{ version }}。停用后，下次提交会从各机器码目录里去掉对应文件。</p>
      </div>
      <div class="toolbar-actions">
        <el-button type="primary" :loading="saving" @click="handleSave">保存</el-button>
      </div>
    </div>

    <div v-if="dirty" class="dirty-bar">
      <span>白名单已改动，尚未保存</span>
      <el-button type="primary" :loading="saving" @click="handleSave">保存到服务器</el-button>
    </div>

    <div class="page-card adder">
      <el-input v-model="draftPath" placeholder="相对路径，如 config.ini 或 ReportTemplates" />
      <el-select v-model="draftKind" style="width: 120px">
        <el-option label="文件" value="file" />
        <el-option label="目录" value="dir" />
      </el-select>
      <el-button @click="addEntry">添加</el-button>
    </div>

    <div class="table-wrap">
      <el-table :data="entries" empty-text="还没有规则">
        <el-table-column prop="path" label="路径" min-width="220" />
        <el-table-column label="类型" width="100">
          <template #default="{ row }">{{ row.kind === 'dir' ? '目录' : '文件' }}</template>
        </el-table-column>
        <el-table-column label="启用" width="90">
          <template #default="{ row }">
            <el-switch v-model="row.enabled" />
          </template>
        </el-table-column>
        <el-table-column label="操作" width="90">
          <template #default="{ $index }">
            <el-button link type="danger" @click="entries.splice($index, 1)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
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
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchWhitelist, saveWhitelist, type WhitelistEntry } from '@/api/site-config'

const props = defineProps<{ adminId: string }>()

const loading = ref(true)
const saving = ref(false)
const version = ref(1)
const entries = ref<WhitelistEntry[]>([])
const savedSnapshot = ref('[]')
const draftPath = ref('')
const draftKind = ref<'file' | 'dir'>('file')
const audit = ref<{ at: string; by: string; byName: string; summary: string }[]>([])

const dirty = computed(() => JSON.stringify(entries.value) !== savedSnapshot.value)

function apply(data: Awaited<ReturnType<typeof fetchWhitelist>>) {
  version.value = data.version
  entries.value = (data.entries || []).map(entry => ({ ...entry }))
  savedSnapshot.value = JSON.stringify(entries.value)
  audit.value = data.audit || []
}

async function load() {
  loading.value = true
  try {
    apply(await fetchWhitelist(props.adminId))
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '读取白名单失败')
  } finally {
    loading.value = false
  }
}

function addEntry() {
  const path = draftPath.value.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  if (!path) {
    ElMessage.warning('请填写路径')
    return
  }
  if (entries.value.some(entry => entry.path === path && entry.kind === draftKind.value)) {
    ElMessage.warning('这条规则已经存在')
    return
  }
  entries.value.push({ path, kind: draftKind.value, enabled: true })
  draftPath.value = ''
}

async function handleSave() {
  saving.value = true
  try {
    apply(await saveWhitelist(props.adminId, entries.value))
    ElMessage.success('已保存')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.toolbar-sub {
  margin: 4px 0 0;
  max-width: 46em;
  color: var(--ink-soft);
  font-size: 13px;
  line-height: 1.6;
}

.adder {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 14px;
  padding: 14px;
}

.adder .el-input {
  flex: 1 1 220px;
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
</style>
