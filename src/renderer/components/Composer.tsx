import { useEffect, useRef, useState } from 'react'
import { PERMISSION_MODES, type Profile } from '@shared/model'
import type { SessionInfo } from '@shared/protocol'
import { spaceName, uid } from '@shared/tabOps'
import { call } from '../api'
import { fail, goSpace, goTab, goTerminal, guard, newTab, op, openSpace, set, toast, ui, useUI } from '../stores/store'
import { dur } from './bits'
import { Icon, Kbd } from './icons'
import { keyFor } from './Sidebar'

const MODELS = ['', 'opus', 'sonnet', 'haiku'] as const
const MODE = { default: 'Your Claude default', manual: 'Ask every time', plan: 'Plan first', acceptEdits: 'Accept edits', auto: 'Auto', dontAsk: "Don't ask", bypassPermissions: 'Bypass all permissions' }
const tilde = (p: string) => p.replace(/^\/Users\/[^/]+/, '~')
const recentFolders = (list: SessionInfo[]) => [...new Map(list.map((x) => [x.cwd, x])).values()].filter((x) => !x.cwd.startsWith('/private/') && !x.cwd.includes('/Application Support/'))

export function Welcome() {
  const [recent, setRecent] = useState<SessionInfo[]>([])
  useEffect(() => { call('sessions', {}).then((l) => setRecent(recentFolders(l).slice(0, 6)), () => {}) }, [])
  return (
    <div className="page"><div className="pagein narrow">
      <h1>Open a folder to begin</h1>
      <p className="lede">Each folder is a space. Run as many Claude tabs in it as you like; this app tells you which one needs you.</p>
      <button className="primary big" onClick={() => void openSpace()}><Icon n="folder" />Open folder<Kbd k={keyFor('space.new')} /></button>
      {recent.length > 0 && <><h5>Recent Claude folders</h5><div className="rows">{recent.map((x) => <button key={x.cwd} onClick={() => void openSpace(x.cwd)}><Icon n="folder" /><span className="name">{x.cwd.split('/').pop()}</span><span className="sub">{tilde(x.cwd)}</span></button>)}</div></>}
    </div></div>
  )
}

