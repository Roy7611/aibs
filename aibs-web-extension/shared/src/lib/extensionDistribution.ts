export const EXTENSION_NAME = 'AI头脑风暴'

export type ExtensionStore = 'chrome' | 'edge'

/**
 * 审核通过后，将市场后台提供的真实商品页地址填到这里。
 * 网页与插件共用此配置；留空时不会渲染无效安装链接。
 */
export const EXTENSION_STORE_URLS: Record<ExtensionStore, string> = {
  chrome: '',
  edge: '',
}

const STORE_HOSTS: Record<ExtensionStore, string> = {
  chrome: 'chromewebstore.google.com',
  edge: 'microsoftedge.microsoft.com',
}

export function getPreferredExtensionStore(
  userAgent: string,
  urls: Record<ExtensionStore, string> = EXTENSION_STORE_URLS,
): { store: ExtensionStore; url: string } | null {
  const store: ExtensionStore = /Edg\//.test(userAgent) ? 'edge' : 'chrome'
  const fallback: ExtensionStore = store === 'edge' ? 'chrome' : 'edge'

  for (const candidate of [store, fallback]) {
    const value = urls[candidate].trim()
    if (!value) continue
    try {
      const url = new URL(value)
      if (url.protocol === 'https:' && url.hostname === STORE_HOSTS[candidate]) {
        return { store: candidate, url: url.toString() }
      }
    } catch {
      // 未配置或地址无效时显示真实状态，不提供虚假安装入口。
    }
  }
  return null
}
