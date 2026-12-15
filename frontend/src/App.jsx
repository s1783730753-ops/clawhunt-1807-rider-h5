import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'

const STORAGE_KEY = 'clawhunt1807.state.v1'
const CONSENT_VERSION = '2026.12'
const FIELD_ORDER = ['name', 'phone', 'birth_ym', 'area_text', 'job_type', 'has_ebike', 'start_text']
const FIELD_LABELS = {
  name: '姓名',
  phone: '手机号',
  birth_ym: '出生年月',
  area_text: '意向区域',
  job_type: '求职类型',
  has_ebike: '电动车',
  start_text: '到岗时间',
}
const JOB_TYPE_LABELS = { fulltime: '全职', parttime: '兼职', undecided: '还没决定' }
const EBIKE_LABELS = { true: '有', false: '没有', null: '还没确定', undefined: '还没确定' }
const WELCOME =
  '你好，我是骑手报名助手。我会陪你登记 7 项报名信息，并帮你预约到站面试。过程中随时可以输入“转人工”或点击右上角按钮联系人工客服。\n\n先告诉我你的姓名吧。'

const makeId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

function baseState() {
  const params = new URLSearchParams(window.location.search)
  return {
    version: 1,
    phase: 'consent',
    sourceChannel: params.get('source_channel') || 'direct',
    consent: null,
    sessionId: null,
    messages: [],
    progress: { done: 0, total: 7, fields: [] },
    quickReplies: [],
    booking: null,
    lastStationCard: null,
    pendingMessage: null,
    endedMinor: false,
    handoff: null,
    notice: '',
    profileReturn: null,
  }
}

function loadInitialState() {
  const base = baseState()
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    if (saved && saved.version === 1) {
      const merged = { ...base, ...saved }
      if (merged.phase === 'result' && !merged.booking) merged.phase = 'chat'
      if (merged.phase === 'profile' && !merged.sessionId) merged.phase = 'consent'
      return merged
    }
  } catch {
    // Ignore corrupt local state.
  }
  return base
}

function applyAgentResponse(prev, payload, userMessageId) {
  const messages = prev.messages.map((message) =>
    message.id === userMessageId ? { ...message, status: 'sent' } : message,
  )
  messages.push({
    id: makeId(),
    role: 'assistant',
    text: payload.reply || '',
    card: payload.card || null,
  })
  return {
    ...prev,
    messages,
    progress: payload.progress || prev.progress,
    quickReplies: payload.quick_replies || [],
    endedMinor: prev.endedMinor || (payload.actions || []).includes('end_minor'),
    lastStationCard:
      payload.card?.type === 'stations' ? payload.card : prev.lastStationCard,
    notice: '',
  }
}

function Header({ state, onOpenProfile, onCloseProfile, onHandoff }) {
  const inProfile = state.phase === 'profile'
  const showActions = state.phase !== 'consent'
  return (
    <header className="app-header">
      <div className="header-main">
        <div>
          <div className="brand">骑手报名助手</div>
          <div className="ai-badge" role="status">本服务由 AI 提供 · 可随时转人工</div>
        </div>
        {showActions && (
          <div className="header-actions">
            {!inProfile && (
              <>
                <button type="button" className="ghost-btn" onClick={onHandoff}>转人工</button>
                <button type="button" className="ghost-btn" onClick={onOpenProfile}>我的信息</button>
              </>
            )}
            {inProfile && (
              <button type="button" className="ghost-btn" onClick={onCloseProfile}>返回</button>
            )}
          </div>
        )}
      </div>
    </header>
  )
}

function ProgressCard({ progress }) {
  const done = progress?.done || 0
  const total = progress?.total || FIELD_ORDER.length
  const fields = progress?.fields || []
  const percent = Math.min(100, Math.round((done / total) * 100))
  return (
    <section className="progress-card" aria-label="报名进度">
      <div className="progress-head">
        <strong>报名进度</strong>
        <span>{done} / {total} 项</span>
      </div>
      <div className="progress-track" role="progressbar" aria-valuemin="0" aria-valuemax={total} aria-valuenow={done}>
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <div className="progress-fields">
        {FIELD_ORDER.map((field) => (
          <span key={field} className={fields.includes(field) ? 'field-chip done' : 'field-chip'}>
            {FIELD_LABELS[field]}
          </span>
        ))}
      </div>
      <p className="progress-note">
        已收集：{fields.length ? fields.map((field) => FIELD_LABELS[field]).join('、') : '还没有开始'}
      </p>
    </section>
  )
}

