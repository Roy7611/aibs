import type { AttachmentPayload, ExtensionResult } from '@/types'

type ElectronBridge = {
  request: (message: Record<string, unknown>) => Promise<ExtensionResult>
  onMessage: (callback: (message: unknown) => void) => () => void
}

declare global {
  interface Window {
    aibsElectron?: ElectronBridge
  }
}

function electronBridge(): ElectronBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.aibsElectron
}

export const isElectron = typeof window !== 'undefined' && Boolean(window.aibsElectron)
export const isExtension = isElectron || (typeof chrome !== 'undefined' && Boolean(chrome.runtime?.sendMessage))

export async function sendExtensionMessage(type: string, payload: Record<string, unknown> = {}): Promise<ExtensionResult> {
  const electron = electronBridge()
  if (electron) {
    try {
      return await electron.request({ type, ...payload })
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return { ok: false, error: '当前是界面预览模式。' }
  }
  return chrome.runtime.sendMessage({ type, ...payload }) as Promise<ExtensionResult>
}

export function subscribeExtensionMessages<T>(callback: (message: T) => void): () => void {
  const electron = electronBridge()
  if (electron) return electron.onMessage((message) => callback(message as T))
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return () => {}
  const listener = (message: unknown) => callback(message as T)
  chrome.runtime.onMessage.addListener(listener)
  return () => chrome.runtime.onMessage.removeListener(listener)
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
