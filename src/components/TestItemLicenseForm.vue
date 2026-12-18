<template>
  <div class="page-shell workbench" v-loading="loading">
    <section class="field-block">
      <h2>签发对象</h2>
      <p class="hint">{{ targetHint }}</p>
      <div class="seg-switch mode-switch">
        <button type="button" :class="{ on: !batchMode }" @click="setBatchMode(false)">单台授权</button>
        <button type="button" :class="{ on: batchMode }" @click="setBatchMode(true)">批量授权</button>
      </div>

      <input
        ref="fileRef"
        class="visually-hidden"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
        :multiple="batchMode"
        aria-hidden="true"
        tabindex="-1"
        @change="onFileChange"
      />
      <div
        class="qr-zone"
        :class="{ hot: dragOver, busy: decoding, ok: qrOk }"
        tabindex="0"
        aria-label="上传或粘贴注册二维码"
        :aria-busy="decoding"
        @click="openPicker"
        @keydown.enter.prevent="openPicker"
        @keydown.space.prevent="openPicker"
        @dragenter.prevent="onDragEnter"
        @dragover.prevent
        @dragleave.prevent="onDragLeave"
        @drop.prevent="onDrop"
      >
        <img v-if="previewUrl" :src="previewUrl" alt="待识别的二维码图片" />
        <div class="qr-copy">
          <strong>{{ qrZoneTitle }}</strong>
          <span>{{ batchMode ? '点击上传、一次拖入多张图片，或在页面上按 Ctrl+V 粘贴' : '点击上传、拖入图片，或在页面上按 Ctrl+V 粘贴截图' }}</span>
        </div>
        <button v-if="previewUrl" type="button" class="linkish" @click.stop="clearPreview">清除图片</button>
      </div>
      <p v-if="qrError" class="qr-error">{{ qrError }}</p>

      <template v-if="batchMode">
        <label class="field-label">机器码</label>
        <el-input
          v-model="hardwareText"
          class="batch-box"
          type="textarea"
          :rows="8"
          placeholder="每行一台机器码，重复项会自动去掉"
        />
        <p class="batch-count">已录入 {{ hardwareIds.length }} 台。单位名称和软件版本对这批台体共用。</p>
      </template>
      <label v-else class="field-label">机器码</label>
      <el-input
        v-if="!batchMode"
        v-model="form.hardwareId"
        class="mono-input hardware"
        placeholder="粘贴或输入用户提供的机器码"
        clearable
      />
      <div class="two-col">
        <div>
          <label class="field-label">单位名称</label>
          <el-input v-model="form.customerName" placeholder="单位名称" clearable />
        </div>
        <div>
          <label class="field-label">软件版本</label>
          <el-select
            v-model="form.softwareVersion"
            filterable
            style="width: 100%"
            placeholder="选择版本"
          >
            <el-option v-for="v in versions" :key="v" :label="v" :value="v" />
          </el-select>
        </div>
      </div>
      <label class="field-label">有效期</label>
      <div class="seg-switch">
        <button type="button" :class="{ on: form.isPerpetual }" @click="form.isPerpetual = true">永久授权</button>
        <button type="button" :class="{ on: !form.isPerpetual }" @click="form.isPerpetual = false">限期授权</button>
      </div>
      <div v-show="!form.isPerpetual" class="expire-field">
        <label class="field-label">到期日期</label>
        <el-date-picker
          v-model="form.expireDate"
          type="date"
          value-format="YYYY-MM-DD"
          placeholder="选择到期日期"
          placement="bottom-start"
          :teleported="true"
          :fit-input-width="true"
          :editable="false"
        />
      </div>
    </section>

    <section class="field-block">
      <h2>功能权限</h2>
      <p class="hint">打开后，检测软件才出现对应入口。续签可以关掉已经授过的功能。</p>
      <div class="feature-list">
        <button
          type="button"
          class="feature-switch"
          :class="{ on: form.allowReportExport }"
          :aria-pressed="form.allowReportExport"
          @click="form.allowReportExport = !form.allowReportExport"
        >
          <span>
            <strong>报告导出</strong>
            <small>检定报告、报告模板、自定义数据项</small>
          </span>
          <span class="knob" aria-hidden="true"></span>
        </button>
        <button
          type="button"
          class="feature-switch"
          :class="{ on: form.allowDataUpload }"
          :aria-pressed="form.allowDataUpload"
          @click="form.allowDataUpload = !form.allowDataUpload"
        >
          <span>
            <strong>数据上传</strong>
            <small>数据上传菜单、结果上传、参数里的上传配置</small>
          </span>
          <span class="knob" aria-hidden="true"></span>
        </button>
      </div>
    </section>

    <section class="field-block">
      <h2>测试项范围</h2>
      <p class="hint">{{ scopeHint }}</p>
      <div class="seg-switch">
        <button type="button" :class="{ on: !form.authorizeAll }" @click="setScope(false)">自选测试项</button>
        <button type="button" :class="{ on: form.authorizeAll }" @click="setScope(true)">授权全部</button>
      </div>

      <div class="picker-toolbar">
        <el-input v-model="query" class="search" clearable placeholder="搜索编号或名称" :disabled="form.authorizeAll" />
        <el-button size="small" @click="codeDialogVisible = true">批量选中</el-button>
        <el-button size="small" :disabled="form.authorizeAll" @click="selectAll">全选当前</el-button>
        <el-button size="small" :disabled="form.authorizeAll" @click="cancelAll">取消全部</el-button>
        <el-button size="small" :disabled="form.authorizeAll" @click="clearAll">清空新增</el-button>
        <span class="count">{{ selectedLabel }}</span>
      </div>

      <div class="tile-grid" :class="{ dimmed: form.authorizeAll }">
        <button
          v-for="it in visibleItems"
          :key="it.Code"
          type="button"
          class="ti-tile"
          :class="{ on: form.authorizeAll || form.selected.includes(it.Code) }"
          :disabled="form.authorizeAll"
          @click="toggle(it.Code)"
        >
          <span class="ti-code">{{ it.Code }}</span>
          <span class="ti-name">{{ it.Name }}</span>
        </button>
        <p v-if="!visibleItems.length" class="empty-hint">没有匹配的测试项</p>
      </div>
    </section>

    <div class="issue-bar">
      <p>{{ summary }}</p>
      <el-button type="primary" :loading="submitting" class="submit-btn" @click="onSubmit">
        {{ batchMode ? '批量生成并下载' : '生成并下载许可证' }}
      </el-button>
    </div>

    <aside v-if="batchSaved" class="result-panel">
      <p class="field-label">已批量签发</p>
      <strong>{{ batchSaved.files.length }} 份许可证</strong>
      <p v-if="batchSaved.failed.length">{{ batchSaved.failed.length }} 台未成功，其余已打成一个压缩包。</p>
      <p v-else>浏览器应已开始下载压缩包。若被拦截，可重新下载。</p>
      <ul v-if="batchSaved.failed.length" class="fail-list">
        <li v-for="item in batchSaved.failed" :key="item.hardwareId">{{ item.hardwareId }}：{{ item.error }}</li>
      </ul>
      <el-button @click="redownloadBatch">重新下载</el-button>
    </aside>

    <aside v-else-if="result" class="result-panel">
      <p class="field-label">已签发</p>
      <strong>{{ result.fileName }}</strong>
      <p>浏览器应已开始下载。若被拦截，可重新下载。</p>
      <el-button @click="redownload">重新下载</el-button>
    </aside>

    <el-dialog v-model="codeDialogVisible" title="批量选中试验项" class="dialog-lg code-dialog" width="94%">
      <el-input
        v-model="codeText"
        class="batch-box"
        type="textarea"
        :rows="4"
        placeholder="粘贴试验编号，0031 和 31 会认成同一项"
      />
      <p class="batch-count">{{ codePreviewHint }}</p>
      <div v-if="codePreview.rows.length" class="code-table-wrap">
        <table class="code-table">
          <thead>
            <tr>
              <th class="col-check">
                <input
                  ref="codeHeadRef"
                  type="checkbox"
                  :checked="allMatchedChecked"
                  :disabled="!matchedCodeRows.length"
                  aria-label="勾选全部可授权试验项"
                  @click.prevent="toggleAllCodeRows"
                />
              </th>
              <th>输入</th>
              <th>编号</th>
              <th>名称</th>
              <th>核对</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in codePreview.rows" :key="row.key" :class="{ miss: !row.matched }">
              <td class="col-check">
                <input
                  v-if="row.matched"
                  type="checkbox"
                  :checked="isCodeChecked(row.key)"
                  :aria-label="`选中 ${row.code} ${row.name}`"
                  @click.prevent="toggleCodeRow(row.key)"
                />
              </td>
              <td class="code-num">{{ row.input }}</td>
              <td class="code-num">{{ row.code || '—' }}</td>
              <td>{{ row.name || '目录里没有这项' }}</td>
              <td>
                <span class="badge" :class="row.matched ? 'badge-soft' : 'badge-miss'">
                  {{ row.matched ? '可授权' : '未收录' }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <template #footer>
        <el-button @click="codeDialogVisible = false">取消</el-button>
        <el-button type="primary" :disabled="!checkedCodeRows.length" @click="applyCodeSelection">
          选中这些试验项
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  downloadBase64,
  downloadText,
  fetchCurrentLicense,
  fetchDefaultTestItems,
  fetchLicenseVersions,
  issueLicense,
  issueLicenseBatch,
  type BatchLicenseResult,
  type DefaultTestItem,
  type LicenseIssueResult
} from '@/api/license'
import {
  decodeQrFromBlob,
  parseHardwareIds,
  readRegisterBlocks,
  readRegisterFields,
  type RegisterQrInfo
} from '@/utils/registerQr'

