import { useEffect, useMemo, useState } from 'react'
import type { ClosedTab, Label } from '@shared/model'
import type { ClosedDetail } from '@shared/protocol'
import { call } from '../api'
import { fail, goTab, op, set, toast, useUI } from '../stores/store'
import { fill } from '../themes/colors'
import { Modal } from './bits'
import { Icon } from './icons'
import { LabelPill, Mark } from './marks'

const DAY = 86_400_000
/** Choices for how long closed tabs are kept, in days. */
export const KEEP: readonly (readonly [number, string])[] = [[1, '1 day'], [7, '1 week'], [30, '1 month'], [90, '3 months'], [180, '6 months'], [365, '1 year']]
const UNITS = [[1, 'days'], [7, 'weeks'], [30, 'months']] as const
export const keepWords = (d: number) => KEEP.find(([n]) => n === d)?.[1] ?? (d % 30 === 0 ? `${d / 30} months` : d % 7 === 0 ? `${d / 7} weeks` : `${d} day${d === 1 ? '' : 's'}`)
const tilde = (p: string) => p.replace(/^\/Users\/[^/]+/, '~')
const base = (p: string) => p.split('/').filter(Boolean).pop() ?? p
export const closedName = (c: ClosedTab) => c.tab.name ?? c.title ?? Object.values(c.terminals).find((t) => t.name)?.name ?? base(c.spacePath)
const when = (at: number) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(new Date(at).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
const day = (at: number) => new Date(at).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })
const left = (ms: number) => { const d = Math.ceil(ms / DAY); return ms <= 0 ? 'soon' : d <= 1 ? `in ${Math.max(1, Math.ceil(ms / 3_600_000))}h` : `in ${d} days` }
function bucket(at: number, now: number) {
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  const t0 = start.getTime()
  if (at >= t0) return 'Today'
  if (at >= t0 - DAY) return 'Yesterday'
  if (at >= t0 - 6 * DAY) return 'Earlier this week'
  if (at >= t0 - 29 * DAY) return 'Earlier this month'
  return new Date(at).toLocaleDateString([], { month: 'long', year: 'numeric' })
}

