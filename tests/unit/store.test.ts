import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Store } from '../../src/daemon/store'
import { State, Tab } from '../../src/shared/model'
import { NewerStateError, readState } from '../../src/shared/state'
import { addDefaultLabels, applyOp } from '../../src/shared/tabOps'

let home: string, dir: string, open: Store[]
const mk = (o: object = {}) => { const s = new Store(dir, { mirror: join(home, 'mirror'), version: '9.0.0', ...o }); open.push(s); return s }
const shut = () => { for (const s of open) s.release(); open = [] }
/** A full setup, so a test notices if any part goes missing. */
function fill(s: State) {
  s.spaces.push({ id: 's1', name: 'Work', path: '/x/repo', color: 'blue', parentSpaceId: null, worktreeBranch: null }, { id: 's2', name: null, path: '/x/other', color: '#123456', parentSpaceId: 's1', worktreeBranch: 'feat' })
  addDefaultLabels(s)
  for (let i = 0; i < 6; i++) { s.tabs.push(Tab.parse({ id: 't' + i, spaceId: i < 4 ? 's1' : 's2', name: 'Tab ' + i, color: 'teal', icon: '🦊', note: 'note ' + i, queue: ['q' + i], labelIds: [s.labels[i]!.id], root: { type: 'leaf', id: 'p' + i, terminalId: 'x' + i }, focusedPane: 'p' + i, createdAt: i })); s.terminals['x' + i] = { id: 'x' + i, cwd: '/x/repo', kind: i % 2 ? 'claude' : 'shell', launch: {}, name: null, sessionId: i % 2 ? `00000000-0000-4000-8000-00000000000${i}` : null, past: [{ id: 'old', at: 1 }], pinned: false, claudeName: null, namedSession: null } }
  applyOp(s, { op: 'group.create', id: 'g', tabIds: ['t0', 't1'], name: 'Grp', color: 'pink' }); applyOp(s, { op: 'tab.pin', ids: ['t2'], pinned: true })
  s.profiles.push({ id: 'pr', name: 'P', model: 'opus', permissionMode: 'plan', prompt: 'hi' }); s.snippets.push({ id: 'sn', name: 'S', text: 'snip' })
  applyOp(s, { op: 'ui', patch: { density: 'compact' } }); applyOp(s, { op: 'settings', patch: { fontSize: 17, keys: { find: 'Cmd+Y' } } })
}
const essence = (s: State) => JSON.parse(JSON.stringify({ ...s, savedBy: 0, deviceId: 0, settings: s.settings }))
beforeEach(() => { home = mkdtempSync('/tmp/ams-'); dir = join(home, 'data'); open = [] })
afterEach(() => { shut(); try { chmodSync(dir, 0o700) } catch { /* gone */ } rmSync(home, { recursive: true, force: true }) })
const full = () => { const s = mk(); fill(s.state); s.flush(); const e = essence(s.state); return { s, e } }
const reload = (o: object = {}) => { shut(); return mk(o) }

