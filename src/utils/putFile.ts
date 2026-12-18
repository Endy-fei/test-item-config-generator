/** fetch 读不到上传进度。安装包可能上百 MB，用 XHR 才能显示百分比。 */
export function putFile(
  url: string,
  file: File,
  contentType: string,
  onProgress: (ratio: number) => void,
  signal: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('已取消上传', 'AbortError'))
      return
    }
    const xhr = new XMLHttpRequest()
    const fail = () => reject(new Error('文件上传失败，请确认对象存储已允许浏览器直传'))
    xhr.open('PUT', url)
    xhr.setRequestHeader('Content-Type', contentType)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve()
      else reject(new Error('文件上传失败'))
    }
    xhr.onerror = fail
    xhr.onabort = () => reject(new DOMException('已取消上传', 'AbortError'))
    signal.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(file)
  })
}
