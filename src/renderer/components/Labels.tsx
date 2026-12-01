import { useEffect, useRef, useState } from 'react'
import type { Label } from '@shared/model'
import { splitIcon } from '@shared/icons'
import { labelGroups, uid } from '@shared/tabOps'
import { op, set, toast, ui, useUI } from '../stores/store'
import { openMenu, Swatches, Toggle } from './bits'
import { Icon } from './icons'
import { IconPicker, LabelPill, labelTitle, Mark } from './marks'

const back = () => setTimeout(() => set({ overlay: { kind: 'settings', section: 'Labels' } }), 60)
const clean = (n: string) => n.replace(/\s+/g, ' ').trim().slice(0, 40)
const taken = (n: string, except = '') => labelGroups(ui().state).some((g) => g !== except && g.toLowerCase() === n.toLowerCase())
/** Keeps the category list as it is shown, so an empty or renamed category stays where it was. */
const keepGroups = (f: (l: string[]) => string[]) => ({ op: 'settings' as const, patch: { labelGroups: f(labelGroups(ui().state)) } })
function addGroup(raw: string): string | null {
  const name = clean(raw)
  if (!name) return null
  if (taken(name)) { toast({ title: `There is already a category called ${name}`, kind: 'info' }, 2500); return null }
  void op(keepGroups((l) => [...l, name]))
  return name
}
function renameGroup(g: string, raw: string) {
  const name = clean(raw), st = ui().state
  if (!name || name === g) return
  if (taken(name, g)) { toast({ title: `There is already a category called ${name}`, kind: 'info' }, 2500); return }
  void op({ op: 'settings', patch: { labelGroups: labelGroups(st).map((x) => (x === g ? name : x)), exclusiveGroups: st.settings.exclusiveGroups.map((x) => (x === g ? name : x)) } }, ...st.labels.filter((l) => l.group === g).map((l) => ({ op: 'label.save' as const, label: { ...l, group: name } })))
}
function deleteGroup(g: string) {
  const st = ui().state, mine = st.labels.filter((l) => l.group === g), n = mine.length, left = labelGroups(st).filter((x) => x !== g), to = left[0] ?? 'General'
  const drop = { op: 'settings' as const, patch: { labelGroups: left, exclusiveGroups: st.settings.exclusiveGroups.filter((x) => x !== g) } }
  if (!n) { void op(drop); return }
  set({ overlay: { kind: 'choose', title: `Delete category "${g}"?`, body: `It holds ${n} label${n === 1 ? '' : 's'}. Deleted labels are also removed from tabs.`, options: [
    ...(left.length ? [{ label: `Move labels to ${to}`, run: () => { void op(...mine.map((l) => ({ op: 'label.save' as const, label: { ...l, group: to } })), drop); back() } }] : []),
    { label: 'Delete labels', danger: true, run: () => { void op(...mine.map((l) => ({ op: 'label.delete' as const, id: l.id })), drop); back() } }] } })
}
/** A one-line box: Enter keeps, Esc leaves. */
function Line({ value, label, placeholder, onDone }: { value: string; label: string; placeholder?: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value), over = useRef(false), end = (x: string | null) => { if (!over.current) { over.current = true; onDone(x) } }
  return <input data-own-esc autoFocus aria-label={label} placeholder={placeholder} value={v} maxLength={40} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onBlur={() => end(v)} onKeyDown={(e) => { if (e.key === 'Enter') end(v); else if (e.key === 'Escape') end(null) }} />
}

