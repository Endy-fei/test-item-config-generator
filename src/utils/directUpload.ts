import { ref } from 'vue'
import { putFile } from '@/utils/putFile'

export interface UploadTicket {
  ticket: string
  uploadUrl: string
  contentType: string
}

function abortError() {
  return new DOMException('已取消上传', 'AbortError')
}

export function isAbortError(err: unknown) {
  return err instanceof DOMException && err.name === 'AbortError'
}

/**
 * 文件一选中就开始直传。用户填名称和说明的这段时间也在传，
 * 点发布时只等还没传完的部分，再登记一条记录。
 */
export function useDirectUpload(
  requestTicket: (file: File) => Promise<UploadTicket>,
  validate: (file: File) => string
) {
  const file = ref<File | null>(null)
  const progress = ref<number | null>(null)
  const error = ref('')
  const uploading = ref(false)
  const ticket = ref('')
  let abort: AbortController | null = null
  let task: Promise<string> | null = null

  function reset() {
    abort?.abort()
    abort = null
    task = null
    file.value = null
    progress.value = null
    error.value = ''
    uploading.value = false
    ticket.value = ''
  }

  function pick(next: File) {
    const message = validate(next)
    if (message) {
      error.value = message
      return
    }
    abort?.abort()
    const controller = new AbortController()
    abort = controller
    file.value = next
    progress.value = 0
    error.value = ''
    ticket.value = ''
    uploading.value = true
    const current = (async () => {
      try {
        const issued = await requestTicket(next)
        if (controller.signal.aborted) throw abortError()
        await putFile(issued.uploadUrl, next, issued.contentType, (ratio) => {
          if (abort === controller) progress.value = ratio
        }, controller.signal)
        if (controller.signal.aborted) throw abortError()
        ticket.value = issued.ticket
        progress.value = 1
        uploading.value = false
        error.value = ''
        return issued.ticket
      } catch (err) {
        if (!controller.signal.aborted && abort === controller) {
          uploading.value = false
          progress.value = null
          error.value = err instanceof Error ? err.message : '上传失败'
        }
        throw err
      }
    })()
    task = current
    void current.catch(() => {})
  }

  async function readyTicket() {
    if (!file.value) return ''
    if (ticket.value) return ticket.value
    if (!task) throw new Error(error.value || '请重新选择文件')
    return task
  }

  return { file, progress, error, uploading, ticket, pick, reset, readyTicket }
}
