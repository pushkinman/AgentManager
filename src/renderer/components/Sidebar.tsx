import { useState } from 'react'
import type { Space, Tab } from '@shared/model'
import { rollup, urgency } from '@shared/status'
import { leaves, spaceName } from '@shared/tabOps'
import { call } from '../api'
import { keyOf, COMMANDS, pretty } from '../stores/commands'
import { agents, compose, foldSpace, goHome, goSpace, newTabFolder, goTab, goTerminal, guard, leadPane, nameOf, needsAttention, unreadTabs, newTab, op, openSpace, reasonOf, set, spaceLabel, statusOf, ui, useUI, type MenuItem } from '../stores/store'
import { hex } from '../themes/colors'
import { dur, InlineRename, openMenu, StatusIcon, useNow } from './bits'
import { Icon, IconButton, Kbd } from './icons'
import { labelTitle, Mark } from './marks'
import { SelectionBar } from './SelectionBar'
import { MIME_GROUP, MIME_TAB, TabItem, TabList, type Drop } from './TabItem'

export const tilde = (p: string) => p.replace(/^\/Users\/[^/]+/, '~')
export const keyFor = (id: string) => { const c = COMMANDS.find((x) => x.id === id); return c ? pretty(keyOf(c)) : '' }

const newIn = (sp: Space) => { goSpace(sp.id); void newTab('shell', { cwd: sp.path, groupId: null }) }
export const newMenu = (): MenuItem[] => [
  { label: 'New tab', icon: 'terminal', key: keyFor('tab.new'), run: () => void newTab('shell') },
  { label: 'New tab running Claude', icon: 'spark', key: keyFor('tab.claude'), run: () => void newTab('claude') },
  { label: 'Start Claude with a prompt…', icon: 'send', key: keyFor('compose'), run: () => compose() }
]
function spaceMenu(sp: Space): MenuItem[] {
  const mine = ui().state.tabs.filter((t) => t.spaceId === sp.id)
  const busy = mine.filter((t) => ['working', 'blocked'].includes(statusOf(t))).length
  return [
    { label: 'New tab', icon: 'terminal', run: () => newIn(sp) },
    { label: 'New tab running Claude', icon: 'spark', run: () => { goSpace(sp.id); void newTab('claude', { cwd: sp.path, groupId: null }) } },
    { label: 'Start Claude with a prompt…', icon: 'send', run: () => compose(sp.id) },
    { label: 'New git worktree…', icon: 'branch', run: () => set({ overlay: { kind: 'worktree', spaceId: sp.id } }) },
    {},
    { label: 'Rename', icon: 'edit', run: () => set({ editing: `space:${sp.id}` }) },
    { label: 'Show in Finder', icon: 'folder', run: () => void window.am.reveal(sp.path) },
    { swatches: true, current: sp.color, onColor: (c) => void op({ op: 'space.update', id: sp.id, patch: { color: c ?? 'gray' } }) },
    {},
    ...(sp.worktreeBranch ? [{ label: 'Remove worktree…', danger: true, run: () => set({ overlay: { kind: 'confirm', title: `Remove worktree "${sp.worktreeBranch}"?`, body: `Stops this space's programs and deletes the folder ${sp.path}. The branch is kept. Refused if there are uncommitted changes.`, action: 'Remove worktree', run: () => void guard(call('worktree.remove', { spaceId: sp.id })) } }) }] : []),
    { label: 'Close space', danger: true, run: () => set({ overlay: { kind: 'confirm', title: `Close space "${spaceName(sp)}"?`, body: `${mine.length} tab${mine.length === 1 ? '' : 's'} will close${busy ? `, stopping ${busy} running agent${busy === 1 ? '' : 's'}` : ''}. No files are deleted.`, action: 'Close space', run: () => void guard(call('space.close', { id: sp.id })) } }) }
  ]
}

