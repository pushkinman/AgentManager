import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { COLORS, colorOf, fill } from '@shared/colors'
import type { Status } from '@shared/model'
import { set, useUI, type MenuItem } from '../stores/store'
import { Icon, Kbd } from './icons'

const WORDS: Record<Status, string> = { blocked: 'Needs you', error: 'Error', done: 'Finished', working: 'Working', idle: 'Idle', exited: 'Exited', none: 'Terminal' }
export const statusWord = (s: Status) => WORDS[s]
/** Shape differs per state, so status never depends on color alone. */
export function StatusIcon({ s, size = 12 }: { s: Status; size?: number }) {
  const p = { width: size, height: size, viewBox: '0 0 12 12', className: `st st-${s}`, role: 'img', 'aria-label': WORDS[s] }
  const t = <title>{WORDS[s]}</title>
  switch (s) {
    case 'blocked': return <svg {...p}>{t}<circle cx="6" cy="6" r="5.5" fill="currentColor" /><path d="M6 3.1v3.5M6 8.6v.2" stroke="var(--on-status)" strokeWidth="1.6" strokeLinecap="round" /></svg>
    case 'error': return <svg {...p}>{t}<rect x="1" y="1" width="10" height="10" rx="3" fill="currentColor" /><path d="m4.2 4.2 3.6 3.6M7.8 4.2 4.2 7.8" stroke="var(--on-status)" strokeWidth="1.5" strokeLinecap="round" /></svg>
    case 'done': return <svg {...p}>{t}<circle cx="6" cy="6" r="5.5" fill="currentColor" /><path d="m3.6 6.2 1.7 1.7 3.1-3.6" stroke="var(--on-status)" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
    case 'working': return <svg {...p}>{t}<circle cx="6" cy="6" r="4.6" stroke="currentColor" strokeOpacity=".22" strokeWidth="1.6" fill="none" /><path d="M6 1.4A4.6 4.6 0 0 1 10.6 6" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" /></svg>
    case 'idle': return <svg {...p}>{t}<circle cx="6" cy="6" r="2.2" fill="currentColor" /></svg>
    case 'exited': return <svg {...p}>{t}<path d="M3 6h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
    default: return <svg {...p}>{t}<path d="m2.5 3 2.8 3-2.8 3M6.8 9.2H9.6" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
  }
}

/** Rename in place: starts with the current name, caret at the end. */
export function InlineRename({ value, onSave, label }: { value: string; onSave: (v: string) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null), done = useRef(false)
  const [v, setV] = useState(value)
  useLayoutEffect(() => { const e = ref.current!; e.focus(); e.setSelectionRange(value.length, value.length); e.scrollLeft = e.scrollWidth }, [])
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    if (save && v !== value) onSave(v)
    set({ editing: null })
  }
  return (
    <input ref={ref} className="rename" aria-label={label} value={v} maxLength={80} size={Math.max(6, v.length + 1)} spellCheck={false}
      onChange={(e) => setV(e.target.value)} onBlur={() => finish(true)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()} draggable onDragStart={(e) => { e.preventDefault(); e.stopPropagation() }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false) }} />
  )
}

/** Every color as a circle, then no color, or any color you like. */
export function Swatches({ value, onPick, allowNone = true }: { value: string | null | undefined; onPick: (c: string | null) => void; allowNone?: boolean }) {
  const cur = colorOf(value)?.id, own = value?.startsWith('#')
  return (
    <div className="swatches" role="group" aria-label="Color">
      {COLORS.map((c) => <button key={c.id} className={`sw ${cur === c.id ? 'on' : ''}`} style={{ background: fill(c.id) }} title={c.name} aria-label={c.name} aria-pressed={cur === c.id} onClick={() => onPick(c.id)} />)}
      {allowNone && <button className={`sw none ${value === null ? 'on' : ''}`} title="No color" aria-label="No color" onClick={() => onPick(null)} />}
      <label className={`sw custom ${own ? 'on' : ''}`} title="Custom color" style={own ? { background: value! } : {}}>
        <input type="color" aria-label="Custom color" value={own ? value! : '#0090ff'} onChange={(e) => onPick(e.target.value)} />
      </label>
    </div>
  )
}