const props = defineProps<{ userId: string }>()
const loading = ref(false)
const submitting = ref(false)
const query = ref('')
const codeText = ref('')
const codeDialogVisible = ref(false)
const codeUnchecked = ref<string[]>([])
const codeHeadRef = ref<HTMLInputElement>()
const versions = ref<string[]>([])
const items = ref<DefaultTestItem[]>([])
const result = ref<LicenseIssueResult | null>(null)
const batchSaved = ref<BatchLicenseResult | null>(null)
const batchMode = ref(false)
const hardwareText = ref('')
const BATCH_LIMIT = 100
const previousCodes = ref<string[]>([])
const previousLicenseId = ref('')
const appliedKey = ref('')
const decoding = ref(false)
const dragOver = ref(false)
const qrError = ref('')
const qrOk = ref(false)
const previewUrl = ref('')
const fileRef = ref<HTMLInputElement>()
let loadSeq = 0
let loadTimer = 0
let dragDepth = 0
let qrCustomerName = ''
let previewObjectUrl = ''
const form = reactive({
  hardwareId: '',
  customerName: '',
  softwareVersion: '',
  isPerpetual: true,
  expireDate: '',
  authorizeAll: false,
  allowReportExport: false,
  allowDataUpload: false,
  selected: [] as string[]
})

