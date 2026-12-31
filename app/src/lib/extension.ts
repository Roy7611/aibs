import type { AttachmentPayload } from '@/types'

export function fileToPayload(file: File): Promise<AttachmentPayload> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`无法读取文件：${file.name}`))
    reader.onload = () => {
      const result = String(reader.result || '')
      resolve({
        name: file.name,
        type: file.type || 'application/octet-stream',
        size: file.size,
        data: result.slice(result.indexOf(',') + 1),
      })
    }
    reader.readAsDataURL(file)
  })
}
