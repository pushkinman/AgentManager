import { useEffect, useRef, useState } from 'react'
import type { ClosedTab, Profile, Status } from '@shared/model'
import type { ActivityItem, SessionInfo } from '@shared/protocol'
import { spaceName } from '@shared/tabOps'
import { call } from '../api'
import { agents, compose, fail, goSpace, goTab, goTerminal, guard, nameOf, openSpace, reasonOf, set, spaceLabel, toast, ui, useUI, type AgentRow } from '../stores/store'
import { closedName } from './Archive'
import { dur, StatusIcon, useNow } from './bits'
import { Icon, Kbd } from './icons'
import { Mark } from './marks'
import { keyFor, tilde } from './Sidebar'

const COLUMNS: { title: string; empty: string; has: (s: Status) => boolean }[] = [
  { title: 'Needs you', empty: 'Nobody is waiting for you.', has: (s) => s === 'blocked' || s === 'error' },
  { title: 'Working', empty: 'No agent is working right now.', has: (s) => s === 'working' },
  { title: 'Finished', empty: 'Nothing new has finished.', has: (s) => s === 'done' },
  { title: 'Idle', empty: 'No idle agents.', has: (s) => s === 'idle' || s === 'none' || s === 'exited' }
]
const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const TRIGGER: Record<ActivityItem['trigger'], { s: Status; word: string }> = {
  done: { s: 'done', word: 'Finished' }, blocked: { s: 'blocked', word: 'Needed you' }, error: { s: 'error', word: 'Failed' }, exited: { s: 'exited', word: 'Stopped' }
}

/** A place to wait while agents work: nothing here counts as watching, so every agent that finishes tells you. */
export function Home() {
  const s = useUI(), now = useNow(true, 1000), list = agents(s)
  const [activity, setActivity] = useState<ActivityItem[] | null>(null), [closed, setClosed] = useState<ClosedTab[]>([])
  const yesterday = startOfDay() - 86_400_000
  useEffect(() => { call('activity', { since: yesterday }).then(setActivity, () => setActivity(null)) }, [s.activityRev])
  useEffect(() => { call('closed.list', {}).then((l) => setClosed(l.slice(0, 5)), () => setClosed([])) }, [s.closedRev])
  const peek = (id: string) => set({ overlay: { kind: 'peek', terminalId: id } })
  return (
    <div className="page home"><div className="homein">
      <header className="hhead">
        <div><h1>Home</h1><p className="lede">Every agent across your spaces. Stay here while they work: you get an alert when each one finishes or needs you.</p></div>
      </header>
      <div className="hgrid">
        <div className="hmain">
          <QuickStart />
          <section className="board" aria-label="Agents">
            {COLUMNS.map((c) => {
              const rows = list.filter((a) => c.has(a.rt.status)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.rt.since - b.rt.since)
              return <div key={c.title} className={`bcol ${c.title === 'Needs you' && rows.length ? 'hot' : ''}`}>
                <h5>{c.title}<span className="count">{rows.length}</span></h5>
                {rows.length ? rows.map((a) => <AgentCard key={a.id} a={a} now={now} onPeek={() => peek(a.id)} />) : <p className="hint">{c.empty}</p>}
              </div>
            })}
          </section>
          {!list.length && <p className="hint hnone">No Claude agents yet. Start one above, or open a tab running Claude with <Kbd k={keyFor('tab.claude')} />.</p>}
        </div>
        <aside className="hside">
          <Usage list={list} activity={activity ?? []} />
          <section className="hpanel" aria-label="Recent activity">
            <h5>Recent activity</h5>
            {activity === null ? <p className="hint">Restart the background service to see activity here (Settings → Data).</p>
              : !activity.length ? <p className="hint">Nothing yet today. Finished turns, questions and failures show up here.</p>
              : <Timeline items={activity} />}
          </section>
          {closed.length > 0 && <section className="hpanel" aria-label="Recently closed">
            <h5>Recently closed<button className="link" onClick={() => set({ overlay: { kind: 'archive' } })}>Archive</button></h5>
            <div className="hlist">{closed.map((c) => <button key={c.id} title={`Restore "${closedName(c)}"`} onClick={() => void guard(call('tab.reopen', { id: c.id })).then((r) => r && goTab(r.tabId))}>
              <Icon n="restore" size={13} /><span className="col"><span className="name">{closedName(c)}</span><span className="sub">{c.spaceName ?? c.spacePath.split('/').pop()} · {dur(Date.now() - c.at)} ago</span></span>
            </button>)}</div>
          </section>}
        </aside>
      </div>
    </div></div>
  )
}