const hardwareIds = computed(() => parseHardwareIds(hardwareText.value))

const targetHint = computed(() => {
  if (batchMode.value) return '同一单位、同一软件版本一次签多台。每行一个机器码，也可以连续粘贴或拖入多张注册二维码。'
  return '上传或粘贴注册二维码会自动填入下面三项，也可以直接手填。机器码和版本填好后，会带出该设备上次的授权。'
})

const visibleItems = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return items.value
  return items.value.filter(
    it => it.Code.toLowerCase().includes(q) || it.Name.toLowerCase().includes(q)
  )
})

interface CodePreviewRow {
  key: string
  input: string
  code: string
  name: string
  numeric: number
  matched: boolean
}

const codePreview = computed(() => {
  const tokens = codeText.value.match(/\d+/g) ?? []
  const catalog = new Map<number, DefaultTestItem[]>()
  for (const item of items.value) {
    if (!/^\d+$/.test(item.Code)) continue
    const numeric = Number(item.Code)
    const list = catalog.get(numeric)
    if (list) list.push(item)
    else catalog.set(numeric, [item])
  }
  const seen = new Set<number>()
  const rows: CodePreviewRow[] = []
  let duplicateCount = 0
  for (const token of tokens) {
    const numeric = Number(token)
    if (!Number.isSafeInteger(numeric)) continue
    if (seen.has(numeric)) {
      duplicateCount += 1
      continue
    }
    seen.add(numeric)
    const matches = catalog.get(numeric) ?? []
    if (!matches.length) {
      rows.push({
        key: `missing:${numeric}`,
        input: token,
        code: '',
        name: '',
        numeric,
        matched: false
      })
      continue
    }
    for (const item of matches) {
      rows.push({
        key: item.Code,
        input: token,
        code: item.Code,
        name: item.Name,
        numeric,
        matched: true
      })
    }
  }
  rows.sort((a, b) => a.numeric - b.numeric || a.code.localeCompare(b.code, 'zh-CN'))
  return { rows, duplicateCount, uniqueCount: seen.size }
})

const matchedCodeRows = computed(() => codePreview.value.rows.filter(row => row.matched))
const checkedCodeRows = computed(() => matchedCodeRows.value.filter(row => isCodeChecked(row.key)))
const allMatchedChecked = computed(() => matchedCodeRows.value.length > 0 && checkedCodeRows.value.length === matchedCodeRows.value.length)
const someMatchedChecked = computed(() => checkedCodeRows.value.length > 0 && !allMatchedChecked.value)

