import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { emptyState, State, type Health } from '../shared/model'
import { countsOf, NewerStateError, readState, type Counts } from '../shared/state'
import { MARKS } from '../shared/align'
import { uid } from '../shared/tabOps'

export type Reason = 'auto' | 'upgrade' | 'manual' | 'before-restore' | 'before-import' | 'recovery'
export interface BackupInfo { id: string; at: number; reason: Reason; app: string; counts: Counts; where: 'main' | 'mirror'; bytes: number; sum: string }
interface BackupFile { format: 'agentmanager-state'; at: number; reason: Reason; app: string; sha256: string; state: unknown }
export interface StoreOptions { mirror?: string; version?: string; now?: () => number; onHealth?: (h: Health) => void }

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const codeOf = (e: unknown) => (e as NodeJS.ErrnoException)?.code
const fsyncDir = (dir: string) => { try { const fd = openSync(dir, 'r'); try { fsyncSync(fd) } finally { closeSync(fd) } } catch { /* not supported everywhere */ } }

/** Written beside the target, flushed to disk, read back and compared, then swapped in. */
export function writeSafely(file: string, text: string) {
  const tmp = `${file}.${process.pid}.tmp`, buf = Buffer.from(text)
  try {
    const fd = openSync(tmp, 'w', 0o600)
    try {
      for (let off = 0; off < buf.length;) off += writeSync(fd, buf, off)
      fsyncSync(fd)
    } finally { closeSync(fd) }
    if (!readFileSync(tmp).equals(buf)) throw new Error('what was written does not match')
    renameSync(tmp, file)
  } catch (e) { rmSync(tmp, { force: true }); throw e }
}

/** Null when the file does not exist. Any other read problem is an error, never "no data". */
function readText(file: string): string | null {
  try { return readFileSync(file, 'utf8') } catch (e) { if (codeOf(e) === 'ENOENT' || codeOf(e) === 'ENOTDIR') return null; throw new Error(`Cannot read ${file}: ${(e as Error).message}`) }
}