/** How long closed tabs are kept. Shortening it asks first when that would delete some right away. */
export function KeepFor({ items, ask }: { items: { at: number }[] | null; ask: (q: Ask) => void }) {
  const days = useUI((s) => s.state.settings.keepClosedDays ?? 365), preset = KEEP.some(([n]) => n === days)
  const [custom, setCustom] = useState(!preset), unit = [...UNITS].reverse().find(([u]) => days % u === 0)?.[0] ?? 1
  const [num, setNum] = useState(String(days / unit)), [per, setPer] = useState<number>(unit)
  useEffect(() => { if (!custom) { setNum(String(days / unit)); setPer(unit) } }, [days])
  const apply = (d: number) => {
    d = Math.round(Math.min(36500, Math.max(1, d)))
    if (d === days) return
    const doomed = (items ?? []).filter((c) => c.at < Date.now() - d * DAY).length
    const go = () => void op({ op: 'settings', patch: { keepClosedDays: d } })
    if (!doomed) return go()
    ask({ title: `Delete ${doomed} closed tab${doomed === 1 ? '' : 's'} now?`, body: `${doomed === 1 ? 'It was' : 'They were'} closed more than ${keepWords(d)} ago, so ${doomed === 1 ? 'it is' : 'they are'} deleted for good as soon as you change this. Conversations kept only for ${doomed === 1 ? 'it' : 'them'} go too. This cannot be undone.`, action: 'Delete and change', run: go })
  }
  return <span className="row keepfor">
    <select aria-label="Delete closed tabs after" value={custom ? 'custom' : String(days)} onChange={(e) => { if (e.target.value === 'custom') { setCustom(true); return } setCustom(false); apply(Number(e.target.value)) }}>
      {KEEP.map(([n, w]) => <option key={n} value={n}>{w}</option>)}<option value="custom">Custom…</option>
    </select>
    {custom && <>
      <input aria-label="Custom period" className="n" type="number" min={1} max={3650} value={num} onChange={(e) => setNum(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') apply(Number(num) * per) }} />
      <select aria-label="Custom period unit" value={per} onChange={(e) => setPer(Number(e.target.value))}>{UNITS.map(([u, w]) => <option key={u} value={u}>{w}</option>)}</select>
      <button disabled={!(Number(num) >= 1) || Number(num) * per === days} onClick={() => apply(Number(num) * per)}>Set</button>
    </>}
  </span>
}
export interface Ask { title: string; body: string; action: string; run: () => void }

/** A question asked in place, so the window it is about stays open. */
export function AskBar({ ask, done }: { ask: Ask; done: () => void }) {
  return <div className="arask" role="alertdialog" aria-label={ask.title}><span className="col"><b>{ask.title}</b><small>{ask.body}</small></span><span className="row"><button data-autofocus ref={(b) => b?.focus()} onClick={done}>Cancel</button><button className="danger" onClick={() => { ask.run(); done() }}>{ask.action}</button></span></div>
}
/** Loads the archive, or falls back to what an older background service keeps in its state. */
export function useClosed(): { items: ClosedTab[] | null; legacy: boolean } {
  const rev = useUI((s) => s.closedRev), legacyList = useUI((s) => s.state.closed), [items, setItems] = useState<ClosedTab[] | null>(null), [legacy, setLegacy] = useState(false)
  useEffect(() => {
    let live = true
    call('closed.list', {}).then((l) => { if (live) { setItems(l); setLegacy(false) } }, (e) => { if (!live) return; if (/Unknown method/.test(e.message)) setLegacy(true); else fail(e); setItems([]) })
    return () => { live = false }
  }, [rev])
  return { items: legacy ? legacyList : items, legacy }
}

export function Archive() {
  const s = useUI(), { items, legacy } = useClosed(), keep = s.state.settings.keepClosedDays ?? 365, now = Date.now()
  const [q, setQ] = useState(''), [space, setSpace] = useState(''), [cur, setCur] = useState<string | null>(null), [picked, setPicked] = useState<string[]>([]), [ask, setAsk] = useState<Ask | null>(null)
  const labelsById = useMemo(() => new Map(s.state.labels.map((l) => [l.id, l])), [s.state.labels])
  const spaces = useMemo(() => [...new Map((items ?? []).map((c) => [c.spacePath, c.spaceName ?? base(c.spacePath)])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [items])
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (items ?? []).filter((c) => (!space || c.spacePath === space) && words.every((w) => [closedName(c), c.tab.note, c.spaceName ?? '', c.spacePath, c.groupName ?? '', ...c.tab.labelIds.map((id) => labelsById.get(id)?.name ?? '')].join(' ').toLowerCase().includes(w)))
  }, [items, q, space, labelsById])
  useEffect(() => { if (!items) return; if (!cur || !items.some((c) => c.id === cur)) setCur(shown[0]?.id ?? null); setPicked((p) => p.filter((id) => items.some((c) => c.id === id))) }, [items, shown])
  const sel = items?.find((c) => c.id === cur) ?? null
  const restore = async (ids: string[]) => {
    let last: string | null = null, n = 0
    for (const id of ids) { try { last = (await call('tab.reopen', { id })).tabId; n++ } catch (e) { fail(e) } }
    if (!n) return
    if (ids.length === 1 && last) { set({ overlay: null }); goTab(last) } else toast({ title: `Restored ${n} tab${n === 1 ? '' : 's'}`, kind: 'done' })
    setPicked([])
  }
  const remove = (ids: string[]) => setAsk({
    title: ids.length === 1 ? `Delete "${closedName(items!.find((c) => c.id === ids[0])!)}" for good?` : `Delete ${ids.length} closed tabs for good?`,
    body: 'They leave the archive and cannot be restored. Saved output and the conversation copies kept only for them are deleted too. Claude Code may still have its own copy for a while.',
    action: 'Delete for good',
    run: () => { void (legacy ? op({ op: 'closed.forget', ids }) : call('closed.delete', { ids }).catch(fail)); setPicked([]) }
  })
  const toggle = (id: string) => setPicked((p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id])
  const groups: [string, ClosedTab[]][] = []
  for (const c of shown) { const b = bucket(c.at, now), g = groups[groups.length - 1]; if (g?.[0] === b) g[1].push(c); else groups.push([b, [c]]) }
  return (
    <Modal title="Archive" wide>
      <div className="archive">
        <div className="arhead">
          <div className="find2"><Icon n="search" size={14} /><input data-autofocus type="search" aria-label="Search the archive" placeholder="Search names, notes, folders and labels" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {spaces.length > 1 && <select aria-label="Space" value={space} onChange={(e) => setSpace(e.target.value)}><option value="">All spaces</option>{spaces.map(([p, n]) => <option key={p} value={p}>{n}</option>)}</select>}
        </div>
        {ask && <AskBar ask={ask} done={() => setAsk(null)} />}
        {picked.length > 0 && <div className="arbulk" role="toolbar" aria-label="Selected closed tabs">
          <b>{picked.length} selected</b><button className="mini" onClick={() => setPicked(picked.length === shown.length ? [] : shown.map((c) => c.id))}>{picked.length === shown.length ? 'Select none' : 'Select all'}</button>
          <span className="spring" /><button onClick={() => void restore(picked)}><Icon n="restore" size={14} />Restore</button><button className="danger" onClick={() => remove(picked)}><Icon n="trash" size={14} />Delete for good</button>
        </div>}
        <div className="arbody">
          <div className="arlist" role="list" aria-label="Archived tabs">
            {items === null ? <p className="hint">Loading…</p> : !items.length ? <div className="clear"><Icon n="archive" size={28} /><b>Nothing archived</b><span>Tabs you close come here, with their name, labels, note and conversation, and can be restored.</span></div>
              : !shown.length ? <p className="hint">Nothing matches.</p>
              : groups.map(([h, list]) => <div key={h}><h5>{h}</h5>{list.map((c) => <div key={c.id} role="listitem" className={`arrow ${c.id === cur ? 'on' : ''}`}>
                <input type="checkbox" aria-label={`Select ${closedName(c)}`} checked={picked.includes(c.id)} onChange={() => toggle(c.id)} />
                <button className="arpick" onClick={() => setCur(c.id)} onDoubleClick={() => void restore([c.id])} aria-current={c.id === cur}>
                  <span className="armark">{c.tab.icon ? <Mark icon={c.tab.icon} color={c.tab.color} size={15} /> : <i className="cdot" style={{ background: c.tab.color ? fill(c.tab.color) : 'var(--line2)' }} />}</span>
                  <span className="col"><span className="name">{closedName(c)}</span><span className="sub">{[c.spaceName ?? base(c.spacePath), c.groupName].filter(Boolean).join(' · ')}</span></span>
                  <span className="sub when">{new Date(c.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                </button>
              </div>)}</div>)}
          </div>
          <div className="ardetail">{sel ? <Detail key={sel.id} c={sel} keep={keep} labels={labelsById} legacy={legacy} onRestore={() => void restore([sel.id])} onDelete={() => remove([sel.id])} /> : items?.length ? <p className="hint">Pick a closed tab to see it.</p> : null}</div>
        </div>
        <div className="arfoot">
          <span className="row"><small>Delete closed tabs for good after</small><KeepFor items={items} ask={setAsk} /></span>
          <span className="spring" />
          {legacy && <small className="warn">The background service is from an older version: restart it in Updates for the full archive.</small>}
          {!!items?.length && <button className="mini danger" onClick={() => remove(items.map((c) => c.id))}>Empty archive…</button>}
        </div>
      </div>
    </Modal>
  )
}

function Detail({ c, keep, labels, legacy, onRestore, onDelete }: { c: ClosedTab; keep: number; labels: Map<string, Label>; legacy: boolean; onRestore: () => void; onDelete: () => void }) {
  const [d, setD] = useState<ClosedDetail | null>(null), [err, setErr] = useState('')
  useEffect(() => { if (legacy) return; call('closed.read', { id: c.id }).then(setD, (e) => setErr(e.message)) }, [c.id, legacy])
  const tags = c.tab.labelIds.map((id) => labels.get(id)).filter((l): l is Label => !!l)
  const gone = c.at + keep * DAY
  return <div className="ardet">
    <header><span className="armark big">{c.tab.icon ? <Mark icon={c.tab.icon} color={c.tab.color} size={20} /> : <Icon n="terminal" size={18} />}</span><h3>{closedName(c)}</h3></header>
    <div className="arbtns"><button className="primary" onClick={onRestore}><Icon n="restore" size={14} />Restore</button><button className="danger" onClick={onDelete}>Delete for good…</button></div>
    <dl className="armeta">
      <dt>Folder</dt><dd title={c.spacePath}>{tilde(c.spacePath)}</dd>
      {c.groupName && <><dt>Group</dt><dd>{c.groupName}</dd></>}
      {tags.length > 0 && <><dt>Labels</dt><dd className="pills">{tags.map((l) => <LabelPill key={l.id} l={l} />)}</dd></>}
      <dt>Closed</dt><dd>{when(c.at)}</dd>
      <dt>Deleted</dt><dd>{day(gone)}, {left(gone - Date.now())}</dd>
    </dl>
    {c.tab.note.trim() && <div className="arnote"><Icon n="note" size={13} /><p>{c.tab.note}</p></div>}
    {err && <p className="hint warn">{err}</p>}
    {!legacy && !d && !err && <p className="hint">Loading…</p>}
    {d?.panes.map((p) => <section key={p.terminalId} className="arpane">
      <h5>{p.messages.length ? 'Conversation' : 'Last output'}{d.panes.length > 1 && <span> · {p.name ?? base(p.cwd)}</span>}</h5>
      {p.messages.length ? <div className="chat">{p.messages.map((m, i) => <div key={i} className={`said ${m.role}`}><b>{m.role === 'user' ? 'You' : 'Claude'}</b><p>{m.text}</p></div>)}</div>
        : p.output ? <pre className="arout">{p.output}</pre> : <p className="hint">Nothing was saved for this terminal.</p>}
      {p.messages.length > 0 && p.output && <details><summary>Last output</summary><pre className="arout">{p.output}</pre></details>}
    </section>)}
  </div>
}
