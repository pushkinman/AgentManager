import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Label, Tab } from '@shared/model'
import { cleanIcon, EMOJI, leadingEmoji, SYMBOLS, type SymbolId } from '@shared/icons'
import { allColors, colorById, cssFill, cssSolid, cycleColor, ICON_STYLES, isMarked, LABEL_STYLES, labelsOf, quickItems, removeMark, renderMark, rowOrder, setColor, setCustomLabel, setLabel, SHOW_ON, TITLE_MARKERS, visibleColors, type MarkColor, type QuickItem, type Render } from '@shared/marks'
import { labelGroups } from '@shared/tabOps'
import { call } from '../api'
import { drawMarkedIcon, makeFill } from '../marks/favicon'
import { drawSymbol } from '../marks/symbols'
import { activeTab, goTab, guard, nameOf, op, set, spaceLabel, toast, ui, useUI } from '../stores/store'
import { dur } from './bits'
import { Icon } from './icons'

const ctxOf = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: false })!
/** The picture a mark is drawn on: the tab's own emoji, or its kind. */
function sourceFor(glyph: string): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const x = ctxOf(c)
  if (glyph.startsWith('img:')) { const i = images.get(glyph.slice(4)); if (i) x.drawImage(i, 0, 0, 64, 64); return c }
  if (glyph !== 'shell' && glyph !== 'agent') { x.font = '52px "Apple Color Emoji",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(glyph, 32, 35); return c }
  x.fillStyle = '#24292f'; x.beginPath(); x.roundRect(0, 0, 64, 64, 15); x.fill()
  x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.lineWidth = 6; x.lineCap = x.lineJoin = 'round'; x.beginPath()
  if (glyph === 'shell') { x.moveTo(17, 20); x.lineTo(30, 32); x.lineTo(17, 44); x.moveTo(35, 45); x.lineTo(48, 45); x.stroke() }
  else { for (let i = 0; i < 4; i++) { const a = (Math.PI / 2) * i; x.lineTo(32 + 21 * Math.cos(a), 32 + 21 * Math.sin(a)); x.lineTo(32 + 7 * Math.cos(a + Math.PI / 4), 32 + 7 * Math.sin(a + Math.PI / 4)) } x.closePath(); x.fill() }
  return c
}
/** Your own pictures, decoded once. */
const images = new Map<string, HTMLImageElement>(), loading = new Map<string, string>()
function useImages(): number {
  const list = useUI((s) => s.state.settings.customIcons), [n, bump] = useState(0)
  useEffect(() => {
    let on = true
    for (const c of list) if (loading.get(c.id) !== c.data) { loading.set(c.id, c.data); const i = new Image(); i.onload = () => { images.set(c.id, i); sources.delete(`img:${c.id}`); if (on) bump((x) => x + 1) }; i.src = c.data }
    return () => { on = false }
  }, [list])
  return n + images.size
}
const sources = new Map<string, HTMLCanvasElement>()
const source = (g: string) => { let s = sources.get(g); if (!s) sources.set(g, (s = sourceFor(g))); return s }

