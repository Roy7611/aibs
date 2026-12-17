import { useState } from 'react'
import { ArrowRight, Check, Link2, MessagesSquare, Sparkles, Users } from 'lucide-react'
import { useNavigate } from 'react-router'
import { createRoom } from '@/lib/brainstorm'

export function Brand() {
  return (
    <div className="brand" aria-label="AI脑暴">
      <span className="brand-mark" aria-hidden="true">
        <MessagesSquare size={22} strokeWidth={2.2} />
      </span>
      <span className="brand-name">AI脑暴</span>
      <span className="brand-tag">验证版</span>
    </div>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const [topic, setTopic] = useState('')
  const [context, setContext] = useState('')
  const [hostName, setHostName] = useState('')
  const [error, setError] = useState('')

  const fillExample = () => {
    setTopic('是否应该在研发项目中引入多 AI 评审？')
    setContext('团队 8 人，研发周期紧。希望减少方案返工，但不能明显增加评审成本。')
    setHostName('主持人')
    setError('')
  }

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!topic.trim()) {
      setError('先写下这次想讨论的真实问题。')
      return
    }
    if (!hostName.trim()) {
      setError('请填写你的称呼，参会人需要知道谁发起了讨论。')
      return
    }
    const room = createRoom(topic, context, hostName)
    navigate(`/room/${room.id}`)
  }

  return (
    <div className="home-shell">
      <header className="home-header">
        <Brand />
        <span className="header-note">无需下载 · 打开 URL 即可参会</span>
      </header>

      <main className="home-main">
        <section className="home-intro">
          <div className="intro-symbol" aria-hidden="true">
            <Sparkles size={26} />
          </div>
          <h1>把一个难题，<br />开成一场<span className="mobile-only"><br /></span>有结论的脑暴。</h1>
          <p className="intro-copy">
            人和两个 AI 一起拆解问题、呈现分歧，最后收敛为可以验证的下一步。
          </p>
          <div className="intro-points" aria-label="产品特点">
            <span><Users size={17} />多人 URL 参会</span>
            <span><MessagesSquare size={17} />双 AI 不同视角</span>
            <span><Check size={17} />一页行动结论</span>
          </div>
          <p className="intro-footnote">面向研发团队的轻量研讨工具</p>
        </section>

        <section className="create-panel" aria-labelledby="create-title">
          <div className="panel-heading">
            <span className="panel-step">发起一场新脑暴</span>
            <h2 id="create-title">现在最想解决什么问题？</h2>
            <p>不用整理得很完整，讨论会帮助你逐步聚焦。</p>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <label className="field-label" htmlFor="topic">讨论议题</label>
            <textarea
              id="topic"
              value={topic}
              onChange={(event) => { setTopic(event.target.value); setError('') }}
              placeholder="例如：我们应该自研，还是接入现成平台？"
              rows={3}
              maxLength={160}
              autoFocus
            />
            <div className="field-meta">
              <button type="button" className="text-button" onClick={fillExample}>填入示例</button>
              <span>{topic.length}/160</span>
            </div>

            <label className="field-label" htmlFor="context">背景与约束 <span>选填</span></label>
            <textarea
              id="context"
              value={context}
              onChange={(event) => setContext(event.target.value)}
              placeholder="团队情况、时间、预算，或不能突破的条件"
              rows={3}
              maxLength={400}
            />

            <label className="field-label" htmlFor="hostName">你的称呼</label>
            <input
              id="hostName"
              value={hostName}
              onChange={(event) => { setHostName(event.target.value); setError('') }}
              placeholder="例如：陈晨"
              maxLength={20}
            />

            {error && <p className="form-error" role="alert">{error}</p>}

            <button className="primary-button create-button" type="submit">
              发起脑暴
              <ArrowRight size={19} />
            </button>
          </form>

          <div className="invite-explainer">
            <Link2 size={17} />
            <span>创建后复制链接，发到微信即可邀请。已有链接时，直接打开就能参会。</span>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <span>当前为交互原型，AI 内容用于流程演示。</span>
        <span>先验证价值，再接入真实模型。</span>
      </footer>
    </div>
  )
}
