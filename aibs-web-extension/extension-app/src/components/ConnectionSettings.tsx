import { useEffect, useState } from 'react'
import { Check, ChevronRight, KeyRound, MonitorUp, ShieldCheck } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { isWebProviderReady, type WebProviderConfigs } from '@/lib/webAI'
import type { AgentDefinition, AgentId } from '@/types'

interface ConnectionSettingsProps {
  open: boolean
  configs: WebProviderConfigs
  agents: Record<AgentId, AgentDefinition>
  icons: Record<AgentId, string>
  agentIds: AgentId[]
  onOpenChange: (open: boolean) => void
  onSave: (configs: WebProviderConfigs) => void
}

export function ConnectionSettings({ open, configs, agents, icons, agentIds, onOpenChange, onSave }: ConnectionSettingsProps) {
  const [drafts, setDrafts] = useState<WebProviderConfigs>(configs)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setDrafts(structuredClone(configs))
    setError('')
  }, [open, configs])

  function update(id: AgentId, field: keyof WebProviderConfigs[AgentId], value: string) {
    setDrafts((current) => ({ ...current, [id]: { ...current[id], [field]: value } }))
    setError('')
  }

  function save() {
    for (const id of agentIds) {
      const config = drafts[id]
      if (config.mode !== 'api') continue
      if (!config.endpoint.trim() || !config.model.trim() || !config.apiKey.trim()) {
        setError(`请完整填写 ${agents[id].model} 的接口地址、模型和 API Key，或切换为手动模式。`)
        return
      }
      try {
        const url = new URL(config.endpoint)
        if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error()
      } catch {
        setError(`${agents[id].model} 的接口地址不是有效的 HTTP(S) URL。`)
        return
      }
    }
    onSave(drafts)
  }

  const configuredCount = agentIds.filter((id) => isWebProviderReady(drafts[id])).length

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="aibs-dialog connection-dialog">
        <DialogHeader>
          <DialogTitle>模型连接</DialogTitle>
          <DialogDescription>纯网页模式直接从浏览器调用模型 API，无需扩展、Node 服务或中转服务器。未配置的席位可用手动模式收集回答。</DialogDescription>
        </DialogHeader>
        <div className="connection-overview">
          <span><MonitorUp size={16} />已配置 {configuredCount} 个 API 席位</span>
          <span><ShieldCheck size={16} />密钥仅保存在当前浏览器</span>
        </div>
        <div className="connection-list">
          {agentIds.map((id) => {
            const config = drafts[id]
            const ready = isWebProviderReady(config)
            return (
              <details className="connection-item" key={id} open={id === 'deepseek' || id === 'kimi'}>
                <summary>
                  <img src={icons[id]} alt="" />
                  <span><strong>{agents[id].model}</strong><small>{config.mode === 'manual' ? '手动录入' : ready ? `${config.model} · 已配置` : 'API · 待配置'}</small></span>
                  <span className={`connection-state ${ready ? 'ready' : ''}`}>{config.mode === 'manual' ? '手动' : ready ? '直连' : '待配置'}</span>
                  <ChevronRight size={15} />
                </summary>
                <div className="connection-fields">
                  <label>回答方式
                    <select aria-label={`${agents[id].model} 回答方式`} value={config.mode} onChange={(event) => update(id, 'mode', event.target.value)}>
                      <option value="manual">手动模式：原网页对话后粘贴</option>
                      <option value="api">API 模式：浏览器直接请求</option>
                    </select>
                  </label>
                  {config.mode === 'api' && <>
                    <label>接口协议
                      <select aria-label={`${agents[id].model} 接口协议`} value={config.protocol} onChange={(event) => update(id, 'protocol', event.target.value)}>
                        <option value="openai">OpenAI Chat Completions 兼容</option>
                        <option value="anthropic">Anthropic Messages</option>
                      </select>
                    </label>
                    <label className="connection-wide">接口地址
                      <input aria-label={`${agents[id].model} 接口地址`} value={config.endpoint} placeholder="https://…/chat/completions" autoComplete="off" spellCheck={false} onChange={(event) => update(id, 'endpoint', event.target.value)} />
                    </label>
                    <label>模型 ID
                      <input aria-label={`${agents[id].model} 模型 ID`} value={config.model} placeholder="模型名称或部署 ID" autoComplete="off" spellCheck={false} onChange={(event) => update(id, 'model', event.target.value)} />
                    </label>
                    <label>API Key
                      <input aria-label={`${agents[id].model} API Key`} type="password" value={config.apiKey} placeholder="仅保存到 localStorage" autoComplete="new-password" spellCheck={false} onChange={(event) => update(id, 'apiKey', event.target.value)} />
                    </label>
                  </>}
                  {config.mode === 'manual' && <p className="connection-manual-hint"><KeyRound size={14} />发送后会保留问题与席位位置；打开原网页对话，再在对应卡片中录入回答。</p>}
                </div>
              </details>
            )
          })}
        </div>
        <p className="connection-privacy">密钥不会写入 IndexedDB 或 JSON 备份。浏览器脚本可读取本地密钥，请使用限额可控的专用 Key；API 是否允许跨域由服务商决定。</p>
        {error && <p className="connection-error" role="alert">{error}</p>}
        <DialogFooter>
          <button type="button" className="secondary-button" onClick={() => onOpenChange(false)}>取消</button>
          <button type="button" className="send-button" onClick={save}><Check size={16} />保存连接设置</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
