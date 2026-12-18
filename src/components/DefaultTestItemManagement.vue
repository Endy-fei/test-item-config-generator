<template>
  <div class="page-shell page-wide" v-loading="loading">
    <div class="page-toolbar">
      <div>
        <h3>可授权测试项</h3>
        <p class="toolbar-sub">本地 {{ items.length }} 项，搜索到 {{ filteredItems.length }} 项</p>
      </div>
      <div class="toolbar-actions">
        <el-input
          v-model="searchText"
          placeholder="搜索编号或名称"
          clearable
          class="search-input"
        />
        <el-button type="primary" @click="handleAdd">新增</el-button>
        <el-button @click="handleImport">导入 JSON</el-button>
        <el-button @click="handleExport">导出 JSON</el-button>
        <input
          ref="fileInputRef"
          type="file"
          accept=".json"
          style="display: none"
          @change="onFileSelected"
        />
      </div>
    </div>

    <div v-if="dirty" class="dirty-bar">
      <span>列表已改动，尚未同步到服务器</span>
      <el-button type="primary" :loading="saving" @click="handleSave">保存到服务器</el-button>
    </div>

    <div v-if="!filteredItems.length" class="empty-hint">没有匹配的测试项</div>

    <div v-else class="record-list item-grid">
      <article v-for="row in filteredItems" :key="row.Code" class="record-card item-card">
        <header class="item-head">
          <p class="code">{{ row.Code }}</p>
          <span class="item-tags">
            <span class="badge badge-soft">JCtype {{ row.JCtype ?? 0 }}</span>
            <span class="badge badge-user">排序 {{ row.OrderIndex }}</span>
          </span>
        </header>
        <h4 class="item-name">{{ row.Name }}</h4>
        <div class="card-actions">
          <el-button size="small" @click="handleEdit(row)">编辑</el-button>
          <el-button size="small" type="danger" @click="handleDelete(row)">删除</el-button>
        </div>
      </article>
    </div>

    <el-dialog v-model="dialogVisible" :title="editingIndex === -1 ? '新增测试项' : '编辑测试项'" class="dialog-sm" width="92%">
      <el-form :model="editForm" label-position="top">
        <el-form-item label="编号 (Code)" required>
          <el-input v-model="editForm.Code" placeholder="如 0001" />
        </el-form-item>
        <el-form-item label="名称 (Name)" required>
          <el-input v-model="editForm.Name" placeholder="如 潜动试验" />
        </el-form-item>
        <el-form-item label="JCtype">
          <el-input-number v-model="editForm.JCtype" :min="0" style="width: 100%" />
        </el-form-item>
        <el-form-item label="排序 (OrderIndex)" required>
          <el-input-number v-model="editForm.OrderIndex" :min="0" style="width: 100%" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="confirmEdit">确定</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="importDialogVisible" title="导入预览" class="dialog-lg" width="94%">
      <p>从文件中读取到 <strong>{{ importPreview.length }}</strong> 个测试项，编号重复的会跳过。</p>
      <div class="import-list">
        <div v-for="row in importPreview" :key="row.Code" class="import-row">
          <code>{{ row.Code }}</code>
          <span>{{ row.Name }}</span>
          <em>排序 {{ row.OrderIndex }}</em>
        </div>
      </div>
      <template #footer>
        <el-button @click="importDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="confirmImport">确认导入</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  adminGetDefaultTestItems,
  adminSaveDefaultTestItems,
  type DefaultTestItem
} from '@/api/license'

const props = defineProps<{ adminId: string }>()

const loading = ref(true)
const saving = ref(false)
const items = ref<DefaultTestItem[]>([])
const savedSnapshot = ref('[]')
const searchText = ref('')
const dialogVisible = ref(false)
const importDialogVisible = ref(false)
const editingIndex = ref(-1)
const importPreview = ref<DefaultTestItem[]>([])
const fileInputRef = ref<HTMLInputElement>()

const editForm = reactive<DefaultTestItem>({
  Code: '',
  Name: '',
  JCtype: 0,
  OrderIndex: 0
})

const filteredItems = computed(() => {
  const q = searchText.value.trim().toLowerCase()
  const list = [...items.value].sort((a, b) => a.OrderIndex - b.OrderIndex || a.Code.localeCompare(b.Code))
  if (!q) return list
  return list.filter(
    item =>
      item.Code.toLowerCase().includes(q) ||
      item.Name.toLowerCase().includes(q)
  )
})

const dirty = computed(() => JSON.stringify(items.value) !== savedSnapshot.value)

function markClean() {
  savedSnapshot.value = JSON.stringify(items.value)
}

onMounted(loadItems)

async function loadItems() {
  loading.value = true
  try {
    items.value = await adminGetDefaultTestItems(props.adminId)
    markClean()
  } catch (e: any) {
    ElMessage.error(e.message || '加载测试项失败')
  } finally {
    loading.value = false
  }
}

function handleAdd() {
  editingIndex.value = -1
  Object.assign(editForm, { Code: '', Name: '', JCtype: 0, OrderIndex: items.value.length })
  dialogVisible.value = true
}