const codePreviewHint = computed(() => {
  if (!codeText.value.trim()) return '空格、逗号、换行都可以。核对表格后再选中，0031 和 31 算同一项。'
  if (!codePreview.value.uniqueCount) return '没有识别到数字编号。'
  const matched = matchedCodeRows.value.length
  const missing = codePreview.value.rows.length - matched
  const parts = [`识别 ${codePreview.value.uniqueCount} 个编号`, `可授权 ${matched} 项`]
  if (missing) parts.push(`未收录 ${missing} 个`)
  if (codePreview.value.duplicateCount) parts.push(`重复已去掉 ${codePreview.value.duplicateCount} 个`)
  return parts.join('，')
})

const selectedLabel = computed(() => {
  if (form.authorizeAll) return `已选全部（${items.value.length} 项）`
  return `已选 ${form.selected.length} / ${items.value.length}`
})

const scopeHint = computed(() => {
  if (previousLicenseId.value) return '已带出上次授权。可以取消或增加测试项，也可以修改到期日。'
  return '点选要开放的测试项。授权全部时无需逐项勾选。'
})

const summary = computed(() => {
  const customer = form.customerName.trim() || '未填单位'
  const version = form.softwareVersion.trim() || '未选版本'
  const scope = form.authorizeAll ? '全部测试项' : `${form.selected.length} 个测试项`
  const features = [form.allowReportExport ? '报告导出' : '', form.allowDataUpload ? '数据上传' : ''].filter(Boolean)
  const featureText = features.length ? features.join('、') : '无功能权限'
  if (batchMode.value) return `${customer} · ${version} · ${hardwareIds.value.length} 台 · ${scope} · ${featureText}`
  return `${customer} · ${version} · ${scope} · ${featureText}`
})

const qrZoneTitle = computed(() => {
  if (decoding.value) return '正在识别二维码…'
  if (qrOk.value) return '已识别，请核对下方信息'
  if (previewUrl.value && qrError.value) return '这张图片没有识别成功'
  return '把注册二维码放到这里'
})

function versionRank(value: string): number[] {
  return (value.match(/\d+/g) || []).map(part => Number(part))
}

function sortVersionsDesc(list: string[]): string[] {
  return [...list].sort((a, b) => {
    const left = versionRank(a)
    const right = versionRank(b)
    const length = Math.max(left.length, right.length)
    for (let i = 0; i < length; i++) {
      const diff = (right[i] ?? 0) - (left[i] ?? 0)
      if (diff !== 0) return diff
    }
    return b.localeCompare(a)
  })
}

onMounted(async () => {
  loading.value = true
  try {
    const [vs, list] = await Promise.all([
      fetchLicenseVersions(props.userId),
      fetchDefaultTestItems(props.userId)
    ])
    versions.value = sortVersionsDesc(vs)
    const chosen = form.softwareVersion.trim()
    if (chosen && !versions.value.includes(chosen)) {
      versions.value = sortVersionsDesc([...versions.value, chosen])
    }
    items.value = [...list].sort((a, b) => a.OrderIndex - b.OrderIndex || a.Code.localeCompare(b.Code))
    if (!form.softwareVersion && versions.value.length) form.softwareVersion = versions.value[0]
  } catch (e: any) {
    ElMessage.error(e.message || '加载失败')
  } finally {
    loading.value = false
  }
})

onMounted(() => {
  window.addEventListener('paste', onWindowPaste, true)
})

onUnmounted(() => {
  window.removeEventListener('paste', onWindowPaste, true)
  window.clearTimeout(loadTimer)
  revokePreview()
})

watch([someMatchedChecked, codeDialogVisible], () => {
  void nextTick(() => {
    if (codeHeadRef.value) codeHeadRef.value.indeterminate = someMatchedChecked.value
  })
})

watch(
  () => [form.hardwareId, form.softwareVersion, batchMode.value] as const,
  () => {
    window.clearTimeout(loadTimer)
    if (batchMode.value) return
    loadTimer = window.setTimeout(() => { void loadCurrent() }, 300)
  }
)

