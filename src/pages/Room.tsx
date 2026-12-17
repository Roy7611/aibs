import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clipboard,
  Copy,
  Download,
  Link2,
  ListChecks,
  LoaderCircle,
  MessagesSquare,
  Play,
  Scale,
  Send,
  Sparkles,
  Users,
} from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { Brand } from '@/pages/Home'
import { useBrainstormRoom } from '@/hooks/useBrainstormRoom'
import {
  AI_PARTICIPANTS,
  buildConclusion,
  buildConclusionMarkdown,
  buildRoundMessages,
  formatTime,
  getShareUrl,
} from '@/lib/brainstorm'
import type { BrainstormRoom } from '@/types/brainstorm'

async function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  document.execCommand('copy')
  textarea.remove()
}

function Avatar({ name, kind }: { name: string; kind: 'human' | 'ai' | 'system' }) {
  const label = kind === 'ai' ? name.slice(0, 1) : name.trim().slice(0, 1)
  return <span className={`avatar avatar-${kind}`} aria-hidden="true">{label}</span>
}

function RoomNotFound({ message }: { message?: string }) {
  const navigate = useNavigate()
  return (
    <div className="state-page">
      <Brand />
      <main className="state-panel">
        <MessagesSquare size={32} />
        <h1>暂时无法加入这场脑暴</h1>
        <p>{message ?? '没有找到这场脑暴，请向主持人确认邀请链接。'}</p>
        <button className="primary-button" onClick={() => navigate('/')}>
          返回首页<ArrowRight size={18} />
        </button>
      </main>
    </div>
  )
}

function LoadingRoom() {
  return (
    <div className="state-page">
      <Brand />
      <main className="state-panel">
        <LoaderCircle size={32} className="spin" />
        <h1>正在连接主持人</h1>
        <p>正在通过局域网信令建立 WebRTC P2P 连接…</p>
      </main>
    </div>
  )
}

function JoinRoom({ room, onJoin }: { room: BrainstormRoom; onJoin: (name: string) => void }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim()) {
      setError('请输入你的称呼。')
      return
    }
    onJoin(name.trim())
  }
  return (
    <div className="join-page">
      <header className="join-header"><Brand /></header>
      <main className="join-panel">
        <span className="join-kicker"><Link2 size={16} />你收到一场脑暴邀请</span>
        <h1>{room.topic}</h1>
        {room.context && <p className="join-context">{room.context}</p>}
        <p className="join-host">{room.hostName} 邀请你一起拆解问题、讨论方案。</p>
        <form onSubmit={submit} noValidate>
          <label className="field-label" htmlFor="join-name">你的称呼</label>
          <input
            id="join-name"
            value={name}
            onChange={(event) => { setName(event.target.value); setError('') }}
            placeholder="输入称呼即可加入"
            maxLength={20}
            autoFocus
          />
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button" type="submit">
            加入脑暴<ArrowRight size={18} />
          </button>
        </form>
        <p className="join-note">无需注册或下载。当前为本地交互原型。</p>
      </main>
    </div>
  )
}