export function Modal({ title, children, wide, bare, onClose, foot }: { title: string; children: ReactNode; wide?: boolean; bare?: boolean; onClose?: () => void; foot?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = onClose ?? (() => set({ overlay: null }))
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus],input:not([type=color]),textarea,select')
    ;(first ?? ref.current)?.focus()
    return () => prev?.focus?.()
  }, [])
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`modal ${wide ? 'wide' : ''} ${bare ? 'bare' : ''}`} onKeyDown={(e) => {
        if (e.key !== 'Tab') return
        const f = [...ref.current!.querySelectorAll<HTMLElement>('button,input,select,textarea,[tabindex="0"]')].filter((x) => !x.hasAttribute('disabled'))
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
      }}>
        {!bare && <header><h2>{title}</h2><button className="ib" aria-label="Close" onClick={close}><Icon n="close" /></button></header>}
        <div className="body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  )
}

export function openMenu(e: { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void }, items: MenuItem[]) {
  e.preventDefault(); e.stopPropagation()
  set({ menu: { x: e.clientX, y: e.clientY, items } })
}
/** Submenus are placed against the window, so a scrolling menu cannot clip them. */
function place(e: React.SyntheticEvent<HTMLElement>) {
  const host = e.currentTarget, sub = host.querySelector<HTMLElement>(':scope > .flyout')
  if (!sub) return
  const r = host.getBoundingClientRect(), w = sub.offsetWidth || 200, h = sub.offsetHeight || 200
  sub.style.left = `${r.right + 2 + w < innerWidth ? r.right + 2 : Math.max(4, r.left - w - 2)}px`
  sub.style.top = `${Math.max(8, Math.min(r.top - 6, innerHeight - h - 8))}px`
}
function Items({ items }: { items: MenuItem[] }) {
  const run = (f?: () => void) => { set({ menu: null }); f?.() }
  return <>{items.map((m, i) => m.swatches ? <Swatches key={i} value={m.current ?? null} onPick={(c) => run(() => m.onColor!(c))} />
    : !m.label ? <hr key={i} />
    : m.sub ? <div key={i} className="has-sub" tabIndex={0} role="menuitem" aria-haspopup="true" onMouseEnter={place} onFocus={place}><span className="tick">{m.icon ? <Icon n={m.icon} size={14} /> : null}</span><span className="mlabel">{m.label}</span><Icon n="chevron" size={12} /><div className="menu flyout" role="menu"><Items items={m.sub} /></div></div>
    : <button key={i} role="menuitem" disabled={m.disabled} className={m.danger ? 'danger' : ''} onClick={() => run(m.run)}><span className="tick">{m.checked ? <Icon n="check" size={13} /> : m.icon ? <Icon n={m.icon} size={14} /> : null}</span><span className="mlabel">{m.label}</span>{m.key && <Kbd k={m.key} />}</button>)}</>
}
export function ContextMenu() {
  const menu = useUI((s) => s.menu), ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const e = ref.current
    if (!e || !menu) return
    // offset sizes ignore the opening animation's scale
    const w = e.offsetWidth, h = e.offsetHeight
    e.style.left = `${Math.max(8, Math.min(menu.x, innerWidth - w - 8))}px`
    e.style.top = `${Math.max(8, Math.min(menu.y, innerHeight - h - 8))}px`
    e.classList.toggle('flip', menu.x + w + 220 > innerWidth)
    e.querySelector<HTMLElement>('button:not([disabled])')?.focus()
  }, [menu])
  if (!menu) return null
  return (
    <div className="menu-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) set({ menu: null }) }} onContextMenu={(e) => { e.preventDefault(); set({ menu: null }) }}>
      <div ref={ref} className="menu" role="menu" onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        e.preventDefault()
        const b = [...ref.current!.querySelectorAll<HTMLElement>(':scope > button:not([disabled]), :scope > .has-sub')], i = b.indexOf(document.activeElement as HTMLElement)
        b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus()
      }}><Items items={menu.items} /></div>
    </div>
  )
}
export function useNow(active: boolean, ms = 1000) {
  const [, tick] = useState(0)
  useEffect(() => { if (!active) return; const t = setInterval(() => tick((x) => x + 1), ms); return () => clearInterval(t) }, [active, ms])
  return Date.now()
}
export const dur = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d` }

export function Toggle({ on, onChange, label, mixed, children }: { on: boolean; onChange: (v: boolean) => void; label: string; mixed?: boolean; children?: ReactNode }) {
  return <label className="toggle"><span>{label}{(children || mixed) && <small>{mixed ? 'On for some of them' : children}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} /></label>
}
/** Context use as a ring: quiet until it is nearly full. */
export function Ring({ pct, size = 16 }: { pct: number; size?: number }) {
  const r = size / 2 - 2, c = 2 * Math.PI * r
  return <svg className={`ring ${pct > 80 ? 'hot' : ''}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity=".18" strokeWidth="2" /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(c * Math.min(100, pct)) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} /></svg>
}