async function loadCurrent() {
  const hardwareId = form.hardwareId.trim()
  const softwareVersion = form.softwareVersion.trim()
  const pinnedAtStart = qrCustomerName
  const key = `${hardwareId}\n${softwareVersion}`
  const seq = ++loadSeq
  if (!hardwareId || !softwareVersion) {
    previousCodes.value = []
    previousLicenseId.value = ''
    return
  }
  try {
    const record = await fetchCurrentLicense(props.userId, hardwareId, softwareVersion)
    if (seq !== loadSeq) return
    if (form.hardwareId.trim() !== hardwareId || form.softwareVersion.trim() !== softwareVersion) return
    const samePin = !!pinnedAtStart && qrCustomerName === pinnedAtStart
    const newerQr = qrCustomerName !== pinnedAtStart
    const keepQrCustomer = samePin && form.customerName.trim() === pinnedAtStart
    if (!record) {
      if (appliedKey.value && appliedKey.value !== key) {
        form.authorizeAll = false
        form.allowReportExport = false
        form.allowDataUpload = false
        form.selected = []
      }
      appliedKey.value = key
      previousCodes.value = []
      previousLicenseId.value = ''
      if (samePin) qrCustomerName = ''
      return
    }
    appliedKey.value = key
    previousLicenseId.value = record.licenseId
    const userEditedCustomer = !!pinnedAtStart && form.customerName.trim() !== pinnedAtStart
    if (!newerQr && !keepQrCustomer && !userEditedCustomer) form.customerName = record.customerName
    if (samePin) qrCustomerName = ''
    form.isPerpetual = record.isPerpetual
    form.expireDate = record.isPerpetual ? '' : String(record.expireDate || '').slice(0, 10)
    form.authorizeAll = record.authorizeAll
    form.allowReportExport = !!record.allowReportExport
    form.allowDataUpload = !!record.allowDataUpload
    previousCodes.value = record.authorizeAll
      ? items.value.map(i => i.Code)
      : [...(record.authorizedTestItems || [])]
    form.selected = [...previousCodes.value]
  } catch (e: any) {
    if (seq === loadSeq) ElMessage.error(e.message || '读取上次授权失败')
  }
}

function setScope(all: boolean) {
  form.authorizeAll = all
  if (all) form.selected = items.value.map(i => i.Code)
}

function toggle(code: string) {
  const i = form.selected.indexOf(code)
  if (i >= 0) form.selected.splice(i, 1)
  else form.selected.push(code)
}

function selectAll() {
  const codes = new Set(form.selected)
  visibleItems.value.forEach(it => codes.add(it.Code))
  form.selected = [...codes]
}

function cancelAll() {
  form.selected = []
}

function clearAll() {
  form.selected = [...previousCodes.value]
}

function isCodeChecked(key: string) {
  return !codeUnchecked.value.includes(key)
}

function toggleCodeRow(key: string) {
  if (isCodeChecked(key)) codeUnchecked.value = [...codeUnchecked.value, key]
  else codeUnchecked.value = codeUnchecked.value.filter(item => item !== key)
}

function toggleAllCodeRows() {
  if (allMatchedChecked.value) {
    codeUnchecked.value = matchedCodeRows.value.map(row => row.key)
    return
  }
  const matched = new Set(matchedCodeRows.value.map(row => row.key))
  codeUnchecked.value = codeUnchecked.value.filter(key => !matched.has(key))
}

function applyCodeSelection() {
  const codes = checkedCodeRows.value.map(row => row.code)
  if (!codes.length) {
    ElMessage.warning('请勾选要选中的试验项')
    return
  }
  form.authorizeAll = false
  form.selected = codes
  codeDialogVisible.value = false
  ElMessage.success(`已选中 ${codes.length} 个试验项`)
}

function setBatchMode(on: boolean) {
  if (batchMode.value === on) return
  batchMode.value = on
  result.value = null
  batchSaved.value = null
  qrOk.value = false
  qrError.value = ''
  if (on) {
    if (!hardwareText.value.trim() && form.hardwareId.trim()) hardwareText.value = form.hardwareId.trim()
    return
  }
  const ids = parseHardwareIds(hardwareText.value)
  if (ids.length === 1) form.hardwareId = ids[0]
}

function rememberVersion(version: string) {
  if (version && !versions.value.includes(version)) {
    versions.value = sortVersionsDesc([...versions.value, version])
  }
}

function applyBatchInfos(infos: RegisterQrInfo[]) {
  let added = 0
  let rejected = ''
  for (const info of infos) {
    const customer = form.customerName.trim()
    const version = form.softwareVersion.trim()
    if (customer && customer !== info.customerName) {
      rejected = `单位「${info.customerName}」与当前单位不一致，未加入`
      continue
    }
    if (version && version !== info.softwareVersion) {
      rejected = `版本「${info.softwareVersion}」与当前版本不一致，未加入`
      continue
    }
    if (!customer) form.customerName = info.customerName
    if (!version) {
      rememberVersion(info.softwareVersion)
      form.softwareVersion = info.softwareVersion
    }
    const ids = parseHardwareIds(hardwareText.value)
    if (ids.includes(info.hardwareId)) continue
    hardwareText.value = [...ids, info.hardwareId].join('\n')
    added += 1
  }
  return { added, rejected }
}

