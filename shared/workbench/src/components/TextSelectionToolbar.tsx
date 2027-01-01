import { BookOpen, CircleHelp, GitBranch, MessageSquarePlus, MessageSquareQuote, NotebookPen, SearchCheck, ThumbsDown, ThumbsUp } from 'lucide-react'
import type { AnswerSelection, QuoteToolAction } from '@/lib/textSelection'

export function TextSelectionToolbar({ selection, onChoose, allowDeepen = true }: { selection: AnswerSelection | null; onChoose: (action: QuoteToolAction) => void; allowDeepen?: boolean }) {
  if (!selection) return null
  return <>
    <div className="selection-highlight-layer" aria-hidden="true">
      {selection.rects.map((rect, index) => <span className="selection-highlight" key={`${rect.top}-${rect.left}-${index}`} style={rect} />)}
    </div>
    <div className="selection-toolbar" role="toolbar" aria-label="选中文字操作" style={{ top: selection.top, left: selection.left }} onMouseDown={(event) => event.preventDefault()}>
      <button type="button" onClick={() => onChoose('quote')}><MessageSquareQuote size={14} />添加到对话框</button>
      <button type="button" className="branch" title="以选中原文创建子话题，不立即调用 AI" onClick={() => onChoose('branch')}><GitBranch size={14} />开新话题</button>
      <span className="selection-toolbar-divider" aria-hidden="true" />
      <button type="button" className="agree" onClick={() => onChoose('agree')}><ThumbsUp size={14} />赞同</button>
      <button type="button" className="disagree" onClick={() => onChoose('disagree')}><ThumbsDown size={14} />反对</button>
      <button type="button" className="challenge" onClick={() => onChoose('challenge')}><CircleHelp size={14} />质疑</button>
      <button type="button" onClick={() => onChoose('note')}><NotebookPen size={14} />批注</button>
      {allowDeepen && <>
        <span className="selection-toolbar-divider" aria-hidden="true" />
        <button type="button" className="deepen" title="立即要求当前席位进一步展开，结果追加到本卡片" onClick={() => onChoose('followup')}><MessageSquarePlus size={14} />追问</button>
        <button type="button" className="deepen" title="立即要求当前席位解释选中内容，结果追加到本卡片" onClick={() => onChoose('explain')}><BookOpen size={14} />解释</button>
        <button type="button" className="deepen" title="立即要求当前席位搜索并核验出处，结果追加到本卡片" onClick={() => onChoose('verify')}><SearchCheck size={14} />求证</button>
      </>}
    </div>
  </>
}
