import { useEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import type { Group, Tab } from '@shared/model'
import { rollup } from '@shared/status'
import { colorById, cssFill, cssSolid, isMarked, removeMark, renderMark, setColor, setLabel } from '@shared/marks'
import { labelGroups, leaves, spaceName } from '@shared/tabOps'
import { call } from '../api'
import { fork, groupTabs } from '../stores/commands'
import { activeTab, clickedTab, closeTabs, goTab, guard, leadPane, nameOf, op, openCard, openNote, reasonOf, set, spaceLabel, statusOf, targets, ui, useUI, type MenuItem } from '../stores/store'
import { dur, InlineRename, openMenu, StatusIcon, statusWord, useNow } from './bits'
import { Icon } from './icons'
import { fullTitle, glyphOf, kindOf, labelTitle, Mark, MarkIcon, openMarks } from './marks'

export const MIME_TAB = 'application/x-am-tabs', MIME_GROUP = 'application/x-am-group'
export type Drop = { id: string; where: 'before' | 'after' | 'into' } | null

export function tabMenu(t: Tab): MenuItem[] {
  const s = ui(), ids = targets(t.id), many = ids.length > 1
  const tabs = s.state.tabs.filter((x) => ids.includes(x.id))
  const groups = s.state.groups.filter((g) => g.spaceId === t.spaceId)
  const agent = leaves(t.root).map((l) => l.terminalId).find((id) => s.state.terminals[id]?.sessionId)
  const rowEl = () => document.querySelector(`[data-tab="${t.id}"]`)
  return [
    ...(many ? [] : [
      { label: 'Rename', icon: 'edit', key: 'F2', run: () => set({ editing: `tab:${t.id}` }) },
      { label: 'Edit tab…', icon: 'palette', key: '⌘E', run: () => { const r = rowEl()?.getBoundingClientRect(); if (r) openCard(t.id, r) } }
    ]),
    { label: t.pinned ? 'Unpin' : many ? `Pin ${ids.length} tabs` : 'Pin', icon: 'pin', run: () => void op({ op: 'tab.pin', ids, pinned: !t.pinned }) },
    {},
    { swatches: true, current: t.color, onColor: (c) => void op(...setColor(ids, c)) },
    { label: 'Marks…', icon: 'tag', key: '⌘L', run: () => openMarks(ids) },
    { label: 'Label', icon: 'tag', sub: labelGroups(s.state).flatMap((g, i): MenuItem[] => [...(i ? [{}] : []), { label: g, disabled: true }, ...s.state.labels.filter((l) => l.group === g).map((l): MenuItem => ({ label: labelTitle(l), checked: t.labelIds[0] === l.id, run: () => void op(...setLabel(ui().state.tabs.filter((x) => ids.includes(x.id)), ui().state, t.labelIds[0] === l.id ? null : l.id)) }))]) },
    ...(tabs.some(isMarked) ? [{ label: 'Remove color and label', run: () => void op(...removeMark(ids)) }] : []),
    ...(many ? [] : [{ label: 'Copy tab name', icon: 'copy', run: () => void navigator.clipboard.writeText(fullTitle(t)) }]),
    { label: 'Own icon…', icon: 'spark', run: () => set({ overlay: { kind: 'icon', tabIds: ids } }) },
    { label: 'Group', icon: 'group', sub: [
      { label: many ? `New group from ${ids.length} tabs` : 'New group', run: () => groupTabs(ids) },
      ...groups.filter((g) => g.id !== t.groupId).map((g): MenuItem => ({ label: `Add to ${g.name}`, run: () => void op({ op: 'tab.move', ids, before: null, groupId: g.id }) })),
      ...(tabs.some((x) => x.groupId) ? [{ label: 'Remove from group', run: () => void op({ op: 'tab.move', ids, before: null, groupId: null }) }] : [])
    ] },
    ...(s.state.spaces.length > 1 ? [{ label: 'Move to space', icon: 'folder', sub: s.state.spaces.filter((x) => x.id !== t.spaceId).map((x): MenuItem => ({ label: spaceName(x), run: () => void op({ op: 'tab.space', ids, spaceId: x.id }) })) }] : []),
    {},
    ...(many ? [{ label: `Send a prompt to ${ids.length} tabs…`, icon: 'broadcast', run: () => set({ overlay: { kind: 'broadcast', tabIds: ids } }) }] : [
      { label: 'Queue a prompt…', icon: 'queue', run: () => set({ overlay: { kind: 'queue', tabId: t.id } }) },
      ...(agent ? [{ label: 'Fork conversation', icon: 'fork', run: () => void fork(agent) }] : []),
      { label: 'Note', icon: 'note', run: () => openNote(t.id) }
    ]),
    { label: t.muted ? 'Unmute notifications' : 'Mute notifications', icon: t.muted ? 'bell' : 'mute', run: () => void op({ op: 'tab.update', ids, patch: { muted: !t.muted } }) },
    { label: 'Put away until it needs you', icon: 'away', run: () => void op({ op: 'tab.update', ids, patch: { settled: true } }) },
    {},
    ...(many ? [] : [{ label: 'Close other tabs', run: () => closeTabs(ui().state.tabs.filter((x) => x.spaceId === t.spaceId && x.id !== t.id && !x.pinned && !x.settled).map((x) => x.id)) }]),
    { label: many ? `Close ${ids.length} tabs` : 'Close', danger: true, run: () => closeTabs(ids) }
  ]
}
function groupMenu(g: Group): MenuItem[] {
  const s = ui(), mine = s.state.tabs.filter((t) => t.groupId === g.id).map((t) => t.id)
  return [
    { label: 'Rename group', run: () => set({ editing: `group:${g.id}` }) },
    { label: g.pinned ? 'Unpin group' : 'Pin group', run: () => void op({ op: 'group.update', id: g.id, patch: { pinned: !g.pinned } }) },
    { label: g.collapsed ? 'Expand' : 'Collapse', run: () => void op({ op: 'group.update', id: g.id, patch: { collapsed: !g.collapsed } }) },
    {}, { swatches: true, keep: true, current: g.color, onColor: (c) => void op({ op: 'group.update', id: g.id, patch: { color: c ?? 'gray' } }) }, {},
    ...(s.state.spaces.length > 1 ? [{ label: 'Move to space', sub: s.state.spaces.filter((x) => x.id !== g.spaceId).map((x): MenuItem => ({ label: spaceName(x), run: () => void op({ op: 'group.space', id: g.id, spaceId: x.id }) })) }] : []),
    { label: 'Send a prompt to the group…', run: () => set({ overlay: { kind: 'broadcast', tabIds: mine } }) },
    { label: 'Ungroup', run: () => void op({ op: 'group.ungroup', id: g.id }) },
    { label: `Close ${mine.length} tab${mine.length === 1 ? '' : 's'}`, danger: true, run: () => set({ overlay: { kind: 'confirm', title: `Close group "${g.name}"?`, body: `${mine.length} tab${mine.length === 1 ? '' : 's'} and everything running in them will be stopped.`, action: 'Close group', run: () => void guard(call('tab.close', { ids: mine })) } }) }
  ]
}

/** One tab, drawn as a row in the sidebar or a chip in the top strip. */
export function TabItem({ t, group, drop, setDrop, strip, showSpace }: { t: Tab; group: Group | null; drop: Drop; setDrop: (d: Drop) => void; strip?: boolean; showSpace?: boolean }) {
  const s = useUI(), on = !s.compose && s.spaceId === t.spaceId && activeTab(s)?.id === t.id, sel = s.selected.includes(t.id)
  const status = statusOf(t, s.runtime), name = nameOf(t, s), lead = leadPane(t, s.runtime), reason = reasonOf(lead)
  const timed = leaves(t.root).map((l) => s.runtime[l.terminalId]).find((r) => r?.turnStartedAt)
  const now = useNow(!!timed), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (on) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [on])
  const mk = renderMark(t, s.state), m = s.state.settings.marks, kind = kindOf(t, s.state)
  const click = (e: MouseEvent) => {
    const siblings = s.state.tabs.filter((x) => x.spaceId === t.spaceId && !x.settled).map((x) => x.id)
    clickedTab(t.id, e)
    if (e.altKey && lead) set({ overlay: { kind: 'peek', terminalId: lead.id } })
    else if (e.metaKey) { const base = s.selected.length ? s.selected : on || !activeTab(s) ? [] : [activeTab(s)!.id]; set({ selected: base.includes(t.id) ? base.filter((x) => x !== t.id) : [...base, t.id] }) }
    else if (e.shiftKey) { const a = siblings.indexOf(activeTab(s)?.id ?? ''), b = siblings.indexOf(t.id); if (a >= 0) set({ selected: siblings.slice(Math.min(a, b), Math.max(a, b) + 1) }) }
    else goTab(t.id)
  }
  // Taken from the event, not from rendered state, which can lag one move behind the drop.
  const whereOf = (e: DragEvent): 'before' | 'after' | 'into' => {
    const r = ref.current!.getBoundingClientRect(), f = strip ? (e.clientX - r.x) / r.width : (e.clientY - r.y) / r.height
    return e.dataTransfer.types.includes(MIME_GROUP) || t.pinned ? (f < 0.5 ? 'before' : 'after') : f < 0.3 ? 'before' : f > 0.7 ? 'after' : 'into'
  }
  const over = (e: DragEvent) => {
    const types = e.dataTransfer.types
    if (!types.includes(MIME_TAB) && !types.includes(MIME_GROUP)) return
    e.preventDefault(); e.stopPropagation()
    const where = whereOf(e)
    if (drop?.id !== t.id || drop.where !== where) setDrop({ id: t.id, where })
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation()
    const where = whereOf(e); setDrop(null)
    const gid = e.dataTransfer.getData(MIME_GROUP), ids: string[] = JSON.parse(e.dataTransfer.getData(MIME_TAB) || '[]')
    const list = ui().state.tabs.filter((x) => x.spaceId === t.spaceId && !ids.includes(x.id) && (!gid || x.groupId !== gid))
    const at = list.findIndex((x) => x.id === t.id), before = where === 'after' ? list[at + 1]?.id ?? null : t.id
    if (gid) {
      if (gid === t.groupId) return
      const edge = t.groupId ? list.filter((x) => x.groupId === t.groupId) : [t]
      const b = where === 'after' ? list[list.indexOf(edge[edge.length - 1]!) + 1]?.id ?? null : edge[0]!.id
      void op({ op: 'group.space', id: gid, spaceId: t.spaceId }, { op: 'group.move', id: gid, before: b })
      return
    }
    if (!ids.length || (ids.length === 1 && ids[0] === t.id)) return
    const move = { op: 'tab.space' as const, ids, spaceId: t.spaceId }
    if (where === 'into') { if (t.groupId) void op(move, { op: 'tab.move', ids, before: null, groupId: t.groupId }); else void op(move).then(() => groupTabs([t.id, ...ids.filter((x) => x !== t.id)])); return }
    if (t.pinned) void op(move, { op: 'tab.pin', ids, pinned: true }, { op: 'tab.move', ids, before })
    else void op(move, { op: 'tab.pin', ids, pinned: false }, { op: 'tab.move', ids, before, groupId: t.groupId })
  }
  const tint = cssSolid(mk.color ?? colorById(s.state.settings, group?.color))
  const inTitle = m.showOn !== 'icon' && m.labelStyle !== 'none' ? mk.labels : []
  const editing = s.editing === `tab:${t.id}`
  const inline = m.labelStyle === 'emoji' ? inTitle.filter((l) => l.emoji) : []
  const below = strip ? [] : inTitle.filter((l) => !inline.includes(l))
  const second = !strip && (s.density === 'cozy' || status === 'blocked' || status === 'error') && (below.length > 0 || reason || showSpace || !!t.note.trim())
  return (
    <div ref={ref} role="tab" aria-label={[name, statusWord(status), ...(mk.color ? [mk.color.name] : []), ...mk.labels.map((l) => l.text)].join(', ')} aria-selected={on} tabIndex={on ? 0 : -1} data-tab={t.id} draggable={!editing}
      className={`tab ${strip ? 'chip' : 'line'} ${on ? 'on' : ''} ${sel ? 'sel' : ''} ${t.pinned ? 'pinned' : ''} ${tint ? 'tinted' : ''} s-${status} ${drop?.id === t.id ? `drop-${drop.where}` : ''}`}
      style={{ ['--tc' as string]: mk.color ? cssFill(mk.color) : tint ?? 'transparent' }} title={[mk.prefix + name, statusWord(status), reason, t.note].filter(Boolean).join('\n')}
      onClick={click} onAuxClick={(e) => { if (e.button === 1) closeTabs([t.id]) }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goTab(t.id) }
        const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
        if (d) { e.preventDefault(); const all = [...document.querySelectorAll<HTMLElement>('[data-tab]')]; all[(all.indexOf(e.currentTarget) + d + all.length) % all.length]?.focus() }
      }}
      onContextMenu={(e) => openMenu(e, tabMenu(t))}
      onDragStart={(e) => { e.dataTransfer.setData(MIME_TAB, JSON.stringify(targets(t.id))); e.dataTransfer.effectAllowed = 'move' }}
      onDragOver={over} onDragLeave={() => { if (drop?.id === t.id) setDrop(null) }} onDrop={onDrop} onDragEnd={() => setDrop(null)}>
      <StatusIcon s={status} size={13} />
      {mk.icon ? <span className="tmark"><MarkIcon r={mk} glyph={glyphOf(t, kind)} size={18} /></span> : t.icon && <span className="tmark"><Mark icon={t.icon} color={t.color} size={16} /></span>}
      <div className="tmain">
        <div className="l1">
          {editing ? <InlineRename value={name} label="Tab name" onSave={(v) => void op({ op: 'tab.rename', id: t.id, name: v })} /> : <><span className="name">{mk.marker && <span className="mk">{mk.marker}</span>}{strip ? mk.labelText.map((x) => `${x} `).join('') : inline.map((l, i) => <span key={i} className="mk" title={l.text}>{l.emoji}</span>)}{name}</span></>}
          {t.queue.length > 0 && <span className="meta" title={`${t.queue.length} queued`}><Icon n="queue" size={12} />{t.queue.length}</span>}
          {t.muted && <span className="meta" title="Muted"><Icon n="mute" size={12} /></span>}
          {t.pinned && <span className="meta" title="Pinned"><Icon n="pin" size={12} /></span>}
          {timed && <span className="time">{dur(now - timed.turnStartedAt!)}</span>}
        </div>
        {second && <div className="l2">{below.map((l, i) => <span key={i} className="item-label">{l.emoji && <span className="emo">{l.emoji}</span>}{l.text}</span>)}{t.note.trim() && !reason && <span className="item-note"><span className="emo">📝</span>{t.note.trim().replace(/\s+/g, ' ')}</span>}{showSpace && <span className="why where">{spaceLabel(t)}</span>}{reason && <span className="why">{reason}</span>}</div>}
      </div>
      {!editing && <span className="acts">
        {!strip && <button className="ib sm" aria-label={`Edit ${name}`} tabIndex={-1} onClick={(e) => { e.stopPropagation(); openCard(t.id, ref.current!.getBoundingClientRect()) }}><Icon n="more" size={14} /></button>}
        <button className="ib sm" aria-label={`Close ${name}`} tabIndex={-1} onClick={(e) => { e.stopPropagation(); closeTabs([t.id]) }}><Icon n="close" size={12} /></button>
      </span>}
    </div>
  )
}

