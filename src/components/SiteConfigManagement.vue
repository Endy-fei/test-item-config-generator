<template>
  <div class="page-shell">
    <div class="page-toolbar">
      <div>
        <p class="toolbar-sub">按机器码保存现场配置。每次提交留一条记录，回退会再记一笔，原来的记录还在。</p>
      </div>
    </div>

    <div v-if="loading" class="empty-hint">正在读取现场配置</div>
    <template v-else>

    <el-alert v-if="status" :type="status.configured ? 'info' : 'warning'" :closable="false" :title="status.message" class="block-gap" />

    <div class="layout">
      <aside class="page-card devices">
        <h4>已有设备</h4>
        <button
          v-for="item in devices"
          :key="item.machineCode"
          type="button"
          class="device-btn"
          :class="{ active: item.machineCode === machineCode }"
          @click="selectDevice(item.machineCode)"
        >
          <span>{{ item.machineCode }}</span>
          <em>{{ item.fileCount }} 个文件</em>
        </button>
        <p v-if="!devices.length" class="empty-hint">还没有保存过配置</p>
      </aside>

      <section class="main-col">
        <div class="page-card">
          <div class="machine-row">
            <el-input v-model="machineCode" placeholder="输入机器码后读取" @keyup.enter="loadDevice" />
            <el-button :loading="reading" @click="loadDevice">读取</el-button>
            <el-button type="primary" :loading="committing" :disabled="!loaded" @click="handleCommit">提交</el-button>
          </div>
          <el-input v-model="commitMessage" :disabled="!loaded" placeholder="提交说明，例如：修改网口和表位端口" />
          <p v-if="loaded" class="meta">
            已读取 {{ files.length }} 个文件 · 规则版本 {{ whitelistVersion }}
            <span v-if="!files.length"> · 这台设备还没有配置</span>
          </p>
          <p v-else class="meta">先填写机器码并读取，再上传、修改或下载。提交也要等读取完成。</p>
          <div class="upload-row">
            <el-button :disabled="!loaded" @click="pickFiles">上传文件</el-button>
            <el-button :disabled="!loaded" @click="pickDir">上传目录</el-button>
            <el-button :disabled="!loaded" @click="createVisible = true">新建文本</el-button>
            <el-button :disabled="!loaded || !files.length" @click="downloadAll">下载全部</el-button>
            <input ref="fileInput" type="file" multiple hidden @change="onFiles" />
            <input ref="dirInput" type="file" multiple hidden webkitdirectory @change="onFiles" />
          </div>
        </div>

        <div class="table-wrap">
          <el-table :data="files" empty-text="读取或上传后在这里编辑">
            <el-table-column prop="path" label="路径" min-width="220" />
            <el-table-column label="大小" width="90">
              <template #default="{ row }">{{ formatSize(row.size) }}</template>
            </el-table-column>
            <el-table-column label="状态" width="150">
              <template #default="{ row }">
                <span v-if="row.allowed === false">不允许提交</span>
                <span v-else-if="row.binary">二进制</span>
                <span v-else>可提交</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="200">
              <template #default="{ row, $index }">
                <el-button link @click="downloadOne(row)">下载</el-button>
                <el-button v-if="!row.binary" link @click="openEdit(row)">编辑</el-button>
                <el-button link type="danger" @click="files.splice($index, 1)">移除</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>

        <section class="history">
          <h4>修改记录</h4>
          <p v-if="historyTruncated" class="empty-hint">只显示最近的记录</p>
          <article v-for="(item, index) in history" :key="item.oid" class="record-card">
            <header>
              <div>
                <p class="oid">{{ item.oid.slice(0, 8) }}</p>
                <h4>{{ item.message }}</h4>
              </div>
              <span>{{ item.authorName }}</span>
            </header>
            <p class="when">{{ item.authoredAt }} · 规则版本 {{ item.whitelistVersion ?? '—' }}</p>
            <div class="card-actions">
              <el-button size="small" :disabled="!history[index + 1]" @click="compareWithOlder(index)">和上一笔对比</el-button>
              <el-button size="small" type="warning" @click="handleRollback(item)">回退到这里</el-button>
            </div>
          </article>
          <p v-if="loaded && !history.length" class="empty-hint">还没有这个机器码的记录</p>
        </section>
      </section>
    </div>

    <el-dialog v-model="editVisible" :title="editingPath" width="92%">
      <el-input v-model="editingContent" type="textarea" :rows="16" class="mono" />
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" @click="applyEdit">放回列表</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="createVisible" title="新建文本文件" width="92%">
      <el-form label-position="top">
        <el-form-item label="相对路径">
          <el-input v-model="newPath" placeholder="config.ini" />
        </el-form-item>
        <el-form-item label="内容">
          <el-input v-model="newContent" type="textarea" :rows="10" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" @click="applyCreate">添加</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="diffVisible" title="配置差异" width="94%">
      <article v-for="file in diffFiles" :key="file.path" class="diff-file">
        <h4>{{ file.path }} · {{ statusText(file.status) }}</h4>
        <p v-if="file.binary">二进制文件发生变化</p>
        <div v-else class="diff-grid">
          <div>
            <p class="diff-label">改之前</p>
            <pre class="file-body">{{ file.before || '（空）' }}</pre>
          </div>
          <div>
            <p class="diff-label">改之后</p>
            <pre class="file-body">{{ file.after || '（空）' }}</pre>
          </div>
        </div>
      </article>
      <p v-if="!diffFiles.length" class="empty-hint">两次记录里允许提交的文件没有差异</p>
    </el-dialog>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  commitDevice,
  fetchDevice,
  fetchDeviceDiff,
  fetchDeviceHistory,
  fetchDevices,
  fetchSiteStatus,
  fetchSiteWhitelist,
  pathAllowed,
  rollbackDevice,
  type DeviceSummary,
  type DiffFile,
  type HistoryRecord,
  type SiteFile,
  type SiteStatus,
  type WhitelistEntry
} from '@/api/site-config'
import { saveBlob } from '@/utils/download'
import { buildStoredZip } from '@/utils/storedZip'

