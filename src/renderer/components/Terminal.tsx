import { useEffect, useRef } from 'react'
import { Terminal as XTerm, type IDisposable } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { call } from '../api'
import { chord } from '../stores/commands'
import { fail, goTerminal, set, termBus, toast, ui, useUI } from '../stores/store'
import { Icon } from './icons'
import { DARK, LIGHT } from '../themes/colors'

export const live = new Map<string, { term: XTerm; search: SearchAddon }>()
const shq = (p: string) => (/^[\w./@%+=:,-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`)

/** The daemon answers terminal queries; a second answer from here would corrupt input. */
function muteReplies(t: XTerm): IDisposable[] {
  const p = t.parser, yes = () => true
  return [
    ...['', '>', '='].map((prefix) => p.registerCsiHandler(prefix ? { prefix, final: 'c' } : { final: 'c' }, yes)),
    p.registerCsiHandler({ final: 'n' }, yes), p.registerCsiHandler({ prefix: '?', final: 'n' }, yes),
    p.registerCsiHandler({ prefix: '>', final: 'q' }, yes), p.registerCsiHandler({ prefix: '?', final: 'u' }, yes),
    p.registerCsiHandler({ intermediates: '$', final: 'p' }, yes), p.registerCsiHandler({ prefix: '?', intermediates: '$', final: 'p' }, yes),
    p.registerCsiHandler({ final: 't' }, yes), p.registerDcsHandler({ intermediates: '$', final: 'q' }, yes),
    ...[4, 10, 11, 12].map((c) => p.registerOscHandler(c, (d) => d.includes('?'))),
    ...[7, 7501].map((c) => p.registerOscHandler(c, yes))
  ]
}

export function TerminalView({ id, active }: { id: string; active: boolean }) {
  const host = useRef<HTMLDivElement>(null), ref = useRef<XTerm | null>(null)
  const settings = useUI((s) => s.state.settings), dark = useUI((s) => s.dark)
  const isDark = settings.theme === 'auto' ? dark : settings.theme === 'dark'

  useEffect(() => {
    const el = host.current!, st = ui().state.settings
    const t = new XTerm({
      fontFamily: st.fontFamily, fontSize: st.fontSize, scrollback: st.scrollback, theme: isDark ? DARK : LIGHT, allowProposedApi: true,
      macOptionIsMeta: st.optionKey !== 'symbols', cursorBlink: true, cursorStyle: 'bar', cursorWidth: 2, cursorInactiveStyle: 'none', lineHeight: 1.2, minimumContrastRatio: 3,
      linkHandler: { activate: (e, u) => { if (e.metaKey) void window.am.openUrl(u) }, allowNonHttpProtocols: false }
    })
    const fit = new FitAddon(), search = new SearchAddon()
    t.loadAddon(fit); t.loadAddon(search); t.loadAddon(new Unicode11Addon())
    t.unicode.activeVersion = '11'
    t.loadAddon(new WebLinksAddon((e, u) => { if (e.metaKey) void window.am.openUrl(u) }))
    t.open(el)
    try { const gl = new WebglAddon(); gl.onContextLoss(() => gl.dispose()); t.loadAddon(gl) } catch { /* DOM renderer */ }
    const subs = muteReplies(t)
    ref.current = t
    live.set(id, { term: t, search })
    const write = (data: string) => void call('write', { id, data }).catch(fail)

    // Cmd-click on path or path:line opens it in the default text editor.
    subs.push(t.registerLinkProvider({
      provideLinks(y, cb) {
        const line = t.buffer.active.getLine(y - 1)?.translateToString(true) ?? ''
        const out = [...line.matchAll(/(?:^|[\s'"(`])((?:~\/|\.{0,2}\/)?(?:[\w@.+-]+\/)*[\w@+-]+(?:\.[\w]+)+)(?::(\d+))?(?::\d+)?/g)]
          .filter((m) => m[1]!.includes('/') || m[2]).map((m) => {
            const x = m.index! + m[0].indexOf(m[1]!)
            return { text: m[1]!, range: { start: { x: x + 1, y }, end: { x: x + m[1]!.length, y } }, activate: (e: MouseEvent, p: string) => {
              if (e.metaKey) void window.am.openFile(p, ui().state.terminals[id]?.cwd ?? '/').then((ok) => { if (!ok) toast({ title: `Not found: ${p}`, kind: 'info' }, 2500) })
            } }
          })
        cb(out.length ? out : undefined)
      }
    }))
    t.attachCustomKeyEventHandler((e) => {
      // Which Option key is down is only known when it goes down.
      if (e.key === 'Alt' && e.type === 'keydown') t.options.macOptionIsMeta = { meta: true, symbols: false, left: e.location !== 2 }[ui().state.settings.optionKey ?? 'meta']
      if (e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // Claude Code reads ESC+CR as "newline"; plain Enter would submit.
        if (e.type === 'keydown') { e.preventDefault(); write('\x1b\r') }
        return false
      }
      if (e.type === 'keydown' && e.metaKey && chord(e) === 'Cmd+Backspace') { write('\x15'); return false }
      if (e.type === 'keydown' && e.metaKey && chord(e) === 'Cmd+K') { t.clear(); return false }
      if (e.type === 'keydown' && !ui().runtime[id]?.alive && e.key === 'Enter') { void call('restart', { id }).catch(fail); return false }
      return true
    })
    subs.push(t.onData((d) => { if (ui().runtime[id]?.alive !== false) write(d) }))
    subs.push(t.onSelectionChange(() => { if (ui().state.settings.copyOnSelect && t.hasSelection()) void navigator.clipboard.writeText(t.getSelection()) }))

    const onBus = (e: Event) => {
      const d = (e as CustomEvent).detail
      if (d.ev === 'snap') { t.reset(); t.write(d.data) } else t.write(d.data)
    }
    let lastSize = ''
    const refit = () => {
      if (!el.clientWidth || !el.clientHeight) return
      fit.fit()
      const k = `${t.cols}x${t.rows}`
      if (k !== lastSize) { lastSize = k; void call('resize', { id, cols: t.cols, rows: t.rows }).catch(() => {}) }
    }
    let tries = 0, gone = false
    const attach = () => void call('attach', { id }).catch(() => { if (!gone && tries++ < 20) setTimeout(attach, 250) })
    const reconnect = () => { tries = 0; lastSize = ''; refit(); attach() }
    termBus.addEventListener(id, onBus)
    termBus.addEventListener('reconnect', reconnect)
    refit(); attach()
    let raf = 0
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(refit) })
    ro.observe(el)
    ;(el as any).__refit = refit

    const onPaste = (e: ClipboardEvent) => {
      const img = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))
      if (!img || e.clipboardData?.getData('text/plain')) return
      e.preventDefault(); e.stopPropagation()
      const f = img.getAsFile()
      if (f) void f.arrayBuffer().then((b) => window.am.pasteImage(new Uint8Array(b), f.type)).then((p) => { if (p) t.paste(shq(p) + ' ') })
    }
    const onDrop = (e: DragEvent) => {
      const files = [...(e.dataTransfer?.files ?? [])].map((f) => window.am.filePath(f)).filter(Boolean)
      if (!files.length) return
      e.preventDefault()
      t.paste(files.map(shq).join(' ') + ' ')
      t.focus()
    }
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    el.addEventListener('paste', onPaste, true); el.addEventListener('drop', onDrop); el.addEventListener('dragover', over)
    return () => {
      gone = true
      termBus.removeEventListener(id, onBus); termBus.removeEventListener('reconnect', reconnect)
      ro.disconnect(); cancelAnimationFrame(raf)
      el.removeEventListener('paste', onPaste, true); el.removeEventListener('drop', onDrop); el.removeEventListener('dragover', over)
      for (const s of subs) s.dispose()
      if (live.get(id)?.term === t) live.delete(id)
      t.dispose()
      void call('detach', { id }).catch(() => {})
    }
  }, [id])

  useEffect(() => {
    const t = ref.current
    if (!t) return
    t.options.theme = isDark ? DARK : LIGHT
    t.options.fontFamily = settings.fontFamily; t.options.fontSize = settings.fontSize; t.options.scrollback = settings.scrollback
    t.options.macOptionIsMeta = (settings.optionKey ?? 'meta') !== 'symbols'
    ;(host.current as any)?.__refit?.()
  }, [isDark, settings.fontFamily, settings.fontSize, settings.scrollback, settings.optionKey])
  const overlay = useUI((s) => !!s.card || (!!s.overlay && s.overlay.kind !== 'peek')), editing = useUI((s) => s.editing), find = useUI((s) => s.find)
  useEffect(() => {
    const f = () => { if (active && ui().find !== id) ref.current?.focus() }
    termBus.addEventListener('focus', f)
    return () => termBus.removeEventListener('focus', f)
  }, [active, id])
  useEffect(() => { if (active && !overlay && !editing && find !== id) ref.current?.focus() }, [active, overlay, editing, find, id])
  return <div className="term" ref={host} />
}

export function FindBar({ id }: { id: string }) {
  const q = useRef<HTMLInputElement>(null)
  useEffect(() => { q.current?.focus(); q.current?.select() }, [])
  const go = (back: boolean) => {
    const l = live.get(id), v = q.current?.value
    if (l && v) back ? l.search.findPrevious(v) : l.search.findNext(v)
  }
  const close = () => { live.get(id)?.search.clearDecorations(); set({ find: null }) }
  return (
    <div className="find">
      <input ref={q} aria-label="Find in terminal" placeholder="Find" onChange={() => go(true)} onKeyDown={(e) => {
        if (e.key === 'Enter') go(!e.shiftKey)
        if (e.key === 'Escape') { e.stopPropagation(); close() }
      }} />
      <button className="ib sm" aria-label="Previous match" onClick={() => go(true)}><span className="up"><Icon n="down" size={14} /></span></button><button className="ib sm" aria-label="Next match" onClick={() => go(false)}><Icon n="down" size={14} /></button>
      <button className="ib sm" aria-label="Close find" onClick={close}><Icon n="close" size={12} /></button>
    </div>
  )
}
export { goTerminal }