function redownload() {
  if (result.value) downloadText(result.value.content, result.value.fileName)
}

function redownloadBatch() {
  if (!batchSaved.value) return
  downloadBase64(batchSaved.value.zipBase64, batchSaved.value.zipFileName)
}

function isImageFile(file: File) {
  return file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)
}

function revokePreview() {
  if (!previewObjectUrl) return
  URL.revokeObjectURL(previewObjectUrl)
  previewObjectUrl = ''
  previewUrl.value = ''
}

function setPreview(file: File) {
  revokePreview()
  previewObjectUrl = URL.createObjectURL(file)
  previewUrl.value = previewObjectUrl
}

function clearPreview() {
  revokePreview()
  qrOk.value = false
  qrError.value = ''
}

function applyInfo(info: RegisterQrInfo) {
  qrCustomerName = info.customerName
  const version = info.softwareVersion
  if (version && !versions.value.includes(version)) {
    versions.value = sortVersionsDesc([...versions.value, version])
  }
  form.customerName = info.customerName
  form.hardwareId = info.hardwareId
  form.softwareVersion = version
  qrError.value = ''
  qrOk.value = true
  ElMessage.success('已填入注册信息')
}

function showQrError(message: string) {
  qrOk.value = false
  qrError.value = message
}

async function ingestImage(file: File) {
  if (!isImageFile(file)) {
    showQrError('请上传图片文件')
    return
  }
  decoding.value = true
  qrError.value = ''
  qrOk.value = false
  setPreview(file)
  try {
    const text = await decodeQrFromBlob(file)
    if (batchMode.value) {
      const blocks = readRegisterBlocks(text)
      if (!blocks.length) {
        const { missing } = readRegisterFields(text)
        showQrError(missing.length && missing.length < 3 ? `二维码里缺少${missing.join('、')}` : '这不是注册二维码')
        return
      }
      acceptBatchBlocks(blocks)
      return
    }
    const { info, missing } = readRegisterFields(text)
    if (!info) {
      showQrError(missing.length < 3 ? `二维码里缺少${missing.join('、')}` : '这不是注册二维码')
      return
    }
    applyInfo(info)
  } catch (e: any) {
    showQrError(e?.message || '没有识别到二维码')
  } finally {
    decoding.value = false
    dragOver.value = false
    dragDepth = 0
  }
}

function openPicker() {
  if (decoding.value) return
  fileRef.value?.click()
}

function acceptBatchBlocks(blocks: RegisterQrInfo[], unrecognized = 0) {
  const { added, rejected } = applyBatchInfos(blocks)
  if (rejected) showQrError(rejected)
  else {
    qrError.value = ''
    qrOk.value = added > 0
  }
  const skip = unrecognized ? `，${unrecognized} 张未识别` : ''
  if (added) ElMessage.success(added === 1 ? `已加入这台机器码${skip}` : `已加入 ${added} 台${skip}`)
  else if (!rejected) ElMessage.info(unrecognized ? `没有新的机器码${skip}` : '这些机器码已经在列表里')
}

async function ingestImageFiles(files: File[]) {
  decoding.value = true
  qrError.value = ''
  qrOk.value = false
  setPreview(files[0])
  const blocks: RegisterQrInfo[] = []
  let unrecognized = 0
  try {
    for (const file of files) {
      try {
        const text = await decodeQrFromBlob(file)
        const found = readRegisterBlocks(text)
        if (!found.length) unrecognized += 1
        else blocks.push(...found)
      } catch {
        unrecognized += 1
      }
    }
    if (!blocks.length) {
      showQrError('没有识别到注册二维码')
      return
    }
    acceptBatchBlocks(blocks, unrecognized)
  } finally {
    decoding.value = false
    dragOver.value = false
    dragDepth = 0
  }
}

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) return
  if (batchMode.value && files.length > 1) void ingestImageFiles(files)
  else void ingestImage(files[0])
}

function onDragEnter() {
  dragDepth += 1
  dragOver.value = true
}

function onDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragOver.value = false
}

function onDrop(e: DragEvent) {
  dragDepth = 0
  dragOver.value = false
  const files = Array.from(e.dataTransfer?.files || []).filter(isImageFile)
  if (!files.length) {
    showQrError('请拖入图片文件')
    return
  }
  if (batchMode.value && files.length > 1) void ingestImageFiles(files)
  else void ingestImage(files[0])
}

