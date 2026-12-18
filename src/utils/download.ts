export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/**
 * 签名链接带 attachment。放进隐藏框架里下载，当前页不会被带走，也不另开一个空白标签。
 */
export function openSignedDownload(url: string) {
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.src = url
  document.body.appendChild(frame)
  window.setTimeout(() => frame.remove(), 120000)
}