const props = defineProps<{ userId: string }>()
const STORAGE_KEY = 'site-config-machine'

const loading = ref(false)
const reading = ref(false)
const committing = ref(false)
const loaded = ref(false)
const status = ref<SiteStatus | null>(null)
const rules = ref<WhitelistEntry[]>([])
const devices = ref<DeviceSummary[]>([])
const machineCode = ref(sessionStorage.getItem(STORAGE_KEY) || '')
const head = ref<string | null>(null)
const whitelistVersion = ref(0)
const files = ref<SiteFile[]>([])
const commitMessage = ref('')
const history = ref<HistoryRecord[]>([])
const historyTruncated = ref(false)
const fileInput = ref<HTMLInputElement>()
const dirInput = ref<HTMLInputElement>()
const editVisible = ref(false)
const editingPath = ref('')
const editingContent = ref('')
const createVisible = ref(false)
const newPath = ref('config.ini')
const newContent = ref('')
const diffVisible = ref(false)
const diffFiles = ref<DiffFile[]>([])

function formatSize(size: number) {
  if (size < 1024) return `${size} B`
  return `${(size / 1024).toFixed(1)} KB`
}

function statusText(statusName: string) {
  if (statusName === 'added') return '新增'
  if (statusName === 'removed') return '删除'
  return '修改'
}

function fileBytes(file: SiteFile) {
  if (file.encoding === 'base64') {
    const binary = atob(file.content)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  }
  return new TextEncoder().encode(file.content)
}

function downloadOne(file: SiteFile) {
  const name = file.path.split('/').pop() || 'config.txt'
  const bytes = fileBytes(file)
  saveBlob(new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)]), name)
}

