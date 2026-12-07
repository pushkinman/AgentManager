import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer, connect, type Socket } from 'node:net'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { emptyState, State as StateSchema, type State, type Attention, type ClosedTab, type GitInfo, type PaneNode, type Runtime, type Space, type Tab, TerminalMeta, Tab as TabSchema, Space as SpaceSchema } from '../shared/model'
import { planNotification, notificationText } from '../shared/notify'
import { expandHome } from '../shared/paths'
import { lineReader, PROTOCOL, type Api, type EventName, type Events, type Method, type NewTab, type Params, type Request } from '../shared/protocol'
import { applyExit, applyHook, applyInterrupt, applyOsc, applySeen, clean, newRuntime, type Change, type HookPayload } from '../shared/status'
import { addDefaultLabels, applyOp, bareTitle, leaves, mapPane, normalize, removePane, spaceName, tabName, uid } from '../shared/tabOps'
import * as g from './git'
import { installScripts, setUserHooks, writeSessionSettings } from './hooks'
import { conversationTitle, customTitle, savedTitle, findConversation, listSessions, readConversation } from './resume'
import { Activity } from './activity'
import { ClosedTabs, DAY } from './closed'
import { Archive, SESSION } from './archive'
import { adapt, exportTo, merge, openExport } from './portable'
import { Store, writeSafely } from './store'
import { countsOf, readState } from '../shared/state'
import { Term, type LaunchContext } from './terminals'

interface Client {
  sock: Socket; role: 'app' | 'cli' | null; viewing: string | null
  /** Terminals this client streams; an array value buffers output until its snapshot is sent. */
  subs: Map<string, string[] | null>
}
export interface DaemonOptions { dataDir: string; mirrorDir?: string; claudeDir?: string; socket: string; resources: string; env?: NodeJS.ProcessEnv; version?: string; now?: () => number; osNotify?: boolean }

export class Daemon {
  store: Store
  terms = new Map<string, Term>()
  runtime = new Map<string, Runtime>()
  gitInfo = new Map<string, GitInfo>()
  archive: Archive
  /** Closed tabs, kept until the deletion period you chose runs out. */
  closedTabs: ClosedTabs
  private screens: string
  private screenAt = new Map<string, number>()
  private lastSweep = 0
  private clients = new Set<Client>()
  private dark = true
  private binDir: string
  private timers: NodeJS.Timeout[] = []
  private reminded = new Map<string, number>()
  private drafts = new Set<string>()
  private server = createServer((s) => this.accept(s))
  private now: () => number
  private closing = false
  /** What finished, failed or needed you, newest first, for the Home page. */
  activity: Activity
  /** Each Claude terminal's transcript, as its hooks report it. */
  private transcripts = new Map<string, string>()
  /** The conversation name last read from each transcript; a change means it was renamed in Claude. */
  private seenTitle = new Map<string, string | null>()
  private titleTimers = new Map<string, NodeJS.Timeout>()
  /** When a name was last typed into each Claude, which takes a moment to reach its transcript. */
  private namedAt = new Map<string, number>()
  private titleStamp = new Map<string, number>()
  /** When text was last pasted into each terminal, so a rename never lands in the middle of a prompt. */
  private pastedAt = new Map<string, number>()

  constructor(private o: DaemonOptions) {
    this.now = o.now ?? Date.now
    this.store = new Store(o.dataDir, { mirror: o.mirrorDir, version: o.version, onHealth: (h) => this.emit('health', h) })
    this.archive = new Archive(join(o.dataDir, 'conversations'))
    this.closedTabs = new ClosedTabs(o.dataDir)
    this.activity = new Activity(o.dataDir)
    // Earlier versions kept closed tabs inside the main state; they move to the archive once.
    if (this.store.state.closed.length) { this.closedTabs.add(this.store.state.closed); this.closedTabs.save(); this.store.state.closed = []; this.store.save() }
    this.screens = join(o.dataDir, 'screens')
    this.binDir = join(o.dataDir, 'bin')
    // Once only, so labels you delete stay deleted.
    if (!this.store.state.labelsSeeded) { addDefaultLabels(this.store.state); this.store.state.labelsSeeded = true; this.store.save() }
    installScripts(o.resources, this.binDir)
  }

  async listen() {
    const p = this.o.socket
    mkdirSync(join(p, '..'), { recursive: true, mode: 0o700 })
    chmodSync(join(p, '..'), 0o700)
    if (existsSync(p)) {
      const live = await new Promise<boolean>((r) => {
        const s = connect(p, () => { s.destroy(); r(true) })
        s.on('error', () => r(false))
      })
      if (live) throw new Error('already running')
      rmSync(p, { force: true })
    }
    await new Promise<void>((r, j) => { this.server.once('error', j); this.server.listen(p, r) })
    chmodSync(p, 0o600)
    this.restore()
    this.purge()
    setTimeout(() => this.nameClosed(), 2000).unref()
    this.timers.push(setInterval(() => this.purge(), 3_600_000), setInterval(() => this.pollGit(), 5000), setInterval(() => this.tick(), 5000), setInterval(() => this.saveScreens(), 60_000), setInterval(() => this.keepConversations(), 600_000))
    setTimeout(() => this.keepConversations(), 3000).unref()
  }

  private relistening = false
  private relisten() {
    if (this.relistening) return
    this.relistening = true
    // Closing a listener also removes its path, so the old one goes first. Open connections stay.
    this.server.close()
    setTimeout(() => {
      this.relistening = false
      if (this.closing) return
      this.server = createServer((s) => this.accept(s))
      this.server.on('error', (e) => console.error('relisten', e))
      mkdirSync(join(this.o.socket, '..'), { recursive: true, mode: 0o700 })
      this.server.listen(this.o.socket, () => { try { chmodSync(this.o.socket, 0o600) } catch { /* raced */ } })
    }, 50)
  }
  private restore() {
    const used = new Set(this.store.state.tabs.flatMap((t) => leaves(t.root).map((l) => l.terminalId)))
    for (const id of Object.keys(this.store.state.terminals)) if (!used.has(id)) delete this.store.state.terminals[id]
    // Screens are kept for open tabs and for closed ones that can still be reopened.
    const wanted = new Set([...used, ...this.closedTabs.items.flatMap((c) => Object.keys(c.terminals))])
    if (existsSync(this.screens)) for (const f of readdirSync(this.screens)) if (!wanted.has(f.replace(/\.ans$/, ''))) rmSync(join(this.screens, f), { force: true })
    let i = 0
    for (const id of used) {
      const meta = this.store.state.terminals[id] ??= TerminalMeta.parse({ id, cwd: homedir(), kind: 'shell' })
      const rt = newRuntime(id, meta.cwd, this.now())
      this.runtime.set(id, rt)
      setTimeout(() => { if (this.store.state.terminals[id] && !this.terms.has(id)) this.spawn(meta) }, i++ * 100)
    }
  }

