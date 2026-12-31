import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { MinutesMarkdownEditor } from '@/components/MinutesMarkdownEditor'
import { createEmptyTopicMinutes } from '@/lib/minutes'
import type { DebateSide, TopicMinutes } from '@/types'

function cloneMinutes(minutes?: TopicMinutes): TopicMinutes {
  return JSON.parse(JSON.stringify(minutes || createEmptyTopicMinutes())) as TopicMinutes
}

interface TopicMinutesPanelProps {
  topicId: string
  topicTitle: string
  minutes?: TopicMinutes
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (minutes: TopicMinutes) => Promise<void>
  seatSides?: Record<string, DebateSide>
  showSides?: boolean
}

export function TopicMinutesPanel({ topicId, topicTitle, minutes, open, onOpenChange, onSave, seatSides, showSides }: TopicMinutesPanelProps) {
  const [draft, setDraft] = useState<TopicMinutes>(() => cloneMinutes(minutes))
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setDraft(cloneMinutes(minutes))
    setDirty(false)
  }, [open, topicId])

  useEffect(() => {
    if (open && !dirty) setDraft(cloneMinutes(minutes))
  }, [open, topicId, minutes, dirty])

  async function save() {
    setSaving(true)
    try {
      await onSave({ ...draft, updatedAt: new Date().toISOString() })
      setDirty(false)
    } finally {
      setSaving(false)
    }
  }

  return <Sheet open={open} onOpenChange={(nextOpen) => {
    if (!nextOpen && dirty && !window.confirm('会议纪要还有未保存的修改，确定关闭并放弃这些修改吗？')) return
    onOpenChange(nextOpen)
  }}>
    <SheetContent side="right" className="topic-minutes-sheet" aria-label="议题会议纪要">
      <SheetHeader className="topic-minutes-header">
        <SheetTitle>会议纪要</SheetTitle>
        <SheetDescription>{topicTitle}</SheetDescription>
      </SheetHeader>
      <div className="topic-minutes-body">
        <section className="minutes-section minutes-summary-section" aria-labelledby="minutes-summary-heading">
          <div className="minutes-section-heading"><div><h3 id="minutes-summary-heading">纪要正文</h3></div></div>
          <MinutesMarkdownEditor key={topicId} value={draft.summary} onChange={(summary) => {
            setDraft({ ...draft, summary, summaryEdited: true })
            setDirty(true)
          }} seatSides={seatSides} showSides={showSides} />
        </section>
      </div>
      <SheetFooter className="topic-minutes-footer">
        <span>{dirty ? '有未保存的修改' : draft.updatedAt ? `本地已保存 · ${new Date(draft.updatedAt).toLocaleString('zh-CN')}` : '尚未保存纪要'}</span>
        <button type="button" className="send-button" disabled={!dirty || saving} onClick={() => void save()}><Save size={15} />{saving ? '保存中…' : '保存纪要'}</button>
      </SheetFooter>
    </SheetContent>
  </Sheet>
}
