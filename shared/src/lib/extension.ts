import type { AttachmentPayload, ExtensionResult } from '@/types'

export const isExtension = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.sendMessage)

export async function sendExtensionMessage(type: string, payload: Record<string, unknown> = {}): Promise<ExtensionResult> {
  if (!isExtension) return { ok: false, error: '当前是界面预览模式。' }
  return chrome.runtime.sendMessage({ type, ...payload }) as Promise<ExtensionResult>
}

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
