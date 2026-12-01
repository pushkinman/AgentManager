import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Label } from '@shared/model'
import { cleanIcon, EMOJI, leadingEmoji, splitIcon, SYMBOLS, type SymbolId } from '@shared/icons'
import { labelGroups, uid } from '@shared/tabOps'
import { op, set, ui, useUI } from '../stores/store'
import { hex } from '../themes/colors'
import { Icon } from './icons'

/* Symbol shapes ported to SVG from TabMarks (MIT, Copyright (c) 2026 Anton Pushkin). 24×24 grid. */
const SHAPES: Partial<Record<SymbolId, ReactNode>> = {
  circle: <circle cx="12" cy="12" r="10.5" />, square: <rect x="2.5" y="2.5" width="19" height="19" rx="4" />, diamond: <path d="M12 1.5 22.5 12 12 22.5 1.5 12z" />,
  star: <path d="m12 1.3 2.9 7.5 8 .4-6.2 5.1 2.1 7.8L12 17.8l-6.8 4.3 2.1-7.8L1.1 9.2l8-.4z" />,
  heart: <path d="M12 21.5C5 16.5 1.5 12.5 1.5 8.3 1.5 5.2 4 2.5 7.2 2.5c2.1 0 3.8 1.2 4.8 3.1 1-1.9 2.7-3.1 4.8-3.1 3.2 0 5.7 2.7 5.7 5.8 0 4.2-3.5 8.2-10.5 13.2z" />,
  bookmark: <path d="M4.5 1.5h15v21l-7.5-6-7.5 6z" />
}
const G = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const GLYPHS: Partial<Record<SymbolId, ReactNode>> = {
  pr: <><circle cx="7.5" cy="5.5" r="2.4" /><circle cx="7.5" cy="18.5" r="2.4" /><circle cx="16.5" cy="18.5" r="2.4" /><path {...G} d="M7.5 7.5v9M16.5 16.5V10q0-3-3-3H11M13 4.3 10.3 7 13 9.7" /></>,
  merge: <><circle cx="7.5" cy="5.5" r="2.4" /><circle cx="7.5" cy="18.5" r="2.4" /><circle cx="17" cy="13" r="2.4" /><path {...G} d="M7.5 7.5v9M7.5 8q1 5 7.5 5" /></>,
  eye: <><path {...G} d="M2.5 12Q12 1.5 21.5 12 12 22.5 2.5 12z" /><circle cx="12" cy="12" r="3.3" /></>,
  check: <path {...G} d="M5.5 12.5 10 17l8.5-9.5" />, cross: <path {...G} d="m7 7 10 10M17 7 7 17" />,
  hourglass: <><path {...G} d="M6.5 4h11M6.5 20h11" /><path d="M8 5h8l-4 7zM12 12l4 7H8z" /></>,
  comment: <><rect x="3.5" y="4" width="17" height="12" rx="3" /><path d="m7.5 15-.5 5.5 5.5-5.5z" /></>,
  bug: <><ellipse cx="12" cy="14" rx="5" ry="6.5" /><circle cx="12" cy="6" r="2.8" /><path {...G} strokeWidth={2.2} d="m7 11-3.5-2M6.5 14.5H3M7 18l-3 2.5M17 11l3.5-2M17.5 14.5H21M17 18l3 2.5" /></>,
  flame: <path d="M12.5 2.5C19 8.5 20 13 18 17c-2 4.5-10 4.5-12 0-1.5-3.5 1-6.5 3-9.5.5 2.5 1.5 3.5 2.5 3.5 1-3 1.5-5.5 1-8.5z" />,
  lock: <><rect x="5" y="10.5" width="14" height="10.5" rx="2" /><path {...G} d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
  rocket: <path d="M12 2c4.5 3.5 4.5 10 3.2 14.5H8.8C7.5 12 7.5 5.5 12 2zM8.7 11.5 5 18.5l4-2zM15.3 11.5l3.7 7-4-2zM10.3 18h3.4L12 22z" />,
  flag: <><path {...G} d="M6 3v18.5" /><path d="M6.5 3.5H19l-3.5 5 3.5 5H6.5z" /></>
}
/** White or near-black, whichever reads better on the tile. */
export function onTile(color: string): string {
  const c = [1, 3, 5].map((i) => { const v = parseInt(color.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  const l = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
  return (l + 0.05) / 0.056 > 1.05 / (l + 0.05) ? '#16171a' : '#ffffff'
}
/** An emoji, or one of the vector symbols in the given color. */
export function Mark({ icon, color, size = 16 }: { icon: string | null | undefined; color?: string | null; size?: number }) {
  if (!icon) return null
  if (!icon.startsWith('sym:')) return <span className="emoji" style={{ fontSize: size * 0.86, width: size, height: size }} aria-hidden="true">{icon}</span>
  const id = icon.slice(4) as SymbolId, fill = hex(color ?? 'slate')
  return <svg className="sym" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    {SHAPES[id] ? <g fill={fill}>{SHAPES[id]}</g> : <><rect width="24" height="24" rx="6" fill={fill} /><g transform="translate(2 2) scale(.8333)" fill="currentColor" style={{ color: onTile(fill) }}>{GLYPHS[id]}</g></>}
  </svg>
}
export const labelTitle = (l: Label) => (l.icon && !l.icon.startsWith('sym:') ? `${l.icon} ${l.name}` : l.name)

/** A label as it appears on tabs, following the "Labels on tabs" setting. */
export function LabelPill({ l, only }: { l: Label; only?: 'full' }) {
  const style = useUI((s) => s.labelStyle), mode = only ?? (l.icon ? style : 'full')
  if (mode === 'icon') return <span className="labicon" title={l.name} role="img" aria-label={l.name}><Mark icon={l.icon} color={l.color} size={15} /></span>
  return <span className="lab" title={l.name} style={{ ['--lc' as string]: hex(l.color) }}>{mode === 'full' && <Mark icon={l.icon} color={l.color} size={13} />}<span>{l.name}</span></span>
}

/** Symbols, common emoji, or any emoji typed or picked from macOS (⌃⌘Space). */
export function IconPicker({ value, color, onPick, label = 'Icon' }: { value: string | null; color?: string | null; onPick: (v: string | null) => void; label?: string }) {
  const [t, setT] = useState(''), [bad, setBad] = useState(false)
  const put = (v: string) => {
    setT(v); setBad(false)
    const e = leadingEmoji(v)
    if (e) { onPick(e); setT('') } else if (v.trim()) setBad(true)
  }
  const B = ({ v, n }: { v: string; n: string }) => <button className={`ipick ${value === v ? 'on' : ''}`} aria-label={n} aria-pressed={value === v} title={n} onClick={() => onPick(value === v ? null : v)}><Mark icon={v} color={color} size={18} /></button>
  return (
    <div className="icons" role="group" aria-label={label}>
      <div className="igrid">{(Object.keys(SYMBOLS) as SymbolId[]).map((id) => <B key={id} v={`sym:${id}`} n={SYMBOLS[id]} />)}</div>
      <div className="igrid">{EMOJI.map((e) => <B key={e} v={e} n={e} />)}</div>
      <div className="row"><input aria-label="Any emoji" placeholder="Any emoji (⌃⌘Space)" value={t} aria-invalid={bad} onChange={(e) => put(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        {value && <><span className="inow"><Mark icon={value} color={color} size={18} /></span><button onClick={() => onPick(null)}>Remove icon</button></>}</div>
      {bad && <small className="warn" role="alert">That isn't an emoji.</small>}
    </div>
  )
}

/** Type to find, Enter to apply, 1–9 to toggle, ←/→ to switch group: the TabMarks quick picker. */
export function LabelChooser({ tabIds, autoFocus, compact }: { tabIds: string[]; autoFocus?: boolean; compact?: boolean }) {
  const s = useUI(), tabs = s.state.tabs.filter((t) => tabIds.includes(t.id)), groups = labelGroups(s.state)
  const [q, setQ] = useState(''), [g, setG] = useState(() => s.state.labels.find((l) => tabs[0]?.labelIds.includes(l.id))?.group ?? groups[0] ?? 'General'), ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [])
  const group = groups.includes(g) ? g : groups[0] ?? 'General'
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = s.state.labels.filter((l) => words.every((w) => `${l.name} ${l.group}`.toLowerCase().includes(w)))
  const shown = words.length ? found : s.state.labels.filter((l) => l.group === group)
  const isOn = (l: Label) => tabs.length > 0 && tabs.every((t) => t.labelIds.includes(l.id))
  const toggle = (l: Label) => void op({ op: 'tab.label', ids: tabIds, labelId: l.id, on: !isOn(l) })
  const create = () => {
    const { icon, name } = splitIcon(q)
    if (!name) return
    const have = s.state.labels.find((l) => l.name.toLowerCase() === name.toLowerCase())
    const colors = ['blue', 'amber', 'violet', 'green', 'pink', 'teal', 'orange', 'red']
    const l: Label = have ?? { id: uid(), name, icon, color: colors[s.state.labels.length % colors.length]!, group }
    void op(...(have ? [] : [{ op: 'label.save' as const, label: l }]), { op: 'tab.label', ids: tabIds, labelId: l.id, on: true })
  }
  const exact = found.some((l) => l.name.toLowerCase() === splitIcon(q).name.toLowerCase())
  const assigned = s.state.labels.filter((l) => tabs.some((t) => t.labelIds.includes(l.id)))
  return (
    <div className={`chooser ${compact ? 'compact' : ''}`}>
      {assigned.length > 0 && <div className="pills assigned">{assigned.map((l) => <button key={l.id} className="lab pick on" style={{ ['--lc' as string]: hex(l.color) }} aria-label={`Remove ${l.name}`} onClick={() => void op({ op: 'tab.label', ids: tabIds, labelId: l.id, on: false })}><Mark icon={l.icon} color={l.color} size={13} /><span>{l.name}</span><Icon n="close" size={10} /></button>)}</div>}
      <div className="find2"><Icon n="search" size={14} /><input ref={ref} aria-label="Find or add a label" placeholder="Find or add a label…" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); if (found[0] && words.length) toggle(found[0]); else if (words.length) create(); setQ('') }
        else if (e.key === 'Backspace' && e.metaKey && !q) { e.preventDefault(); e.stopPropagation(); void op({ op: 'tab.clearLabels', ids: tabIds }) }
        else if (!q && /^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); const l = shown[Number(e.key) - 1]; if (l) toggle(l) }
        else if (!q && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && groups.length > 1) { e.preventDefault(); setG(groups[(groups.indexOf(group) + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length]!) }
      }} /></div>
      {!words.length && groups.length > 1 && <div className="gtabs" role="tablist" aria-label="Label groups">{groups.map((x) => <button key={x} role="tab" aria-selected={x === group} className={x === group ? 'on' : ''} onClick={() => { setG(x); ref.current?.focus() }}>{x}</button>)}</div>}
      <div className="pills">{shown.map((l, i) => <button key={l.id} className={`lab pick ${isOn(l) ? 'on' : ''}`} aria-label={l.name} aria-pressed={isOn(l)} style={{ ['--lc' as string]: hex(l.color) }} onClick={() => { toggle(l); if (autoFocus) ref.current?.focus() }}><Mark icon={l.icon} color={l.color} size={14} /><span>{l.name}</span>{!words.length && i < 9 && <kbd>{i + 1}</kbd>}</button>)}
        {words.length > 0 && !exact && splitIcon(q).name && <button className="pill" onClick={() => { create(); setQ('') }}><Icon n="plus" size={12} />Create "{splitIcon(q).icon} {splitIcon(q).name}"</button>}</div>
      {!compact && <div className="chint"><span><kbd>↩</kbd> apply</span><span><kbd>1–9</kbd> label</span><span><kbd>← →</kbd> group</span><span><kbd>⌘⌫</kbd> clear</span><span className="spring" /><button className="link" onClick={() => set({ overlay: { kind: 'labels' } })}>Manage labels</button></div>}
    </div>
  )
}
export { cleanIcon, ui }
