import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { uid } from '@shared/tabOps'
import { groupTabs } from '../stores/commands'
import { nameOf, op, set, ui, useUI } from '../stores/store'
import { hex } from '../themes/colors'
import { Swatches, Toggle } from './bits'
import { Icon } from './icons'

/** Everything about a tab in one place: name, color, labels, group, pin, sound. */
export function TabCard() {
  const s = useUI(), card = s.card, t = s.state.tabs.find((x) => x.id === card?.tabId), ref = useRef<HTMLDivElement>(null)
  const [name, setName] = useState(''), [lab, setLab] = useState(''), input = useRef<HTMLInputElement>(null), start = useRef('')
  useEffect(() => {
    if (!t) return
    const n = nameOf(t)
    start.current = n; setName(n); setLab('')
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(n.length, n.length) })
  }, [card?.tabId])
  useLayoutEffect(() => {
    const e = ref.current
    if (!e || !card) return
    e.style.left = `${Math.max(8, Math.min(card.x, innerWidth - e.offsetWidth - 8))}px`
    e.style.top = `${Math.max(8, Math.min(card.y, innerHeight - e.offsetHeight - 8))}px`
  })
  if (!card || !t) return null
  const save = () => { if (name !== start.current) { start.current = name; void op({ op: 'tab.rename', id: t.id, name }) } }
  const close = () => { save(); set({ card: null }) }
  const groups = s.state.groups.filter((g) => g.spaceId === t.spaceId), free = s.state.labels.filter((l) => l.name.toLowerCase().includes(lab.trim().toLowerCase()))
  const addLabel = () => {
    const n = lab.trim()
    if (!n) return
    const have = s.state.labels.find((l) => l.name.toLowerCase() === n.toLowerCase())
    const colors = ['blue', 'amber', 'violet', 'green', 'pink', 'teal', 'orange', 'red'], l = have ?? { id: uid(), name: n, color: colors[s.state.labels.length % colors.length]! }
    void op(...(have ? [] : [{ op: 'label.save' as const, label: l }]), { op: 'tab.label', ids: [t.id], labelId: l.id, on: true })
    setLab('')
  }
  return (
    <div className="menu-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div ref={ref} className="card" role="dialog" aria-label="Edit tab">
        <input ref={input} className="cname" aria-label="Tab name" value={name} maxLength={80} spellCheck={false} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => {
          if (e.key === 'Enter') close()
          if (e.key === 'Escape') { e.stopPropagation(); start.current = name; set({ card: null }) }
        }} />
        {t.name && <button className="link" onClick={() => { void op({ op: 'tab.rename', id: t.id, name: '' }).then(() => requestAnimationFrame(() => { const x = ui().state.tabs.find((y) => y.id === t.id); if (x) { start.current = nameOf(x); setName(nameOf(x)) } })) }}>Use automatic name</button>}
        <h5>Color</h5>
        <Swatches value={t.color} onPick={(color) => void op({ op: 'tab.update', ids: [t.id], patch: { color } })} />
        <h5>Labels</h5>
        <div className="pills">
          {free.map((l) => { const on = t.labelIds.includes(l.id); return <button key={l.id} className={`lab pick ${on ? 'on' : ''}`} aria-pressed={on} style={{ ['--lc' as string]: hex(l.color) }} onClick={() => void op({ op: 'tab.label', ids: [t.id], labelId: l.id, on: !on })}>{on && <Icon n="check" size={11} />}{l.name}</button> })}
          <input aria-label="Add a label" placeholder={s.state.labels.length ? 'Find or add…' : 'Add a label…'} value={lab} onChange={(e) => setLab(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addLabel() }} />
        </div>
        <h5>Group</h5>
        <div className="pills">
          <button className={`pill ${t.groupId ? '' : 'on'}`} aria-pressed={!t.groupId} onClick={() => void op({ op: 'tab.move', ids: [t.id], before: null, groupId: null })}>None</button>
          {groups.map((g) => <button key={g.id} className={`pill ${t.groupId === g.id ? 'on' : ''}`} aria-pressed={t.groupId === g.id} onClick={() => void op({ op: 'tab.move', ids: [t.id], before: null, groupId: g.id })}><i className="gdot" style={{ ['--gc' as string]: hex(g.color) }} />{g.name}</button>)}
          <button className="pill" onClick={() => { close(); groupTabs([t.id]) }}><Icon n="plus" size={12} />New</button>
        </div>
        <hr />
        <Toggle on={t.pinned} label="Pin to the top" onChange={(pinned) => void op({ op: 'tab.pin', ids: [t.id], pinned })} />
        <Toggle on={!t.muted} label="Notifications" onChange={(v) => void op({ op: 'tab.update', ids: [t.id], patch: { muted: !v } })} />
      </div>
    </div>
  )
}