  /* ---------- terminals ---------- */
  private ctx(): LaunchContext {
    return { settingsFile: writeSessionSettings(this.o.dataDir, this.binDir), socket: this.o.socket, binDir: this.binDir, env: this.o.env ?? process.env }
  }
  private spawn(meta: TerminalMeta) {
    const rt = newRuntime(meta.id, meta.cwd, this.now())
    this.runtime.set(meta.id, rt)
    const old = this.terms.get(meta.id), again = meta.launch.resume ?? meta.sessionId
    if (again) try { this.archive.restore(again, meta.cwd) } catch (e) { console.error('conversation restore', e) }
    let term: Term
    try {
      term = new Term(meta, this.ctx(), {
        out: (id, d) => this.onOut(id, d),
        report: (id, r) => this.change(id, (rt) => applyOsc(rt, r, this.now())),
        title: (id, t) => {
          const was = bareTitle(this.runtime.get(id)?.title ?? '')
          this.patch(id, { title: clean(t, 120) })
          // Claude's title animates while it works; only a new name in it is worth a look at the transcript.
          if (this.store.state.terminals[id]?.kind === 'claude' && bareTitle(clean(t, 120)) !== was) this.readName(id)
        },
        cwd: (id, p) => this.setCwd(id, p),
        exit: (id, code, sig) => { if (this.terms.get(id) === term) this.onExit(id, code, sig) }
      }, this.store.state.settings.scrollback, () => this.dark, old?.cols, old?.rows, old ? '' : this.earlier(meta))
    } catch (e) {
      this.runtime.set(meta.id, { ...rt, alive: false, status: 'error', message: clean(String(e)) })
      this.emit('runtime', this.runtime.get(meta.id)!)
      return
    }
    this.terms.set(meta.id, term)
    // One-shot launch options must not repeat on the next start.
    const l = meta.launch
    if (l.resume && !l.fork) meta.sessionId = l.resume
    meta.launch = { model: l.model, permissionMode: l.permissionMode, extraArgs: l.extraArgs }
    this.store.save()
    this.emit('runtime', rt)
  }
  private onOut(id: string, data: string) {
    for (const c of this.clients) {
      const sub = c.subs.get(id)
      if (sub === undefined) continue
      if (sub) sub.push(data)
      else this.push(c, 'out', { id, data })
    }
    // A slow reader pauses the program rather than growing memory without bound.
    for (const c of this.clients) if (c.subs.has(id) && c.sock.writableLength > 4_000_000) {
      const t = this.terms.get(id)
      if (!t) return
      t.pause()
      const go = () => { c.sock.off('drain', go); c.sock.off('close', go); t.resume() }
      c.sock.once('drain', go); c.sock.once('close', go)
    }
  }
  private onExit(id: string, code: number, sig = 0) {
    const c = this.change(id, (r) => applyExit(r, code, this.now()))
    const tab = this.tabOf(id)
    // A clean shell exit closes its pane, as a terminal user expects.
    // Not when the shell was killed, and not at once: when the Mac shuts down, shells go before this
    // service does, and that must not close your tabs.
    if (tab && code === 0 && sig === 0 && c?.trigger === null && !this.closing) setTimeout(() => {
      const t = this.tabOf(id), leaf = t && leaves(t.root).find((l) => l.terminalId === id)
      if (t && leaf && !this.closing && !this.terms.get(id)?.alive) this.closePane(t, leaf.id)
    }, 900)
  }
  private setCwd(id: string, p: string) {
    const m = this.store.state.terminals[id]
    if (!m || m.cwd === p) return
    m.cwd = p
    this.patch(id, { cwd: p })
    this.store.save()
  }
  private kill(id: string) {
    this.terms.get(id)?.dispose()
    this.terms.delete(id)
    this.runtime.delete(id)
    this.reminded.delete(id)
    this.drafts.delete(id)
    this.transcripts.delete(id); this.seenTitle.delete(id); this.namedAt.delete(id); this.titleStamp.delete(id); this.pastedAt.delete(id)
    const tt = this.titleTimers.get(id); if (tt) clearTimeout(tt)
    this.titleTimers.delete(id)
    delete this.store.state.terminals[id]
    for (const c of this.clients) c.subs.delete(id)
    this.emit('gone', { id })
  }
  private term(id: string): Term {
    const t = this.terms.get(id)
    if (!t) throw new Error(`No such terminal: ${id}`)
    return t
  }
  private tabOf(terminalId: string) {
    return this.store.state.tabs.find((t) => leaves(t.root).some((l) => l.terminalId === terminalId)) ?? null
  }

  /* ---------- status ---------- */
  private patch(id: string, p: Partial<Runtime>) {
    const r = this.runtime.get(id)
    if (!r) return
    const n = { ...r, ...p }
    this.runtime.set(id, n)
    this.emit('runtime', n)
  }
  private change(id: string, fn: (r: Runtime) => Change): Change | null {
    const r = this.runtime.get(id)
    if (!r) return null
    const c = fn(r)
    if (c.runtime === r) return c
    this.runtime.set(id, c.runtime)
    this.emit('runtime', c.runtime)
    if (c.runtime.status === 'blocked' && r.status !== 'blocked') this.unsettle(id)
    if (c.trigger) this.raise(id, c.trigger, c.turnMs)
    if (c.runtime.status !== r.status) { this.sendName(id); this.drain(id) }
    return c
  }
  private unsettle(id: string) {
    const t = this.tabOf(id)
    if (t?.settled) { t.settled = false; this.saved() }
  }
  private raise(id: string, trigger: Attention['trigger'], turnMs: number | null, reminder = false) {
    if (trigger === 'blocked' || trigger === 'done') this.reminded.set(id, this.now())
    // Detail often arrives in a hook right after the status report; wait briefly for it.
    setTimeout(() => {
      const r = this.runtime.get(id)
      if (!r || r.status !== trigger) return
      const detail = trigger === 'done' ? r.lastMessage ?? '' : trigger === 'exited' ? `Exit code ${r.exitCode}` : r.message ?? ''
      const a: Attention = { terminalId: id, trigger, at: this.now(), detail: clean(detail, 240), turnMs, ...(reminder ? { reminder } : {}) }
      const viewed = [...this.clients].some((c) => c.viewing === id)
      this.emit('attention', a)
      if (!reminder) this.logActivity(a)
      if (viewed) this.seen(id)
      if (![...this.clients].some((c) => c.role === 'app')) this.osNotify(a)
    }, 350)
  }
  private osNotify(a: Attention) {
    if (this.o.osNotify === false || process.platform !== 'darwin') return
    const st = this.store.state, tab = this.tabOf(a.terminalId)
    const plan = planNotification(a, { settings: st.settings, tab, now: new Date(a.at), viewing: null })
    if (!plan.system || !tab) return
    const sp = st.spaces.find((s) => s.id === tab.spaceId)
    const t = notificationText(a, this.nameOf(tab), sp ? spaceName(sp) : '', st.settings.hideContent)
    // Text goes in as arguments, never as script source.
    execFile('/usr/bin/osascript', ['-e', 'on run a', '-e', 'display notification (item 3 of a) with title (item 1 of a) subtitle (item 2 of a)' + (plan.sound ? ' sound name (item 4 of a)' : ''), '-e', 'end run', t.title, t.subtitle, t.body, plan.sound ?? ''], () => {})
  }
  private seen(id: string) {
    const r = this.runtime.get(id)
    if (!r) return
    const n = applySeen(r, this.now())
    if (n !== r) { this.runtime.set(id, n); this.emit('runtime', n) }
  }
  private nameOf(tab: Tab) { return tabName(tab, this.store.state, (id) => this.runtime.get(id)?.title ?? '') }