export default function Room() {
  const { roomId = '' } = useParams()
  const navigate = useNavigate()
  const {
    room,
    clientId,
    status,
    connectionError,
    isHost,
    updateRoom,
    joinRoom,
    sendHumanMessage,
  } = useBrainstormRoom(roomId)
  const [activeView, setActiveView] = useState<'discussion' | 'conclusion'>('discussion')
  const [draft, setDraft] = useState('')
  const [isRunning, setIsRunning] = useState(false)
  const [copied, setCopied] = useState<'invite' | 'conclusion' | null>(null)
  const [shareOrigin, setShareOrigin] = useState(window.location.origin)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const runTokenRef = useRef(0)

  useEffect(() => () => { runTokenRef.current += 1 }, [])

  useEffect(() => {
    if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) return
    fetch('/api/network-info')
      .then((response) => response.json())
      .then((data: { port: number; addresses: { address: string }[] }) => {
        const address = data.addresses[0]?.address
        if (address) setShareOrigin(`${window.location.protocol}//${address}:${data.port}`)
      })
      .catch(() => setShareOrigin(window.location.origin))
  }, [])

  useEffect(() => {
    if (activeView === 'discussion') {
      messagesEndRef.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [room?.messages.length, activeView])

  if (!room) {
    return status === 'error' ? <RoomNotFound message={connectionError} /> : <LoadingRoom />
  }

  const currentParticipant = room.participants.find((participant) => participant.id === clientId)
  if (!isHost && (status === 'preview' || !currentParticipant)) {
    return <JoinRoom room={room} onJoin={joinRoom} />
  }
  const humans = room.participants.filter((participant) => participant.kind === 'human')

  const copyInvite = async () => {
    await copyText(getShareUrl(room.id, shareOrigin))
    setCopied('invite')
    window.setTimeout(() => setCopied(null), 1600)
  }

  const sendMessage = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!draft.trim() || !currentParticipant) return
    sendHumanMessage(draft.trim())
    setDraft('')
  }

  const runRound = async () => {
    if (!isHost || isRunning) return
    const runToken = ++runTokenRef.current
    setIsRunning(true)
    const messages = buildRoundMessages(room)
    for (const message of messages) {
      await new Promise((resolve) => window.setTimeout(resolve, 620))
      if (runTokenRef.current !== runToken) return
      updateRoom((current) => ({ ...current, messages: [...current.messages, message] }))
    }
    updateRoom((current) => ({ ...current, round: current.round + 1 }))
    setIsRunning(false)
  }

  const generateConclusion = () => {
    updateRoom((current) => ({ ...current, conclusion: buildConclusion(current) }))
    setActiveView('conclusion')
  }

  const copyConclusion = async () => {
    await copyText(buildConclusionMarkdown(room))
    setCopied('conclusion')
    window.setTimeout(() => setCopied(null), 1600)
  }

  const downloadConclusion = () => {
    const blob = new Blob([buildConclusionMarkdown(room)], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `AI脑暴-${room.id}.md`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="room-shell">
      <header className="room-header">
        <div className="room-header-left">
          <button className="icon-button" onClick={() => navigate('/')} aria-label="返回首页">
            <ArrowLeft size={20} />
          </button>
          <Brand />
        </div>
        <div className="room-header-actions">
          <span className="prototype-label">原型演示</span>
          <button className="secondary-button invite-button" onClick={copyInvite}>
            {copied === 'invite' ? <Check size={17} /> : <Link2 size={17} />}
            {copied === 'invite' ? '链接已复制' : '复制邀请链接'}
          </button>
        </div>
      </header>

      <main className="room-main">
        {connectionError && <div className="connection-warning" role="alert">{connectionError}</div>}
        <section className="topic-block">
          <span className="section-label">当前议题</span>
          <h1>{room.topic}</h1>
          {room.context && <p>{room.context}</p>}
          <div className="topic-meta">
            <span><Users size={16} />{humans.length} 位参会人</span>
            <span><Sparkles size={16} />2 个 AI 席位</span>
            <span>已进行 {room.round} 轮讨论</span>
            <span className="p2p-status"><i />{isHost ? '主持人 P2P 中枢' : 'P2P 已连接'}</span>
          </div>
        </section>

        <div className="view-tabs" role="tablist" aria-label="脑暴内容">
          <button
            role="tab"
            aria-selected={activeView === 'discussion'}
            className={activeView === 'discussion' ? 'view-tab active' : 'view-tab'}
            onClick={() => setActiveView('discussion')}
          >
            <MessagesSquare size={18} />讨论过程
          </button>
          <button
            role="tab"
            aria-selected={activeView === 'conclusion'}
            className={activeView === 'conclusion' ? 'view-tab active' : 'view-tab'}
            onClick={() => setActiveView('conclusion')}
          >
            <Clipboard size={18} />行动结论
            {room.conclusion && <span className="tab-dot" aria-label="已有结论" />}
          </button>
        </div>

        <div className="workspace-grid">
          <section className="workspace-panel">
            {activeView === 'discussion' ? (
              <div className="discussion-view" role="tabpanel">
                <div className="demo-notice">
                  <Sparkles size={16} />
                  <span>以下为本地生成的演示讨论，用于验证流程，不代表真实模型回答。</span>
                </div>
                <div className="message-list" aria-live="polite">
                  {room.messages.map((message) => {
                    if (message.kind === 'system') {
                      return <div className="system-message" key={message.id}>{message.text}</div>
                    }
                    const isOwn = message.senderId === clientId
                    const sender = room.participants.find((participant) => participant.id === message.senderId)
                    return (
                      <article className={`message-row ${isOwn ? 'own' : ''}`} key={message.id}>
                        {!isOwn && <Avatar name={message.senderName} kind={message.kind} />}
                        <div className="message-content">
                          <div className="message-meta">
                            <strong>{message.senderName}</strong>
                            {sender && <span>{sender.role}</span>}
                            <time>{formatTime(message.createdAt)}</time>
                          </div>
                          <p className={`message-bubble ${message.kind === 'ai' ? 'ai-bubble' : ''}`}>
                            {message.text}
                          </p>
                        </div>
                        {isOwn && <Avatar name={message.senderName} kind="human" />}
                      </article>
                    )
                  })}
                  {isRunning && (
                    <div className="thinking-row">
                      <LoaderCircle size={17} className="spin" />AI 正在整理下一个观点…
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <div className="discussion-actions">
                  {room.round === 0 && !isRunning && isHost && (
                    <button className="primary-button" onClick={runRound}>
                      <Play size={18} />开始 AI 讨论
                    </button>
                  )}
                  {room.round === 0 && !isRunning && !isHost && (
                    <p className="waiting-note">等待主持人开始 AI 讨论，你也可以先发表观点。</p>
                  )}
                  {room.round > 0 && isHost && (
                    <>
                      <button className="secondary-button" onClick={runRound} disabled={isRunning}>
                        {isRunning ? <LoaderCircle size={17} className="spin" /> : <Play size={17} />}
                        {isRunning ? '讨论中' : '再来一轮'}
                      </button>
                      <button className="primary-button" onClick={generateConclusion} disabled={isRunning}>
                        生成行动结论<ArrowRight size={18} />
                      </button>
                    </>
                  )}
                </div>

                <form className="message-composer" onSubmit={sendMessage}>
                  <label htmlFor="message-input" className="sr-only">发表你的观点</label>
                  <textarea
                    id="message-input"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault()
                        event.currentTarget.form?.requestSubmit()
                      }
                    }}
                    placeholder="补充背景、提出异议，或告诉 AI 你更关心什么…"
                    rows={2}
                    maxLength={500}
                  />
                  <button className="send-button" type="submit" disabled={!draft.trim()} aria-label="发送观点">
                    <Send size={19} />
                  </button>
                </form>
                <p className="composer-hint">Enter 发送 · Shift + Enter 换行</p>
              </div>
            ) : (
              <div className="conclusion-view" role="tabpanel">
                {!room.conclusion ? (
                  <div className="empty-conclusion">
                    <Clipboard size={32} />
                    <h2>行动结论还没有生成</h2>
                    <p>完成至少一轮讨论后，由主持人将观点收敛为候选方向、分歧和下一步。</p>
                    <button className="secondary-button" onClick={() => setActiveView('discussion')}>
                      返回讨论<ArrowRight size={17} />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="conclusion-heading">
                      <div>
                        <span className="section-label">本场脑暴结论</span>
                        <h2>从讨论，走向一次<span className="mobile-only"><br /></span>可验证的行动</h2>
                      </div>
                      <span className={`decision-status ${room.decisionStatus}`}>
                        {room.decisionStatus === 'decided' ? '已决断 · 待验证' : '待讨论与验证'}
                      </span>
                    </div>
                    <div className="conclusion-caution">演示内容仅供流程体验，正式结论需要主持人确认。</div>
                    <section className="conclusion-section">
                      <h3><Sparkles size={19} />候选方向</h3>
                      <ul>{room.conclusion.options.map((item) => <li key={item}>{item}</li>)}</ul>
                    </section>
                    <section className="conclusion-section">
                      <h3><Scale size={19} />需要验证的分歧</h3>
                      <ul>{room.conclusion.tensions.map((item) => <li key={item}>{item}</li>)}</ul>
                    </section>
                    <section className="conclusion-section action-section">
                      <h3><ListChecks size={19} />下一步</h3>
                      <ol>{room.conclusion.actions.map((item) => <li key={item}>{item}</li>)}</ol>
                    </section>
                    <div className="decision-bar">
                      <div>
                        <strong>结论由人裁决，不由 AI 宣布。</strong>
                        <span>确认方向后，仍要通过执行结果完成验证。</span>
                      </div>
                      {room.decisionStatus === 'pending' && (
                        <button
                          className="primary-button"
                          onClick={() => updateRoom((current) => ({ ...current, decisionStatus: 'decided' }))}
                        >
                          <Check size={17} />标记为已决断
                        </button>
                      )}
                    </div>
                    <div className="conclusion-actions">
                      <button className="secondary-button" onClick={() => setActiveView('discussion')}>
                        <MessagesSquare size={17} />回到讨论
                      </button>
                      <button className="secondary-button" onClick={copyConclusion}>
                        {copied === 'conclusion' ? <Check size={17} /> : <Copy size={17} />}
                        {copied === 'conclusion' ? '已复制' : '复制结论'}
                      </button>
                      <button className="secondary-button" onClick={downloadConclusion}>
                        <Download size={17} />下载 Markdown
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          <aside className="room-sidebar">
            <section className="sidebar-section invite-section">
              <h2><Link2 size={18} />邀请伙伴</h2>
              <p>复制 URL 发到微信，对方打开即可加入。</p>
              <button className="invite-url" onClick={copyInvite} title={getShareUrl(room.id, shareOrigin)}>
                <span>{getShareUrl(room.id, shareOrigin)}</span>
                {copied === 'invite' ? <Check size={17} /> : <Copy size={17} />}
              </button>
            </section>
            <section className="sidebar-section">
              <h2><Users size={18} />参会席位</h2>
              <div className="participant-list">
                {room.participants.map((participant) => (
                  <div className="participant" key={participant.id}>
                    <Avatar name={participant.name} kind={participant.kind} />
                    <div><strong>{participant.name}</strong><span>{participant.role}</span></div>
                    {participant.id === clientId && <small>你</small>}
                  </div>
                ))}
              </div>
            </section>
            <section className="sidebar-section principle-section">
              <h2><Scale size={18} />本场讨论原则</h2>
              <p>AI 提供不同视角，人负责补充事实、作出决断，并用实践验证结论。</p>
            </section>
            <div className="ai-seat-note">
              {AI_PARTICIPANTS.map((participant) => (
                <span key={participant.id}>{participant.name} · {participant.role}</span>
              ))}
            </div>
          </aside>
        </div>
      </main>
    </div>
  )
}
