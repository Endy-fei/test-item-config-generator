import jsQR from 'jsqr'

export interface RegisterQrInfo {
  customerName: string
  hardwareId: string
  softwareVersion: string
}

const LABEL_TO_FIELD: Record<string, keyof RegisterQrInfo> = {
  单位名称: 'customerName',
  客户名称: 'customerName',
  机器码: 'hardwareId',
  软件版本: 'softwareVersion'
}

const FIELD_ORDER: Array<keyof RegisterQrInfo> = ['customerName', 'hardwareId', 'softwareVersion']

const FIELD_NAME: Record<keyof RegisterQrInfo, string> = {
  customerName: '单位名称',
  hardwareId: '机器码',
  softwareVersion: '软件版本'
}

/** 解析检测软件注册二维码 / 复制文本。格式为「单位名称」「机器码」「软件版本」各一行。 */
export function readRegisterFields(text: string): { info: RegisterQrInfo | null; missing: string[] } {
  const found: Partial<RegisterQrInfo> = {}
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const matched = /^([^:：]+?)[:：]\s*(.*)$/.exec(line)
    if (!matched) continue
    const field = LABEL_TO_FIELD[matched[1].trim()]
    if (!field) continue
    const value = matched[2].trim()
    if (value) found[field] = value
  }
  const missing = FIELD_ORDER.filter(field => !found[field]).map(field => FIELD_NAME[field])
  if (missing.length || !found.customerName || !found.hardwareId || !found.softwareVersion) {
    return { info: null, missing }
  }
  return {
    info: {
      customerName: found.customerName,
      hardwareId: found.hardwareId,
      softwareVersion: found.softwareVersion
    },
    missing
  }
}

/** 一段文本里可以有多台注册信息，空行或下一台的同名字段会切开。 */
export function readRegisterBlocks(text: string): RegisterQrInfo[] {
  const blocks: RegisterQrInfo[] = []
  let found: Partial<RegisterQrInfo> = {}
  const flush = () => {
    if (found.customerName && found.hardwareId && found.softwareVersion) {
      blocks.push({
        customerName: found.customerName,
        hardwareId: found.hardwareId,
        softwareVersion: found.softwareVersion
      })
    }
    found = {}
  }
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) {
      flush()
      continue
    }
    const matched = /^([^:：]+?)[:：]\s*(.*)$/.exec(line)
    if (!matched) continue
    const field = LABEL_TO_FIELD[matched[1].trim()]
    if (!field) continue
    if (found[field]) flush()
    const value = matched[2].trim()
    if (value) found[field] = value
    if (found.customerName && found.hardwareId && found.softwareVersion) flush()
  }
  flush()
  return blocks
}

/** 机器码列表：换行、逗号、分号分隔，重复项去掉。 */
export function parseHardwareIds(text: string): string[] {
  const seen = new Set<string>()
  const ids: string[] = []
  for (const raw of text.split(/[\r\n\t,;，；]+/)) {
    let id = raw.trim()
    if (/^(?:单位名称|客户名称|软件版本)\s*[:：]/.test(id)) continue
    const labeled = /^(?:机器码)\s*[:：]\s*(.+)$/.exec(id)
    if (labeled) id = labeled[1].trim()
    if (!/^[A-Za-z0-9+/=_-]{4,}$/.test(id) || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

interface BarcodeHit {
  rawValue?: string
}

interface BarcodeDetectorInstance {
  detect(source: ImageBitmap): Promise<BarcodeHit[]>
}

type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorInstance

function barcodeDetector(): BarcodeDetectorCtor | null {
  const host = globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
  return host.BarcodeDetector ?? null
}

function imageDataOf(bitmap: ImageBitmap, maxSide: number): ImageData {
  const longest = Math.max(bitmap.width, bitmap.height)
  const scale = longest > maxSide ? maxSide / longest : 1
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('浏览器无法读取这张图片')
  ctx.drawImage(bitmap, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height)
}

function decodeWithJsQr(bitmap: ImageBitmap): string | null {
  const longest = Math.max(bitmap.width, bitmap.height)
  const sides = longest > 1800 ? [1400, 1800, 900] : [longest, 1400, 900]
  const seen = new Set<number>()
  for (const side of sides) {
    const maxSide = Math.max(1, Math.round(side))
    if (seen.has(maxSide)) continue
    seen.add(maxSide)
    const image = imageDataOf(bitmap, maxSide)
    const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' })
    if (code?.data) return code.data
  }
  return null
}

export async function decodeQrFromBlob(blob: Blob): Promise<string> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(blob)
  } catch {
    throw new Error('无法读取这张图片')
  }
  try {
    const Detector = barcodeDetector()
    if (Detector) {
      try {
        const hits = await new Detector({ formats: ['qr_code'] }).detect(bitmap)
        const value = hits.find(hit => hit.rawValue)?.rawValue
        if (value) return value
      } catch {
        // 浏览器解码失败时继续用 jsQR
      }
    }
    const value = decodeWithJsQr(bitmap)
    if (value) return value
  } finally {
    bitmap.close()
  }
  throw new Error('没有识别到二维码，请换一张更清晰的图片')
}