  private onHook(id: string, p: HookPayload) {
    const meta = this.store.state.terminals[id]
    // Programs say goodbye as the service stops; that must not erase what to resume.
    if (!meta || !this.runtime.has(id) || this.closing) return
    const ev = p.hook_event_name, sid = typeof p.session_id === 'string' && /^[\w-]{8,64}$/.test(p.session_id) ? p.session_id : null
    const sub = typeof p.agent_id === 'string'
    // A session can only be resumed once it has a prompt in it.
    if (!sub && sid && (ev === 'UserPromptSubmit' || ev === 'Stop') && (meta.sessionId !== sid || meta.kind !== 'claude')) {
      this.setSession(meta, sid); meta.kind = 'claude'; this.saved()
    } else if (ev === 'SessionStart' && p.source === 'clear') { this.setSession(meta, null); this.saved() }
    else if (ev === 'SessionEnd' && (p.reason === 'prompt_input_exit' || p.reason === 'logout')) { this.setSession(meta, null); meta.kind = 'shell'; this.saved() }
    if (typeof p.cwd === 'string' && !sub) this.setCwd(id, p.cwd)
    if (!sub && typeof p.transcript_path === 'string' && p.transcript_path.endsWith('.jsonl')) { this.transcripts.set(id, p.transcript_path); if (ev === 'SessionStart' || ev === 'UserPromptSubmit' || ev === 'Stop') this.readName(id) }
    if (!sub && ev === 'SessionStart') this.sendName(id)
    if (this.store.state.settings.archive && typeof p.transcript_path === 'string' && (ev === 'Stop' || ev === 'StopFailure' || ev === 'SessionEnd')) { const f = p.transcript_path, cwd = meta.cwd; setTimeout(() => { try { this.archive.save(f, cwd) } catch (e) { console.error('archive', e) } }, 400) }
    this.change(id, (r) => applyHook(r, p, this.now()))
  }
  private onMeter(id: string, p: any) {
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
    this.patch(id, {
      meter: {
        model: clean(p?.model?.display_name, 40) || undefined, costUsd: num(p?.cost?.total_cost_usd),
        contextPct: num(p?.context_window?.used_percentage),
        fiveHourPct: num(p?.rate_limits?.five_hour?.used_percentage), fiveHourResets: num(p?.rate_limits?.five_hour?.resets_at),
        sevenDayPct: num(p?.rate_limits?.seven_day?.used_percentage), sevenDayResets: num(p?.rate_limits?.seven_day?.resets_at)
      }
    })
  }

