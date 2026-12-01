import { useEffect, useMemo, useRef, useState } from 'react'
import type { Label } from '@shared/model'
import type { SessionInfo } from '@shared/protocol'
import { leadingEmoji } from '@shared/icons'
import { allColors, BUILTIN_COLORS, COLOR_ROWS, cssFill, ICON_STYLES, MAX_LABELS, symbolNames } from '@shared/marks'
import { labelGroups, leaves, spaceName, uid } from '@shared/tabOps'
import { call } from '../api'
import { COMMANDS, keyOf, pretty } from '../stores/commands'
import { activeLeaf, activeTab, fail, goSpace, goTab, goTerminal, guard, nameOf, needsAttention, op, reasonOf, set, spaceLabel, statusOf, toast, ui, useUI, type Overlay } from '../stores/store'
import { dur, Modal, StatusIcon, statusWord, Swatches } from './bits'
import { Icon, Kbd } from './icons'
import { addIcons, IconPicker, Mark } from './marks'
import { SettingsPanel } from './Settings'
import { TerminalView } from './Terminal'

const close = () => set({ overlay: null })

const CMD_ICON: Record<string, string> = { compose: 'send', attention: 'bell', inbox: 'inbox', 'tab.claude': 'spark', 'tab.new': 'terminal', resume: 'clock', fork: 'fork', 'tab.edit': 'palette', 'tab.rename': 'edit', 'tab.pin': 'pin', 'tab.group': 'group', 'tab.labels': 'tag', 'tab.icon': 'spark', 'tab.new2': 'terminal', labels: 'tag', 'tab.color': 'palette', 'tab.mute': 'mute', 'tab.settle': 'away', 'tab.note': 'note', 'tab.queue': 'queue', broadcast: 'broadcast', snippets: 'note', 'pane.right': 'splitRight', 'pane.down': 'splitDown', 'pane.zoom': 'zoom', 'pane.close': 'close', find: 'search', changes: 'diff', sidebar: 'sidebar', 'space.new': 'folder', 'space.rename': 'edit', worktree: 'branch', settings: 'gear', updates: 'away', data: 'server', 'tab.reopen': 'clock' }
function Palette() {
  const s = useUI(), [q, setQ] = useState(''), [i, setI] = useState(0), list = useRef<HTMLDivElement>(null)
  const sections = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean), hit = (t: string) => words.every((w) => t.toLowerCase().includes(w))
    const tabs = s.state.tabs.map((t) => ({ id: t.id, text: nameOf(t, s), hint: spaceLabel(t), find: `go to ${nameOf(t, s)} ${spaceLabel(t)} ${t.labelIds.map((l) => s.state.labels.find((x) => x.id === l)?.name).join(' ')}`, key: '', mark: <StatusIcon s={statusOf(t, s.runtime)} size={14} />, run: () => { close(); goTab(t.id) } }))
    const spaces = s.state.spaces.map((p) => ({ id: p.id, text: spaceName(p), hint: p.path.replace(/^\/Users\/[^/]+/, '~'), find: `space ${spaceName(p)} ${p.path}`, key: '', mark: <Icon n="folder" />, run: () => { close(); goSpace(p.id) } }))
    const cmds = COMMANDS.filter((c) => c.id !== 'palette').map((c) => ({ id: c.id, text: c.title, hint: '', find: c.title, key: pretty(keyOf(c)), mark: <Icon n={CMD_ICON[c.id] ?? 'chevron'} />, run: () => { close(); c.run() } }))
    const rank = (x: { find: string }) => (x.find.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1), pick = <T extends { find: string }>(l: T[], n: number) => l.filter((x) => hit(x.find)).map((x, i) => ({ x, i })).sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i).map(({ x }) => x).slice(0, n)
    return q ? [['Commands', pick(cmds, 30)], ['Tabs', pick(tabs, 20)], ['Spaces', pick(spaces, 10)]] as const : [['Tabs', pick(tabs, 6)], ['Commands', pick(cmds, 60)], ['Spaces', pick(spaces, 10)]] as const
  }, [q, s.state, s.runtime])
  const flat = sections.flatMap(([, l]) => l)
  useEffect(() => { list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }, [i])
  let k = -1
  return (
    <Modal title="Command palette" bare>
      <div className="pq"><Icon n="search" size={18} /><input placeholder="Search commands, tabs and spaces" aria-label="Search commands" role="combobox" aria-expanded="true" aria-controls="pal" aria-activedescendant={flat[i] ? `pal-${flat[i].id}` : undefined} value={q} onChange={(e) => { setQ(e.target.value); setI(0) }} onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(flat.length - 1, x + 1)) }
        if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)) }
        // Without this the same Enter would also press whatever the next dialog focuses.
        if (e.key === 'Enter') { e.preventDefault(); flat[i]?.run() }
      }} /></div>
      <div className="list pal" id="pal" role="listbox" ref={list}>{sections.map(([h, l]) => l.length > 0 && <div key={h}><h5>{h}</h5>{l.map((x) => { k++; const n = k; return <button key={x.id} id={`pal-${x.id}`} role="option" aria-selected={n === i} tabIndex={-1} className={n === i ? 'on' : ''} onMouseMove={() => setI(n)} onClick={x.run}>{x.mark}<span className="name">{x.text}</span><span className="sub">{x.hint}</span><Kbd k={x.key} /></button> })}</div>)}
        {!flat.length && <p className="hint">Nothing matches "{q}".</p>}</div>
    </Modal>
  )
}
function Inbox() {
  const s = useUI(), list = needsAttention(s)
  const part = (h: string, f: (st: string) => boolean) => { const l = list.filter((a) => f(a.rt.status)); return l.length > 0 && <div key={h}><h5>{h}</h5>{l.map((a) => <button key={a.id} data-autofocus={a === list[0] ? '' : undefined} onClick={() => goTerminal(a.id)}>
    <StatusIcon s={a.rt.status} size={16} /><span className="col"><span className="name"><Mark icon={a.tab.icon} color={a.tab.color} size={14} />{nameOf(a.tab, s)}</span><span className="sub wrap">{reasonOf(a.rt) ?? statusWord(a.rt.status)}</span></span><span className="sub">{spaceLabel(a.tab)}<br />{dur(Date.now() - a.rt.since)} ago</span>
  </button>)}</div> }
  return (
    <Modal title="Inbox">
      {list.length ? <div className="list tall inbox">{part('Needs you', (x) => x !== 'done')}{part('Finished', (x) => x === 'done')}</div>
        : <div className="clear"><Icon n="check" size={28} /><b>All caught up</b><span>Agents that finish or need you show up here.</span></div>}
    </Modal>
  )
}
function Confirm({ o }: { o: Extract<Overlay, { kind: 'confirm' }> }) {
  return <Modal title={o.title} foot={<><button data-autofocus onClick={close}>Cancel</button><button className="danger" onClick={() => { close(); o.run() }}>{o.action}</button></>}><p>{o.body}</p></Modal>
}
function Choose({ o }: { o: Extract<Overlay, { kind: 'choose' }> }) {
  return <Modal title={o.title} foot={<><button data-autofocus onClick={close}>Cancel</button><span className="spring" />{o.options.map((x) => <button key={x.label} className={x.danger ? 'danger' : 'primary'} onClick={() => { close(); x.run() }}>{x.label}</button>)}</>}><p>{o.body}</p></Modal>
}
function IconFor({ tabIds }: { tabIds: string[] }) {
  const s = useUI(), tabs = s.state.tabs.filter((t) => tabIds.includes(t.id)), first = tabs[0]
  return <Modal title={`Icon for ${tabs.length === 1 ? nameOf(tabs[0]!, s) : `${tabs.length} tabs`}`}><IconPicker value={first?.icon ?? null} color={first?.color} onPick={(icon) => void op({ op: 'tab.update', ids: tabIds, patch: { icon } })} /></Modal>
}
const letters = () => 'c' + Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => String.fromCharCode(97 + (n % 26))).join('')
function EmojiBox({ value, label, onSave }: { value: string; label: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return <input className="emoji-input" aria-label={label} title="Emoji (⌃⌘Space opens the emoji picker)" value={v} onChange={(e) => { setV(e.target.value); const x = leadingEmoji(e.target.value); if (x) { onSave(x); setV(x) } else if (!e.target.value.trim()) onSave('') }} onBlur={() => setV(value)} />
}
function Labels() {
  const s = useUI(), st = s.state.settings, [view, setView] = useState<'labels' | 'colors' | 'icons'>('labels'), [group, setGroup] = useState(''), labels = s.state.labels, groups = labelGroups(s.state), full = labels.length >= MAX_LABELS
  const save = (l: Label) => void op({ op: 'label.save', label: l }), colors = allColors(st)
  const addTo = (g: string) => void op({ op: 'label.save', label: { id: uid(), name: 'New label', color: 'blue', icon: '🏷️', group: g, colorId: null, iconStyle: null, symbol: null } })
  const custom = (next: typeof st.customColors) => void op({ op: 'settings', patch: { customColors: next } }), prefs = (p: Partial<typeof st.colorPrefs>) => void op({ op: 'settings', patch: { colorPrefs: { ...st.colorPrefs, ...p } } })
  const hide = (id: string, on: boolean) => prefs({ hidden: on ? st.colorPrefs.hidden.filter((x) => x !== id) : [...new Set([...st.colorPrefs.hidden, id])] })
  return (
    <Modal title="Labels, colors and icons" wide foot={view === 'labels' ? <><button onClick={() => void op({ op: 'label.defaults' })}>Restore starter labels</button><span className="spring" /><small>{labels.length} of {MAX_LABELS}</small></> : undefined}>
      <div className="seg" role="tablist" aria-label="Edit">{([['labels', 'Labels'], ['colors', 'Colors'], ['icons', 'Icons']] as const).map(([v, n]) => <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{n}</button>)}</div>
      {view === 'labels' ? <div className="list tall">{groups.map((g) => <section key={g} className="lgroup" aria-label={g}><header><h5>{g}</h5><button className="mini" disabled={full} onClick={() => addTo(g)}>Add label</button></header>
        {labels.filter((l) => l.group === g).map((l, i, mine) => { const used = s.state.tabs.filter((t) => t.labelIds.includes(l.id)).length; return <div key={l.id} className="lrow" role="group" aria-label={l.name}>
          <EmojiBox label={`Emoji of ${l.name}`} value={l.icon && !l.icon.startsWith('sym:') ? l.icon : ''} onSave={(v) => save({ ...l, icon: v || null })} />
          <input aria-label={`Name of ${l.name}`} defaultValue={l.name} key={l.name} maxLength={60} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== l.name) save({ ...l, name: e.target.value }) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
          <select aria-label={`Group of ${l.name}`} value={l.group} onChange={(e) => save({ ...l, group: e.target.value })}>{groups.map((x) => <option key={x}>{x}</option>)}</select>
          <select aria-label={`Color of ${l.name}`} value={l.colorId ?? ''} onChange={(e) => save({ ...l, colorId: e.target.value || null })}><option value="">No color</option>{COLOR_ROWS.map((r) => <optgroup key={r} label={r}>{colors.filter((c) => c.group === r).map((c) => <option key={c.id} value={c.id}>{c.emoji || '●'} {c.name}{c.hidden ? ' (hidden)' : ''}</option>)}</optgroup>)}</select>
          <select aria-label={`Icon style of ${l.name}`} value={l.iconStyle ?? ''} onChange={(e) => save({ ...l, iconStyle: e.target.value || null })}><option value="">Any icon</option>{ICON_STYLES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
          <select aria-label={`Symbol of ${l.name}`} value={l.symbol ?? ''} onChange={(e) => save({ ...l, symbol: e.target.value || null })}><option value="">Any symbol</option>{Object.entries(symbolNames).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
          <button className="ib sm up" aria-label={`Move ${l.name} up`} disabled={i === 0} onClick={() => void op({ op: 'label.move', id: l.id, before: mine[i - 1]!.id })}><Icon n="down" size={13} /></button><button className="ib sm" aria-label={`Move ${l.name} down`} disabled={i === mine.length - 1} onClick={() => void op({ op: 'label.move', id: mine[i + 1]!.id, before: l.id })}><Icon n="down" size={13} /></button>
          <button className="ib sm" aria-label={`Delete ${l.name}`} onClick={() => { const go = () => void op({ op: 'label.delete', id: l.id }); if (!used) go(); else set({ overlay: { kind: 'confirm', title: `Delete label "${l.name}"?`, body: `It will be removed from ${used} tab${used === 1 ? '' : 's'}.`, action: 'Delete label', run: () => { go(); setTimeout(() => set({ overlay: { kind: 'labels' } }), 60) } } }) }}><Icon n="trash" size={13} /></button>
        </div> })}</section>)}
        <div className="row"><input aria-label="New group" placeholder="New group" maxLength={40} value={group} onChange={(e) => setGroup(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && group.trim() && !full) { addTo(group.trim()); setGroup('') } }} /><button disabled={!group.trim() || full} onClick={() => { addTo(group.trim()); setGroup('') }}>Add group</button></div></div>
      : view === 'icons' ? <div className="list tall"><section className="lgroup" aria-label="Your icons"><header><h5>Your icons</h5><button className="mini" onClick={() => void addIcons()}>Add pictures…</button></header>
        {st.customIcons.map((c) => { const put = (n: typeof st.customIcons) => void op({ op: 'settings', patch: { customIcons: n } }), used = s.state.tabs.filter((t) => t.icon === `img:${c.id}`).length + labels.filter((l) => l.icon === `img:${c.id}`).length; return <div key={c.id} className="crow wide" role="group" aria-label={c.name}><img className="cimg" src={c.data} width={22} height={22} alt="" /><input aria-label={`Name of ${c.name}`} defaultValue={c.name} key={c.name} maxLength={30} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== c.name) put(st.customIcons.map((x) => (x.id === c.id ? { ...x, name: e.target.value.trim() } : x))) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /><small>{used ? `used ${used}×` : ''}</small><button className="ib sm" aria-label={`Delete ${c.name}`} onClick={() => put(st.customIcons.filter((x) => x.id !== c.id))}><Icon n="trash" size={13} /></button></div> })}
        {!st.customIcons.length && <p className="hint">Add a PNG, JPEG, SVG, WebP or GIF. It becomes a small icon for tabs, stored with your setup and included in backups and exports.</p>}</section>
        <section className="lgroup" aria-label="Symbols"><header><h5>Symbols</h5></header><div className="igrid">{Object.entries(symbolNames).map(([id, n]) => <span key={id} className="ipick" title={n}><Mark icon={`sym:${id}`} color="blue" size={18} /></span>)}</div></section></div>
      : <div className="list tall">{COLOR_ROWS.slice(0, 4).map((r) => <section key={r} className="lgroup" aria-label={r}><header><h5>{r}</h5></header><div className="cgrid">{BUILTIN_COLORS.filter((c) => c.group === r).map((c) => { const on = !st.colorPrefs.hidden.includes(c.id); return <div key={c.id} className="crow" role="group" aria-label={c.name}><span className="cm cm-sw" style={{ background: cssFill(c) }} /><span className="name">{c.name}</span><EmojiBox label={`Emoji of ${c.name}`} value={st.colorPrefs.emojis[c.id] ?? c.emoji} onSave={(v) => { const e = { ...st.colorPrefs.emojis }; if (!v || v === c.emoji) delete e[c.id]; else e[c.id] = v; prefs({ emojis: e }) }} /><input type="checkbox" role="switch" aria-label={`Show ${c.name}`} checked={on} onChange={(e) => hide(c.id, e.target.checked)} /></div> })}</div></section>)}
        <section className="lgroup" aria-label="Custom"><header><h5>Custom</h5><button className="mini" onClick={() => custom([...st.customColors, { id: letters(), name: 'My color', value: '#5b5bd6', emoji: '🔷' }])}>Add color</button></header>
          {st.customColors.map((c, i) => { const put = (p: Partial<typeof c>) => custom(st.customColors.map((x, k) => (k === i ? { ...x, ...p } : x))); return <div key={c.id} className="crow wide" role="group" aria-label={c.name}><span className="cm cm-sw" style={{ background: cssFill({ ...c, group: 'Custom' }) }} />
            <input aria-label={`Name of ${c.name}`} defaultValue={c.name} key={c.name} maxLength={30} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== c.name) put({ name: e.target.value.trim() }) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
            <select aria-label={`Kind of ${c.name}`} value={c.gradient ? 'gradient' : 'solid'} onChange={(e) => e.target.value === 'gradient' ? put({ gradient: [c.value ?? '#5b5bd6', '#d6336c'], value: undefined }) : put({ value: c.gradient?.[0] ?? '#5b5bd6', gradient: undefined })}><option value="solid">Solid</option><option value="gradient">Gradient</option></select>
            <input type="color" aria-label={`First color of ${c.name}`} value={c.gradient?.[0] ?? c.value ?? '#5b5bd6'} onChange={(e) => c.gradient ? put({ gradient: [e.target.value, c.gradient[1]] }) : put({ value: e.target.value })} />{c.gradient && <input type="color" aria-label={`Second color of ${c.name}`} value={c.gradient[1]} onChange={(e) => put({ gradient: [c.gradient![0], e.target.value] })} />}
            <EmojiBox label={`Emoji of ${c.name}`} value={c.emoji} onSave={(v) => put({ emoji: v })} /><input type="checkbox" role="switch" aria-label={`Show ${c.name}`} checked={!st.colorPrefs.hidden.includes(c.id)} onChange={(e) => hide(c.id, e.target.checked)} /><button className="ib sm" aria-label={`Delete ${c.name}`} onClick={() => custom(st.customColors.filter((x) => x.id !== c.id))}><Icon n="trash" size={13} /></button></div> })}
          {!st.customColors.length && <p className="hint">Add your own, solid or a two-color gradient.</p>}</section></div>}
    </Modal>
  )
}
function Resume() {
  const s = useUI(), sp = s.state.spaces.find((x) => x.id === s.spaceId)
  const [all, setAll] = useState(false), [list, setList] = useState<SessionInfo[] | null>(null), [q, setQ] = useState('')
  useEffect(() => { setList(null); call('sessions', all || !sp ? {} : { cwd: sp.path }).then(setList, fail) }, [all])
  const open = new Map(Object.values(s.state.terminals).filter((t) => t.sessionId).map((t) => [t.sessionId!, t.id]))
  const go = async (x: SessionInfo, fork: boolean) => {
    const have = open.get(x.id)
    if (have && !fork) return goTerminal(have)
    const r = await guard(call('tab.create', { path: x.cwd, kind: 'claude', cwd: x.cwd, launch: { resume: x.id, fork } }))
    if (r) { close(); goTab(r.tabId) }
  }
  return (
    <Modal title="Resume a Claude session" wide>
      <div className="row"><input placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} /><label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> All folders</label></div>
      <div className="list tall">{list?.filter((x) => `${x.title} ${x.cwd}`.toLowerCase().includes(q.toLowerCase())).map((x) => <div key={x.id} className="sess"><button onClick={() => void go(x, false)}><span className="col"><span className="name">{x.title}</span><span className="sub">{x.cwd.replace(/^\/Users\/[^/]+/, '~')} · {dur(Date.now() - x.updated)} ago{open.has(x.id) ? ' · open' : ''}</span></span></button><button className="mini" onClick={() => void go(x, true)}>Fork</button></div>)}
        {list === null ? <p className="hint">Reading sessions…</p> : !list.length && <p className="hint">No sessions found here.</p>}</div>
    </Modal>
  )
}
function Queue({ tabId }: { tabId: string }) {
  const s = useUI(), t = s.state.tabs.find((x) => x.id === tabId), [v, setV] = useState('')
  if (!t) return null
  const save = (queue: string[]) => void op({ op: 'tab.queue', id: tabId, queue })
  const add = () => { if (v.trim()) { save([...t.queue, v.trim()]); setV('') } }
  return (
    <Modal title={`Queue for ${nameOf(t, s)}`} foot={<button className="primary" disabled={!v.trim()} onClick={add}>Add to queue (⌘↩)</button>}>
      <p className="hint">Sent one at a time when Claude finishes a turn. Held while it is asking you something or you are typing.</p>
      <textarea rows={4} aria-label="Prompt" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && e.metaKey) add() }} />
      <ol className="queue">{t.queue.map((x, i) => <li key={i}><span>{x}</span><button aria-label="Move up" disabled={!i} onClick={() => { const q = [...t.queue]; [q[i - 1], q[i]] = [q[i]!, q[i - 1]!]; save(q) }}>↑</button><button aria-label="Remove" onClick={() => save(t.queue.filter((_, k) => k !== i))}>×</button></li>)}</ol>
    </Modal>
  )
}
function Broadcast({ tabIds }: { tabIds: string[] }) {
  const s = useUI(), all = s.state.tabs.filter((t) => leaves(t.root).some((l) => s.runtime[l.terminalId]?.app))
  const [on, setOn] = useState<string[]>(tabIds.length ? tabIds : []), [v, setV] = useState('')
  const chosen = all.filter((t) => on.includes(t.id)), ok = chosen.filter((t) => statusOf(t, s.runtime) !== 'blocked')
  const send = async () => {
    let n = 0
    for (const t of ok) {
      const l = leaves(t.root).find((x) => x.id === t.focusedPane && s.runtime[x.terminalId]?.app) ?? leaves(t.root).find((x) => s.runtime[x.terminalId]?.app)!
      try { await call('send', { id: l.terminalId, text: v }); n++ } catch (e) { fail(e) }
    }
    close(); toast({ title: `Sent to ${n} tab${n === 1 ? '' : 's'}`, kind: 'info' }, 2500)
  }
  return (
    <Modal title="Send to several tabs" foot={<button className="primary" disabled={!v.trim() || !ok.length} onClick={() => void send()}>Send to {ok.length} tab{ok.length === 1 ? '' : 's'}</button>}>
      <textarea rows={4} aria-label="Prompt" value={v} onChange={(e) => setV(e.target.value)} />
      <div className="list tall">{all.map((t) => { const b = statusOf(t, s.runtime) === 'blocked'; return <label key={t.id} className="check"><input type="checkbox" checked={on.includes(t.id)} onChange={(e) => setOn(e.target.checked ? [...on, t.id] : on.filter((x) => x !== t.id))} /><StatusIcon s={statusOf(t, s.runtime)} /><span className="name">{nameOf(t, s)}</span><span className="sub">{spaceLabel(t)}{b ? ' · skipped: waiting for your decision' : ''}</span></label> })}{!all.length && <p className="hint">No Claude tabs are running.</p>}</div>
    </Modal>
  )
}
function Worktree({ spaceId }: { spaceId: string }) {
  const [b, setB] = useState(''), [base, setBase] = useState(''), [start, setStart] = useState(true), [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); try { const r = await call('worktree.create', { spaceId, branch: b.trim(), base: base.trim() || undefined, ...(start ? { launch: {} } : {}) }); close(); set({ spaceId: r.spaceId }); if (r.tabId) goTab(r.tabId) } catch (e) { fail(e); setBusy(false) } }
  return (
    <Modal title="New git worktree" foot={<button className="primary" disabled={!b.trim() || busy} onClick={() => void go()}>Create</button>}>
      <p className="hint">A separate checkout of the repo on its own branch, so agents don't edit the same files.</p>
      <label>Branch<input value={b} placeholder="feature/name" onChange={(e) => setB(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && b.trim()) void go() }} /></label>
      <label>Start from (optional)<input value={base} placeholder="Current commit" onChange={(e) => setBase(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={start} onChange={(e) => setStart(e.target.checked)} /> Start Claude in it</label>
    </Modal>
  )
}
function Snippets() {
  const s = useUI(), [name, setName] = useState(''), [text, setText] = useState('')
  const insert = (t: string) => { const l = activeLeaf(); close(); if (l) void guard(call('send', { id: l.terminalId, text: t, enter: false })) }
  return (
    <Modal title="Prompt snippets">
      <div className="list">{s.state.snippets.map((x) => <div key={x.id} className="sess"><button onClick={() => insert(x.text)}><span className="col"><span className="name">{x.name}</span><span className="sub">{x.text.slice(0, 90)}</span></span></button><button className="mini" onClick={() => { setName(x.name); setText(x.text) }}>Copy to editor</button><button className="mini" onClick={() => void op({ op: 'snippet.delete', id: x.id })}>Delete</button></div>)}{!s.state.snippets.length && <p className="hint">Save prompts you reuse. Choosing one types it without pressing Enter.</p>}</div>
      <label>Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Prompt<textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button disabled={!name.trim() || !text.trim()} onClick={() => { const have = s.state.snippets.find((x) => x.name === name.trim()); void op({ op: 'snippet.save', snippet: { id: have?.id ?? uid(), name: name.trim(), text } }); setName(''); setText('') }}>Save snippet</button>
    </Modal>
  )
}
function Peek({ terminalId }: { terminalId: string }) {
  const s = useUI(), t = s.state.tabs.find((x) => leaves(x.root).some((l) => l.terminalId === terminalId))
  const shown = activeTab(s)?.id === t?.id
  useEffect(() => { if (shown || !t) { close(); if (t) goTerminal(terminalId) } }, [shown, !t])
  if (!t || shown) return null
  return <Modal title={nameOf(t, s)} wide foot={<button className="primary" onClick={() => goTerminal(terminalId)}>Open tab</button>}><div className="peek"><TerminalView id={terminalId} active /></div></Modal>
}
export function Overlays() {
  const o = useUI((s) => s.overlay)
  switch (o?.kind) {
    case 'palette': return <Palette />
    case 'inbox': return <Inbox />
    case 'confirm': return <Confirm o={o} />
    case 'labels': return <Labels />
    case 'choose': return <Choose o={o} />
    case 'icon': return <IconFor tabIds={o.tabIds} />
    case 'resume': return <Resume />
    case 'queue': return <Queue tabId={o.tabId} />
    case 'broadcast': return <Broadcast tabIds={o.tabIds} />
    case 'worktree': return <Worktree spaceId={o.spaceId} />
    case 'snippets': return <Snippets />
    case 'settings': return <SettingsPanel start={o.section} />
    case 'peek': return <Peek terminalId={o.terminalId} />
    case 'color': return <Modal title={o.title}><Swatches value={o.value} onPick={(c) => { o.onPick(c); if (!c?.startsWith('#')) close() }} /></Modal>
    default: return null
  }
}
export function Toasts() {
  const list = useUI((s) => s.toasts), drop = (id: number) => set({ toasts: ui().toasts.filter((x) => x.id !== id) })
  return <div className="toasts" role="status" aria-live="polite">{list.map((t) => (
    <div key={t.id} className={`toast k-${t.kind}`}>
      <button className="main" onClick={() => { if (t.terminalId) goTerminal(t.terminalId); else if (t.tabId) goTab(t.tabId); drop(t.id) }}>
        {['done', 'blocked', 'error', 'exited'].includes(t.kind) && <StatusIcon s={t.kind as 'done'} size={16} />}
        <span className="col"><b>{t.title}</b>{(t.body || t.subtitle) && <span className="sub wrap two">{[t.body, t.subtitle].filter(Boolean).join(' · ')}</span>}</span>
      </button><button className="ib sm" aria-label="Dismiss" onClick={() => drop(t.id)}><Icon n="close" size={12} /></button>
    </div>))}</div>
}
