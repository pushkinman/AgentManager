import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { groupTabs } from '../stores/commands'
import { nameOf, op, set, ui, useUI } from '../stores/store'
import { hex } from '../themes/colors'
import { Swatches, Toggle } from './bits'
import { Icon } from './icons'
import { IconPicker, LabelChooser, Mark } from './marks'

/** Always open, and saved as you type. */
function NoteBox({ id }: { id: string }) {
  const t = useUI((s) => s.state.tabs.find((x) => x.id === id)), [v, setV] = useState(t?.note ?? ''), [said, setSaid] = useState(''), timer = useRef<ReturnType<typeof setTimeout> | null>(null), val = useRef(v)
  const flush = () => { if (!timer.current) return; clearTimeout(timer.current); timer.current = null; void op({ op: 'tab.update', ids: [id], patch: { note: val.current.slice(0, 20000) } }).then(() => setSaid('Saved')) }
  useEffect(() => flush, [])
  return <>
    <h5 className="row">Note<span className="spring" /><small>{said}</small></h5>
    <textarea aria-label="Note" rows={2} placeholder="Jot something down for this tab…" value={v} onBlur={flush} onChange={(e) => { setV(e.target.value); val.current = e.target.value; setSaid('Saving…'); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(flush, 350) }} />
  </>
}

/** Everything about a tab in one place: name, color, labels, group, pin, sound. */
export function TabCard() {
  const s = useUI(), card = s.card, t = s.state.tabs.find((x) => x.id === card?.tabId), ref = useRef<HTMLDivElement>(null)
  const [name, setName] = useState(''), [icons, setIcons] = useState(false), input = useRef<HTMLInputElement>(null), start = useRef('')
  useEffect(() => {
    if (!t) return
    const n = nameOf(t)
    start.current = n; setName(n); setIcons(false)
    requestAnimationFrame(() => {
      const note = card?.note && ref.current?.querySelector<HTMLTextAreaElement>('textarea')
      if (note) { note.focus(); note.setSelectionRange(note.value.length, note.value.length); return }
      input.current?.focus(); input.current?.setSelectionRange(n.length, n.length)
    })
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
  const groups = s.state.groups.filter((g) => g.spaceId === t.spaceId)
  return (
    <div className="menu-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div ref={ref} className="card" role="dialog" aria-label="Edit tab">
        <input ref={input} className="cname" aria-label="Tab name" value={name} maxLength={80} spellCheck={false} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => {
          if (e.key === 'Enter') close()
          if (e.key === 'Escape') { e.stopPropagation(); start.current = name; set({ card: null }) }
        }} />
        {t.name && <button className="link" onClick={() => { void op({ op: 'tab.rename', id: t.id, name: '' }).then(() => requestAnimationFrame(() => { const x = ui().state.tabs.find((y) => y.id === t.id); if (x) { start.current = nameOf(x); setName(nameOf(x)) } })) }}>Use automatic name</button>}
        <NoteBox key={t.id} id={t.id} />
        <h5>Color</h5>
        <Swatches value={t.color} onPick={(color) => void op({ op: 'tab.update', ids: [t.id], patch: { color } })} />
        <h5>Emoji</h5>
        {icons ? <IconPicker value={t.icon} color={t.color} onPick={(icon) => void op({ op: 'tab.update', ids: [t.id], patch: { icon } })} /> : <div className="row"><button className="pill" onClick={() => setIcons(true)}>{t.icon ? <><Mark icon={t.icon} color={t.color} size={16} />Change</> : <><Icon n="plus" size={12} />Add an emoji</>}</button>{t.icon && <button className="pill" onClick={() => void op({ op: 'tab.update', ids: [t.id], patch: { icon: null } })}>Remove</button>}</div>}
        <h5>Labels</h5>
        <LabelChooser key={t.id} tabIds={[t.id]} compact />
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