  /* ---------- keeping things ---------- */
  private setSession(meta: TerminalMeta, id: string | null) {
    if (meta.sessionId && meta.sessionId !== id) meta.past = [...meta.past.filter((x) => x.id !== meta.sessionId), { id: meta.sessionId, at: this.now() }].slice(-50)
    meta.sessionId = id
  }
  private keepConversations() {
    const st = this.store.state
    if (!st.settings.archive) return
    try { this.archive.sweep([...st.spaces.map((s) => s.path), ...Object.values(st.terminals).map((t) => t.cwd)]) } catch (e) { console.error('sweep', e) }
    this.lastSweep = this.now()
  }
  private saveScreens() {
    if (!this.store.state.settings.restoreScreens) return
    for (const [id, t] of this.terms) {
      if (this.store.state.terminals[id]?.kind !== 'shell' || (this.screenAt.get(id) ?? 0) >= t.lastOutput) continue
      try {
        const s = t.screenText()
        if (s === null) continue
        mkdirSync(this.screens, { recursive: true, mode: 0o700 })
        writeSafely(join(this.screens, `${id}.ans`), s)
        this.screenAt.set(id, this.now())
      } catch (e) { console.error('screen', id, e) }
    }
  }
  private earlier(meta: TerminalMeta): string {
    if (meta.kind !== 'shell' || !this.store.state.settings.restoreScreens || !/^[A-Za-z0-9]+$/.test(meta.id)) return ''
    try { return readFileSync(join(this.screens, `${meta.id}.ans`), 'utf8').slice(-4_000_000) } catch { return '' }
  }
  /** Remembers tabs as they close, so a slip or a closed space can be undone. */
  private remember(tabs: Tab[]) {
    const st = this.store.state
    for (const t of tabs) {
      const sp = st.spaces.find((s) => s.id === t.spaceId), g = st.groups.find((x) => x.id === t.groupId)
      const terminals: Record<string, TerminalMeta> = {}
      for (const l of leaves(t.root)) { const m = st.terminals[l.terminalId]; if (m) terminals[l.terminalId] = structuredClone(m) }
      const c: ClosedTab = { id: uid(), at: this.now(), spacePath: sp?.path ?? Object.values(terminals)[0]?.cwd ?? homedir(), spaceName: sp?.name ?? null, spaceColor: sp?.color ?? 'gray', groupName: g?.name ?? null, groupColor: g?.color ?? null, title: this.nameOf(t), tab: structuredClone({ ...t, queue: [], settled: false, unread: false }), terminals }
      // The last lines on screen, so the archive can show what each terminal was doing.
      for (const id of Object.keys(terminals)) { const term = this.terms.get(id); if (term) try { this.closedTabs.writeText(c.id, id, term.text(400)) } catch (e) { console.error('archive text', e) } }
      this.closedTabs.add([c])
    }
    if (tabs.length) this.archived()
  }
  private archived() {
    try { this.closedTabs.save() } catch (e) { console.error('archive save failed', e); this.store.health.notes.push(`Closed tabs could not be saved to the archive: ${(e as Error).message}`); this.emit('health', this.store.health) }
    this.emit('closed', { count: this.closedTabs.items.length })
  }
  /** Deletes closed tabs for good, with their saved output and the conversation copies only they used. */
  private forget(ids: string[]) {
    const gone = this.closedTabs.take(ids)
    if (!gone.length) return
    const st = this.store.state, rest = [...Object.values(st.terminals), ...this.closedTabs.items.flatMap((c) => Object.values(c.terminals))]
    const keepTerms = new Set([...Object.keys(st.terminals), ...this.closedTabs.items.flatMap((c) => Object.keys(c.terminals))])
    const keepSessions = new Set(rest.flatMap((m) => [m.sessionId, ...m.past.map((p) => p.id)]).filter(Boolean))
    for (const c of gone) {
      try { this.closedTabs.dropText(c.id) } catch (e) { console.error('archive text', e) }
      for (const m of Object.values(c.terminals)) {
        if (!keepTerms.has(m.id) && /^[A-Za-z0-9]+$/.test(m.id)) rmSync(join(this.screens, `${m.id}.ans`), { force: true })
        for (const sid of [m.sessionId, ...m.past.map((p) => p.id)]) if (sid && !keepSessions.has(sid)) try { this.archive.remove(sid) } catch (e) { console.error('conversation delete', e) }
      }
    }
    this.archived()
  }
  /** Closed tabs older than the deletion period are deleted for good. */
  private purge() {
    const cutoff = this.now() - this.store.state.settings.keepClosedDays * DAY
    const old = this.closedTabs.items.filter((c) => c.at < cutoff).map((c) => c.id)
    if (old.length) this.forget(old)
  }
  private reopen(id?: string): { tabId: string } {
    const st = this.store.state, c = id ? this.closedTabs.get(id) : this.closedTabs.items[0]
    if (!c) throw new Error('Nothing to reopen')
    let sp = st.spaces.find((s) => s.path === c.spacePath)
    if (!sp) { sp = SpaceSchema.parse({ id: uid(), path: c.spacePath, name: c.spaceName, color: c.spaceColor }); st.spaces.push(sp) }
    let g = c.groupName ? st.groups.find((x) => x.spaceId === sp.id && x.name === c.groupName) : undefined
    if (c.groupName && !g) { g = { id: uid(), spaceId: sp.id, name: c.groupName, color: c.groupColor ?? 'gray', collapsed: false, pinned: false, keep: false }; st.groups.push(g) }
    const open = new Set(Object.values(st.terminals).map((t) => t.sessionId).filter(Boolean)), ids = new Map<string, string>(), metas: TerminalMeta[] = []
    const pane = (n: PaneNode): PaneNode => {
      if (n.type === 'split') return { ...n, a: pane(n.a), b: pane(n.b) }
      const old = c.terminals[n.terminalId] ?? TerminalMeta.parse({ id: n.terminalId, cwd: c.spacePath, kind: 'shell' })
      const tid = st.terminals[old.id] ? uid() : old.id
      ids.set(n.terminalId, tid)
      const m = { ...structuredClone(old), id: tid, sessionId: old.sessionId && open.has(old.sessionId) ? null : old.sessionId }
      st.terminals[tid] = m; metas.push(m)
      return { ...n, terminalId: tid }
    }
    const tab: Tab = { ...structuredClone(c.tab), id: st.tabs.some((t) => t.id === c.tab.id) ? uid() : c.tab.id, spaceId: sp.id, groupId: g?.id ?? null, root: pane(c.tab.root) }
    st.tabs.push(tab)
    this.closedTabs.take([c.id])
    try { this.closedTabs.dropText(c.id) } catch { /* only a preview */ }
    this.archived()
    normalize(st)
    for (const m of metas) this.spawn(m)
    this.saved()
    return { tabId: tab.id }
  }
  /** Swaps in other state: programs in tabs that exist in both keep running, the rest end or start. */
  private replaceState(next: State) {
    const st = this.store.state, keepIds = new Set(next.tabs.flatMap((t) => leaves(t.root).map((l) => l.terminalId)))
    for (const id of [...this.terms.keys()]) if (!keepIds.has(id)) this.kill(id)
    next.deviceId = st.deviceId; next.savedBy = st.savedBy
    // Closed tabs in a backup or import join the archive; nothing already there is lost.
    if (next.closed.length) { this.closedTabs.add(next.closed); next.closed = []; this.archived() }
    for (const k of Object.keys(st)) delete (st as Record<string, unknown>)[k]
    Object.assign(st, next)
    for (const id of Object.keys(st.terminals)) if (!keepIds.has(id)) delete st.terminals[id]
    let i = 0
    for (const id of keepIds) {
      const meta = (st.terminals[id] ??= TerminalMeta.parse({ id, cwd: homedir(), kind: 'shell' })), t = this.terms.get(id)
      if (t) { Object.assign(t.meta, meta); st.terminals[id] = t.meta; continue }
      this.runtime.set(id, newRuntime(id, meta.cwd, this.now()))
      setTimeout(() => { if (st.terminals[id] && !this.terms.has(id) && !this.closing) this.spawn(st.terminals[id]!) }, i++ * 100)
    }
    this.saved()
    this.store.flush()
  }