function AgentCard({ a, now, onPeek }: { a: AgentRow; now: number; onPeek: () => void }) {
  const s = useUI(), t = a.tab, r = a.rt, g = t.groupId ? s.state.groups.find((x) => x.id === t.groupId) : null
  const line = reasonOf(r) ?? (r.status === 'working' ? r.message ?? 'Working…' : r.lastMessage ?? (r.status === 'exited' ? 'Claude has exited' : 'Waiting for a prompt'))
  const time = r.status === 'working' ? dur(now - (r.turnStartedAt ?? r.since)) : `${dur(now - r.since)} ago`
  return (
    <button className={`hcard s-${r.status}`} title={'Click to open · ⌥-click to peek without leaving Home'} onClick={(e) => (e.altKey ? onPeek() : goTerminal(a.id))}>
      <span className="hc1"><StatusIcon s={r.status} size={13} /><Mark icon={t.icon} color={t.color ?? g?.color} size={14} /><span className="name">{nameOf(t, s)}</span>{t.unread && <i className="udot" title="Unread" />}<span className="time">{time}</span></span>
      <span className="hc2">{line}</span>
      <span className="hc3">{spaceLabel(t)}{g && <> · {g.name}</>}{r.meter.contextPct !== undefined && <> · {Math.round(r.meter.contextPct)}% context</>}</span>
    </button>
  )
}

function QuickStart() {
  const s = useUI(), [spaceId, setSpaceId] = useState(s.spaceId ?? s.state.spaces[0]?.id ?? ''), [text, setText] = useState(''), [preset, setPreset] = useState<Profile | null>(null)
  const [busy, setBusy] = useState(false), [recent, setRecent] = useState<SessionInfo[]>([]), box = useRef<HTMLTextAreaElement>(null)
  const sp = s.state.spaces.find((x) => x.id === spaceId) ?? s.state.spaces[0]
  useEffect(() => { call('sessions', {}).then((l) => { const open = new Set(ui().state.spaces.map((x) => x.path)); setRecent([...new Map(l.map((x) => [x.cwd, x])).values()].filter((x) => !open.has(x.cwd) && !x.cwd.startsWith('/private/')).slice(0, 4)) }, () => {}) }, [])
  const go = async () => {
    if (busy || !sp) return
    const prompt = [preset?.prompt.trim(), text.trim()].filter(Boolean).join('\n\n')
    setBusy(true)
    try {
      await call('tab.create', { spaceId: sp.id, kind: 'claude', launch: { model: preset?.model || undefined, permissionMode: preset?.permissionMode, prompt: prompt || undefined } })
      toast({ title: `Started Claude in ${spaceName(sp)}`, subtitle: prompt ? prompt.slice(0, 80) : 'A blank session', kind: 'info' }, 3000)
      setText(''); box.current?.focus()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  if (!sp) return null
  return (
    <section className="hpanel hstart" aria-label="Start a task">
      <div className="composer">
        <textarea ref={box} rows={2} aria-label="Prompt for a new agent" placeholder={`Start a new agent in ${spaceName(sp)}…`} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void go() } }} />
        <div className="cbar">
          <label className="sel"><Icon n="folder" size={14} /><select aria-label="Space for the new agent" value={sp.id} onChange={(e) => setSpaceId(e.target.value)}>{s.state.spaces.map((x) => <option key={x.id} value={x.id}>{spaceName(x)}</option>)}</select></label>
          {s.state.profiles.map((p) => <button key={p.id} className={`sel ${preset?.id === p.id ? 'on' : ''}`} aria-pressed={preset?.id === p.id} onClick={() => setPreset(preset?.id === p.id ? null : p)}>{p.name}</button>)}
          <button className="sel" onClick={() => { goSpace(sp.id); compose(sp.id) }}>More options…</button>
          <span className="spring" />
          <button className="primary send" disabled={busy} onClick={() => void go()} aria-label="Start agent">{busy ? 'Starting…' : 'Start'}<Kbd k="↩" /></button>
        </div>
      </div>
      <p className="hint">Starts in the background; you stay here. {tilde(sp.path)}</p>
      {recent.length > 0 && <div className="quick">{recent.map((x) => <button key={x.cwd} className="chip2 solo" title={tilde(x.cwd)} onClick={() => void openSpace(x.cwd)}><Icon n="folder" size={12} />{x.cwd.split('/').pop()}</button>)}</div>}
    </section>
  )
}