/** A tab's marked icon, drawn by TabMarks' own code. */
export function MarkIcon({ r, glyph, size = 18 }: { r: Render; glyph: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null), i = r.icon, ready = useImages(), key = JSON.stringify([i, glyph, size, glyph.startsWith('img:') ? ready : 0])
  useLayoutEffect(() => { if (ref.current && i) drawMarkedIcon(ctxOf(ref.current), { bitmap: i.style === 'symbol' ? null : source(glyph), color: i.color, style: i.style, symbol: i.symbol, emoji: i.emoji }, size * 2) }, [key])
  return i ? <canvas ref={ref} className="micon" width={size * 2} height={size * 2} style={{ width: size, height: size }} data-style={i.style} aria-hidden="true" /> : null
}
export const glyphOf = (t: Tab, kind: 'shell' | 'agent') => (t.icon && !t.icon.startsWith('sym:') ? (t.icon.startsWith('img:') && !ui().state.settings.customIcons.some((c) => `img:${c.id}` === t.icon) ? kind : t.icon) : kind)
function Sym({ id, color, size }: { id: string; color: MarkColor | null; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null), key = JSON.stringify([id, color, size])
  useLayoutEffect(() => { const c = ref.current; if (c) { const x = ctxOf(c), d = size * 2; x.clearRect(0, 0, d, d); drawSymbol(x, id, 0, 0, d, makeFill(x, color, 0, 0, d, d)) } }, [key])
  return <canvas ref={ref} className="cm" width={size * 2} height={size * 2} style={{ width: size, height: size }} aria-hidden="true" />
}
/** How a color looks on the tab, so a picker shows exactly what you will get. */
export function ColorMark({ c, px = 12 }: { c: MarkColor; px?: number }) {
  const m = useUI((s) => s.state.settings.marks)
  if (m.titleMarker === 'emoji' && c.emoji) return <span className="cm cm-emoji" style={{ fontSize: Math.round(px * 1.05) }} aria-hidden="true">{c.emoji}</span>
  if (m.titleMarker === 'symbol') return <Sym id={m.symbol} color={c} size={px} />
  return <span className="cm cm-sw" style={{ background: cssFill(c), width: px, height: px }} aria-hidden="true" />
}
/** An emoji, or one of the vector symbols. */
export function Mark({ icon, color, size = 16 }: { icon: string | null | undefined; color?: string | null; size?: number }) {
  const st = useUI((s) => s.state.settings)
  if (!icon) return null
  if (icon.startsWith('img:')) { const c = st.customIcons.find((x) => `img:${x.id}` === icon); return c ? <img className="cimg" src={c.data} width={size} height={size} alt="" /> : null }
  if (!icon.startsWith('sym:')) return <span className="emoji" style={{ fontSize: size * 0.86, width: size, height: size }} aria-hidden="true">{icon}</span>
  return <Sym id={icon.slice(4)} color={colorById(st, color ?? 'gray')} size={size} />
}
export const labelTitle = (l: Label) => (l.icon && !/^(sym|img):/.test(l.icon) ? `${l.icon} ${l.name}` : l.name)
const labelSolid = (l: Label) => { const s = ui().state.settings; return l.colorId ? cssSolid(colorById(s, l.colorId)) : null }

/** The full palette in TabMarks' order. Picking the current color removes it. */
export function ColorGrid({ value, onPick, clear = true }: { value: string | null; onPick: (c: string | null) => void; clear?: boolean }) {
  const st = useUI((s) => s.state.settings), cur = colorById(st, value)
  return <div className="colors" role="group" aria-label="Color">{rowOrder(visibleColors(st)).map((c) => <button key={c.id} className={`color-opt ${cur?.id === c.id ? 'on' : ''}`} title={c.name} aria-label={c.name} aria-pressed={cur?.id === c.id} onClick={() => onPick(cur?.id === c.id ? (clear ? null : c.id) : c.id)}><ColorMark c={c} px={20} /></button>)}</div>
}