describe('round trip', () => {
  it('everything comes back exactly', () => { const { e } = full(); expect(essence(reload().state)).toEqual(e) })
  it('files and folders are private', () => {
    const { s } = full(); s.close()
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? [join(d, f.name), ...walk(join(d, f.name))] : [join(d, f.name)]))
    for (const f of [dir, ...walk(dir), join(home, 'mirror'), ...walk(join(home, 'mirror'))]) expect(statSync(f).mode & 0o077, f).toBe(0)
  })
})
describe('damage', () => {
  it('a bad value costs at most that value', () => {
    const { s, e } = full()
    const j = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
    j.labels[3].color = 'Dark Red'; j.tabs[0].color = 42; j.settings.fontSize = 900; j.spaces[0].color = 'rgb(1,2,3)'; j.tabs[1].icon = 'x'.repeat(500); j.profiles[0].permissionMode = 'nope'; j.terminals.x1.past = 'zzz'; j.ui = 5; j.groups[0].collapsed = 'maybe'
    s.release(); writeFileSync(join(dir, 'state.json'), JSON.stringify(j))
    const r = reload()
    expect(r.state.tabs.map((t) => t.name)).toEqual(e.tabs.map((t: Tab) => t.name))
    expect(r.state.labels).toHaveLength(23); expect(r.state.spaces).toHaveLength(2); expect(r.state.settings.keys).toEqual({ find: 'Cmd+Y' }); expect(r.state.settings.fontSize).toBe(13)
    expect(r.state.terminals.x1!.sessionId).toBe(e.terminals.x1.sessionId); expect(r.state.groups[0]!.name).toBe('Grp')
    expect(r.health.notes.join()).toMatch(/Repaired/)
    expect(readdirSync(dir).some((f) => f.startsWith('damaged-before-repair'))).toBe(true)
  })
  it('items that make no sense are set aside, not their neighbours', () => {
    const { s } = full(), j = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
    j.tabs.splice(2, 0, null, 7, { id: 'half' }, j.tabs[0]); j.labels.push('x'); j.snippets = 'gone'; j.terminals.bad = []
    s.release(); writeFileSync(join(dir, 'state.json'), JSON.stringify(j))
    const r = reload()
    expect(r.state.tabs).toHaveLength(6); expect(r.state.labels).toHaveLength(23)
  })
  it('a tab whose space is missing is kept in a recovered space', () => {
    const { s } = full(), j = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
    j.spaces = []; s.release(); writeFileSync(join(dir, 'state.json'), JSON.stringify(j))
    const r = reload(); expect(r.state.tabs).toHaveLength(6); expect(r.state.spaces).toHaveLength(2)
  })
  it('truncated at any length, or with bytes flipped: never loses the setup', () => {
    const { s, e } = full(); s.close(); open = []
    const good = readFileSync(join(dir, 'state.json')), names = e.tabs.map((t: Tab) => t.name).sort()
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
    for (let i = 0; i < 120; i++) {
      const b = Buffer.from(good)
      const bad = i % 2 ? b.subarray(0, rnd(b.length)) : b
      if (!(i % 2)) for (let k = 0; k < 8; k++) b[rnd(b.length)] = rnd(256)
      writeFileSync(join(dir, 'state.json'), bad)
      const r = mk(); const got = r.state.tabs.length + r.state.closed.length
      expect(got, `case ${i}`).toBeGreaterThanOrEqual(5)
      expect(r.state.labels.length, `case ${i}`).toBeGreaterThanOrEqual(20)
      if (i % 2) expect(r.state.tabs.map((t) => t.name).sort()).toEqual(names)
      shut(); writeFileSync(join(dir, 'state.json'), good)
    }
  })
  it('both save files destroyed, or the whole folder deleted', () => {
    const { s, e } = full(); s.close(); open = []
    for (const f of ['state.json', 'state.json.bak']) writeFileSync(join(dir, f), '{"ver')
    let r = mk(); expect(essence(r.state)).toEqual(e); expect(r.health.notes.join()).toMatch(/backup|previous/)
    r.close(); open = []
    rmSync(dir, { recursive: true })
    r = mk(); expect(essence(r.state)).toEqual(e)
  })
  it('zero-length and missing files, with the rest intact', () => {
    const { s, e } = full(); s.close(); open = []
    writeFileSync(join(dir, 'state.json'), ''); expect(essence(mk().state)).toEqual(e); shut()
    rmSync(join(dir, 'state.json')); expect(essence(mk().state)).toEqual(e)
  })
  it('a damaged backup is never offered or used', () => {
    const { s } = full(); const id = s.keep('manual')!
    const f = join(dir, 'backups', id); writeFileSync(f, readFileSync(f, 'utf8').replace('Tab 1', 'Tab X'))
    expect(s.list().some((b) => b.id.endsWith(id))).toBe(false); expect(() => s.read(`main/${id}`)).toThrow(/damaged/)
    for (const bad of ['main/../state.json', '../x', 'main/a/b.json', '/etc/passwd']) expect(() => s.read(bad)).toThrow()
  })
})
describe('versions', () => {
  it('refuses data from a newer version and leaves every byte alone', () => {
    const { s } = full(); s.release()
    const f = join(dir, 'state.json'), text = readFileSync(f, 'utf8').replace('"schema": 2', '"schema": 99')
    writeFileSync(f, text)
    expect(() => mk()).toThrow(NewerStateError)
    expect(readFileSync(f, 'utf8')).toBe(text)
    expect(existsSync(join(dir, 'daemon.lock'))).toBe(false)
  })
  it('keeps fields it does not know', () => {
    const { s } = full(), j = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
    j.future = { a: 1 }; j.labels[0].future = 'L'; j.tabs[0].future = 'T'; j.settings.future = 'S'; j.terminals.x0.future = 'X'; j.settings.notify.done.future = true
    s.release(); writeFileSync(join(dir, 'state.json'), JSON.stringify(j))
    const r = reload(); applyOp(r.state, { op: 'settings', patch: { fontSize: 20 } }); applyOp(r.state, { op: 'tab.rename', id: j.tabs[0].id, name: 'n' }); r.flush()
    const k = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
    expect([k.future, k.labels[0].future, k.tabs.find((t: { id: string }) => t.id === j.tabs[0].id).future, k.settings.future, k.terminals.x0.future, k.settings.notify.done.future]).toEqual([{ a: 1 }, 'L', 'T', 'S', 'X', true])
  })
  it('an update keeps the exact earlier file as a backup first', () => {
    const { s } = full(); s.release(); const raw = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
    const r = reload({ version: '9.1.0' })
    const b = r.list().find((x) => x.reason === 'upgrade')!
    expect(b.app).toBe('9.0.0'); expect(r.read(b.id)).toEqual(raw)
  })
  it('reads a real 0.1.1 file', () => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'state.json'), JSON.stringify({ version: 1, spaces: [{ id: 'a', name: null, path: '/x', color: 'blue', parentSpaceId: null, worktreeBranch: null }], groups: [], tabs: [{ id: 't', spaceId: 'a', groupId: null, name: 'Mine', color: null, labelIds: [], pinned: false, muted: false, settled: false, note: '', queue: [], root: { type: 'leaf', id: 'p', terminalId: 'x' }, focusedPane: 'p', zoomedPane: null, createdAt: 1 }], terminals: { x: { id: 'x', cwd: '/x', kind: 'shell', launch: {}, name: null, sessionId: null, pinned: false } }, labels: [], profiles: [], snippets: [], settings: { fontSize: 15 } }))
    const r = mk(); expect([r.state.tabs[0]!.name, r.state.settings.fontSize, r.state.schema]).toEqual(['Mine', 15, 2]); expect(r.health.notes).toEqual([]); expect(r.list().some((b) => b.reason === 'upgrade')).toBe(true)
  })
  it('cannot be poisoned through object prototypes', () => {
    const r = readState(JSON.parse('{"version":1,"__proto__":{"polluted":1},"settings":{"__proto__":{"polluted":1}},"terminals":{"__proto__":{"polluted":1}}}'))
    expect(({} as Record<string, unknown>).polluted).toBeUndefined(); expect((r.state as unknown as Record<string, unknown>).polluted).toBeUndefined()
  })
})
describe('writing', () => {
  it('one writer per folder; a stale lock is taken over', () => {
    const { s } = full(); expect(() => new Store(dir)).toThrow('already running'); s.release()
    writeFileSync(join(dir, 'daemon.lock'), JSON.stringify({ pid: 999999, started: 'x' })); expect(mk().state.tabs).toHaveLength(6); shut()
    // Same process number, different program: not the owner.
    writeFileSync(join(dir, 'daemon.lock'), JSON.stringify({ pid: 1, started: 'Thu Jan  1 00:00:00 1970' })); expect(mk().state.tabs).toHaveLength(6)
  })
  it('an unreadable file stops the start instead of being treated as empty', () => {
    const { s } = full(); s.release(); chmodSync(join(dir, 'state.json'), 0)
    expect(() => mk()).toThrow(/Cannot read/)
    chmodSync(join(dir, 'state.json'), 0o600); expect(mk().state.tabs).toHaveLength(6)
  })
  it('reports when it cannot save, keeps the old file, and recovers by itself', async () => {
    const seen: (string | null)[] = []
    shut(); const s = mk({ onHealth: (h: { error: string | null }) => seen.push(h.error) }); fill(s.state); s.flush()
    const before = readFileSync(join(dir, 'state.json'), 'utf8')
    chmodSync(dir, 0o500); s.state.tabs[0]!.note = 'changed'
    expect(() => s.flush()).toThrow(); expect(s.health.error).toMatch(/not being saved/); expect(readFileSync(join(dir, 'state.json'), 'utf8')).toBe(before)
    chmodSync(dir, 0o700); await new Promise((r) => setTimeout(r, 3500))
    expect(s.health.error).toBeNull(); expect(readFileSync(join(dir, 'state.json'), 'utf8')).toContain('changed'); expect(seen.some(Boolean)).toBe(true)
  }, 10000)
  it('survives a disk that is really full', () => {
    const img = join(home, 'd.dmg'), mnt = join(home, 'mnt')
    execFileSync('/usr/bin/hdiutil', ['create', '-quiet', '-size', '6m', '-fs', 'HFS+', '-volname', 'amt', img]); mkdirSync(mnt)
    execFileSync('/usr/bin/hdiutil', ['attach', '-quiet', '-nobrowse', '-mountpoint', mnt, img])
    try {
      dir = join(mnt, 'data'); const s = mk(); fill(s.state); s.flush(); const before = readFileSync(join(dir, 'state.json'), 'utf8')
      try { writeFileSync(join(mnt, 'filler'), Buffer.alloc(20_000_000)) } catch { /* expected */ }
      for (const n of [65536, 4096]) { let k = 0; try { for (;;) writeFileSync(join(mnt, `f${n}-${k++}`), Buffer.alloc(n)) } catch { /* full */ } }
      execFileSync('/bin/sync')
      expect(Number(execFileSync('/bin/df', ['-k', mnt], { encoding: 'utf8' }).trim().split('\n').pop()!.split(/\s+/)[3])).toBeLessThan(64)
      s.state.tabs[0]!.note = 'y'.repeat(400_000)
      expect(() => s.flush()).toThrow(); expect(s.health.error).toBe('The disk is full, so changes are not being saved.')
      expect(readFileSync(join(dir, 'state.json'), 'utf8')).toBe(before); expect(readState(JSON.parse(before)).state.tabs).toHaveLength(6)
      for (const f of readdirSync(mnt)) if (f.startsWith('f')) rmSync(join(mnt, f), { force: true })
      s.flush(); expect(s.health.error).toBeNull(); expect(readFileSync(join(dir, 'state.json'), 'utf8')).toContain('yyyy'); s.release(); open = []
    } finally { execFileSync('/usr/bin/hdiutil', ['detach', '-quiet', '-force', mnt]); dir = join(home, 'data') }
  }, 40000)
  it('killed at random moments while saving: always loads, never goes backwards', async () => {
    const script = join(home, 'w.mts')
    writeFileSync(script, `import { Store } from '${resolve('out-test/store.mjs')}'\nconst s = new Store(${JSON.stringify(dir)}, { mirror: ${JSON.stringify(join(home, 'mirror'))}, version: '9.0.0' })\nlet n = s.state.ui.n ?? 0\nconst pad = 'z'.repeat(60000)\nfor (;;) { s.state.ui = { n: ++n, pad }; s.flush(); process.stdout.write(n + '\\n') }\n`)
    execFileSync('npx', ['esbuild', 'src/daemon/store.ts', '--bundle', '--platform=node', '--format=esm', '--outfile=out-test/store.mjs', '--log-level=error'])
    let floor = 0
    for (let i = 0; i < 25; i++) {
      const p = spawn('node', [script], { stdio: ['ignore', 'pipe', 'ignore'] }); let out = ''
      p.stdout.on('data', (d) => { out += d })
      await new Promise((r) => { const t = setInterval(() => { if (out.includes('\n')) { clearInterval(t); setTimeout(r, 5 + ((i * 37) % 90)) } }, 2) })
      p.kill('SIGKILL'); await new Promise((r) => p.once('exit', r))
      const confirmed = Number(out.trim().split('\n').slice(0, -1).pop() ?? floor), s = mk(), n = Number(s.state.ui.n)
      expect(s.health.notes, `kill ${i}`).toEqual([]); expect(n, `kill ${i}`).toBeGreaterThanOrEqual(Math.max(floor, confirmed)); floor = n
      shut()
    }
    expect(floor).toBeGreaterThan(100); rmSync('out-test', { recursive: true, force: true })
  }, 90000)
})
describe('history', () => {
  it('an empty setup is not backed up and never replaces a good second copy', () => {
    const { s } = full(); s.mirror(); shut()
    const t = new Store(join(home, 'blank'), { mirror: join(home, 'mirror2'), version: '9' }); open.push(t); t.close(); open = []; expect(t.list()).toEqual([])
    const u = mk(), latest = readFileSync(join(home, 'mirror/latest.json'), 'utf8'); expect(latest).toContain('Tab 1'); for (const k of ['spaces', 'tabs', 'labels', 'closed', 'profiles', 'snippets', 'groups'] as const) (u.state as unknown as Record<string, unknown[]>)[k] = []; u.flush(); u.mirror(); expect(readFileSync(join(home, 'mirror/latest.json'), 'utf8')).toBe(latest)
  })
  it('keeps a day of everything, then daily, weekly, and deliberate backups; second copy too', () => {
    let t = Date.UTC(2026, 0, 1)
    const s = mk({ now: () => t }); s.state.snippets.push({ id: 'a', name: 'a', text: 'a' })
    for (let i = 0; i < 400; i++) { t += 6 * 3600_000; s.state.ui = { i }; s.flush(); if (i === 10) s.keep('manual') }
    const a = s.list().filter((b) => b.where === 'main'), auto = a.filter((b) => b.reason === 'auto')
    expect(a.some((b) => b.reason === 'manual')).toBe(true)
    expect(auto.length).toBeGreaterThan(60); expect(auto.length).toBeLessThan(85)
    expect(new Set(auto.slice(5, 55).map((b) => new Date(b.at).toISOString().slice(0, 10))).size).toBeGreaterThanOrEqual(45)
    expect(readdirSync(join(home, 'mirror')).length).toBeGreaterThanOrEqual(30); expect(readdirSync(join(home, 'mirror')).length).toBeLessThan(35)
    // Lose the main ones and the second copies take their place.
    rmSync(join(dir, 'backups'), { recursive: true }); expect(s.list().filter((b) => b.where === 'mirror').length).toBeGreaterThanOrEqual(30)
  })
  it('also writes to a folder you choose, and says so if it is gone', () => {
    const { s } = full(); const x = join(home, 'cloud'); mkdirSync(x)
    s.state.settings.backupDir = x; s.mirror(); const f = readdirSync(x); expect(f).toHaveLength(1); expect(f[0]).toMatch(/^AgentManager-[a-z0-9]+-\d{4}-\d\d-\d\d\.json$/)
    rmSync(x, { recursive: true }); s.mirror(); expect(s.extraError).toMatch(/not found/); expect(existsSync(x)).toBe(false)
  })
})