/* ---------- one writer per folder ---------- */
const held = new Set<string>()
const startedAt = (pid: number) => { try { return execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' }).trim() } catch { return '' } }
function takeLock(dir: string) {
  const f = join(dir, 'daemon.lock'), mine = { pid: process.pid, started: startedAt(process.pid) }
  for (let i = 0; i < 3; i++) {
    try { writeFileSync(f, JSON.stringify(mine), { flag: 'wx', mode: 0o600 }); held.add(dir); return } catch (e) { if (codeOf(e) !== 'EEXIST') throw e }
    let o: { pid?: number; started?: string } = {}
    try { o = JSON.parse(readFileSync(f, 'utf8')) } catch { /* unreadable lock is stale */ }
    const alive = o.pid === process.pid ? held.has(dir) : !!o.pid && !!o.started && startedAt(o.pid) === o.started
    if (alive) throw new Error('already running')
    rmSync(f, { force: true })
  }
  throw new Error('already running')
}

/** Owns state.json and its history. Every path that could lose data ends in a copy instead. */
export class Store {
  state: State
  health: Health = { savedAt: null, error: null, notes: [] }
  private timer: NodeJS.Timeout | null = null
  private file: string
  readonly backups: string
  private last = ''
  private lastBackup = { at: 0, sum: '' }
  private lastMirror = 0
  private now: () => number
  constructor(private dir: string, private o: StoreOptions = {}) {
    this.now = o.now ?? Date.now
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    takeLock(dir)
    try {
      this.file = join(dir, 'state.json')
      this.backups = join(dir, 'backups')
      mkdirSync(this.backups, { recursive: true, mode: 0o700 })
      const newest = this.list().filter((b) => b.where === 'main')[0]
      if (newest) this.lastBackup.at = newest.at
      this.state = this.load()
      this.state.marks = MARKS
      if (!this.state.deviceId) this.state.deviceId = uid()
      this.state.savedBy = o.version ?? this.state.savedBy
      // Proves the folder is writable now, not when there is something to lose.
      this.flush()
    } catch (e) { this.release(); throw e }
  }
  release() { if (held.delete(this.dir)) rmSync(join(this.dir, 'daemon.lock'), { force: true }) }

  /* ---------- loading ---------- */
  private note(t: string) { this.health.notes.push(t); console.error(t) }
  private quarantine(name: string, text: string) {
    const f = join(this.dir, `damaged-${name}-${sha(text).slice(0, 10)}.json`)
    if (!existsSync(f)) try { writeSafely(f, text) } catch (e) { console.error('could not keep damaged copy', e) }
    return f
  }
  private accept(raw: unknown): State {
    const r = readState(raw)
    if (this.o.version && r.state.savedBy !== this.o.version && countsOf(r.state).spaces + countsOf(r.state).labels > 0) this.keep('upgrade', raw, r.state.savedBy || 'earlier')
    const n = r.repaired.length + r.dropped.length
    if (n) { this.quarantine('before-repair', JSON.stringify(raw)); this.note(`Repaired ${n} damaged item${n === 1 ? '' : 's'}; the original file was kept.`) }
    return r.state
  }
  private load(): State {
    const tries: { name: string; get: () => unknown }[] = []
    let damaged = false, found = false
    const open = (name: string, file: string) => {
      const text = readText(file)
      if (text === null) return
      found = true
      tries.push({ name, get: () => { try { return JSON.parse(text) } catch (e) { if (text.length) this.quarantine(name, text); throw e } } })
    }
    open('state', this.file); open('previous', this.file + '.bak')
    const main = tries.find((t) => t.name === 'state')
    if (main) try { return this.accept(main.get()) } catch (e) { if (e instanceof NewerStateError) throw e; damaged = true; console.error('unusable state', e) }
    // Then whichever good copy is newest, wherever it is.
    const prev = tries.find((t) => t.name === 'previous'), others: { at: number; what: string; get: () => unknown }[] = this.list().map((b) => ({ at: b.at, what: `the backup from ${new Date(b.at).toLocaleString()}`, get: () => this.read(b.id) }))
    if (prev) others.push({ at: statSync(this.file + '.bak').mtimeMs, what: 'the previous save', get: prev.get })
    for (const x of others.sort((a, b) => b.at - a.at)) {
      try { const s = this.accept(x.get()); this.note(`The main data file was ${damaged ? 'damaged' : 'missing'}, so ${x.what} was used.`); return s } catch (e) { if (e instanceof NewerStateError) throw e; console.error('unusable copy', x.what, e) }
    }
    if (found) this.note('No usable data was found. The damaged files were kept, and AgentManager started empty.')
    return emptyState()
  }

  /* ---------- saving ---------- */
  save() { if (!this.timer) this.timer = setTimeout(() => { try { this.flush() } catch { /* reported in health; retried */ } }, 250) }
  flush() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const text = JSON.stringify(this.state, null, 1)
    try {
      if (text !== this.last || !existsSync(this.file)) {
        mkdirSync(this.dir, { recursive: true, mode: 0o700 })
        if (existsSync(this.file)) {
          // The previous version stays reachable at every instant, even mid-swap.
          const l = this.file + '.bak.new'
          rmSync(l, { force: true }); linkSync(this.file, l); renameSync(l, this.file + '.bak')
        }
        writeSafely(this.file, text)
        fsyncDir(this.dir)
        this.last = text
      }
      if (this.health.error) this.health.notes.push('Saving works again.')
      this.health = { ...this.health, savedAt: this.now(), error: null }
    } catch (e) {
      const full = codeOf(e) === 'ENOSPC'
      this.health = { ...this.health, error: full ? 'The disk is full, so changes are not being saved.' : `Changes are not being saved: ${(e as Error).message}` }
      console.error('save failed', e)
      if (!this.timer) { this.timer = setTimeout(() => { try { this.flush() } catch { /* keep trying */ } }, 3000); this.timer.unref() }
      this.o.onHealth?.(this.health)
      throw e
    }
    this.o.onHealth?.(this.health)
    this.upkeep()
  }
  private upkeep() {
    const t = this.now()
    if (t - this.lastBackup.at >= 10 * MIN) this.keep('auto')
    if (t - this.lastMirror >= MIN) this.mirror()
  }
  /** Copies outside the data folder, so removing that folder is not the end. */
  mirror() {
    this.lastMirror = this.now()
    // An empty setup is never worth replacing a copy that has something in it.
    if (this.empty(this.state)) return
    const body = this.pack('auto', this.state)
    if (this.o.mirror) try { mkdirSync(this.o.mirror, { recursive: true, mode: 0o700 }); writeSafely(join(this.o.mirror, 'latest.json'), body) } catch (e) { console.error('mirror failed', e) }
    const extra = this.state.settings.backupDir
    if (extra) try {
      const day = new Date(this.now()).toISOString().slice(0, 10), pre = `AgentManager-${this.state.deviceId}-`
      if (!existsSync(extra)) throw new Error('folder not found')
      writeSafely(join(extra, `${pre}${day}.json`), body)
      for (const f of readdirSync(extra).filter((f) => f.startsWith(pre) && /\d{4}-\d\d-\d\d\.json$/.test(f)).sort().reverse().slice(30)) rmSync(join(extra, f), { force: true })
      this.extraError = null
    } catch (e) { this.extraError = (e as Error).message; console.error('extra backup failed', e) }
  }
  extraError: string | null = null

  /* ---------- history ---------- */
  private pack(reason: Reason, state: unknown, app?: string): string {
    const body = JSON.stringify(state)
    return JSON.stringify({ format: 'agentmanager-state', at: this.now(), reason, app: app ?? this.o.version ?? '', sha256: sha(body), state } satisfies BackupFile)
  }
  /** Returns the backup's id, or null if this exact state was the last one kept automatically. */
  private empty(s: unknown) { const c = countsOf(s as State); return !c.spaces && !c.tabs && !c.labels && !c.closed && !c.profiles && !c.snippets }
  keep(reason: Reason, state: unknown = this.state, app?: string): string | null {
    if (reason === 'auto' && this.empty(state)) return null
    const sum = sha(JSON.stringify(state))
    if (reason === 'auto') { this.lastBackup.at = this.now(); if (sum === this.lastBackup.sum) return null; this.lastBackup.sum = sum }
    const id = `${new Date(this.now()).toISOString().replace(/[:.]/g, '-')}-${reason}-${sum.slice(0, 6)}.json`
    try {
      mkdirSync(this.backups, { recursive: true, mode: 0o700 })
      const body = this.pack(reason, state, app)
      writeSafely(join(this.backups, id), body)
      this.prune()
      if (this.o.mirror) { mkdirSync(this.o.mirror, { recursive: true, mode: 0o700 }); const day = join(this.o.mirror, `day-${new Date(this.now()).toISOString().slice(0, 10)}.json`); writeSafely(day, body); for (const f of readdirSync(this.o.mirror).filter((f) => f.startsWith('day-')).sort().reverse().slice(30)) rmSync(join(this.o.mirror, f), { force: true }) }
      return id
    } catch (e) { console.error('backup failed', e); if (reason !== 'auto') throw e; return null }
  }
  private parse(file: string): BackupFile {
    const b = JSON.parse(readFileSync(file, 'utf8')) as BackupFile
    if (b.format !== 'agentmanager-state' || sha(JSON.stringify(b.state)) !== b.sha256) throw new Error('This backup is damaged.')
    return b
  }
  private fileOf(id: string): string {
    const m = /^(main|mirror)\/([\w-]+\.json)$/.exec(id)
    if (!m || (m[1] === 'mirror' && !this.o.mirror)) throw new Error('No such backup')
    return join(m[1] === 'main' ? this.backups : this.o.mirror!, m[2]!)
  }
  read(id: string): unknown { return this.parse(this.fileOf(id)).state }
  list(): BackupInfo[] {
    const out: BackupInfo[] = []
    for (const [where, dir] of [['main', this.backups], ['mirror', this.o.mirror]] as const) {
      if (!dir || !existsSync(dir)) continue
      for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) try {
        const b = this.parse(join(dir, f))
        out.push({ id: `${where}/${f}`, at: b.at, reason: b.reason, app: b.app, counts: countsOf(b.state as State), where, bytes: statSync(join(dir, f)).size, sum: b.sha256 })
      } catch { /* damaged backups are skipped, never offered */ }
    }
    // A second copy is listed only when its first is missing or damaged.
    const first = new Set(out.filter((b) => b.where === 'main').map((b) => b.sum)), seen = new Set<string>()
    return out.sort((a, b) => b.at - a.at).filter((b) => b.where === 'main' || (!first.has(b.sum) && !seen.has(b.sum) && !!seen.add(b.sum)))
  }
  /** Everything for a day, then one a day for two months, then one a week for a year. Deliberate ones stay. */
  private prune() {
    const t = this.now(), seen = new Set<string>(), named = new Map<string, number>()
    for (const f of readdirSync(this.backups).filter((f) => f.endsWith('.json')).sort().reverse()) {
      const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-\d+Z-([a-z-]+)-[0-9a-f]{6}\.json$/.exec(f)
      if (!m) continue
      const at = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`), age = t - at
      if (m[5] !== 'auto') { const n = (named.get(m[5]!) ?? 0) + 1; named.set(m[5]!, n); if (n > 30) rmSync(join(this.backups, f), { force: true }); continue }
      if (age < DAY) continue
      const slot = age < 60 * DAY ? `d${m[1]}` : age < 365 * DAY ? `w${Math.floor(at / (7 * DAY))}` : null
      if (!slot || seen.has(slot)) rmSync(join(this.backups, f), { force: true }); else seen.add(slot)
    }
  }
  close() { try { this.flush(); this.keep('auto'); this.mirror() } finally { if (this.timer) clearTimeout(this.timer); this.timer = null; this.release() } }
}