  /* ---------- names shared with Claude ---------- */
  /** The Claude pane a tab's name belongs to: the first one in it. */
  private leadClaude(tab: Tab): string | null {
    return leaves(tab.root).map((l) => l.terminalId).find((id) => this.store.state.terminals[id]?.kind === 'claude') ?? null
  }
  /** The conversation open in a Claude terminal: Claude reports it as it starts, before any prompt. */
  private sessionOf(id: string): string | null {
    const f = this.transcripts.get(id), fromFile = f ? basename(f, '.jsonl') : null
    return fromFile && SESSION.test(fromFile) ? fromFile : this.store.state.terminals[id]?.sessionId ?? null
  }
  /** The name to give Claude's conversation, if it does not have it yet. */
  private wantedName(id: string): string | null {
    const m = this.store.state.terminals[id], tab = this.tabOf(id), sid = this.sessionOf(id)
    if (!m || m.kind !== 'claude' || !sid || !tab?.name || this.leadClaude(tab) !== id) return null
    return m.claudeName === tab.name && m.namedSession === sid ? null : tab.name
  }
  /** Where Claude keeps a conversation's name, next to the conversation. */
  private titleFile(id: string): { file: string; json: string } | null {
    const m = this.store.state.terminals[id], sid = this.sessionOf(id)
    if (!m || !sid) return null
    const file = this.transcripts.get(id) ?? findConversation(sid, m.cwd, null)
    return file && file.endsWith(`${sid}.jsonl`) ? { file, json: join(dirname(file), sid, 'custom-title.json') } : null
  }
  /** Claude saves a /rename at once; this notices it within a few seconds. */
  private watchNames() {
    for (const [id, m] of Object.entries(this.store.state.terminals)) {
      if (m.kind !== 'claude' || !this.terms.get(id)?.alive) continue
      const f = this.titleFile(id)
      if (!f) continue
      let stamp = 0
      try { stamp = statSync(f.json).mtimeMs } catch { /* not named yet */ }
      if (stamp && stamp !== this.titleStamp.get(id)) { this.titleStamp.set(id, stamp); this.readName(id) }
    }
  }
  /** Types /rename into Claude, only while it waits for a prompt and you have nothing typed. */
  private sendName(id: string) {
    setTimeout(() => {
      const name = this.wantedName(id), r = this.runtime.get(id), term = this.terms.get(id), m = this.store.state.terminals[id]
      if (!name || !m || !r?.app || !term?.alive || (r.status !== 'idle' && r.status !== 'done') || this.drafts.has(id) || !term.bracketedPaste()) return
      // A prompt was just pasted and its turn has not started yet; the turn's end tries again.
      if (this.now() - (this.pastedAt.get(id) ?? 0) < 1500) return
      m.claudeName = name; m.namedSession = this.sessionOf(id)
      this.namedAt.set(id, this.now())
      this.store.save()
      this.paste(id, `/rename ${name}`, true)
    }, 300)
  }
  /** Notices a name given inside Claude (/rename) and gives it to the tab. */
  private readName(id: string) {
    if (this.titleTimers.has(id)) return
    this.titleTimers.set(id, setTimeout(() => {
      this.titleTimers.delete(id)
      const m = this.store.state.terminals[id], tab = this.tabOf(id), f = this.titleFile(id)
      if (!m || m.kind !== 'claude' || !tab || !f || this.leadClaude(tab) !== id) return
      const now = savedTitle(f.json) ?? customTitle(f.file)
      // Right after a name is typed in, Claude may not have written it yet; wait for it rather than read the old one as new.
      if (this.namedAt.has(id)) {
        if (now !== m.claudeName && this.now() - this.namedAt.get(id)! < 8000) return void this.readName(id)
        this.namedAt.delete(id)
      }
      const first = !this.seenTitle.has(id), before = this.seenTitle.get(id)
      this.seenTitle.set(id, now)
      if (!now || now === m.claudeName || (!first && now === before)) return
      // A name only Claude has: taken when the tab has no name of its own, or has not been renamed since the last sync.
      if (first && m.claudeName === null && tab.name && tab.name !== now) return
      if (tab.name && m.claudeName !== null && tab.name !== m.claudeName) return
      m.claudeName = now; m.namedSession = this.sessionOf(id)
      tab.name = now
      this.saved()
    }, 600))
  }
  /** Closed tabs from before titles were kept get one from their conversation. */
  private nameClosed() {
    let n = 0
    for (const c of this.closedTabs.items) {
      if (c.title) continue
      for (const m of leaves(c.tab.root).map((l) => c.terminals[l.terminalId])) {
        const sid = m?.sessionId ?? m?.past[m.past.length - 1]?.id
        const file = m && sid && SESSION.test(sid) ? findConversation(sid, m.cwd, this.archive.has(sid) ? this.archive.file(sid) : null) : null
        const t = c.tab.name ?? (file ? conversationTitle(file) : null) ?? m?.name ?? null
        if (t) { c.title = t; n++; break }
      }
    }
    if (n) this.archived()
  }
  private logActivity(a: Attention) {
    const tab = this.tabOf(a.terminalId)
    if (!tab) return
    const sp = this.store.state.spaces.find((x) => x.id === tab.spaceId)
    const item = this.activity.add({ id: uid(), at: a.at, terminalId: a.terminalId, tabId: tab.id, trigger: a.trigger, name: this.nameOf(tab), space: sp ? spaceName(sp) : '', detail: a.detail, turnMs: a.turnMs })
    this.emit('activity', item)
  }

