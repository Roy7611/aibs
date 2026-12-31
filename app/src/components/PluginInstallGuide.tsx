import { useState } from 'react'
import { Check, Copy, Puzzle } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const BUILD_COMMAND = 'npm run build:extension'

export function PluginInstallGuide({ open, onOpenChange, onContinue }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onContinue: () => void
}) {
  const [copied, setCopied] = useState(false)

  async function copyCommand() {
    await navigator.clipboard.writeText(BUILD_COMMAND)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="aibs-dialog plugin-guide-dialog">
        <DialogHeader>
          <DialogTitle><Puzzle size={20} />先安装完整浏览器插件</DialogTitle>
          <DialogDescription>插件直接复用你已经登录的 AI 原网页，自动提问并抓回回答。无需 API Key，也不用在多个版本里重复配置。</DialogDescription>
        </DialogHeader>
        <ol className="plugin-guide-steps">
          <li><span>1</span><div><strong>生成插件</strong><p>在项目目录执行下面的命令：</p><div className="plugin-guide-command"><code>{BUILD_COMMAND}</code><button type="button" onClick={() => void copyCommand()} aria-label="复制插件构建命令">{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? '已复制' : '复制'}</button></div></div></li>
          <li><span>2</span><div><strong>加载插件</strong><p>打开 <code>edge://extensions</code> 或 <code>chrome://extensions</code>，开启“开发人员模式”，点击“加载已解压的扩展”，选择项目中的 <code>dist-extension</code> 文件夹。</p></div></li>
          <li><span>3</span><div><strong>打开完整工作台</strong><p>刷新 AI 原网页，然后点击浏览器工具栏中的“AI头脑风暴”插件图标。需要登录时再登录或注册；能匿名提问的页面无需登录。</p></div></li>
        </ol>
        <p className="plugin-guide-note">浏览器会要求你确认安装，网页不能替你静默安装。安装后建议使用插件中的完整工作台。</p>
        <DialogFooter>
          <button type="button" className="secondary-button" onClick={onContinue}>仍使用纯网页</button>
          <button type="button" className="send-button" onClick={onContinue}><Check size={16} />我知道了</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