function PolicyCard({ card }) {
  return (
    <div className="mini-card policy-card">
      <div className="card-head">
        <span className="policy-icon">政策</span>
        <strong>{card.title || '政策回答'}</strong>
      </div>
      <p className="policy-question">你问：{card.question}</p>
      <p>{card.answer}</p>
      <p className="source-tag">出处：{card.source}</p>
      <p className="disclaimer">{card.disclaimer}</p>
    </div>
  )
}

function StationCard({ card, onBook, disabled }) {
  return (
    <div className="mini-card station-card">
      <div className="card-head">
        <span className="station-icon">站点</span>
        <strong>{card.title || '推荐站点'}</strong>
      </div>
      {card.note && <p className="muted">{card.note}</p>}
      <div className="station-list">
        {(card.stations || []).map((station) => (
          <article className="station" key={station.id}>
            <div className="station-head">
              <h3>{station.name}</h3>
              <span className="distance">约 {station.distance_km} km</span>
            </div>
            <p className="muted">{station.address}</p>
            <p className="quota">在招 {station.open_quota} 人</p>
            <div className="slot-list" aria-label={`${station.name} 的可约时段`}>
              {(station.slots || []).map((slot) => (
                <button
                  key={slot.start}
                  type="button"
                  className="slot-btn"
                  disabled={disabled}
                  onClick={() => onBook(station.id, slot.start)}
                >
                  {slot.label}
                </button>
              ))}
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}

function ChatScreen({
  state,
  busy,
  online,
  input,
  setInput,
  onSend,
  onBook,
  listening,
  onToggleVoice,
}) {
  const listRef = useRef(null)
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' })
  }, [state.messages, busy])

  const submit = (event) => {
    event.preventDefault()
    onSend(input)
  }
  const queueLocked = Boolean(state.pendingMessage)

  return (
    <div className="screen chat-screen">
      <ProgressCard progress={state.progress} />
      {!online && (
        <div className="offline-banner" role="status">
          网络已断开。你输入的消息会先保存在本机，网络恢复后自动发送，会话和进度不会丢失。
        </div>
      )}
      <div className="messages" ref={listRef} aria-live="polite">
        {state.messages.map((message) => (
          <div key={message.id} className={`message-row ${message.role}`}>
            <div className={`bubble ${message.role} ${message.status || ''}`}>
              {message.text.split('\n').map((line, index) => (
                <span key={index}>{line}{index < message.text.split('\n').length - 1 && <br />}</span>
              ))}
              {message.status === 'queued' && <small className="msg-status">待网络恢复后发送</small>}
              {message.status === 'failed' && <small className="msg-status">发送失败</small>}
            </div>
            {message.card?.type === 'policy' && <PolicyCard card={message.card} />}
            {message.card?.type === 'stations' && (
              <StationCard card={message.card} onBook={onBook} disabled={busy} />
            )}
          </div>
        ))}
        {busy && <div className="typing" role="status">助手正在整理信息…</div>}
      </div>

      {!state.endedMinor && state.quickReplies.length > 0 && (
        <div className="quick-replies" aria-label="快捷选项">
          {state.quickReplies.map((reply) => (
          <button key={reply} type="button" className="quick-btn" disabled={busy || queueLocked} onClick={() => onSend(reply)}>
              {reply}
            </button>
          ))}
        </div>
      )}

      {state.endedMinor && (
        <div className="ended-note" role="status">
          本次报名无法继续。你可以点击右上角“转人工”或拨打站点电话咨询。
        </div>
      )}

      <form className="composer" onSubmit={submit}>
        <button
          type="button"
          className={`icon-btn ${listening ? 'listening' : ''}`}
          onClick={onToggleVoice}
          aria-label="语音输入"
          title="语音输入"
        >
          {listening ? '听…' : '语音'}
        </button>
        <label className="sr-only" htmlFor="chat-input">输入消息</label>
        <input
          id="chat-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={state.endedMinor ? '本次报名已结束' : queueLocked ? '消息将在网络恢复后发送' : '输入你的回答，例如：张三'}
          disabled={busy || state.endedMinor || queueLocked}
          autoComplete="off"
        />
        <button type="submit" className="primary-btn send-btn" disabled={busy || !input.trim() || state.endedMinor || queueLocked}>
          {busy ? '发送中…' : '发送'}
        </button>
      </form>
    </div>
  )
}

function ConsentScreen({ state, checked, setChecked, busy, onAccept }) {
  const tel = '4008001234'
  return (
    <section className="screen consent-screen">
      <div className="hero-card">
        <span className="eyebrow">骑手报名 · 先了解再开始</span>
        <h1>几分钟完成报名，<br />也可以随时转人工</h1>
        <p className="hero-copy">这是一个 AI 报名助手。我们只收集完成报名和预约面试必需的信息，录用与淘汰始终由人工确认。</p>
      </div>

      <section className="consent-box" aria-labelledby="consent-title">
        <h2 id="consent-title">报名信息收集与使用说明</h2>
        <dl className="consent-list">
          <div><dt>收集什么</dt><dd>姓名、手机号、出生年月、意向区域、求职类型、是否有电动车、可到岗时间（共 7 项）。</dd></div>
          <div><dt>不收集什么</dt><dd>与求职无关的敏感信息；不会把你的个人信息发送给境外大模型。</dd></div>
          <div><dt>用来做什么</dt><dd>报名登记、推荐附近站点、预约到站面试、解答招募政策。</dd></div>
          <div><dt>保存多久</dt><dd>自你同意之日起 180 天；你也可以随时撤回授权并删除。</dd></div>
          <div><dt>你的权利</dt><dd>查看、更正、下载信息副本、撤回授权并删除、联系人工。</dd></div>
        </dl>
        <p className="version-note">同意书版本：{CONSENT_VERSION}{state.sourceChannel !== 'direct' ? ` · 来源渠道：${state.sourceChannel}` : ''}</p>
        <label className="consent-check">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => setChecked(event.target.checked)}
            disabled={busy}
          />
          <span>我已阅读并同意《报名信息收集与使用说明》，同意将上述信息用于报名和预约。</span>
        </label>
        {state.notice && <p className="notice-inline" role="status">{state.notice}</p>}
        <button type="button" className="primary-btn wide" disabled={!checked || busy} onClick={onAccept}>
          {busy ? '正在保存同意记录…' : '同意并开始报名'}
        </button>
        <p className="refuse-line">
          不同意？可以拨打 <a href={`tel:${tel}`}>400-800-1234</a> 电话咨询，不会影响你使用其他报名渠道。
        </p>
      </section>
    </section>
  )
}

function ResultScreen({ state, onReschedule, onCancel, onRebook, busy, online, onBackToChat }) {
  const booking = state.booking
  if (!booking) {
    return (
      <section className="screen">
        <p>还没有预约记录。</p>
        <button type="button" className="primary-btn" onClick={onBackToChat}>返回对话</button>
      </section>
    )
  }
  const station = booking.station
  const cardStation = state.lastStationCard?.stations?.find((item) => item.id === station?.id)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [showReschedule, setShowReschedule] = useState(false)
  const cancelled = booking.status === 'cancelled'
  const navigatorUrl = `https://uri.amap.com/marker?position=${station.lng},${station.lat}&name=${encodeURIComponent(station.name)}&src=clawhunt-1807`

  const doReschedule = async (slotStart) => {
    await onReschedule(slotStart)
    setShowReschedule(false)
  }

  return (
    <section className="screen result-screen">
      <div className={`result-hero ${cancelled ? 'cancelled' : ''}`}>
        <span className="result-mark">{cancelled ? '已取消' : '预约成功'}</span>
        <h1>{cancelled ? '这次预约已取消' : '请按时到站面试'}</h1>
        <p>{cancelled ? '如果你还想来，可以重新选择时间。' : '带上身份证，提前 10 分钟到站即可。'}</p>
      </div>

      <section className="booking-card" aria-label="预约信息">
        <div className="booking-row"><span>站点</span><strong>{station?.name}</strong></div>
        <div className="booking-row"><span>地址</span><strong>{station?.address}</strong></div>
        <div className="booking-row"><span>面试时间</span><strong>{booking.slot_label}</strong></div>
        <div className="booking-row"><span>预约编号</span><strong className="mono">{booking.booking_id}</strong></div>
        <div className="booking-row"><span>状态</span><strong>{cancelled ? '已取消' : '已预约'}</strong></div>
      </section>

      {!cancelled && (
        <div className="result-actions">
          <a className="primary-btn wide" href={navigatorUrl} target="_blank" rel="noreferrer">打开地图导航</a>
          <a className="secondary-btn wide" href={`tel:${station?.virtual_phone?.replace(/[^\d+]/g, '')}`}>拨打站长虚拟号 {station?.virtual_phone}</a>
        </div>
      )}

      <section className="note-card">
        <h2>到站须知</h2>
        <ul>
          <li>请携带本人身份证原件，提前 10 分钟到站。</li>
          <li>如需改约或取消，请尽量提前 2 小时操作。</li>
          <li>站长电话是虚拟号，仅用于本次面试联系。</li>
          {!online && <li>当前网络不可用，操作会在恢复后重试。</li>}
        </ul>
      </section>

      {!cancelled && (
        <div className="result-actions">
          <button type="button" className="secondary-btn wide" onClick={() => setShowReschedule((value) => !value)} disabled={busy || !cardStation}>
            {showReschedule ? '收起改约时段' : '改约面试时间'}
          </button>
          {showReschedule && cardStation && (
            <div className="slot-list reschedule-list">
              {(cardStation.slots || []).map((slot) => (
                <button
                  key={slot.start}
                  type="button"
                  className={slot.start === booking.slot_start ? 'slot-btn selected' : 'slot-btn'}
                  disabled={busy || slot.start === booking.slot_start}
                  onClick={() => doReschedule(slot.start)}
                >
                  {slot.label}
                </button>
              ))}
            </div>
          )}
          {!confirmCancel ? (
            <button type="button" className="danger-btn wide" onClick={() => setConfirmCancel(true)} disabled={busy}>
              取消预约
            </button>
          ) : (
            <div className="confirm-row" role="alert">
              <span>确定取消这次预约吗？</span>
              <button type="button" className="danger-btn" onClick={() => onCancel()} disabled={busy}>确认取消</button>
              <button type="button" className="ghost-btn" onClick={() => setConfirmCancel(false)} disabled={busy}>暂不取消</button>
            </div>
          )}
        </div>
      )}

      <div className="result-actions">
        <button type="button" className="ghost-btn wide" onClick={onRebook}>
          {cancelled ? '重新预约' : '返回对话重新选择'}
        </button>
      </div>
    </section>
  )
}

function ProfileScreen({ sessionId, onDeleted, onRequestHandoff }) {
  const [me, setMe] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [showWithdraw, setShowWithdraw] = useState(false)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api('/me', { sessionId })
      setMe(data)
      setForm({
        name: data.candidate.name || '',
        phone: data.candidate.phone || '',
        birth_ym: data.candidate.birth_ym || '',
        area_text: data.candidate.area_text || '',
        job_type: data.candidate.job_type || 'undecided',
        has_ebike: data.candidate.has_ebike === null || data.candidate.has_ebike === undefined ? 'unknown' : data.candidate.has_ebike ? 'yes' : 'no',
        start_text: data.candidate.start_text || '',
      })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  const save = async () => {
    if (!form) return
    setSaving(true)
    setMessage('')
    try {
      const body = {
        name: form.name.trim(),
        phone: form.phone.trim(),
        birth_ym: form.birth_ym.trim(),
        area_text: form.area_text.trim(),
        job_type: form.job_type,
        has_ebike: form.has_ebike === 'unknown' ? null : form.has_ebike === 'yes',
        start_text: form.start_text.trim(),
      }
      const data = await api('/me', { method: 'PATCH', body, sessionId })
      setMe((prev) => ({ ...prev, ...data }))
      setEditing(false)
      setMessage('已保存修改。')
    } catch (err) {
      setMessage(`保存失败：${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  const exportCopy = async () => {
    try {
      const data = await api('/me/export', { sessionId })
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'rider-info-export.json'
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setMessage('信息副本已生成并开始下载。')
    } catch (err) {
      setMessage(`下载失败：${err.message}`)
    }
  }

  const withdraw = async () => {
    try {
      await api('/me', { method: 'DELETE', sessionId })
      onDeleted()
    } catch (err) {
      setMessage(`撤回失败：${err.message}`)
    }
  }

  if (loading) {
    return <section className="screen"><p className="loading">正在读取你的信息…</p></section>
  }
  if (error) {
    return (
      <section className="screen">
        <p className="notice-inline">{error}</p>
        <button type="button" className="primary-btn" onClick={load}>重试</button>
      </section>
    )
  }
  const candidate = me.candidate
  return (
    <section className="screen profile-screen">
      <h1>我的信息</h1>
      <p className="muted">查看、更正、下载信息副本，或撤回授权并删除。</p>
      {message && <p className="notice-inline" role="status">{message}</p>}

      {!editing ? (
        <section className="profile-card">
          <div className="profile-row"><span>姓名</span><strong>{candidate.name_masked || '未填写'}</strong></div>
          <div className="profile-row"><span>手机号</span><strong>{candidate.phone_masked || '未填写'}</strong></div>
          <div className="profile-row"><span>出生年月</span><strong>{candidate.birth_ym || '未填写'}</strong></div>
          <div className="profile-row"><span>意向区域</span><strong>{candidate.area_text || '未填写'}</strong></div>
          <div className="profile-row"><span>求职类型</span><strong>{JOB_TYPE_LABELS[candidate.job_type] || '未填写'}</strong></div>
          <div className="profile-row"><span>电动车</span><strong>{EBIKE_LABELS[candidate.has_ebike] || '未填写'}</strong></div>
          <div className="profile-row"><span>可到岗时间</span><strong>{candidate.start_text || '未填写'}</strong></div>
          <div className="profile-row small"><span>报名状态</span><strong>{STATUS_LABELS[candidate.status] || candidate.status || '未开始'}</strong></div>
          <div className="profile-row small"><span>同意书版本</span><strong>{candidate.consent_version || '—'}</strong></div>
          <button type="button" className="primary-btn wide" onClick={() => setEditing(true)}>更正我的信息</button>
        </section>
      ) : (
        <form className="profile-card profile-form" onSubmit={(event) => { event.preventDefault(); save() }}>
          <label>姓名<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
          <label>手机号<input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} inputMode="numeric" required /></label>
          <label>出生年月<input value={form.birth_ym} onChange={(event) => setForm({ ...form, birth_ym: event.target.value })} placeholder="YYYY-MM" required /></label>
          <label>意向区域<input value={form.area_text} onChange={(event) => setForm({ ...form, area_text: event.target.value })} required /></label>
          <label>求职类型
            <select value={form.job_type} onChange={(event) => setForm({ ...form, job_type: event.target.value })}>
              <option value="fulltime">全职</option><option value="parttime">兼职</option><option value="undecided">还没决定</option>
            </select>
          </label>
          <label>电动车
            <select value={form.has_ebike} onChange={(event) => setForm({ ...form, has_ebike: event.target.value })}>
              <option value="yes">有</option><option value="no">没有</option><option value="unknown">还没确定</option>
            </select>
          </label>
          <label>可到岗时间<input value={form.start_text} onChange={(event) => setForm({ ...form, start_text: event.target.value })} required /></label>
          <div className="form-actions">
            <button type="submit" className="primary-btn" disabled={saving}>{saving ? '保存中…' : '保存修改'}</button>
            <button type="button" className="ghost-btn" onClick={() => setEditing(false)} disabled={saving}>取消</button>
          </div>
        </form>
      )}

      <div className="profile-actions">
        <button type="button" className="secondary-btn wide" onClick={exportCopy}>下载我的信息副本</button>
        <button type="button" className="secondary-btn wide" onClick={onRequestHandoff}>联系人工</button>
        {!showWithdraw ? (
          <button type="button" className="danger-btn wide" onClick={() => setShowWithdraw(true)}>撤回授权并删除</button>
        ) : (
          <div className="confirm-box" role="alert">
            <p>撤回授权后，本次报名信息、会话和预约会被删除，且无法恢复。</p>
            <div className="form-actions">
              <button type="button" className="danger-btn" onClick={withdraw}>确认撤回并删除</button>
              <button type="button" className="ghost-btn" onClick={() => setShowWithdraw(false)}>暂不撤回</button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

const STATUS_LABELS = {
  new: '未开始',
  collecting: '登记中',
  complete: '信息已完成',
  booked: '已预约',
  interviewed: '已面试',
  hired: '已录用',
  rejected: '暂不符合',
  handoff: '已转人工',
}

export default function App() {
  const [state, setState] = useState(loadInitialState)
  const [online, setOnline] = useState(() => navigator.onLine)
  const [busy, setBusy] = useState(false)
  const [input, setInput] = useState('')
  const [consentChecked, setConsentChecked] = useState(false)
  const [listening, setListening] = useState(false)
  const flushingRef = useRef(false)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  }, [state])

  useEffect(() => {
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  // Retry messages that were saved locally while offline. This only runs on the
  // offline->online transition (or a restored page while online).
  useEffect(() => {
    const pending = state.pendingMessage
    if (!online || !pending?.retryOnOnline || flushingRef.current || !state.sessionId) return
    flushingRef.current = true
    setBusy(true)
    ;(async () => {
      try {
        const payload = await api(`/agent/sessions/${state.sessionId}/messages`, {
          method: 'POST',
          body: { text: pending.text },
          sessionId: state.sessionId,
        })
        setState((prev) => applyAgentResponse({ ...prev, pendingMessage: null }, payload, pending.id))
      } catch (err) {
        setState((prev) => ({
          ...prev,
          pendingMessage: null,
          notice: `发送失败：${err.message}`,
          messages: prev.messages.map((message) =>
            message.id === pending.id ? { ...message, status: 'failed' } : message,
          ),
        }))
      } finally {
        flushingRef.current = false
        setBusy(false)
      }
    })()
  }, [online, state.pendingMessage, state.sessionId])

  useEffect(() => {
    if (state.phase !== 'chat') setConsentChecked(false)
  }, [state.phase])

  const update = (patch) => setState((prev) => ({ ...prev, ...patch }))

  const acceptConsent = async () => {
    if (!consentChecked || busy) return
    setBusy(true)
    try {
      const session = await api('/agent/sessions', {
        method: 'POST',
        body: { source_channel: state.sourceChannel },
      })
      const consent = await api('/consent', {
        method: 'POST',
        body: {
          consent_version: CONSENT_VERSION,
          consent_at: new Date().toISOString(),
          source_channel: state.sourceChannel,
        },
        sessionId: session.session_id,
      })
      setState((prev) => ({
        ...prev,
        phase: 'chat',
        sessionId: session.session_id,
        consent,
        messages: [{ id: makeId(), role: 'assistant', text: WELCOME }],
        progress: { done: 0, total: 7, fields: [] },
        quickReplies: [],
        booking: null,
        lastStationCard: null,
        pendingMessage: null,
        endedMinor: false,
        notice: '',
      }))
    } catch (err) {
      update({ notice: `开始失败：${err.message}` })
    } finally {
      setBusy(false)
    }
  }

  const sendText = async (rawText) => {
    const text = (rawText || '').trim()
    if (!text || busy || state.endedMinor || state.pendingMessage) return
    const id = makeId()
    const message = { id, role: 'user', text, status: navigator.onLine ? 'sending' : 'queued' }
    setInput('')
    setState((prev) => ({
      ...prev,
      messages: [...prev.messages, message],
      quickReplies: [],
      notice: '',
    }))
    if (!navigator.onLine) {
      setState((prev) => ({
        ...prev,
        pendingMessage: { id, text, retryOnOnline: true },
      }))
      return
    }
    setBusy(true)
    try {
      const payload = await api(`/agent/sessions/${state.sessionId}/messages`, {
        method: 'POST',
        body: { text },
        sessionId: state.sessionId,
      })
      setState((prev) => applyAgentResponse(prev, payload, id))
    } catch (err) {
      setState((prev) => ({
        ...prev,
        messages: prev.messages.map((item) =>
          item.id === id ? { ...item, status: 'failed' } : item,
        ),
        notice: `发送失败：${err.message}`,
      }))
      setInput(text)
    } finally {
      setBusy(false)
    }
  }

  const bookSlot = async (stationId, slotStart) => {
    if (busy) return
    setBusy(true)
    try {
      const booking = await api('/bookings', {
        method: 'POST',
        body: { station_id: stationId, slot_start: slotStart },
        sessionId: state.sessionId,
      })
      setState((prev) => ({ ...prev, booking, phase: 'result', notice: '' }))
    } catch (err) {
      update({ notice: `预约失败：${err.message}` })
    } finally {
      setBusy(false)
    }
  }

  const rescheduleBooking = async (slotStart) => {
    if (!state.booking || busy) return
    setBusy(true)
    try {
      const booking = await api(`/bookings/${state.booking.booking_id}/reschedule`, {
        method: 'POST',
        body: { slot_start: slotStart },
        sessionId: state.sessionId,
      })
      setState((prev) => ({ ...prev, booking, notice: '' }))
    } catch (err) {
      update({ notice: `改约失败：${err.message}` })
    } finally {
      setBusy(false)
    }
  }

  const cancelBooking = async () => {
    if (!state.booking || busy) return
    setBusy(true)
    try {
      const booking = await api(`/bookings/${state.booking.booking_id}/cancel`, {
        method: 'POST',
        sessionId: state.sessionId,
      })
      setState((prev) => ({ ...prev, booking, notice: '预约已取消。' }))
    } catch (err) {
      update({ notice: `取消失败：${err.message}` })
    } finally {
      setBusy(false)
    }
  }

  const rebook = () => {
    setState((prev) => ({ ...prev, phase: 'chat', notice: '' }))
    sendText('重新预约')
  }

  const openProfile = () => {
    if (state.phase === 'profile') return
    setState((prev) => ({ ...prev, profileReturn: prev.phase, phase: 'profile' }))
  }

  const closeProfile = () => {
    setState((prev) => ({
      ...prev,
      phase: prev.profileReturn || (prev.booking ? 'result' : 'chat'),
      profileReturn: null,
    }))
  }

  const requestHandoff = async () => {
    if (!state.sessionId) {
      update({ notice: '还没有会话，请先同意并开始报名。' })
      return
    }
    try {
      const info = await api('/handoff', { method: 'POST', sessionId: state.sessionId })
      update({ handoff: info, notice: '' })
    } catch (err) {
      update({ notice: `转人工失败：${err.message}` })
    }
  }

  const handleDeleted = () => {
    const fresh = baseState()
    setState({
      ...fresh,
      sourceChannel: state.sourceChannel,
      notice: '授权已撤回，个人信息已删除。',
    })
    setConsentChecked(false)
    setInput('')
  }

  const toggleVoice = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) {
      update({ notice: '当前浏览器不支持语音识别，请直接用文字输入。' })
      return
    }
    if (listening) {
      setListening(false)
      return
    }
    const recognition = new Recognition()
    recognition.lang = 'zh-CN'
    recognition.interimResults = false
    recognition.maxAlternatives = 1
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || ''
      if (transcript) setInput(transcript)
    }
    recognition.onerror = () => {
      setListening(false)
      update({ notice: '语音识别失败，请改为文字输入。' })
    }
    recognition.onend = () => setListening(false)
    try {
      recognition.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }

  const content = () => {
    if (state.phase === 'consent') {
      return (
        <ConsentScreen
          state={state}
          checked={consentChecked}
          setChecked={setConsentChecked}
          busy={busy}
          onAccept={acceptConsent}
        />
      )
    }
    if (state.phase === 'chat') {
      return (
        <ChatScreen
          state={state}
          busy={busy}
          online={online}
          input={input}
          setInput={setInput}
          onSend={sendText}
          onBook={bookSlot}
          listening={listening}
          onToggleVoice={toggleVoice}
        />
      )
    }
    if (state.phase === 'result') {
      return (
        <ResultScreen
          state={state}
          onReschedule={rescheduleBooking}
          onCancel={cancelBooking}
          onRebook={rebook}
          busy={busy}
          online={online}
          onBackToChat={() => update({ phase: 'chat' })}
        />
      )
    }
    return (
      <ProfileScreen
        sessionId={state.sessionId}
        onDeleted={handleDeleted}
        onRequestHandoff={requestHandoff}
      />
    )
  }

  return (
    <div className="app-shell">
      <Header
        state={state}
        onOpenProfile={openProfile}
        onCloseProfile={closeProfile}
        onHandoff={requestHandoff}
      />
      {state.handoff && (
        <div className="handoff-banner" role="status">
          <strong>人工工单 {state.handoff.ticket_id}</strong>
          <span>{state.handoff.message}</span>
          <a href="tel:4008001234">{state.handoff.phone}</a>
          <button type="button" className="ghost-btn" onClick={() => update({ handoff: null })}>知道了</button>
        </div>
      )}
      {state.notice && state.phase !== 'consent' && (
        <div className="notice-bar" role="alert">{state.notice}</div>
      )}
      <main className="app-main">{content()}</main>
      <footer className="app-footer">演示环境 · 仅使用合成数据 · 非真实招聘页面</footer>
    </div>
  )
}