/** The one loud thing in the interface: who is waiting, and why. */
function Waiting() {
  const s = useUI(), now = useNow(true, 5000), all = needsAttention(s), asks = all.filter((a) => a.rt.status !== 'done'), done = all.length - asks.length
  if (!all.length) return null
  return (
    <section className={`waiting ${asks.length ? 'hot' : ''}`} aria-label="Waiting for you">
      <button className="whead" onClick={() => set({ overlay: { kind: 'inbox' } })}><span>{asks.length ? 'Needs you' : 'Finished'}</span><span className="count">{asks.length || done}</span><Kbd k={keyFor('attention')} /></button>
      {asks.slice(0, 3).map((a) => <button key={a.id} className="wrow" onClick={() => goTerminal(a.id)}>
        <StatusIcon s={a.rt.status} size={14} /><span className="col"><span className="name"><Mark icon={a.tab.icon} color={a.tab.color} size={14} />{nameOf(a.tab, s)}</span><span className="sub">{reasonOf(a.rt)}</span></span><span className="time">{dur(now - a.rt.since)}</span>
      </button>)}
      {asks.length > 3 && <button className="wmore" onClick={() => set({ overlay: { kind: 'inbox' } })}>{asks.length - 3} more</button>}
      {asks.length > 0 && done > 0 && <button className="wmore" onClick={() => set({ overlay: { kind: 'inbox' } })}><StatusIcon s="done" size={12} />{done} finished</button>}
    </section>
  )
}

function SpaceSection({ sp, i, dropAt, setDropAt }: { sp: Space; i: number; dropAt: string | null; setDropAt: (v: string | null) => void }) {
  const s = useUI(), g = s.git[sp.id], top = s.tabPos === 'top'
  const all = s.state.tabs.filter((t) => t.spaceId === sp.id)
  const tabs = all.filter((t) => !t.settled && (!s.labelFilter.length || s.labelFilter.some((l) => t.labelIds.includes(l))))
  const kept = s.state.groups.filter((x) => x.spaceId === sp.id && !all.some((t) => t.groupId === x.id))
  const away = all.filter((t) => t.settled), shut = top || s.folded.includes(sp.id), status = rollup(all.map((t) => statusOf(t, s.runtime)))
  return (
    <section className={`sec ${sp.parentSpaceId ? 'child' : ''}`}>
      <div role="button" tabIndex={0} data-space={sp.id} aria-label={spaceName(sp)} aria-expanded={!shut} className={`space ${sp.parentSpaceId ? 'child' : ''} ${sp.id === s.spaceId ? 'on' : ''} ${dropAt === sp.id ? 'over' : ''}`} title={sp.path}
        onClick={() => goSpace(sp.id)} onDoubleClick={() => set({ editing: `space:${sp.id}` })} onKeyDown={(e) => { if (e.target === e.currentTarget && e.key === 'Enter') goSpace(sp.id) }} onContextMenu={(e) => openMenu(e, spaceMenu(sp))}
        draggable={s.editing !== `space:${sp.id}`} onDragStart={(e) => e.dataTransfer.setData('application/x-am-space', sp.id)}
        onDragOver={(e) => { if (['application/x-am-space', MIME_TAB, MIME_GROUP].some((m) => e.dataTransfer.types.includes(m))) { e.preventDefault(); setDropAt(sp.id) } }} onDragLeave={() => setDropAt(null)}
        onDrop={(e) => {
          e.preventDefault(); setDropAt(null)
          const id = e.dataTransfer.getData('application/x-am-space'), ids = JSON.parse(e.dataTransfer.getData(MIME_TAB) || '[]'), gid = e.dataTransfer.getData(MIME_GROUP)
          if (id && id !== sp.id) void op({ op: 'space.move', id, to: i }); else if (gid) void op({ op: 'group.space', id: gid, spaceId: sp.id }); else if (ids.length) void op({ op: 'tab.space', ids, spaceId: sp.id }, { op: 'tab.move', ids, before: null, groupId: null })
        }}>
        <span className="mark" style={{ ['--mc' as string]: hex(sp.color) }}>{spaceName(sp).slice(0, 1).toUpperCase()}</span>
        {s.editing === `space:${sp.id}` ? <InlineRename value={spaceName(sp)} label="Space name" onSave={(v) => void op({ op: 'space.rename', id: sp.id, name: v })} /> : <span className="name">{spaceName(sp)}</span>}
        {g?.branch && g.branch !== spaceName(sp) && <span className="branch">{g.branch}</span>}
        {!!g?.dirty && <span className="dirty" title={`${g.dirty} changed files`}>{g.dirty}</span>}
        {shut && status !== 'none' && <StatusIcon s={status} size={12} />}
        <span className="sacts">
          <button className="ib sm" aria-label={`New tab in ${spaceName(sp)}`} title={`New tab in ${tilde(sp.path)}`} onClick={(e) => { e.stopPropagation(); newIn(sp) }} onContextMenu={(e) => openMenu(e, spaceMenu(sp).slice(0, 4))}><Icon n="plus" size={14} /></button>
          {!top && <button className={`ib sm twist ${shut ? '' : 'open'}`} aria-label={shut ? `Expand ${spaceName(sp)}` : `Collapse ${spaceName(sp)}`} onClick={(e) => { e.stopPropagation(); foldSpace(sp.id) }}><Icon n="chevron" size={12} /></button>}
        </span>
      </div>
      {!shut && <div className="tabs" role="tablist" aria-label={`Tabs in ${spaceName(sp)}`}>
        <TabList tabs={tabs} empty={kept} />
        {away.length > 0 && <button className="ghost" onClick={(e) => openMenu(e, away.map((t): MenuItem => ({ label: nameOf(t), icon: 'away', run: () => goTab(t.id) })))}><Icon n="away" size={13} />{away.length} put away</button>}
      </div>}
    </section>
  )
}