export function GroupHead({ g, tabs, strip }: { g: Group; tabs: Tab[]; strip?: boolean }) {
  const s = useUI(), [over, setOver] = useState(false), status = rollup(tabs.map((t) => statusOf(t, s.runtime)))
  const toggle = () => void op({ op: 'group.update', id: g.id, patch: { collapsed: !g.collapsed } })
  return (
    <div className={`gchip ${strip ? 'chip' : 'line'} ${over ? 'over' : ''}`} data-group={g.id} style={{ ['--gc' as string]: cssFill(colorById(s.state.settings, g.color)) }} draggable={s.editing !== `group:${g.id}`} role="button" tabIndex={0} aria-expanded={!g.collapsed}
      title={`${g.name}: ${tabs.length} tabs, ${statusWord(status)}`} onClick={toggle} onDoubleClick={() => set({ editing: `group:${g.id}` })}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle() } }}
      onContextMenu={(e) => openMenu(e, groupMenu(g))}
      onDragStart={(e) => { e.dataTransfer.setData(MIME_GROUP, g.id); e.dataTransfer.effectAllowed = 'move' }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes(MIME_TAB)) { e.preventDefault(); e.stopPropagation(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const ids = JSON.parse(e.dataTransfer.getData(MIME_TAB) || '[]'); if (ids.length) void op({ op: 'tab.move', ids, before: null, groupId: g.id }) }}>
      {!strip && <span className={`twist ${g.collapsed ? '' : 'open'}`}><Icon n="chevron" size={11} /></span>}
      <i className="gdot" />
      {s.editing === `group:${g.id}` ? <InlineRename value={g.name} label="Group name" onSave={(v) => void op({ op: 'group.rename', id: g.id, name: v })} /> : <span className="name">{g.name}</span>}
      {g.pinned && <Icon n="pin" size={11} />}
      {g.collapsed && <><span className="n">{tabs.length}</span>{status !== 'idle' && status !== 'none' && <StatusIcon s={status} size={12} />}</>}
    </div>
  )
}

/** Tabs in order, with each group drawn as one unit. */
export function TabList({ tabs, strip }: { tabs: Tab[]; strip?: boolean }) {
  const groups = useUI((s) => s.state.groups), st = useUI((s) => s.state.settings), [drop, setDrop] = useState<Drop>(null), done = new Set<string>()
  return <>{tabs.map((t) => {
    const g = t.groupId ? groups.find((x) => x.id === t.groupId) ?? null : null
    if (!g) return <TabItem key={t.id} t={t} group={null} drop={drop} setDrop={setDrop} strip={strip} />
    if (done.has(g.id)) return null
    done.add(g.id)
    const mine = tabs.filter((x) => x.groupId === g.id)
    return <div key={g.id} className={`grp ${strip ? 'chip' : 'line'} ${g.collapsed ? 'shut' : ''}`} style={{ ['--gc' as string]: cssFill(colorById(st, g.color)) }}>
      <GroupHead g={g} tabs={mine} strip={strip} />
      {!g.collapsed && <div className="gbody">{mine.map((x) => <TabItem key={x.id} t={x} group={g} drop={drop} setDrop={setDrop} strip={strip} />)}</div>}
    </div>
  })}</>
}