  /* ---------- prompt delivery ---------- */
  private paste(id: string, text: string, enter: boolean) {
    const t = this.term(id)
    this.pastedAt.set(id, this.now())
    // eslint-disable-next-line no-control-regex
    const safe = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    t.write(t.bracketedPaste() ? `\x1b[200~${safe}\x1b[201~` : safe.replace(/\n/g, '\r'))
    if (enter) setTimeout(() => { if (this.terms.get(id) === t) t.write('\r') }, 150)
  }
  /** Never press Enter on a question Claude is asking: that could approve something. */
  private async sendPrompt(id: string, text: string, enter: boolean) {
    // Before Claude takes over the terminal, Enter would arrive as a plain newline and submit nothing.
    const ready = () => this.runtime.get(id)?.app && this.terms.get(id)?.bracketedPaste()
    if (this.store.state.terminals[id]?.kind === 'claude') {
      for (let i = 0; i < 200 && this.terms.get(id)?.alive && !ready(); i++) await new Promise((r) => setTimeout(r, 100))
      if (!ready()) throw new Error('Claude is not running in that tab.')
    }
    if (enter && this.runtime.get(id)?.status === 'blocked') throw new Error('That agent is waiting for your decision; not sending.')
    // Let a rename typed a moment ago be submitted first.
    const gap = 400 - (this.now() - (this.pastedAt.get(id) ?? 0))
    if (gap > 0) await new Promise((r) => setTimeout(r, gap))
    this.paste(id, text, enter)
  }
  private drain(id: string) {
    const tab = this.tabOf(id)
    if (!tab?.queue.length) return
    setTimeout(() => {
      const t = this.tabOf(id), r = this.runtime.get(id), term = this.terms.get(id)
      if (!t?.queue.length || !r || !term || !r.app || (r.status !== 'idle' && r.status !== 'done')) return
      const target = leaves(t.root).find((l) => l.id === t.focusedPane && this.runtime.get(l.terminalId)?.app) ?? leaves(t.root).find((l) => this.runtime.get(l.terminalId)?.app)
      if (target?.terminalId !== id || this.drafts.has(id)) return
      const next = t.queue[0]!
      t.queue = t.queue.slice(1)
      this.saved()
      this.paste(id, next, true)
    }, 800)
  }
  private trackDraft(id: string, d: string) {
    // Reports from the terminal itself (mouse, focus) are not typing.
    // eslint-disable-next-line no-control-regex
    if (/^(\x1b\[(<[\d;]+[Mm]|[IO]|M...))+$/s.test(d)) return
    if (d.endsWith('\r') && !d.endsWith('\x1b\r')) { this.drafts.delete(id); return }
    if (d === '\x03' || d === '\x15') { this.drafts.delete(id); this.sendName(id); this.drain(id); return }
    // eslint-disable-next-line no-control-regex
    if (!/^\x1b/.test(d) || d.startsWith('\x1b[200~')) this.drafts.add(id)
  }
  private maybeInterrupt(id: string, d: string) {
    if (d !== '\x1b' && d !== '\x03') return
    const since = this.runtime.get(id)?.since
    setTimeout(() => {
      const r = this.runtime.get(id), t = this.terms.get(id)
      if (!r || !t || r.since !== since || this.now() - t.lastOutput < 700) return
      const n = applyInterrupt(r, this.now())
      if (n !== r) { this.runtime.set(id, n); this.emit('runtime', n) }
    }, 2000)
  }

  /* ---------- periodic work ---------- */
  private tick() {
    // Without its socket nobody could reach this service, and a second one might be started.
    if (!this.closing && !existsSync(this.o.socket)) this.relisten()
    const mins = this.store.state.settings.remindMinutes
    if (mins > 0) for (const [id, r] of this.runtime) {
      if (r.status === 'blocked' && this.now() - (this.reminded.get(id) ?? this.now()) >= mins * 60000) this.raise(id, 'blocked', null, true)
    }
    for (const c of this.clients) if (c.viewing) void this.refreshCwd(c.viewing)
    try { this.watchNames() } catch (e) { console.error('names', e) }
  }
  private refreshCwd(id: string): Promise<string | null> {
    const t = this.terms.get(id)
    if (!t?.alive) return Promise.resolve(null)
    return new Promise((res) => execFile('/usr/sbin/lsof', ['-a', '-p', String(t.pid), '-d', 'cwd', '-Fn'], { timeout: 2000 }, (_e, out) => {
      const p = /^n(\/.*)$/m.exec(out ?? '')?.[1]
      if (p && this.runtime.get(id)?.app === null) this.setCwd(id, p)
      res(p ?? null)
    }))
  }
  private gitBusy = false
  private async pollGit() {
    if (this.gitBusy || ![...this.clients].some((c) => c.role === 'app')) return
    this.gitBusy = true
    try {
      for (const s of [...this.store.state.spaces]) {
        const i = await g.info(s.path), old = this.gitInfo.get(s.id)
        if (JSON.stringify(i) !== JSON.stringify(old)) { this.gitInfo.set(s.id, i); this.emit('git', { spaceId: s.id, info: i }) }
      }
    } finally { this.gitBusy = false }
  }

  /* ---------- layout ---------- */
  private newTerminal(kind: 'shell' | 'claude', cwd: string, launch: NewTab['launch'] = {}): TerminalMeta {
    const meta = TerminalMeta.parse({ id: uid(), cwd, kind, launch })
    this.store.state.terminals[meta.id] = meta
    return meta
  }
  private createTab(p: NewTab): { tabId: string; terminalId: string } {
    const st = this.store.state
    let sp: Space | undefined = p.spaceId ? st.spaces.find((s) => s.id === p.spaceId) : undefined
    if (p.spaceId && !sp) throw new Error('No such space')
    if (!sp && p.path) sp = st.spaces.find((s) => s.path === expandHome(p.path!)) ?? this.addSpace(p.path)
    sp ??= st.spaces[0]
    if (!sp) throw new Error('Create a space first')
    const meta = this.newTerminal(p.kind, p.cwd ? expandHome(p.cwd) : sp.path, p.launch)
    const pane = uid()
    const tab = TabSchema.parse({
      id: uid(), spaceId: sp.id, groupId: p.groupId ?? null, name: p.name ? p.name.slice(0, 80) : null,
      root: { type: 'leaf', id: pane, terminalId: meta.id }, focusedPane: pane, createdAt: this.now()
    })
    st.tabs.push(tab)
    normalize(st)
    this.spawn(meta)
    this.saved()
    return { tabId: tab.id, terminalId: meta.id }
  }
  private addSpace(path: string, extra: Partial<Space> = {}): Space {
    const p = expandHome(path).replace(/(.)\/+$/, '$1')
    if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`Not a folder: ${p}`)
    const colors = ['blue', 'teal', 'purple', 'orange', 'green', 'pink', 'yellow', 'indigo']
    const sp = SpaceSchema.parse({ id: uid(), path: p, color: colors[this.store.state.spaces.length % colors.length], ...extra })
    const parent = sp.parentSpaceId ? this.store.state.spaces.findIndex((s) => s.id === sp.parentSpaceId) : -1
    if (parent >= 0) this.store.state.spaces.splice(parent + 1, 0, sp); else this.store.state.spaces.push(sp)
    void this.pollGit()
    return sp
  }
  private closeTabs(ids: string[]) {
    const st = this.store.state
    this.saveScreens()
    this.remember(st.tabs.filter((t) => ids.includes(t.id)))
    for (const t of st.tabs.filter((t) => ids.includes(t.id))) for (const l of leaves(t.root)) this.kill(l.terminalId)
    st.tabs = st.tabs.filter((t) => !ids.includes(t.id))
    normalize(st)
    this.saved()
  }
  private closePane(tab: Tab, pane: string) {
    const leaf = leaves(tab.root).find((l) => l.id === pane)
    if (!leaf) return
    const root = removePane(tab.root, pane)
    if (!root) return this.closeTabs([tab.id])
    tab.root = root
    if (tab.focusedPane === pane) tab.focusedPane = leaves(root)[0]!.id
    if (tab.zoomedPane === pane) tab.zoomedPane = null
    this.kill(leaf.terminalId)
    this.saved()
  }
  private saved() { this.store.save(); this.emit('state', this.store.state) }

