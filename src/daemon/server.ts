import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { createServer, connect, type Socket } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { emptyState, type Attention, type GitInfo, type PaneNode, type Runtime, type Space, type Tab, TerminalMeta, Tab as TabSchema, Space as SpaceSchema } from '../shared/model'
import { planNotification, notificationText } from '../shared/notify'
import { expandHome } from '../shared/paths'
import { lineReader, PROTOCOL, type Api, type EventName, type Events, type Method, type NewTab, type Params, type Request } from '../shared/protocol'
import { applyExit, applyHook, applyInterrupt, applyOsc, applySeen, clean, newRuntime, type Change, type HookPayload } from '../shared/status'
import { applyOp, leaves, mapPane, normalize, removePane, spaceName, tabName, uid } from '../shared/tabOps'
import * as g from './git'
import { installScripts, setUserHooks, writeSessionSettings } from './hooks'
import { listSessions } from './resume'
import { Store } from './store'
import { Term, type LaunchContext } from './terminals'

interface Client {
  sock: Socket; role: 'app' | 'cli' | null; viewing: string | null
  /** Terminals this client streams; an array value buffers output until its snapshot is sent. */
  subs: Map<string, string[] | null>
}
export interface DaemonOptions { dataDir: string; socket: string; resources: string; env?: NodeJS.ProcessEnv; version?: string; now?: () => number; osNotify?: boolean }

export class Daemon {
  store: Store
  terms = new Map<string, Term>()
  runtime = new Map<string, Runtime>()
  gitInfo = new Map<string, GitInfo>()
  private clients = new Set<Client>()
  private dark = true
  private binDir: string
  private timers: NodeJS.Timeout[] = []
  private reminded = new Map<string, number>()
  private drafts = new Set<string>()
  private server = createServer((s) => this.accept(s))
  private now: () => number
  private closing = false

  constructor(private o: DaemonOptions) {
    this.now = o.now ?? Date.now
    this.store = new Store(o.dataDir)
    this.binDir = join(o.dataDir, 'bin')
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
    this.timers.push(setInterval(() => this.pollGit(), 5000), setInterval(() => this.tick(), 5000))
  }

  private restore() {
    const used = new Set(this.store.state.tabs.flatMap((t) => leaves(t.root).map((l) => l.terminalId)))
    for (const id of Object.keys(this.store.state.terminals)) if (!used.has(id)) delete this.store.state.terminals[id]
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
    const old = this.terms.get(meta.id)
    let term: Term
    try {
      term = new Term(meta, this.ctx(), {
        out: (id, d) => this.onOut(id, d),
        report: (id, r) => this.change(id, (rt) => applyOsc(rt, r, this.now())),
        title: (id, t) => this.patch(id, { title: clean(t, 120) }),
        cwd: (id, p) => this.setCwd(id, p),
        exit: (id, code) => { if (this.terms.get(id) === term) this.onExit(id, code) }
      }, this.store.state.settings.scrollback, () => this.dark, old?.cols, old?.rows)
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
  private onExit(id: string, code: number) {
    const c = this.change(id, (r) => applyExit(r, code, this.now()))
    const tab = this.tabOf(id)
    // A clean shell exit closes its pane, as a terminal user expects.
    if (tab && code === 0 && c?.trigger === null && !this.closing) {
      const leaf = leaves(tab.root).find((l) => l.terminalId === id)
      if (leaf) this.closePane(tab, leaf.id)
    }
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
    if (c.runtime.status !== r.status) this.drain(id)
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
    if (!meta || !this.runtime.has(id)) return
    const ev = p.hook_event_name, sid = typeof p.session_id === 'string' && /^[\w-]{8,64}$/.test(p.session_id) ? p.session_id : null
    const sub = typeof p.agent_id === 'string'
    // A session can only be resumed once it has a prompt in it.
    if (!sub && sid && (ev === 'UserPromptSubmit' || ev === 'Stop') && (meta.sessionId !== sid || meta.kind !== 'claude')) {
      meta.sessionId = sid; meta.kind = 'claude'; this.saved()
    } else if (ev === 'SessionStart' && p.source === 'clear') { meta.sessionId = null; this.saved() }
    else if (ev === 'SessionEnd' && (p.reason === 'prompt_input_exit' || p.reason === 'logout')) { meta.sessionId = null; meta.kind = 'shell'; this.saved() }
    if (typeof p.cwd === 'string' && !sub) this.setCwd(id, p.cwd)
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

  /* ---------- prompt delivery ---------- */
  private paste(id: string, text: string, enter: boolean) {
    const t = this.term(id)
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
    if (d === '\x03' || d === '\x15') { this.drafts.delete(id); this.drain(id); return }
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
    const mins = this.store.state.settings.remindMinutes
    if (mins > 0) for (const [id, r] of this.runtime) {
      if (r.status === 'blocked' && this.now() - (this.reminded.get(id) ?? this.now()) >= mins * 60000) this.raise(id, 'blocked', null, true)
    }
    for (const c of this.clients) if (c.viewing) void this.refreshCwd(c.viewing)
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
    const colors = ['blue', 'teal', 'violet', 'orange', 'green', 'pink', 'amber', 'indigo']
    const sp = SpaceSchema.parse({ id: uid(), path: p, color: colors[this.store.state.spaces.length % colors.length], ...extra })
    const parent = sp.parentSpaceId ? this.store.state.spaces.findIndex((s) => s.id === sp.parentSpaceId) : -1
    if (parent >= 0) this.store.state.spaces.splice(parent + 1, 0, sp); else this.store.state.spaces.push(sp)
    void this.pollGit()
    return sp
  }
  private closeTabs(ids: string[]) {
    const st = this.store.state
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
    snapshot: () => ({ state: this.store.state, runtime: Object.fromEntries(this.runtime), git: Object.fromEntries(this.gitInfo) }),
    op: ({ ops }) => {
      // Validate on a copy so a bad batch leaves nothing half-applied.
      const draft = structuredClone(this.store.state)
      for (const o of ops) applyOp(draft, o)
      const live = Object.keys(draft.terminals)
      Object.assign(this.store.state, draft)
      // Terminals hold a reference to their metadata; keep both in step.
      for (const id of live) { const t = this.terms.get(id); if (t) Object.assign(t.meta, draft.terminals[id]), (this.store.state.terminals[id] = t.meta) }
      this.saved()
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
    sessions: ({ cwd }) => listSessions(cwd),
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

  async stop() {
    this.closing = true
    for (const t of this.timers) clearInterval(t)
    for (const t of this.terms.values()) t.kill()
    // A full disk or missing folder must not leave the service impossible to stop.
    try { this.store.flush() } catch (e) { console.error('final save failed', e) }
    for (const c of this.clients) c.sock.destroy()
    await new Promise<void>((r) => this.server.close(() => r()))
  }
}
export type { Api }
export { emptyState }
