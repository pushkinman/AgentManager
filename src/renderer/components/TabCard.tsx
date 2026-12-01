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

/** Everything about a tab in one place: name, note, color, emoji, labels, group, pin, alerts. Several selected tabs share all but the first two. */
export function TabCard() {
  const s = useUI(), card = s.card, t = s.state.tabs.find((x) => x.id === card?.tabId), ref = useRef<HTMLDivElement>(null)
  const tabs = s.state.tabs.filter((x) => (card?.ids ?? [card?.tabId]).includes(x.id)), ids = tabs.map((x) => x.id), many = ids.length > 1
  const [name, setName] = useState(''), [icons, setIcons] = useState(false), input = useRef<HTMLInputElement>(null), start = useRef('')
  useEffect(() => {
    if (!t) return
    const n = nameOf(t)
    start.current = n; setName(n); setIcons(false)
    requestAnimationFrame(() => {
      const note = card?.note && ref.current?.querySelector<HTMLTextAreaElement>('textarea')
      if (note) { note.focus(); note.setSelectionRange(note.value.length, note.value.length); return }
      if (input.current) { input.current.focus(); input.current.setSelectionRange(n.length, n.length) } else ref.current?.focus()
    })
  }, [card?.tabId, ids.join()])
  useLayoutEffect(() => {
    const e = ref.current
    if (!e || !card) return
    e.style.left = `${Math.max(8, Math.min(card.x, innerWidth - e.offsetWidth - 8))}px`
    e.style.top = `${Math.max(8, Math.min(card.y, innerHeight - e.offsetHeight - 8))}px`
  })
  if (!card || !t || !tabs.length) return null
  const save = () => { if (!many && name !== start.current) { start.current = name; void op({ op: 'tab.rename', id: t.id, name }) } }
  const close = () => { save(); set({ card: null }) }
  const oneSpace = tabs.every((x) => x.spaceId === t.spaceId), groups = s.state.groups.filter((g) => g.spaceId === t.spaceId)
  /** What they all have, or undefined when they differ. */
  const all = <K extends 'color' | 'icon' | 'groupId'>(k: K) => (tabs.every((x) => x[k] === t[k]) ? t[k] : undefined)
  const color = all('color'), icon = all('icon'), group = all('groupId'), pinned = tabs.filter((x) => x.pinned).length, loud = tabs.filter((x) => !x.muted).length
  const update = (patch: { color?: string | null; icon?: string | null; muted?: boolean }) => void op({ op: 'tab.update', ids, patch })
  return (
    <div className="menu-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div ref={ref} className="card" role="dialog" aria-label={many ? `Edit ${ids.length} tabs` : 'Edit tab'} tabIndex={-1}>
        {many ? <h2>{ids.length} tabs</h2> : <>
          <input ref={input} className="cname" aria-label="Tab name" value={name} maxLength={80} spellCheck={false} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => {
            if (e.key === 'Enter') close()
            if (e.key === 'Escape') { e.stopPropagation(); start.current = name; set({ card: null }) }
          }} />
          {t.name && <button className="link" onClick={() => { void op({ op: 'tab.rename', id: t.id, name: '' }).then(() => requestAnimationFrame(() => { const x = ui().state.tabs.find((y) => y.id === t.id); if (x) { start.current = nameOf(x); setName(nameOf(x)) } })) }}>Use automatic name</button>}
          <NoteBox key={`note-${t.id}`} id={t.id} />
        </>}
        <h5>Color</h5>
        <Swatches value={color} onPick={(c) => update({ color: c })} />
        <h5>Emoji</h5>
        {icons ? <IconPicker value={icon ?? null} color={color} onPick={(v) => update({ icon: v })} /> : <div className="row"><button className="pill" onClick={() => setIcons(true)}>{icon ? <><Mark icon={icon} color={color} size={16} />Change</> : <><Icon n="plus" size={12} />{icon === undefined ? 'Set one for all' : 'Add an emoji'}</>}</button>{tabs.some((x) => x.icon) && <button className="pill" onClick={() => update({ icon: null })}>Remove</button>}</div>}
        <h5>Labels</h5>
        <LabelChooser key={`labels-${ids.join()}`} tabIds={ids} compact />
        {oneSpace && <><h5>Group</h5>
          <div className="pills">
            <button className={`pill ${group === null ? 'on' : ''}`} aria-pressed={group === null} onClick={() => void op({ op: 'tab.move', ids, before: null, groupId: null })}>None</button>
            {groups.map((g) => <button key={g.id} className={`pill ${group === g.id ? 'on' : ''}`} aria-pressed={group === g.id} onClick={() => void op({ op: 'tab.move', ids, before: null, groupId: g.id })}><i className="gdot" style={{ ['--gc' as string]: hex(g.color) }} />{g.name}</button>)}
            <button className="pill" onClick={() => { close(); groupTabs(ids) }}><Icon n="plus" size={12} />New</button>
          </div></>}
        <hr />
        <Toggle on={pinned === ids.length} mixed={pinned > 0 && pinned < ids.length} label="Pin to the top" onChange={(v) => void op({ op: 'tab.pin', ids, pinned: v })} />
        <Toggle on={loud === ids.length} mixed={loud > 0 && loud < ids.length} label="Notifications" onChange={(v) => update({ muted: !v })} />
      </div>
    </div>
  )
}