function onWindowPaste(e: ClipboardEvent) {
  const data = e.clipboardData
  if (!data) return
  const text = data.getData('text')
  if (text) {
    if (batchMode.value) {
      const blocks = readRegisterBlocks(text)
      if (blocks.length) {
        e.preventDefault()
        acceptBatchBlocks(blocks)
        return
      }
      const target = e.target
      const inField = target instanceof HTMLElement && !!target.closest('input, textarea, [contenteditable="true"]')
      if (!inField) {
        const ids = parseHardwareIds(text)
        if (ids.length) {
          e.preventDefault()
          const before = parseHardwareIds(hardwareText.value).length
          hardwareText.value = parseHardwareIds(`${hardwareText.value}\n${ids.join('\n')}`).join('\n')
          const added = parseHardwareIds(hardwareText.value).length - before
          if (added) ElMessage.success(`已加入 ${added} 台`)
          return
        }
      }
    }
    const { info } = readRegisterFields(text)
    if (info) {
      e.preventDefault()
      applyInfo(info)
      return
    }
  }
  const image = Array.from(data.items).find(item => item.type.startsWith('image/'))?.getAsFile()
  if (!image) return
  e.preventDefault()
  void ingestImage(image)
}

async function onSubmit() {
  const hardwareId = form.hardwareId.trim()
  const ids = hardwareIds.value
  if (batchMode.value) {
    if (!ids.length || !form.customerName.trim() || !form.softwareVersion.trim()) {
      ElMessage.warning('请填写机器码、单位名称、软件版本')
      return
    }
    if (ids.length > BATCH_LIMIT) {
      ElMessage.warning(`一次最多授权 ${BATCH_LIMIT} 台`)
      return
    }
  } else if (!hardwareId || !form.customerName.trim() || !form.softwareVersion.trim()) {
    ElMessage.warning('请填写机器码、单位名称、软件版本')
    return
  }
  if (!form.isPerpetual && !form.expireDate) {
    ElMessage.warning('请选择到期日期或改为永久授权')
    return
  }
  if (!form.authorizeAll && form.selected.length === 0) {
    ElMessage.warning('请点选要授权的测试项，或改为授权全部')
    return
  }
  submitting.value = true
  result.value = null
  batchSaved.value = null
  if (batchMode.value) {
    try {
      const batch = await issueLicenseBatch(props.userId, {
        hardwareIds: ids,
        customerName: form.customerName.trim(),
        softwareVersion: form.softwareVersion.trim(),
        isPerpetual: form.isPerpetual,
        expireDate: form.expireDate || undefined,
        authorizeAll: form.authorizeAll,
        authorizedTestItems: form.authorizeAll ? [] : [...form.selected],
        allowReportExport: form.allowReportExport,
        allowDataUpload: form.allowDataUpload
      })
      batchSaved.value = batch
      downloadBase64(batch.zipBase64, batch.zipFileName)
      if (batch.failed.length) {
        ElMessage.warning(`已生成 ${batch.files.length} 份，${batch.failed.length} 台失败`)
      } else {
        ElMessage.success(`已生成 ${batch.files.length} 份许可证`)
      }
    } catch (e: any) {
      ElMessage.error(e.message || '批量签发失败')
    } finally {
      submitting.value = false
    }
    return
  }
  try {
    result.value = await issueLicense(props.userId, {
      hardwareId: form.hardwareId.trim(),
      customerName: form.customerName.trim(),
      softwareVersion: form.softwareVersion.trim(),
      isPerpetual: form.isPerpetual,
      expireDate: form.expireDate || undefined,
      authorizeAll: form.authorizeAll,
      authorizedTestItems: form.authorizeAll ? [] : [...form.selected],
      allowReportExport: form.allowReportExport,
      allowDataUpload: form.allowDataUpload,
      previousLicenseId: previousLicenseId.value || undefined
    })
    previousLicenseId.value = ''
    await loadCurrent()
    ElMessage.success(`已生成：${result.value.fileName}`)
  } catch (e: any) {
    ElMessage.error(e.message || '签发失败')
    await loadCurrent()
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.hardware :deep(.el-input__wrapper) {
  min-height: 48px;
}

.mode-switch {
  margin-top: 14px;
}

.batch-box :deep(.el-textarea__inner) {
  min-height: 168px;
  font-family: ui-monospace, 'Cascadia Mono', Menlo, monospace;
}

.batch-count {
  margin: 8px 0 0;
  color: var(--ink-soft);
  font-size: 13px;
}

.fail-list {
  margin: 0 0 12px;
  padding-left: 18px;
  color: var(--copper);
  font-size: 13px;
}

.two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 16px;
}

.field-block {
  position: relative;
}

.feature-list {
  display: grid;
  gap: 8px;
}

.feature-switch {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  text-align: left;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #fff;
  color: var(--ink);
}

.feature-switch:hover {
  border-color: var(--line-strong, #b7c3ce);
}

.feature-switch strong {
  display: block;
  font-size: 14px;
  font-weight: 650;
}

.feature-switch small {
  display: block;
  margin-top: 2px;
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.4;
}

.feature-switch.on {
  border-color: #9dcec2;
  background: var(--accent-soft);
}

.knob {
  position: relative;
  flex: 0 0 auto;
  width: 40px;
  height: 24px;
  margin-left: auto;
  border-radius: 999px;
  background: #c5d0d8;
}

.knob::after {
  content: "";
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(23, 32, 51, 0.25);
  transition: transform 160ms ease-out;
}

.feature-switch.on .knob {
  background: var(--accent);
}

.feature-switch.on .knob::after {
  transform: translateX(16px);
}

.qr-zone {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  margin-top: 14px;
  padding: 16px;
  border: 1.5px dashed rgba(154, 107, 31, 0.45);
  border-radius: 14px;
  background: rgba(255, 253, 248, 0.72);
  cursor: pointer;
  text-align: left;
}

.qr-zone:focus-visible {
  outline: 2px solid var(--brass);
  outline-offset: 2px;
}

.qr-zone.hot {
  border-color: var(--brass);
  background: var(--brass-soft);
}

.qr-zone.ok {
  border-style: solid;
  border-color: rgba(61, 107, 79, 0.45);
  background: rgba(238, 246, 239, 0.85);
}

.qr-zone.busy {
  cursor: progress;
}

.qr-zone img {
  width: 96px;
  height: 96px;
  flex: 0 0 auto;
  object-fit: contain;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: #fff;
}

.qr-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.qr-copy strong {
  font-size: 15px;
}

.qr-copy span {
  color: var(--ink-soft);
  font-size: 13px;
  line-height: 1.5;
}

.qr-error {
  margin: 8px 0 0;
  color: var(--copper);
  font-size: 13px;
}

.linkish {
  margin-left: auto;
  padding: 0;
  border: 0;
  background: none;
  color: var(--brass-hover);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.expire-field {
  width: 100%;
  min-width: 0;
}

.expire-field :deep(.el-date-editor) {
  display: flex;
  width: 100% !important;
  max-width: 100%;
}

.code-table-wrap {
  max-height: 360px;
  margin-top: 10px;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  scrollbar-color: var(--sage) transparent;
}

.code-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.code-table th,
.code-table td {
  padding: 8px 10px;
  text-align: left;
  vertical-align: middle;
}

.code-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: #efe8d8;
  font-weight: 600;
}

.code-table td {
  border-top: 1px solid var(--line);
}

.code-table tr.miss .code-num,
.code-table tr.miss td:nth-child(4) {
  color: #8a3a28;
}

.col-check {
  width: 42px;
}

.code-table input[type='checkbox'] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--brass);
  cursor: pointer;
}