  /* ---------- api ---------- */
  private api: { [M in Method]: (p: Params<M>, c: Client) => unknown } = {
    hello: (p, c) => { c.role = p.role; if (p.role === 'app') void this.pollGit(); return { protocol: PROTOCOL, version: this.o.version ?? '0', pid: process.pid } },
    snapshot: () => ({ state: this.store.state, runtime: Object.fromEntries(this.runtime), git: Object.fromEntries(this.gitInfo), health: this.store.health, closed: this.closedTabs.items.length }),
    op: ({ ops }) => {
      // Validate on a copy so a bad batch leaves nothing half-applied.
      const draft = structuredClone(this.store.state)
      for (const o of ops) applyOp(draft, o)
      // Nothing that could not be read back is ever accepted.
      const check = StateSchema.safeParse(draft)
      if (!check.success) { const e = check.error.issues[0]!; throw new Error(`Not a valid value: ${e.path.join('.')}`) }
      const live = Object.keys(draft.terminals)
      Object.assign(this.store.state, draft)
      // Terminals hold a reference to their metadata; keep both in step.
      for (const id of live) { const t = this.terms.get(id); if (t) Object.assign(t.meta, draft.terminals[id]), (this.store.state.terminals[id] = t.meta) }
      this.saved()
      if (ops.some((o) => o.op === 'settings' && 'keepClosedDays' in o.patch)) this.purge()
      for (const o of ops) if (o.op === 'tab.rename') { const t = draft.tabs.find((x) => x.id === o.id); const lead = t && this.leadClaude(t); if (lead) this.sendName(lead) }
      for (const o of ops) if (o.op === 'tab.queue') { const t = draft.tabs.find((x) => x.id === o.id); if (t) for (const l of leaves(t.root)) this.drain(l.terminalId) }
      return null
    },
    'space.create': (p) => {
      const sp = this.addSpace(p.path, { name: p.name || null, parentSpaceId: p.parentSpaceId ?? null, worktreeBranch: p.worktreeBranch ?? null })
      const tabId = p.empty ? null : this.createTab({ spaceId: sp.id, kind: 'shell' }).tabId
      this.saved()
      return { spaceId: sp.id, tabId }
    },
    'space.close': ({ id }) => {
      this.closeTabs(this.store.state.tabs.filter((t) => t.spaceId === id).map((t) => t.id))
      this.store.state.spaces = this.store.state.spaces.filter((s) => s.id !== id)
      for (const s of this.store.state.spaces) if (s.parentSpaceId === id) s.parentSpaceId = null
      this.gitInfo.delete(id)
      this.saved()
      return null
    },
    'tab.create': (p) => this.createTab(p),
    'tab.close': ({ ids }) => { this.closeTabs(ids); return null },
    'pane.split': async ({ tabId, pane, dir, kind }) => {
      const src0 = this.store.state.tabs.find((t) => t.id === tabId)
      const leaf = src0 && leaves(src0.root).find((l) => l.id === pane)
      if (!leaf) throw new Error('No such pane')
      await this.refreshCwd(leaf.terminalId)
      const tab = this.store.state.tabs.find((t) => t.id === tabId)
      if (!tab) throw new Error('Tab closed')
      const meta = this.newTerminal(kind, this.store.state.terminals[leaf.terminalId]?.cwd ?? homedir())
      const np: PaneNode = { type: 'leaf', id: uid(), terminalId: meta.id }
      tab.root = mapPane(tab.root, pane, (n) => ({ type: 'split', id: uid(), dir, ratio: 0.5, a: n, b: np }))
      tab.focusedPane = np.id
      tab.zoomedPane = null
      this.spawn(meta)
      this.saved()
      return { pane: np.id, terminalId: meta.id }
    },
    'pane.close': ({ tabId, pane }) => { const t = this.store.state.tabs.find((x) => x.id === tabId); if (t) this.closePane(t, pane); return null },
    attach: ({ id }, c) => {
      const t = this.term(id), buf: string[] = []
      c.subs.set(id, buf)
      return new Promise((res) => {
        t.snapshot((data) => {
          if (c.subs.get(id) === buf) {
            this.push(c, 'snap', { id, data, cols: t.cols, rows: t.rows })
            c.subs.set(id, null)
            for (const d of buf) this.push(c, 'out', { id, data: d })
          }
          res(null)
        }, () => { buf.length = 0 })
      })
    },
    detach: ({ id }, c) => { c.subs.delete(id); return null },
    write: ({ id, data }) => {
      this.trackDraft(id, data)
      this.maybeInterrupt(id, data)
      this.term(id).write(data)
      return null
    },
    resize: ({ id, cols, rows }) => { this.terms.get(id)?.resize(cols, rows); return null },
    restart: ({ id }) => {
      const m = this.store.state.terminals[id]
      if (!m) throw new Error('No such terminal')
      const old = this.terms.get(id)
      if (old?.alive) throw new Error('Still running')
      this.spawn(m)
      old?.dispose()
      this.emit('out', { id, data: '\x1bc' })
      return null
    },
    send: async ({ id, text, enter }) => { await this.sendPrompt(id, text, enter ?? true); return null },
    read: ({ id, lines }) => new Promise((res) => this.term(id).snapshot(() => res({ text: this.term(id).text(Math.min(lines ?? 100, 20000)) }))),
    viewing: ({ id }, c) => { c.viewing = id; if (id) this.seen(id); return null },
    appearance: ({ dark }) => { this.dark = dark; return null },
    focusTab: ({ tabId }) => { this.emit('focus', { tabId }); return null },
    notify: ({ id, text }) => { this.emit('message', { id: id ?? null, text: clean(text, 300) }); return null },
    'git.status': ({ path }) => g.changes(path),
    'git.diff': async ({ path, file, staged, untracked }) => ({ diff: await g.diff(path, file, staged, untracked) }),
    'worktree.list': ({ path }) => g.worktrees(path),
    'worktree.create': async ({ spaceId, branch, base, launch }) => {
      const parent = this.store.state.spaces.find((s) => s.id === spaceId)
      if (!parent) throw new Error('No such space')
      const path = await g.addWorktree(parent.path, expandHome(this.store.state.settings.worktreeDir), branch, base)
      const sp = this.addSpace(path, { name: branch, parentSpaceId: parent.parentSpaceId ?? parent.id, worktreeBranch: branch, color: parent.color })
      const tabId = launch ? this.createTab({ spaceId: sp.id, kind: 'claude', launch }).tabId : null
      this.saved()
      return { spaceId: sp.id, tabId, path }
    },
    'worktree.remove': async ({ spaceId }) => {
      const sp = this.store.state.spaces.find((s) => s.id === spaceId)
      if (!sp?.worktreeBranch) throw new Error('Not a worktree space')
      // Check before stopping anything, so a refusal costs the user nothing.
      await g.checkRemovable(sp.path)
      await this.api['space.close']({ id: spaceId }, null as never)
      await g.removeWorktree(sp.path)
      return null
    },
    sessions: ({ cwd }) => listSessions(cwd, 60, this.archive.list().filter((m) => !cwd || m.cwd === cwd).map((m) => ({ file: this.archive.file(m.id), id: m.id, cwd: m.cwd, mtime: m.mtime || m.savedAt }))),
    'tab.reopen': ({ id }) => this.reopen(id),
    'closed.list': () => this.closedTabs.items,
    'closed.read': ({ id }) => {
      const c = this.closedTabs.get(id)
      if (!c) throw new Error('That tab is no longer in the archive.')
      return {
        panes: leaves(c.tab.root).map((l) => c.terminals[l.terminalId]).filter((m) => !!m).map((m) => {
          const sid = m.sessionId ?? m.past[m.past.length - 1]?.id ?? null
          const file = sid && SESSION.test(sid) ? findConversation(sid, m.cwd, this.archive.has(sid) ? this.archive.file(sid) : null) : null
          return { terminalId: m.id, name: m.name, kind: m.kind, cwd: m.cwd, sessionId: sid, output: this.closedTabs.readText(c.id, m.id), messages: file ? readConversation(file) : [] }
        })
      }
    },
    'closed.delete': ({ ids }) => { this.forget(ids); return null },
    activity: ({ since }) => this.activity.items.filter((x) => !since || x.at >= since),
    seen: ({ ids }) => { for (const id of ids) this.seen(id); return null },
    'data.info': () => {
      const a = this.archive.list()
      return { dir: this.o.dataDir, mirror: this.o.mirrorDir ?? null, health: this.store.health, counts: { ...countsOf(this.store.state), closed: this.closedTabs.items.length }, backups: this.store.list(), conversations: { count: a.length, bytes: a.reduce((n, m) => n + m.size, 0) }, extraError: this.store.extraError }
    },
    'data.backup': () => { this.store.flush(); this.keepConversations(); this.store.mirror(); return { id: this.store.keep('manual') } },
    'data.restore': ({ id }) => {
      const next = readState(this.store.read(id)).state
      this.store.flush(); this.saveScreens(); this.store.keep('before-restore')
      this.replaceState(next)
      return { counts: countsOf(next) }
    },
    'data.export': ({ file, conversations }) => { this.store.flush(); if (conversations) this.keepConversations(); return exportTo(expandHome(file), { ...this.store.state, closed: this.closedTabs.items }, conversations ? this.archive : null, this.o.version ?? '') },
    'data.inspect': ({ file }) => openExport(expandHome(file), async (x) => x.info),
    'data.import': ({ file, mode }) => openExport(expandHome(file), async (x) => {
      this.store.flush(); this.saveScreens(); this.store.keep('before-import')
      const add = adapt(x.read.state, x.manifest.home), home = new Map(Object.values(add.terminals).filter((t) => t.sessionId).map((t) => [t.sessionId!, t.cwd]))
      for (const [id, cwd] of Object.entries(x.manifest.sessions ?? {})) if (SESSION.test(id) && typeof cwd === 'string') this.archive.adopt(id, join(x.dir, 'conversations', `${id}.jsonl`), home.get(id) ?? (cwd.startsWith(x.manifest.home) ? homedir() + cwd.slice(x.manifest.home.length) : cwd))
      let next = add
      if (mode === 'merge') { next = structuredClone(this.store.state); merge(next, add) }
      next = readState(JSON.parse(JSON.stringify(next))).state
      this.replaceState(next)
      return { counts: countsOf(next) }
    }),
    'health.seen': () => { this.store.health.notes = []; this.emit('health', this.store.health); return null },
    userHooks: ({ on }) => { setUserHooks(on, this.binDir); applyOp(this.store.state, { op: 'settings', patch: { userHooks: on } }); this.saved(); return null },
    shutdown: () => { setTimeout(() => void this.stop().then(() => process.exit(0)), 50); return null }
  }