function handleEdit(row: DefaultTestItem) {
  editingIndex.value = items.value.findIndex(i => i.Code === row.Code)
  Object.assign(editForm, { ...row, JCtype: row.JCtype ?? 0 })
  dialogVisible.value = true
}

function confirmEdit() {
  if (!editForm.Code.trim() || !editForm.Name.trim()) {
    ElMessage.warning('请填写编号和名称')
    return
  }

  const entry: DefaultTestItem = {
    Code: editForm.Code.trim(),
    Name: editForm.Name.trim(),
    JCtype: editForm.JCtype ?? 0,
    OrderIndex: editForm.OrderIndex
  }

  if (editingIndex.value === -1) {
    if (items.value.some(i => i.Code === entry.Code)) {
      ElMessage.warning('编号已存在')
      return
    }
    items.value.push(entry)
  } else {
    const duplicate = items.value.findIndex(i => i.Code === entry.Code)
    if (duplicate !== -1 && duplicate !== editingIndex.value) {
      ElMessage.warning('编号已存在')
      return
    }
    items.value[editingIndex.value] = entry
  }

  dialogVisible.value = false
  ElMessage.success('已更新本地列表，请点击「保存到服务器」同步')
}

async function handleDelete(row: DefaultTestItem) {
  try {
    await ElMessageBox.confirm(
      `确定要删除测试项「${row.Name}（${row.Code}）」吗？`,
      '确认删除',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }
    )
  } catch {
    return
  }

  items.value = items.value.filter(i => i.Code !== row.Code)
  ElMessage.success('已更新本地列表，请点击「保存到服务器」同步')
}

async function handleSave() {
  saving.value = true
  try {
    await adminSaveDefaultTestItems(props.adminId, items.value)
    markClean()
    ElMessage.success('已保存到服务器')
  } catch (e: any) {
    ElMessage.error(e.message || '保存失败')
  } finally {
    saving.value = false
  }
}

function handleImport() {
  fileInputRef.value?.click()
}

function parseImportData(raw: unknown): DefaultTestItem[] {
  let list: unknown[]
  if (Array.isArray(raw)) {
    list = raw
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)) {
    list = (raw as { items: unknown[] }).items
  } else {
    throw new Error('JSON 格式应为数组或 { items: [...] }')
  }

  return list.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`第 ${idx + 1} 项格式无效`)
    }
    const obj = entry as Record<string, unknown>
    const Code = String(obj.Code ?? '').trim()
    const Name = String(obj.Name ?? '').trim()
    if (!Code || !Name) {
      throw new Error(`第 ${idx + 1} 项缺少 Code 或 Name`)
    }
    return {
      Code,
      Name,
      JCtype: Number(obj.JCtype ?? 0),
      OrderIndex: Number(obj.OrderIndex ?? 0)
    }
  })
}

async function onFileSelected(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return

  try {
    const text = await file.text()
    const raw = JSON.parse(text)
    importPreview.value = parseImportData(raw)
    importDialogVisible.value = true
  } catch (err: any) {
    ElMessage.error(err.message || '解析 JSON 失败')
  }
}

function confirmImport() {
  const existingCodes = new Set(items.value.map(i => i.Code))
  let added = 0
  for (const item of importPreview.value) {
    if (existingCodes.has(item.Code)) continue
    items.value.push(item)
    existingCodes.add(item.Code)
    added++
  }
  importDialogVisible.value = false
  ElMessage.success(`已导入 ${added} 个测试项，请点击「保存到服务器」同步`)
}

function handleExport() {
  const content = JSON.stringify(items.value, null, 2)
  const blob = new Blob([content], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'default-test-items.json'
  a.click()
  URL.revokeObjectURL(a.href)
  ElMessage.success('已导出 default-test-items.json')
}
</script>

<style scoped>
.page-wide {
  max-width: 1440px;
}

.toolbar-sub {
  margin: 4px 0 0;
  color: var(--ink-soft);
  font-size: 13px;
}

.search-input {
  width: min(220px, 100%);
}

.item-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
  align-items: stretch;
}

.item-card {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.item-head {
  align-items: center;
  margin-bottom: 8px;
}

.item-tags {
  display: flex;
  flex-shrink: 0;
  gap: 6px;
}

.code {
  margin: 0;
  font-family: ui-monospace, 'Cascadia Mono', Menlo, monospace;
  font-size: 12px;
  line-height: 1;
  color: var(--brass);
}

.item-name {
  min-height: 2.8em;
  margin-bottom: 8px;
  line-height: 1.4;
  word-break: break-word;
}

.card-actions {
  display: flex;
  gap: 8px;
  margin-top: auto;
  padding-top: 14px;
}

.import-list {
  max-height: 360px;
  overflow: auto;
  margin-top: 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
}

.import-row {
  display: grid;
  grid-template-columns: minmax(0, 72px) minmax(0, 1fr) auto;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
}

.import-row code {
  color: var(--brass);
}

.import-row em {
  color: var(--ink-soft);
  font-style: normal;
}

@media (max-width: 640px) {
  .search-input {
    width: 100%;
  }

  .item-grid {
    grid-template-columns: 1fr;
  }

  .card-actions :deep(.el-button) {
    flex: 1;
  }
}
</style>