function downloadAll() {
  if (!files.value.length) return
  const zip = buildStoredZip(files.value.map(file => ({
    fileName: file.path,
    content: fileBytes(file)
  })))
  saveBlob(zip, `配置_${machineCode.value.trim() || 'device'}.zip`)
}

function markAllowed(list: SiteFile[]) {
  return list.map(file => ({ ...file, allowed: pathAllowed(rules.value, file.path) }))
}

async function refreshDevices() {
  const data = await fetchDevices(props.userId)
  devices.value = data.devices || []
}

async function loadHistory() {
  if (!machineCode.value.trim()) return
  const data = await fetchDeviceHistory(props.userId, machineCode.value.trim())
  history.value = data.records || []
  historyTruncated.value = !!data.truncated
}

async function loadDevice() {
  const code = machineCode.value.trim()
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(code)) {
    ElMessage.warning('机器码需为 4 到 80 位字母、数字、下划线或连字符')
    return
  }
  reading.value = true
  try {
    sessionStorage.setItem(STORAGE_KEY, code)
    const data = await fetchDevice(props.userId, code)
    head.value = data.head
    whitelistVersion.value = data.whitelistVersion
    files.value = markAllowed(data.files || [])
    loaded.value = true
    await loadHistory()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '读取失败')
  } finally {
    reading.value = false
  }
}

function selectDevice(code: string) {
  machineCode.value = code
  loadDevice()
}

function pickFiles() {
  fileInput.value?.click()
}

function pickDir() {
  dirInput.value?.click()
}

function relativeOf(file: File) {
  const raw = (file.webkitRelativePath || file.name).replace(/\\/g, '/')
  const parts = raw.split('/').filter(Boolean)
  if (file.webkitRelativePath && parts.length > 1) parts.shift()
  return parts.join('/')
}

async function fileToPayload(file: File, rel: string): Promise<SiteFile> {
  const buf = new Uint8Array(await file.arrayBuffer())
  if (buf.byteLength > 2 * 1024 * 1024) throw new Error(`${rel} 超过 2MB`)
  const binary = buf.includes(0)
  if (binary) {
    let binaryText = ''
    const chunk = 0x8000
    for (let i = 0; i < buf.length; i += chunk) {
      binaryText += String.fromCharCode(...buf.subarray(i, i + chunk))
    }
    return { path: rel, encoding: 'base64', content: btoa(binaryText), size: buf.byteLength, binary: true }
  }
  const content = new TextDecoder('utf-8').decode(buf)
  return { path: rel, encoding: 'utf8', content, size: buf.byteLength, binary: false }
}

async function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = [...(input.files || [])]
  input.value = ''
  if (!loaded.value) {
    ElMessage.warning('请先读取该机器码，再上传文件')
    return
  }
  try {
    for (const file of selected) {
      const rel = relativeOf(file)
      if (!rel) continue
      const payload = await fileToPayload(file, rel)
      payload.allowed = pathAllowed(rules.value, rel)
      const index = files.value.findIndex(item => item.path === rel)
      if (index >= 0) files.value[index] = payload
      else files.value.push(payload)
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '读取文件失败')
  }
}

function openEdit(row: SiteFile) {
  editingPath.value = row.path
  editingContent.value = row.content
  editVisible.value = true
}

function applyEdit() {
  const index = files.value.findIndex(item => item.path === editingPath.value)
  if (index < 0) return
  const content = editingContent.value
  files.value[index] = {
    ...files.value[index],
    encoding: 'utf8',
    content,
    size: new TextEncoder().encode(content).length,
    binary: false
  }
  editVisible.value = false
}

function applyCreate() {
  if (!loaded.value) {
    ElMessage.warning('请先读取该机器码，再新建文件')
    return
  }
  const rel = newPath.value.trim().replace(/\\/g, '/')
  if (!rel || rel.includes('..')) {
    ElMessage.warning('请填写配置目录内的相对路径')
    return
  }
  const payload: SiteFile = {
    path: rel,
    encoding: 'utf8',
    content: newContent.value,
    size: new TextEncoder().encode(newContent.value).length,
    binary: false,
    allowed: pathAllowed(rules.value, rel)
  }
  const index = files.value.findIndex(item => item.path === rel)
  if (index >= 0) files.value[index] = payload
  else files.value.push(payload)
  createVisible.value = false
}