const HEADS = { blocked: 'Needs you', error: 'Errors', done: 'Finished', working: 'Working', idle: 'Idle' } as const
function Flat({ rows }: { rows: [string, Tab[]][] }) {
  const [drop, setDrop] = useState<Drop>(null), groups = useUI((s) => s.state.groups)
  return <>{rows.map(([h, tabs]) => tabs.length > 0 && <section key={h} className="sec"><h4>{h}<span>{tabs.length}</span></h4><div className="tabs" role="tablist" aria-label={h}>{tabs.map((t) => <TabItem key={t.id} t={t} group={groups.find((g) => g.id === t.groupId) ?? null} drop={drop} setDrop={setDrop} showSpace />)}</div></section>)}</>
}

export function Sidebar() {
  const s = useUI(), [dropAt, setDropAt] = useState<string | null>(null)
  const wait = needsAttention(s).length + unreadTabs(s).length
  const pinnedFirst = (a: Tab, b: Tab) => { const p = (t: Tab) => Number(leaves(t.root).some((l) => s.state.terminals[l.terminalId]?.pinned)); return p(b) - p(a) || urgency(statusOf(a, s.runtime)) - urgency(statusOf(b, s.runtime)) || (leadPane(a, s.runtime)?.since ?? 0) - (leadPane(b, s.runtime)?.since ?? 0) }
  const agentTabs = [...new Map(agents(s).map((a) => [a.tab.id, a.tab])).values()].filter((t) => !t.settled && (!s.labelFilter.length || s.labelFilter.some((l) => t.labelIds.includes(l)))).sort(pinnedFirst)
  const byUrgency = (Object.keys(HEADS) as (keyof typeof HEADS)[]).map((k): [string, Tab[]] => [HEADS[k], agentTabs.filter((t) => statusOf(t, s.runtime) === k)])
  const byLabel: [string, Tab[]][] = [...s.state.labels.map((l): [string, Tab[]] => [labelTitle(l), agentTabs.filter((t) => t.labelIds.includes(l.id))]), ['No label', agentTabs.filter((t) => !t.labelIds.length)]]
  const meter = Object.values(s.runtime).filter((r) => r.meter.fiveHourPct !== undefined).sort((a, b) => b.since - a.since)[0]?.meter
  const flat = s.view === 'urgency' ? byUrgency : byLabel
  return (
    <aside className="sidebar" style={{ width: s.sidebarWidth }}>
      <div className="stop"><span className="spring" /><IconButton n="sidebar" label="Hide sidebar" hint={keyFor('sidebar')} onClick={() => set({ sidebar: false })} /></div>
      <button className="searchbar" onClick={() => set({ overlay: { kind: 'palette' } })}><Icon n="search" size={14} /><span>Search or run a command</span><Kbd k={keyFor('palette')} /></button>
      <button className={`homebtn ${s.home ? 'on' : ''}`} aria-current={s.home ? 'page' : undefined} onClick={goHome}><Icon n="home" size={15} /><span>Home</span>{wait > 0 && <span className="count">{wait}</span>}<Kbd k={keyFor('home')} /></button>
      <button className="newtask" title={newTabFolder(s) ? `Opens in ${tilde(newTabFolder(s)!)}` : undefined} onClick={() => void newTab('shell')} onContextMenu={(e) => openMenu(e, newMenu())}><Icon n="plus" size={15} /><span>New tab</span><Kbd k={keyFor('tab.new')} /></button>
      <Waiting />
      <div className="lhead">
        <span>{{ space: 'Spaces', urgency: 'By urgency', label: 'By label' }[s.view]}</span><span className="spring" />
        {s.state.tabs.some((t) => t.labelIds.length > 0) && <IconButton n="filter" label="Filter by label" on={s.labelFilter.length > 0} onClick={(e) => openMenu(e, [
          ...s.state.labels.filter((l) => s.labelFilter.includes(l.id) || s.state.tabs.some((t) => t.labelIds.includes(l.id))).map((l): MenuItem => ({ label: labelTitle(l), checked: s.labelFilter.includes(l.id), run: () => set({ labelFilter: s.labelFilter.includes(l.id) ? s.labelFilter.filter((x) => x !== l.id) : [...s.labelFilter, l.id] }) })),
          {}, { label: 'Show all tabs', disabled: !s.labelFilter.length, run: () => set({ labelFilter: [] }) }, { label: 'Manage labels…', icon: 'tag', run: () => set({ overlay: { kind: 'settings', section: 'Labels' } }) }])} />}
        <IconButton n="view" label="Arrange list" onClick={(e) => openMenu(e, (['space', 'urgency', 'label'] as const).map((v) => ({ label: { space: 'By space', urgency: 'By urgency', label: 'By label' }[v], checked: s.view === v, run: () => set({ view: v }) })))} />
        <IconButton n="folder" label="Open folder as space" hint={keyFor('space.new')} onClick={() => void openSpace()} />
      </div>
      {s.labelFilter.length > 0 && <div className="filtering"><span>Showing {s.labelFilter.map((i) => s.state.labels.find((l) => l.id === i)?.name).join(', ')}</span><button onClick={() => set({ labelFilter: [] })}>Clear</button></div>}
      <div className={`list-scroll ${s.density}`}>
        {s.view === 'space' ? s.state.spaces.map((sp, i) => <SpaceSection key={sp.id} sp={sp} i={i} dropAt={dropAt} setDropAt={setDropAt} />) : <Flat rows={flat} />}
        {s.view === 'space' && s.tabPos === 'top' && <Flat rows={byUrgency} />}
        {s.view !== 'space' && !agentTabs.length && <p className="hint">No Claude tabs to show.</p>}
      </div>
      <SelectionBar />
      {s.update?.state.kind === 'ready' && <div className="upd" role="status"><span className="col"><b>Version {s.update.state.version} is ready</b><span className="sub">Agents keep running</span></span><button className="primary" onClick={() => void guard(window.am.updateInstall())}>Restart</button></div>}
      <div className="sfoot">
        {meter ? <div className="limits" title="Plan usage reported by Claude Code">{([['5h', meter.fiveHourPct, meter.fiveHourResets], ['Week', meter.sevenDayPct, meter.sevenDayResets]] as const).map(([k, v, r]) => v !== undefined && <div key={k} className={v > 80 ? 'hot' : ''} title={r ? `Resets ${new Date(r * 1000).toLocaleString()}` : ''}><span>{k} <b>{Math.round(v)}%</b></span><i><i style={{ width: `${Math.min(100, v)}%` }} /></i></div>)}</div> : <span className="spring" />}
        <IconButton n="inbox" label="Inbox" hint={keyFor('inbox')} badge={wait} onClick={() => set({ overlay: { kind: 'inbox' } })} />
        <IconButton n="archive" label="Archive" hint={keyFor('archive')} onClick={() => set({ overlay: { kind: 'archive' } })} />
        <IconButton n="gear" label="Settings" hint={keyFor('settings')} onClick={() => set({ overlay: { kind: 'settings' } })} />
      </div>
      <div className="grip" role="separator" aria-orientation="vertical" onPointerDown={(e) => {
        const el = e.currentTarget; el.setPointerCapture(e.pointerId)
        el.onpointermove = (m) => set({ sidebarWidth: Math.max(220, Math.min(460, m.clientX)) })
        el.onpointerup = () => { el.onpointermove = null }
      }} onDoubleClick={() => set({ sidebarWidth: 276 })} />
    </aside>
  )
}
export { spaceLabel }