.code-table input[type='checkbox']:focus-visible {
  outline: 2px solid var(--brass);
  outline-offset: 2px;
}

.code-num {
  font-family: ui-monospace, 'Cascadia Mono', Menlo, monospace;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.badge-miss {
  background: #f8e8e2;
  color: #8a3a28;
}

.picker-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 16px 0 12px;
}

.search {
  width: min(260px, 100%);
}

.count {
  color: var(--ink-soft);
  font-size: 13px;
}

.tile-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 180px), 1fr));
  gap: 8px;
  max-height: 380px;
  overflow: auto;
}

.tile-grid.dimmed {
  opacity: 0.45;
}

.ti-tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-height: 68px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  text-align: left;
  cursor: pointer;
}

.ti-tile.on {
  border-color: var(--brass);
  background: var(--brass-soft);
}

.ti-code {
  font-family: ui-monospace, 'Cascadia Mono', Menlo, monospace;
  font-size: 12px;
  color: var(--brass);
}

.ti-name {
  font-size: 13px;
  line-height: 1.4;
}

.issue-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 14px 18px;
  border-radius: var(--radius);
  background: var(--forest);
  color: #f4efe4;
}

.issue-bar p {
  margin: 0;
  min-width: 0;
  font-size: 13px;
  opacity: 0.86;
  overflow-wrap: anywhere;
}

.submit-btn {
  min-width: 180px;
}

@media (max-width: 720px) {
  .two-col {
    grid-template-columns: 1fr;
  }

  .search,
  .submit-btn {
    width: 100%;
  }

  .tile-grid {
    grid-template-columns: 1fr;
  }
}
</style>