  /* ---------- transport ---------- */
  private accept(sock: Socket) {
    const c: Client = { sock, role: null, viewing: null, subs: new Map() }
    this.clients.add(c)
    sock.setEncoding('utf8')
    const read = lineReader((line) => {
      let m: any
      try { m = JSON.parse(line) } catch { if (c.role === null) sock.destroy(); return }
      if (typeof m.hook === 'string') { sock.end(); try { this.onHook(m.hook, m.p ?? {}) } catch (e) { console.error(e) } return }
      if (typeof m.meter === 'string') { sock.end(); this.onMeter(m.meter, m.p); return }
      void this.handle(c, m as Request)
    })
    sock.on('data', (d) => { try { read(String(d)) } catch { sock.destroy() } })
    sock.on('error', () => {})
    sock.on('close', () => this.clients.delete(c))
  }
  private async handle(c: Client, m: Request) {
    const fn = Object.hasOwn(this.api, m.method) ? (this.api[m.method] as (p: unknown, c: Client) => unknown) : null
    try {
      if (!fn) throw new Error(`Unknown method ${m.method}`)
      const result = await fn(m.params ?? {}, c)
      this.line(c, { id: m.id, result: result ?? null })
    } catch (e) { this.line(c, { id: m.id, error: e instanceof Error ? e.message : String(e) }) }
  }
  private line(c: Client, o: unknown) { if (!c.sock.destroyed) c.sock.write(JSON.stringify(o) + '\n') }
  private push<E extends EventName>(c: Client, event: E, data: Events[E]) { this.line(c, { event, data }) }
  private emit<E extends EventName>(event: E, data: Events[E]) { for (const c of this.clients) if (c.role) this.push(c, event, data) }

  private stopping: Promise<void> | null = null
  stop(): Promise<void> { return this.stopping ??= this.shutDown() }
  private async shutDown() {
    this.closing = true
    for (const t of this.timers) clearInterval(t)
    // Saved before anything is told to quit, so a hurried shutdown has nothing left to lose.
    try { this.saveScreens() } catch (e) { console.error(e) }
    try { this.store.flush() } catch (e) { console.error('save before stopping failed', e) }
    this.keepConversations()
    try { this.activity.flush() } catch (e) { console.error(e) }
    for (const t of this.titleTimers.values()) clearTimeout(t)
    await Promise.all([...this.terms.values()].map((t) => t.kill()))
    // A full disk or missing folder must not leave the service impossible to stop.
    try { this.store.close() } catch (e) { console.error('final save failed', e) }
    for (const c of this.clients) c.sock.destroy()
    await new Promise<void>((r) => this.server.close(() => r()))
  }
}
export type { Api }
export { emptyState }
