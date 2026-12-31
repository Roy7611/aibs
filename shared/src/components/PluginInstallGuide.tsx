import { useState } from 'react'
import { Check, Copy, Download, Puzzle } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EXTENSION_NAME, getPreferredExtensionStore } from '@/lib/extensionDistribution'

const BUILD_COMMAND = 'npm run build:extension'

export function PluginInstallGuide({ open, onOpenChange, onContinue }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onContinue: () => void
}) {
  const [copied, setCopied] = useState(false)
  const store = getPreferredExtensionStore(window.navigator.userAgent)

  async function copyCommand() {
    await navigator.clipboard.writeText(BUILD_COMMAND)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="aibs-dialog plugin-guide-dialog">
        <DialogHeader>
          <DialogTitle><Puzzle size={20} />安装 {EXTENSION_NAME}</DialogTitle>
          <DialogDescription>插件直接复用你已经登录的 AI 原网页，自动提问并抓回回答。无需 API Key，也不用在多个版本里重复配置。</DialogDescription>
        </DialogHeader>

        {store ? <div className="plugin-store-install">
          <a className="send-button plugin-store-button" href={store.url} target="_blank" rel="noreferrer">
            <Download size={17} />前往{store.store === 'edge' ? ' Edge 加载项' : ' Chrome 应用商店'}安装
          </a>
          <p>在市场页面确认安装后，刷新 AI 原网页，再点击浏览器工具栏中的 <strong>{EXTENSION_NAME}</strong> 图标。</p>
        </div> : <div className="plugin-store-install" role="status">
          <button type="button" className="send-button plugin-store-button" disabled title="取得真实市场商品页地址后自动开放">
            <Download size={17} />市场安装（尚未上架）
          </button>
          <p><strong>{EXTENSION_NAME}</strong> 尚未发布到扩展市场。上架前可使用下面的本地方式测试，不会跳转到无效页面。</p>
        </div>}

        <details className="plugin-local-install">
          <summary>本地开发者安装</summary>
          <ol className="plugin-guide-steps">
            <li><span>1</span><div><strong>生成插件</strong><p>在项目目录执行下面的命令：</p><div className="plugin-guide-command"><code>{BUILD_COMMAND}</code><button type="button" onClick={() => void copyCommand()} aria-label="复制插件构建命令">{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? '已复制' : '复制'}</button></div></div></li>
            <li><span>2</span><div><strong>加载插件</strong><p>打开 <code>edge://extensions</code> 或 <code>chrome://extensions</code>，开启“开发人员模式”，点击“加载已解压的扩展”，选择项目中的 <code>dist-extension</code> 文件夹。</p></div></li>
            <li><span>3</span><div><strong>打开完整工作台</strong><p>刷新 AI 原网页，然后点击浏览器工具栏中的 <strong>{EXTENSION_NAME}</strong> 图标。需要登录时再登录或注册；能匿名提问的页面无需登录。</p></div></li>
          </ol>
        </details>

        <p className="plugin-guide-note">浏览器会要求你确认安装，网页不能替你静默安装。安装后建议使用插件中的完整工作台。</p>
        <DialogFooter>
          <button type="button" className="secondary-button" onClick={onContinue}>仍使用纯网页</button>
          <button type="button" className="send-button" onClick={onContinue}><Check size={16} />我知道了</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