function Usage({ list, activity }: { list: AgentRow[]; activity: ActivityItem[] }) {
  const s = useUI(), meter = Object.values(s.runtime).filter((r) => r.meter.fiveHourPct !== undefined).sort((a, b) => b.since - a.since)[0]?.meter
  const today = activity.filter((x) => x.at >= startOfDay())
  const worked = today.filter((x) => x.trigger === 'done' || x.trigger === 'error').reduce((n, x) => n + (x.turnMs ?? 0), 0)
  const cost = Object.values(s.runtime).reduce((n, r) => n + (r.meter.costUsd ?? 0), 0)
  const stat = (n: number | string, label: string, hint?: string) => <div className="stat" title={hint}><b>{n}</b><span>{label}</span></div>
  return (
    <section className="hpanel" aria-label="Usage today">
      <h5>Today</h5>
      <div className="stats">
        {stat(list.filter((a) => a.rt.status === 'working').length, 'working now')}
        {stat(today.filter((x) => x.trigger === 'done').length, 'turns finished')}
        {stat(worked ? dur(worked) : '0m', 'agent time', 'Total length of the turns that finished today')}
        {stat(today.filter((x) => x.trigger === 'blocked').length, 'times needed you')}
        {cost > 0 && stat(`$${cost.toFixed(2)}`, 'open sessions', 'Estimated cost of the Claude sessions open now, as Claude Code reports it')}
      </div>
      {meter && <div className="plan">{([['5-hour limit', meter.fiveHourPct, meter.fiveHourResets], ['Weekly limit', meter.sevenDayPct, meter.sevenDayResets]] as const).map(([k, v, r]) => v !== undefined && <div key={k} className={v > 80 ? 'hot' : ''}>
        <span>{k}<b>{Math.round(v)}%</b></span><i><i style={{ width: `${Math.min(100, v)}%` }} /></i>{r ? <small>Resets {new Date(r * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</small> : null}
      </div>)}</div>}
    </section>
  )
}

function Timeline({ items }: { items: ActivityItem[] }) {
  const s = useUI(), today = startOfDay()
  const open = (x: ActivityItem) => { if (s.runtime[x.terminalId]) goTerminal(x.terminalId); else if (s.state.tabs.some((t) => t.id === x.tabId)) goTab(x.tabId); else toast({ title: 'That tab is closed', body: 'Find it in the archive.', kind: 'info' }, 2500) }
  const day = (h: string, l: ActivityItem[]) => l.length > 0 && <div key={h}><h6>{h}</h6>{l.slice(0, 40).map((x) => <button key={x.id} onClick={() => open(x)}>
    <StatusIcon s={TRIGGER[x.trigger].s} size={12} /><span className="col"><span className="name">{x.name}</span><span className="sub">{TRIGGER[x.trigger].word}{x.turnMs ? ` after ${dur(x.turnMs)}` : ''}{x.detail ? ` · ${x.detail}` : ''}</span></span><span className="sub when">{clock(x.at)}<br />{x.space}</span>
  </button>)}</div>
  return <div className="hlist tl">{day('Today', items.filter((x) => x.at >= today))}{day('Yesterday', items.filter((x) => x.at < today))}</div>
}