function Editor({ start, isNew, onClose }: { start: Label; isNew: boolean; onClose: () => void }) {
  const s = useUI(), [l, setL] = useState(start), [emoji, setEmoji] = useState(false), [adding, setAdding] = useState(false), ref = useRef<HTMLDivElement>(null)
  const groups = labelGroups(s.state), used = s.state.tabs.filter((t) => t.labelIds.includes(l.id)).length
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest' }) }, [emoji])
  const typed = splitIcon(l.name), ready = !!(l.icon ? l.name.trim() : typed.name)
  const save = () => { if (!ready) return; void op({ op: 'label.save', label: l.icon ? l : { ...l, name: typed.name, icon: typed.icon } }); onClose() }
  const remove = () => set({ overlay: { kind: 'confirm', title: `Delete label "${start.name}"?`, body: `It will be removed from ${used} tab${used === 1 ? '' : 's'}.`, action: 'Delete label', run: () => { void op({ op: 'label.delete', id: l.id }); back() } } })
  return (
    <div ref={ref} className="ledit" role="group" aria-label={isNew ? 'New label' : `Edit ${start.name}`} data-own-esc onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <h5>Name</h5>
      <input autoFocus aria-label="Label name" placeholder="For example 🦊 Fox" value={l.name} maxLength={60} onChange={(e) => setL({ ...l, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
      <h5>Category</h5>
      <div className="pills">{groups.map((g) => <button key={g} className={`pill ${l.group === g ? 'on' : ''}`} aria-pressed={l.group === g} onClick={() => setL({ ...l, group: g })}>{g}</button>)}
        {adding ? <Line value="" label="New category name" placeholder="New category" onDone={(v) => { setAdding(false); const g = v && addGroup(v); if (g) setL((x) => ({ ...x, group: g })) }} /> : <button className="pill" onClick={() => setAdding(true)}><Icon n="plus" size={12} />New</button>}</div>
      <h5>Color</h5>
      <Swatches value={l.color} allowNone={false} onPick={(c) => setL({ ...l, color: c! })} />
      <h5>Emoji</h5>
      {emoji ? <IconPicker value={l.icon} color={l.color} onPick={(icon) => setL({ ...l, icon })} label="Label emoji" /> : <div className="row"><button className="pill" onClick={() => setEmoji(true)}>{l.icon ? <><Mark icon={l.icon} color={l.color} size={16} />Change</> : <><Icon n="plus" size={12} />Add an emoji</>}</button>{l.icon && <button className="pill" onClick={() => setL({ ...l, icon: null })}>Remove</button>}</div>}
      <div className="row lfoot">
        <button className="primary" disabled={!ready} onClick={save}>Save</button><button onClick={onClose}>Cancel</button><span className="spring" />
        {!isNew && <><select aria-label="Merge into" value="" onChange={(e) => { if (e.target.value) { void op({ op: 'label.merge', from: l.id, into: e.target.value }); onClose() } }}><option value="">Merge into…</option>{s.state.labels.filter((x) => x.id !== l.id).map((x) => <option key={x.id} value={x.id}>{labelTitle(x)}</option>)}</select>
          <button className="danger" onClick={remove}>Delete</button></>}
      </div>
    </div>
  )
}

/** Settings → Labels. */
export function Labels() {
  const s = useUI(), st = s.state.settings, groups = labelGroups(s.state)
  const [edit, setEdit] = useState<{ l: Label; isNew: boolean } | null>(null), [naming, setNaming] = useState<string | null>(null), [adding, setAdding] = useState(false)
  const fresh = (group: string) => setEdit({ l: { id: uid(), name: '', icon: null, color: 'gray', group }, isNew: true }), close = () => setEdit(null)
  return <>
    {groups.map((g) => {
      const mine = s.state.labels.filter((l) => l.group === g)
      return <section key={g} className="box lcat" aria-label={g}>
        <header className="srow">
          {naming === g ? <Line value={g} label="Category name" onDone={(v) => { setNaming(null); if (v) renameGroup(g, v) }} /> : <b onDoubleClick={() => setNaming(g)} title="Double-click to rename">{g}</b>}
          <span className="spring" /><Toggle on={st.exclusiveGroups.includes(g)} label="One at a time" onChange={(on) => void op({ op: 'settings', patch: { exclusiveGroups: on ? [...st.exclusiveGroups, g] : st.exclusiveGroups.filter((x) => x !== g) } })} />
          <button className="ib sm" aria-label={`Options for ${g}`} onClick={(e) => openMenu(e, [{ label: 'Add label', icon: 'plus', run: () => fresh(g) }, { label: 'Rename category', icon: 'edit', run: () => setNaming(g) }, {}, { label: 'Delete category…', danger: true, run: () => deleteGroup(g) }])}><Icon n="more" size={14} /></button>
        </header>
        <div className="lrows">
          {mine.map((l, i) => {
            const used = s.state.tabs.filter((t) => t.labelIds.includes(l.id)).length
            return edit && !edit.isNew && edit.l.id === l.id ? <Editor key={l.id} start={l} isNew={false} onClose={close} /> : (
              <div key={l.id} className="lrow"><LabelPill l={l} only="full" /><small>{used ? `${used} tab${used === 1 ? '' : 's'}` : ''}</small><span className="spring" />
                <button className="ib sm up" aria-label={`Move ${l.name} up`} disabled={i === 0} onClick={() => void op({ op: 'label.move', id: l.id, before: mine[i - 1]!.id })}><Icon n="down" size={13} /></button>
                <button className="ib sm" aria-label={`Move ${l.name} down`} disabled={i === mine.length - 1} onClick={() => void op({ op: 'label.move', id: mine[i + 1]!.id, before: l.id })}><Icon n="down" size={13} /></button>
                <button className="mini" aria-label={`Edit ${l.name}`} onClick={() => setEdit({ l, isNew: false })}>Edit</button></div>
            )
          })}
          {edit?.isNew && edit.l.group === g ? <Editor key={edit.l.id} start={edit.l} isNew onClose={close} /> : <button className="pill ladd" aria-label={`Add label to ${g}`} onClick={() => fresh(g)}><Icon n="plus" size={12} />Add label</button>}
        </div>
      </section>
    })}
    {!groups.length && <p className="hint">No labels yet. Add a category, or restore the starter set.</p>}
    <div className="row">{adding ? <Line value="" label="New category name" placeholder="New category" onDone={(v) => { setAdding(false); const g = v && addGroup(v); if (g) fresh(g) }} /> : <button onClick={() => setAdding(true)}>New category</button>}<span className="spring" /><button onClick={() => void op({ op: 'label.defaults' })}>Restore starter labels</button></div>
  </>
}