/** Reads a picture, fits it into 64×64 and keeps it as a small PNG. Scripts in an SVG never run in an image. */
async function toIcon(f: File): Promise<string> {
  if (!/^image\/(png|jpeg|gif|webp|svg\+xml|bmp|x-icon|vnd.microsoft.icon)$/.test(f.type) || f.size > 8_000_000) throw new Error(`${f.name} is not a picture this app can use.`)
  const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('Could not read the file')); r.readAsDataURL(f) })
  const img = new Image()
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error(`${f.name} could not be opened.`)); img.src = url })
  const w = img.naturalWidth || 64, h = img.naturalHeight || 64, k = 64 / Math.max(w, h), c = document.createElement('canvas'); c.width = c.height = 64
  const x = ctxOf(c); x.imageSmoothingQuality = 'high'; x.drawImage(img, (64 - w * k) / 2, (64 - h * k) / 2, w * k, h * k)
  return c.toDataURL('image/png')
}
const newId = () => 'i' + Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => String.fromCharCode(97 + (n % 26))).join('')
/** Asks for pictures and adds them. Returns the new ids. */
export async function addIcons(): Promise<string[]> {
  const files = await new Promise<File[]>((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = true; i.dataset.iconInput = ''; i.hidden = true; i.onchange = () => { res([...(i.files ?? [])]); i.remove() }; i.oncancel = () => { res([]); i.remove() }; document.body.append(i); i.click() })
  const made: { id: string; name: string; data: string }[] = []
  for (const f of files) try { made.push({ id: newId(), name: f.name.replace(/\.[^.]+$/, '').slice(0, 30) || 'Icon', data: await toIcon(f) }) } catch (e) { toast({ title: e instanceof Error ? e.message : String(e), kind: 'error' }) }
  const have = ui().state.settings.customIcons
  if (!made.length) return []
  if (have.length + made.length > 80) { toast({ title: 'Up to 80 icons', kind: 'error' }); return [] }
  await op({ op: 'settings', patch: { customIcons: [...have, ...made] } })
  return made.map((m) => m.id)
}
/** Symbols, common emoji, or any emoji typed or picked from macOS (⌃⌘Space). */
export function IconPicker({ value, color, onPick, label = 'Icon' }: { value: string | null; color?: string | null; onPick: (v: string | null) => void; label?: string }) {
  const [t, setT] = useState(''), [bad, setBad] = useState(false), customs = useUI((s) => s.state.settings.customIcons)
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
      <div className="igrid" aria-label="Your icons">{customs.map((c) => <B key={c.id} v={`img:${c.id}`} n={c.name} />)}<button className="ipick" aria-label="Add your own icon" title="Add your own icon (PNG, JPEG, SVG, WebP)" onClick={() => void addIcons().then((ids) => ids[0] && onPick(`img:${ids[0]}`))}><Icon n="plus" size={14} /></button></div>
      <div className="row"><input aria-label="Any emoji" placeholder="Any emoji (⌃⌘Space)" value={t} aria-invalid={bad} onChange={(e) => put(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        {value && <><span className="inow"><Mark icon={value} color={color} size={18} /></span><button onClick={() => onPick(null)}>Remove icon</button></>}</div>
      {bad && <small className="warn" role="alert">That isn't an emoji.</small>}
    </div>
  )
}


/* ---------- the panel ---------- */
const tabsOf = (ids: string[]) => ui().state.tabs.filter((t) => ids.includes(t.id))
/** What is on the tab now, with a cross on each part. */
export function CurrentTags({ ids }: { ids: string[] }) {
  const s = useUI(), t = s.state.tabs.find((x) => x.id === ids[0])
  if (!t) return null
  const r = renderMark(t, s.state)
  if (!r.color && !r.labels.length) return <div className="current"><span className="host">{spaceLabel(t)} · not marked</span></div>
  return <div className="current">
    {r.color && <span className="tag"><ColorMark c={r.color} px={12} />{r.color.name}<button className="x" aria-label="Remove color" onClick={() => void op(...setColor(ids, null))}>×</button></span>}
    {r.labels.map((l, i) => <span key={i} className="tag">{l.emoji && <span className="emo">{l.emoji}</span>}{l.text}<button className="x" aria-label={`Remove ${l.text}`} onClick={() => void op(...setLabel(tabsOf(ids), ui().state, null))}>×</button></span>)}
  </div>
}
/** Find a label or color, the palette, the label groups. Keys work as they do in TabMarks. */
export function MarkEditor({ ids, autoFocus, onDone }: { ids: string[]; autoFocus?: boolean; onDone?: () => void }) {
  const s = useUI(), st = s.state, first = st.tabs.find((t) => t.id === ids[0]), groups = labelGroups(st)
  const [q, setQ] = useState(''), [i, setI] = useState(0), ref = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null)
  const [g, setG] = useState(() => localStorage.getItem('am.group') ?? '')
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [])
  useEffect(() => { list.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' }) }, [i])
  if (!first) return null
  const cur = first.labelIds[0], group = groups.includes(g) ? g : st.labels.find((l) => l.id === cur)?.group ?? groups[0] ?? 'General', mine = st.labels.filter((l) => l.group === group), items = quickItems(q, st), at = Math.min(i, items.length - 1)
  const pickGroup = (x: string) => { setG(x); localStorage.setItem('am.group', x) }
  const label = (id: string | null) => op(...setLabel(tabsOf(ids), ui().state, id))
  const apply = (it: QuickItem, keep: boolean) => {
    if (it.kind === 'label') void label(it.label!.id); else if (it.kind === 'color') void op(...setColor(ids, it.color!.id)); else if (it.text) void op(...setCustomLabel(tabsOf(ids), it.text))
    setQ(''); setI(0); if (!keep) onDone?.()
  }
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ(''); return }
    if (!q) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); void op(...removeMark(ids)); return }
      const d = /^Digit([0-9])$/.exec(e.code)
      if (d && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); const n = Number(d[1]); if (!n) void label(null); else if (mine[n - 1]) { void label(mine[n - 1]!.id); if (!e.shiftKey) onDone?.() } return }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); pickGroup(groups[(groups.indexOf(group) + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length]!) }
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setI((at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length) }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[at]) apply(items[at]!, e.shiftKey) }
  }
  return <div className={`editor ${!q ? 'kbd-hints' : ''}`}>
    <div className="quick-wrap"><Icon n="search" size={14} /><input ref={ref} className="quick" spellCheck={false} aria-label="Quick pick a label or color" placeholder="Find a label or color…" value={q} maxLength={60} onChange={(e) => { setQ(e.target.value); setI(0) }} onKeyDown={key} />
      {items.length > 0 && <div className="qpop" role="listbox" aria-label="Matches" ref={list}>{items.map((it, n) => <div key={n} role="option" aria-selected={n === at} className={`qr ${n === at ? 'active' : ''}`} onMouseMove={() => setI(n)} onMouseDown={(e) => e.preventDefault()} onClick={(e) => apply(it, e.shiftKey)}>
        {it.kind === 'label' ? <>{it.label!.colorId && colorById(st.settings, it.label!.colorId) ? <ColorMark c={colorById(st.settings, it.label!.colorId)!} /> : <span className="cm gap" />}<span className="name">{it.label!.icon && <Mark icon={it.label!.icon} color={it.label!.colorId} size={15} />}{it.label!.name}</span><span className="kind">{it.label!.group}</span></> : it.kind === 'color' ? <><ColorMark c={it.color!} /><span className="name">{it.color!.name}</span><span className="kind">Color</span></> : <><span className="cm gap" /><span className="name">🏷️ Label as “{it.text}”</span><span className="kind">Custom</span></>}
      </div>)}</div>}
    </div>
    <div className="mhint"><span><kbd>↵</kbd> apply</span><span><kbd>1</kbd>–<kbd>9</kbd> label</span><span><kbd>←</kbd><kbd>→</kbd> group</span><span><kbd>⌘⌫</kbd> unmark</span></div>
    <section><div className="section-head"><h6>Color</h6></div><ColorGrid value={first.color} onPick={(c) => void op(...setColor(ids, c))} /></section>
    <section><div className="section-head"><h6>Label</h6><div className="group-tabs" role="tablist" aria-label="Label groups">{groups.map((x) => <button key={x} role="tab" aria-selected={x === group} className={x === group ? 'on' : ''} onClick={() => { pickGroup(x); if (autoFocus) ref.current?.focus() }}>{x}</button>)}</div></div>
      <div className="chips">{mine.map((l, n) => { const c = l.colorId ? colorById(st.settings, l.colorId) : null; return <button key={l.id} className={`mchip ${cur === l.id ? 'on' : ''}`} aria-label={l.name} aria-pressed={cur === l.id} style={c ? { ['--c' as string]: cssSolid(c) } : undefined} title={[n < 9 ? `Press ${n + 1}` : '', c ? `also sets ${c.name}` : ''].filter(Boolean).join(' · ')} onClick={() => void label(cur === l.id ? null : l.id)}>{l.icon && <span className="emo"><Mark icon={l.icon} color={l.colorId} size={15} /></span>}{l.name}{n < 9 && <span className="num">{n + 1}</span>}</button> })}</div></section>
  </div>
}
export function NoteBox({ id }: { id: string }) {
  const t = useUI((s) => s.state.tabs.find((x) => x.id === id)), [v, setV] = useState(t?.note ?? ''), [said, setSaid] = useState(''), timer = useRef<ReturnType<typeof setTimeout> | null>(null), val = useRef(v)
  const flush = () => { if (!timer.current) return; clearTimeout(timer.current); timer.current = null; void op({ op: 'tab.update', ids: [id], patch: { note: val.current.slice(0, 20000) } }).then(() => setSaid('Saved')) }
  useEffect(() => flush, [])
  return <section><div className="section-head"><h6>Note</h6></div><div className="note-wrap"><textarea aria-label="Note" rows={3} placeholder="Jot something down for this tab…" value={v} onBlur={flush} onChange={(e) => { setV(e.target.value); val.current = e.target.value; setSaid('Saving…'); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(flush, 350) }} /><span className="note-status">{said}</span></div></section>
}
export const kindOf = (t: Tab, st = ui().state): 'shell' | 'agent' => { const ids: string[] = []; const walk = (n: Tab['root']) => { if (n.type === 'leaf') ids.push(n.terminalId); else { walk(n.a); walk(n.b) } }; walk(t.root); return ids.some((i) => st.terminals[i]?.kind === 'claude') ? 'agent' : 'shell' }
/** Every marked tab, grouped by color, with filters and recently closed ones. */
function TabsView({ onDone }: { onDone: () => void }) {
  const s = useUI(), st = s.state, [q, setQ] = useState(''), [f, setF] = useState('all'), groups = labelGroups(st), order = new Map(allColors(st.settings).map((c, i) => [c.id, i])), now = Date.now()
  const filters = ['all', ...groups, 'notes'], use = filters.includes(f) ? f : 'all', hit = (...x: (string | undefined | null)[]) => x.join(' ').toLowerCase().includes(q.trim().toLowerCase())
  const rows = st.tabs.filter((t) => isMarked(t) || t.note.trim()).map((t) => ({ t, r: renderMark(t, st), name: nameOf(t, s) })).filter(({ t, r, name }) => (use === 'all' || (use === 'notes' ? !!t.note.trim() : r.labels.some((l) => l.def?.group === use))) && hit(name, spaceLabel(t), ...r.labels.map((l) => `${l.text} ${l.emoji}`), t.note, r.color?.name))
    .sort((a, b) => (order.get(a.r.color?.id ?? '') ?? 1e9) - (order.get(b.r.color?.id ?? '') ?? 1e9))
  const closed = st.closed.filter((c) => hit(c.tab.name, c.spacePath, c.tab.note, ...labelsOf(c.tab, st).map((l) => l.text))).slice(0, 30)
  let last = ''
  return <div className="tview">
    <div className="quick-wrap"><Icon n="search" size={14} /><input className="quick" data-autofocus="" aria-label="Search marked tabs" placeholder="Search titles, labels, notes, spaces" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <div className="tseg" role="tablist" aria-label="Show">{filters.map((x) => <button key={x} role="tab" aria-selected={x === use} className={x === use ? 'on' : ''} onClick={() => setF(x)}>{x === 'all' ? 'All' : x === 'notes' ? 'With notes' : x}</button>)}</div>
    {rows.map(({ t, r, name }) => { const k = r.color?.id ?? '-', head = k !== last; last = k; return <div key={t.id}>
      {head && <div className="group-head">{r.color && <ColorMark c={r.color} px={11} />}{r.color?.name ?? 'No color'}<span className="n">· {rows.filter((x) => (x.r.color?.id ?? '-') === k).length}</span></div>}
      <div className={`item ${activeTab(s)?.id === t.id ? 'current' : ''}`} role="button" tabIndex={0} aria-label={name} onClick={() => { goTab(t.id); onDone() }} onKeyDown={(e) => { if (e.key === 'Enter') { goTab(t.id); onDone() } }}>
        {r.icon ? <MarkIcon r={r} glyph={glyphOf(t, kindOf(t, st))} size={16} /> : <span className="cm gap" />}
        <div className="item-body"><div className="item-title">{name}</div><div className="item-meta">{r.labels.map((l, i) => <span key={i} className="item-label">{l.emoji && <span className="emo">{l.emoji}</span>}{l.text}</span>)}{t.note.trim() && <span className="item-note"><span className="emo">📝</span>{t.note.trim().replace(/\s+/g, ' ')}</span>}</div></div>
        <button className="ib sm" aria-label={`Unmark ${name}`} title={t.note.trim() ? 'Unmark (keeps the note)' : 'Unmark'} onClick={(e) => { e.stopPropagation(); void op(...removeMark([t.id])) }}><Icon n="close" size={12} /></button>
      </div></div> })}
    {!rows.length && <div className="mempty"><b>{q || use !== 'all' ? 'No matches' : 'No marked tabs yet'}</b>{q || use !== 'all' ? 'Try a different search or filter.' : 'Pick a color or label in the Mark view.'}</div>}
    {closed.length > 0 && <><div className="section-head list-head"><h6>Recently closed · {closed.length}</h6></div>{closed.map((c) => { const col = colorById(st.settings, c.tab.color), l = labelsOf(c.tab, st)[0]; return <div key={c.id} className="item" role="button" tabIndex={0} aria-label={`Reopen ${c.tab.name ?? c.spacePath}`} onClick={() => void guard(call('tab.reopen', { id: c.id })).then((r) => { if (r) { goTab(r.tabId); onDone() } })}>
      <span className="cm gap">{col && <ColorMark c={col} px={11} />}</span><div className="item-body"><div className="item-title">{c.tab.name ?? c.spacePath.split('/').pop()}</div><div className="item-meta"><span>{dur(now - c.at)} ago</span>{l && <span className="item-label">{l.emoji && <span className="emo">{l.emoji}</span>}{l.text}</span>}</div></div>
      <button className="ib sm" aria-label="Forget" onClick={(e) => { e.stopPropagation(); void op({ op: 'closed.forget', ids: [c.id] }) }}><Icon n="close" size={12} /></button></div> })}</>}
  </div>
}
const Seg2 = ({ label, value, options, onPick }: { label: string; value: string; options: readonly (readonly [string, string])[]; onPick: (v: string) => void }) => <div className="tseg" role="radiogroup" aria-label={label}>{options.map(([v, n]) => <button key={v} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onPick(v)}>{n}</button>)}</div>
export function MarkSettings({ tab }: { tab?: Tab | null }) {
  const st = useUI((s) => s.state), m = st.settings.marks, put = (p: Partial<typeof m>) => void op({ op: 'settings', patch: { marks: { ...m, ...p } } })
  const color = colorById(st.settings, tab?.color) ?? colorById(st.settings, 'blue')!, emoji = (tab && labelsOf(tab, st)[0]?.emoji) || '👀'
  const demo = (style: string): Render => ({ color, labels: [], style, symbol: m.symbol, marker: '', labelText: [], prefix: '', icon: { style, symbol: m.symbol, emoji, color } })
  return <div className="msettings">
    <div className="setting"><div className="setting-name">Icon style</div><div className="style-grid" role="radiogroup" aria-label="Icon style">{ICON_STYLES.map(([id, n]) => <button key={id} role="radio" aria-checked={m.iconStyle === id} className={`style-opt ${m.iconStyle === id ? 'on' : ''}`} onClick={() => put({ iconStyle: id })}><MarkIcon r={demo(id)} glyph={tab ? glyphOf(tab, kindOf(tab, st)) : 'shell'} size={22} />{n}</button>)}</div></div>
    <div className="setting"><div className="setting-name">Symbol <small>for the Symbol style & title marker</small></div><div className="symbol-grid" role="radiogroup" aria-label="Symbol">{(Object.keys(SYMBOLS) as SymbolId[]).map((id) => <button key={id} role="radio" aria-checked={m.symbol === id} aria-label={SYMBOLS[id]} title={SYMBOLS[id]} className={`symbol-opt ${m.symbol === id ? 'on' : ''}`} onClick={() => put({ symbol: id })}><Sym id={id} color={color} size={18} /></button>)}</div></div>
    <div className="setting two"><div><div className="setting-name">Show mark on</div><Seg2 label="Show mark on" value={m.showOn} options={SHOW_ON} onPick={(v) => put({ showOn: v as typeof m.showOn })} /></div><div><div className="setting-name">Title marker</div><Seg2 label="Title marker" value={m.titleMarker} options={TITLE_MARKERS} onPick={(v) => put({ titleMarker: v as typeof m.titleMarker })} /></div></div>
    <div className="setting"><div className="setting-name">Label in tab title</div><Seg2 label="Label in tab title" value={m.labelStyle} options={LABEL_STYLES} onPick={(v) => put({ labelStyle: v as typeof m.labelStyle })} /></div>
    <button className="mbtn" onClick={() => set({ overlay: { kind: 'labels' }, marks: null })}>Labels, colors & icons →</button>
  </div>
}
/** Exactly what the tab shows, such as "🟨 [👀 Awaiting review] Fix race condition". */
export const fullTitle = (t: Tab) => renderMark(t, ui().state).prefix + nameOf(t)
export function MarksPanel() {
  const s = useUI(), p = s.marks, ids = p?.ids ?? [], t = s.state.tabs.find((x) => x.id === ids[0]), box = useRef<HTMLDivElement>(null), [done, setDone] = useState(false)
  useLayoutEffect(() => { const e = box.current; if (!e || !p) return; e.style.left = `${Math.max(8, Math.min(p.x, innerWidth - e.offsetWidth - 8))}px`; e.style.top = `${Math.max(8, Math.min(p.y, innerHeight - e.offsetHeight - 8))}px` })
  useEffect(() => { if (!p || p.view === 'mark') return; box.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus() }, [p?.view])
  if (!p) return null
  const close = () => set({ marks: null }), many = ids.length > 1, r = t && renderMark(t, s.state), count = s.state.tabs.filter((x) => isMarked(x) || x.note.trim()).length
  return <div className="menu-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
    <div ref={box} className="tm" role="dialog" aria-label={many ? `Marks for ${ids.length} tabs` : t ? `Marks for ${nameOf(t, s)}` : 'Marks'}>
      <header className="top">{r?.icon && !many && t && <MarkIcon r={r} glyph={glyphOf(t, kindOf(t, s.state))} size={20} />}<div className="tab-info"><div className="tab-title">{many ? `${ids.length} tabs` : t ? nameOf(t, s) : ''}</div><CurrentTags ids={ids} /></div>
        {t && !many && <button className="ib" aria-label="Copy tab name" title={done ? 'Copied' : 'Copy tab name'} onMouseDown={(e) => e.preventDefault()} onClick={() => void navigator.clipboard.writeText(fullTitle(t)).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => toast({ title: 'Could not copy', kind: 'error' }))}><Icon n={done ? 'check' : 'copy'} /></button>}</header>
      <nav className="views" role="tablist" aria-label="Marks">{([['mark', 'Mark'], ['tabs', 'Tabs'], ['settings', 'Settings']] as const).map(([v, n]) => <button key={v} role="tab" aria-selected={p.view === v} className={p.view === v ? 'on' : ''} onClick={() => set({ marks: { ...p, view: v } })}>{n}{v === 'tabs' && count > 0 && <span className="mcount">{count}</span>}</button>)}</nav>
      <div className="view" key={p.view}>{p.view === 'mark' ? <><MarkEditor ids={ids} autoFocus onDone={close} />{t && !many && <NoteBox key={t.id} id={t.id} />}</> : p.view === 'tabs' ? <TabsView onDone={close} /> : <MarkSettings tab={t} />}</div>
    </div></div>
}
export function openMarks(ids: string[], view: 'mark' | 'tabs' | 'settings' = 'mark') {
  const e = document.querySelector(`[data-tab="${ids[0]}"]`)?.getBoundingClientRect(), side = ui().tabPos === 'side'
  set({ marks: { ids, view, x: e ? (side ? e.right + 8 : e.left) : innerWidth / 2 - 190, y: e ? (side ? e.top - 40 : e.bottom + 8) : 70 }, menu: null, card: null })
}
export { cleanIcon, cycleColor, labelSolid, renderMark }