export function Composer() {
  const s = useUI(), sp = s.state.spaces.find((x) => x.id === s.spaceId), git = sp && s.git[sp.id]
  const [p, setP] = useState<Profile>({ id: '', name: '', model: '', permissionMode: 'default', prompt: '' })
  const [other, setOther] = useState(false), [wt, setWt] = useState<string | null>(null), [name, setName] = useState(''), [more, setMore] = useState(false), [busy, setBusy] = useState(false)
  const [list, setList] = useState<SessionInfo[]>([]), box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { box.current?.focus() }, [s.spaceId])
  useEffect(() => { let on = true; setList([]); if (sp) call('sessions', { cwd: sp.path }).then((l) => on && setList(l.slice(0, 5)), () => {}); return () => { on = false } }, [sp?.id])
  if (!sp) return <Welcome />
  const go = async () => {
    if (busy || (wt !== null && !wt.trim())) return
    const launch = { model: p.model.trim() || undefined, permissionMode: p.permissionMode, prompt: p.prompt.trim() || undefined }
    setBusy(true)
    try {
      if (wt?.trim()) { const r = await call('worktree.create', { spaceId: sp.id, branch: wt.trim(), launch }); if (r.tabId) { if (name.trim()) await op({ op: 'tab.rename', id: r.tabId, name }); goTab(r.tabId) } }
      else { const r = await call('tab.create', { spaceId: sp.id, cwd: sp.path, kind: 'claude', launch, name: name.trim() || undefined }); goTab(r.tabId) }
      set({ compose: false })
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const open = new Map(Object.values(s.state.terminals).filter((t) => t.sessionId).map((t) => [t.sessionId!, t.id]))
  const resume = async (x: SessionInfo) => {
    const have = open.get(x.id)
    if (have) return goTerminal(have)
    const r = await guard(call('tab.create', { spaceId: sp.id, cwd: x.cwd, kind: 'claude', launch: { resume: x.id } }))
    if (r) { goTab(r.tabId); set({ compose: false }) }
  }
  return (
    <div className="page" onKeyDown={(e) => { if (e.key === 'Escape') set({ compose: false }) }}><div className="pagein">
      <h1>What should Claude work on?</h1>
      <div className="composer">
        <textarea ref={box} rows={4} aria-label="Prompt" placeholder="Describe the task, or leave empty to start a blank session" value={p.prompt} onChange={(e) => setP({ ...p, prompt: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void go() } }} />
        <div className="cbar">
          <label className="sel"><Icon n="folder" size={14} /><select aria-label="Space" value={sp.id} onChange={(e) => { goSpace(e.target.value); set({ compose: true }) }}>{s.state.spaces.map((x) => <option key={x.id} value={x.id}>{spaceName(x)}</option>)}</select></label>
          <label className="sel"><Icon n="spark" size={14} /><select aria-label="Model" value={other ? '*' : p.model} onChange={(e) => { const v = e.target.value; setOther(v === '*'); setP({ ...p, model: v === '*' ? '' : v }) }}>{MODELS.map((m) => <option key={m} value={m}>{m ? m[0]!.toUpperCase() + m.slice(1) : 'Default model'}</option>)}<option value="*">Other…</option></select></label>
          <label className="sel"><select aria-label="Permission mode" value={p.permissionMode} onChange={(e) => setP({ ...p, permissionMode: e.target.value as Profile['permissionMode'] })}>{PERMISSION_MODES.map((m) => <option key={m} value={m}>{MODE[m]}</option>)}</select></label>
          {git?.isRepo && <button className={`sel ${wt !== null ? 'on' : ''}`} aria-pressed={wt !== null} onClick={() => setWt(wt === null ? '' : null)}><Icon n="branch" size={14} />{wt === null ? git.branch ?? 'Worktree' : 'New worktree'}</button>}
          <button className="sel" aria-expanded={more} onClick={() => setMore(!more)} aria-label="More options"><Icon n="more" size={14} /></button>
          <span className="spring" />
          <button className="primary send" disabled={busy || (wt !== null && !wt.trim())} onClick={() => void go()} aria-label="Start Claude">{busy ? 'Starting…' : 'Start'}<Kbd k="↩" /></button>
        </div>
        {(wt !== null || other || more) && <div className="cmore">
          {wt !== null && <label>New worktree branch<input autoFocus value={wt} placeholder="feature/name" onChange={(e) => setWt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void go() }} /></label>}
          {other && <label>Model id<input value={p.model} placeholder="claude-…" onChange={(e) => setP({ ...p, model: e.target.value })} /></label>}
          {more && <label>Tab name<input value={name} placeholder="Automatic" onChange={(e) => setName(e.target.value)} /></label>}
          {more && <button onClick={() => { const n = name.trim() || p.prompt.trim().slice(0, 30) || `Preset ${s.state.profiles.length + 1}`; void op({ op: 'profile.save', profile: { ...p, id: uid(), name: n } }); toast({ title: `Saved preset "${n}"`, kind: 'info' }, 2000) }}>Save as preset</button>}
        </div>}
        {p.permissionMode === 'bypassPermissions' && <p className="warn">Claude will run any command without asking. Use only in a sandbox.</p>}
      </div>
      <div className="quick">
        {s.state.profiles.map((x) => <span key={x.id} className="chip2"><button onClick={() => { setP(x); setOther(!!x.model && !MODELS.includes(x.model as never)); box.current?.focus() }}>{x.name}</button><button aria-label={`Delete preset ${x.name}`} onClick={() => void op({ op: 'profile.delete', id: x.id })}><Icon n="close" size={11} /></button></span>)}
        <button className="chip2 solo" onClick={() => set({ compose: false })}>Cancel<Kbd k="esc" /></button>
      </div>
      {list.length > 0 && <><h5>Pick up where you left off</h5><div className="rows">{list.map((x) => <button key={x.id} onClick={() => void resume(x)}><Icon n="clock" /><span className="name">{x.title}</span><span className="sub">{open.has(x.id) ? 'open' : `${dur(Date.now() - x.updated)} ago${x.archived ? ' · kept copy' : ''}`}</span></button>)}</div></>}
    </div></div>
  )
}

/** A space with no tabs: one obvious action, and what you were last doing here. */
export function EmptySpace() {
  const s = useUI(), sp = s.state.spaces.find((x) => x.id === s.spaceId), [list, setList] = useState<SessionInfo[]>([])
  useEffect(() => { let on = true; setList([]); if (sp) call('sessions', { cwd: sp.path }).then((l) => on && setList(l.slice(0, 5)), () => {}); return () => { on = false } }, [sp?.id])
  if (!sp) return <Welcome />
  return (
    <div className="page"><div className="pagein narrow">
      <h1>No tabs in {spaceName(sp)}</h1>
      <div className="quick"><button className="primary big" onClick={() => void newTab('shell', { cwd: sp.path })}><Icon n="terminal" />New terminal<Kbd k={keyFor('tab.new')} /></button></div>
      {list.length > 0 && <><h5>Resume a Claude session</h5><div className="rows">{list.map((x) => <button key={x.id} onClick={() => void guard(call('tab.create', { spaceId: sp.id, cwd: x.cwd, kind: 'claude', launch: { resume: x.id } })).then((r) => r && goTab(r.tabId))}><Icon n="clock" /><span className="name">{x.title}</span><span className="sub">{dur(Date.now() - x.updated)} ago</span></button>)}</div></>}
    </div></div>
  )
}