function compareWithOlder(index: number) {
  const newer = history.value[index]
  const older = history.value[index + 1]
  if (!newer || !older) return
  openDiff(older.oid, newer.oid)
}

async function handleCommit() {
  if (!loaded.value) return
  committing.value = true
  try {
    const result = await commitDevice(props.userId, machineCode.value.trim(), {
      baseCommit: head.value,
      message: commitMessage.value,
      files: files.value.map(file => ({ path: file.path, encoding: file.encoding, content: file.content }))
    })
    const extra = [
      result.skipped.length ? `跳过 ${result.skipped.map(item => item.path).join('、')}` : '',
      result.removed.length ? `删除 ${result.removed.join('、')}` : ''
    ].filter(Boolean).join('；')
    ElMessage.success(extra ? `${result.message}。${extra}` : result.message)
    commitMessage.value = ''
    await refreshDevices()
    await loadDevice()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '提交失败')
  } finally {
    committing.value = false
  }
}

async function openDiff(from: string, to: string) {
  try {
    const data = await fetchDeviceDiff(props.userId, machineCode.value.trim(), from, to)
    diffFiles.value = data.files || []
    diffVisible.value = true
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '对比失败')
  }
}

async function handleRollback(item: HistoryRecord) {
  try {
    await ElMessageBox.confirm(
      `回退到「${item.message || item.oid.slice(0, 8)}」后会再记一笔，以前的记录还在。只恢复当前允许提交的文件。`,
      '回退配置',
      { type: 'warning', confirmButtonText: '回退', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  try {
    const result = await rollbackDevice(props.userId, machineCode.value.trim(), {
      commit: item.oid,
      baseCommit: head.value
    })
    const extra = result.omitted && result.omitted.length ? `未恢复：${result.omitted.join('、')}` : ''
    ElMessage.success(extra ? `${result.message}。${extra}` : result.message)
    await refreshDevices()
    await loadDevice()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '回退失败')
  }
}

onMounted(async () => {
  loading.value = true
  try {
    status.value = await fetchSiteStatus(props.userId)
    const whitelist = await fetchSiteWhitelist(props.userId)
    rules.value = whitelist.entries || []
    whitelistVersion.value = whitelist.version
    if (!status.value.configured) return
    await refreshDevices()
    if (machineCode.value) await loadDevice()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载现场配置失败')
  } finally {
    loading.value = false
  }
})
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

.layout {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

.devices h4,
.history h4 {
  margin: 0 0 10px;
}

.device-btn {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  margin-bottom: 6px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel);
  text-align: left;
  cursor: pointer;
}

.device-btn.active {
  border-color: var(--brass);
}

.device-btn em {
  color: var(--ink-soft);
  font-style: normal;
  font-size: 12px;
}

.main-col {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.machine-row,
.upload-row,
.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}

.machine-row .el-input {
  flex: 1 1 180px;
}

.meta,
.when,
.oid {
  color: var(--ink-soft);
  font-size: 12px;
}

.oid {
  margin: 0;
  font-family: Consolas, monospace;
}

.history .record-card {
  margin-bottom: 10px;
}

.diff-file {
  margin-bottom: 16px;
}

.diff-file h4,
.diff-label {
  margin: 0 0 8px;
}

.diff-label {
  color: var(--ink-soft);
  font-size: 12px;
}

.diff-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.file-body {
  margin: 0;
  max-height: 320px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: Consolas, monospace;
  font-size: 12px;
  background: #f6f1e6;
  border-radius: 8px;
  padding: 8px;
}

@media (max-width: 800px) {
  .layout,
  .diff-grid {
    grid-template-columns: 1fr;
  }
}
</style>
