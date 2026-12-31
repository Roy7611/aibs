import { useEffect, useState } from 'react'
import { Check, Copy, Plus, Save, Trash2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ProjectTemplateIcon } from '@/components/ProjectTemplateIcon'
import { createCustomTemplateDraft, OUTPUT_FORMAT_LABELS } from '@/lib/templates'
import type { ProjectOutputFormat, ProjectTemplate, ProjectTemplateIcon as TemplateIconName } from '@/types'

const ICON_OPTIONS: Array<{ value: TemplateIconName; label: string }> = [
  { value: 'briefcase', label: '商业' },
  { value: 'graduation', label: '学术' },
  { value: 'flask', label: '研究' },
  { value: 'product', label: '产品' },
  { value: 'presentation', label: '方案' },
  { value: 'lightbulb', label: '创意' },
  { value: 'file', label: '文档' },
]

interface ProjectTemplateManagerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  templates: ProjectTemplate[]
  onSave: (template: ProjectTemplate) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

function validOutline(outline: string): string {
  const lines = outline.split(/\r?\n/).filter((line) => line.trim())
  if (!lines.some((line) => /^#\s+[^#]/.test(line))) return '请使用一个“# 一级标题”作为成果文档名称。'
  if (!lines.some((line) => /^##\s+[^#]/.test(line))) return '请至少添加一个“## 二级目录”。'
  if (lines.some((line) => /^(?!#{1,2}\s)#{1,6}\s*/.test(line) || /^###/.test(line))) return '目录只支持 # 和 ## 两级标题。'
  return ''
}

export function ProjectTemplateManager({ open, onOpenChange, templates, onSave, onDelete }: ProjectTemplateManagerProps) {
  const [selectedId, setSelectedId] = useState('')
  const [draft, setDraft] = useState<ProjectTemplate | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    const selected = templates.find((template) => template.id === selectedId) || templates[0]
    setSelectedId(selected?.id || '')
    setDraft(selected ? { ...selected, outputFormats: [...selected.outputFormats], seatRoles: { ...(selected.seatRoles || {}) } } : null)
    setError('')
  }, [open])

  function selectTemplate(template: ProjectTemplate) {
    setSelectedId(template.id)
    setDraft({ ...template, outputFormats: [...template.outputFormats], seatRoles: { ...(template.seatRoles || {}) } })
    setError('')
  }

  function editCopy() {
    if (!draft) return
    const copy = createCustomTemplateDraft(draft)
    setSelectedId(copy.id)
    setDraft(copy)
    setError('')
  }

  function createNew() {
    const template = createCustomTemplateDraft()
    setSelectedId(template.id)
    setDraft(template)
    setError('')
  }

  function patch(next: Partial<ProjectTemplate>) {
    setDraft((current) => current ? { ...current, ...next } : current)
  }

  function toggleFormat(format: ProjectOutputFormat) {
    if (!draft) return
    const selected = draft.outputFormats.includes(format)
    patch({ outputFormats: selected ? draft.outputFormats.filter((item) => item !== format) : [...draft.outputFormats, format] })
  }

  async function save() {
    if (!draft || draft.builtIn) return
    if (!draft.name.trim()) return setError('请填写模板名称。')
    if (!draft.summary.trim()) return setError('请填写内容概要。')
    const outlineError = validOutline(draft.outline)
    if (outlineError) return setError(outlineError)
    if (!draft.outputFormats.length) return setError('请至少选择一种首选成果格式。')
    setSaving(true)
    setError('')
    try {
      const timestamp = new Date().toISOString()
      const saved = {
        ...draft,
        name: draft.name.trim(),
        summary: draft.summary.trim(),
        outline: draft.outline.trim(),
        seatRoles: Object.fromEntries(Object.entries(draft.seatRoles || {}).map(([seat, role]) => [seat, role.trim()]).filter(([, role]) => role)),
        createdAt: draft.createdAt || timestamp,
        updatedAt: timestamp,
        builtIn: false,
      }
      await onSave(saved)
      setDraft(saved)
      setSelectedId(saved.id)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!draft || draft.builtIn || !window.confirm(`删除自定义模板“${draft.name}”？已有项目保留原模板快照。`)) return
    setSaving(true)
    try {
      await onDelete(draft.id)
      const fallback = templates.find((template) => template.builtIn) || templates[0]
      if (fallback) selectTemplate(fallback)
    } finally {
      setSaving(false)
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="aibs-dialog template-manager-dialog" aria-label="项目模板管理">
      <DialogHeader><DialogTitle>项目模板</DialogTitle><DialogDescription>模板定义使用场景、成果目录、首选格式和席位角色。修改模板不会改变已经创建的项目。</DialogDescription></DialogHeader>
      <div className="template-manager-layout">
        <aside className="template-list" aria-label="模板列表">
          <button type="button" className="template-new-button" onClick={createNew}><Plus size={14} />新建自定义模板</button>
          {templates.map((template) => <button type="button" key={template.id} className={`template-list-item ${selectedId === template.id ? 'active' : ''}`} onClick={() => selectTemplate(template)}>
            <ProjectTemplateIcon name={template.icon} size={17} />
            <span><strong>{template.name}</strong><small>{template.builtIn ? '预设模板' : '自定义模板'}</small></span>
          </button>)}
        </aside>
        {draft && <div className="template-editor">
          <div className="template-editor-heading"><span className="template-preview-icon"><ProjectTemplateIcon name={draft.icon} size={22} /></span><div><strong>{draft.name || '未命名模板'}</strong><small>{draft.builtIn ? '预设模板只读，可复制后修改' : '自定义模板'}</small></div></div>
          <div className="template-form-grid">
            <label>模板名称<input aria-label="模板名称" disabled={draft.builtIn} maxLength={40} value={draft.name} onChange={(event) => patch({ name: event.target.value })} /></label>
            <label>图标<select aria-label="模板图标" disabled={draft.builtIn} value={draft.icon} onChange={(event) => patch({ icon: event.target.value as TemplateIconName })}>{ICON_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
          </div>
          <fieldset className="template-role-fields" disabled={draft.builtIn}>
            <legend>席位角色预设 <small>新建话题时自动带入，会中可调整</small></legend>
            <div>{['A', 'B', 'C'].map((seat) => <label key={seat}><span>席位 {seat}</span><input aria-label={`席位 ${seat} 角色预设`} maxLength={20} placeholder={seat === 'A' ? '例如：毒舌VC' : '可选角色'} value={draft.seatRoles?.[seat] || ''} onChange={(event) => patch({ seatRoles: { ...(draft.seatRoles || {}), [seat]: event.target.value } })} /></label>)}</div>
          </fieldset>
          <label className="template-field">内容概要<textarea aria-label="模板内容概要" disabled={draft.builtIn} rows={3} maxLength={300} value={draft.summary} onChange={(event) => patch({ summary: event.target.value })} /></label>
          <label className="template-field">二级 Markdown 目录<textarea className="template-outline-input" aria-label="模板二级 Markdown 目录" disabled={draft.builtIn} rows={11} spellCheck={false} value={draft.outline} onChange={(event) => patch({ outline: event.target.value })} /></label>
          <fieldset className="template-formats" disabled={draft.builtIn}><legend>首选成果格式</legend>{(Object.keys(OUTPUT_FORMAT_LABELS) as ProjectOutputFormat[]).map((format) => <label key={format}><input type="checkbox" aria-label={`成果格式 ${OUTPUT_FORMAT_LABELS[format]}`} checked={draft.outputFormats.includes(format)} onChange={() => toggleFormat(format)} />{OUTPUT_FORMAT_LABELS[format]}</label>)}</fieldset>
          {error && <p className="template-form-error" role="alert">{error}</p>}
        </div>}
      </div>
      <DialogFooter className="template-manager-footer">
        {draft && !draft.builtIn && <button type="button" className="template-delete-button" disabled={saving} onClick={() => void remove()}><Trash2 size={14} />删除模板</button>}
        <span className="template-footer-spacer" />
        {draft?.builtIn
          ? <button type="button" className="secondary-button" onClick={editCopy}><Copy size={14} />复制并编辑</button>
          : <button type="button" className="send-button" disabled={saving || !draft} onClick={() => void save()}>{saving ? <Check size={14} /> : <Save size={14} />}{saving ? '保存中…' : '保存模板'}</button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
