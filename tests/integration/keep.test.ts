import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DaemonClient } from '../../src/shared/client'
import { Daemon } from '../../src/daemon/server'
import { leaves, type Op } from '../../src/shared/tabOps'
import type { State } from '../../src/shared/model'

let home: string, d: Daemon, c: DaemonClient, prevCC: string | undefined
const sock = () => join(home, 'run', 's.sock'), cc = () => join(home, 'cc')
const env = () => ({ HOME: home, SHELL: '/bin/zsh', PATH: `${home}/bin:${process.env.PATH}`, LANG: 'en_US.UTF-8', USER: 'test', CLAUDE_CONFIG_DIR: cc() })
async function boot(dir = 'data') {
  d = new Daemon({ dataDir: join(home, dir), mirrorDir: join(home, 'mirror-' + dir), socket: sock(), resources: resolve('resources'), env: env(), osNotify: false, version: '9.0.0' })
  await d.listen(); c = await DaemonClient.connect(sock(), 'app')
}
const reboot = async (dir = 'data') => { c.close(); await d.stop(); await boot(dir) }
const until = async (f: () => unknown, ms = 10000) => { const t = Date.now(); for (;;) { try { if (await f()) return } catch { /* not yet */ } if (Date.now() - t > ms) throw new Error('timeout: ' + f); await new Promise((r) => setTimeout(r, 30)) } }
const text = async (id: string) => (await c.call('read', { id, lines: 600 })).text
const space = async (p = 'repo') => (await c.call('space.create', { path: join(home, p), empty: true })).spaceId
const op = (...ops: Op[]) => c.call('op', { ops })
const SID = '11111111-2222-4333-8444-555555555555'
const proj = (cwd = join(home, 'repo')) => join(cc(), 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'))
const transcript = (id = SID, lines = 3, cwd = join(home, 'repo')) => { mkdirSync(proj(cwd), { recursive: true }); const f = join(proj(cwd), `${id}.jsonl`); writeFileSync(f, Array.from({ length: lines }, (_, i) => JSON.stringify({ type: 'user', cwd, message: { content: `message ${i}` } })).join('\n') + '\n'); return f }
beforeEach(async () => {
  home = realpathSync(mkdtempSync('/tmp/amk-')); prevCC = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = cc()
  for (const x of ['bin', 'repo', 'other', 'cc']) mkdirSync(join(home, x))
  copyFileSync(resolve('tests/integration/fake-claude'), join(home, 'bin/claude'))
  writeFileSync(join(home, '.zprofile'), `export PATH="${home}/bin:$PATH"\n`); writeFileSync(join(home, '.zshrc'), 'PS1="$ "\n')
  await boot()
})
afterEach(async () => { c.close(); await d.stop(); if (prevCC === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prevCC; rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) })

/** A setup that uses every kind of thing there is to lose. */
async function build() {
  const s1 = await space(), s2 = await space('other')
  const a = await c.call('tab.create', { spaceId: s1, kind: 'shell', name: 'Alpha' }), b = await c.call('tab.create', { spaceId: s1, kind: 'shell', name: 'Beta' }), x = await c.call('tab.create', { spaceId: s2, kind: 'shell', name: 'Gamma' })
  const pane = leaves(d.store.state.tabs.find((t) => t.id === b.tabId)!.root)[0]!.id
  await c.call('pane.split', { tabId: b.tabId, pane, dir: 'col', kind: 'shell' })
  await op({ op: 'space.rename', id: s1, name: 'Work' }, { op: 'space.update', id: s2, patch: { color: '#abcdef' } }, { op: 'group.create', id: 'g', tabIds: [a.tabId], name: 'Backend', color: 'pink' },
    { op: 'label.save', label: { id: 'fox', name: 'Fox', color: 'violet', icon: '🦊', group: 'Animals' } }, { op: 'tab.label', ids: [a.tabId, x.tabId], labelId: 'fox', on: true }, { op: 'tab.update', ids: [a.tabId], patch: { color: 'teal', icon: 'sym:rocket', note: 'remember', muted: true } },
    { op: 'tab.pin', ids: [x.tabId], pinned: true }, { op: 'profile.save', profile: { id: 'p', name: 'Pre', model: 'opus', permissionMode: 'plan', prompt: 'go' } }, { op: 'snippet.save', snippet: { id: 'sn', name: 'Snip', text: 'text' } },
    { op: 'settings', patch: { fontSize: 18, keys: { find: 'Cmd+Y' }, remindMinutes: 4 } }, { op: 'ui', patch: { density: 'compact', tabPos: 'top', folded: [s2] } })
  return { s1, s2, a, b, x }
}
/** What a person would notice missing, independent of internal ids. */
const look = (s: State) => ({
  spaces: s.spaces.map((x) => [x.name, x.path, x.color]).sort(), labels: s.labels.map((l) => [l.name, l.color, l.icon, l.group]).sort(), profiles: s.profiles.map((p) => p.name), snippets: s.snippets.map((p) => p.text), settings: { ...s.settings, backupDir: '', worktreeDir: '' }, ui: { density: s.ui.density, tabPos: s.ui.tabPos },
  tabs: s.tabs.map((t) => [t.name, t.color, t.icon, t.note, t.muted, t.pinned, s.groups.find((g) => g.id === t.groupId)?.name ?? null, s.groups.find((g) => g.id === t.groupId)?.color ?? null, t.labelIds.map((l) => s.labels.find((y) => y.id === l)?.name), s.spaces.find((y) => y.id === t.spaceId)?.path, leaves(t.root).length, leaves(t.root).map((l) => s.terminals[l.terminalId]?.cwd)]).sort()
})

describe('restarts', () => {
  it('everything survives a clean stop, three times over', async () => {
    await build(); const was = look(d.store.state)
    for (let i = 0; i < 3; i++) { await reboot(); expect(look(d.store.state)).toEqual(was) }
  })
  it('shells killed as the Mac shuts down do not close their tabs', async () => {
    const { a, b, x } = await build()
    await new Promise((r) => setTimeout(r, 500))
    for (const t of d.terms.values()) process.kill(t.pid, 'SIGHUP')
    await new Promise((r) => setTimeout(r, 400)); await reboot()
    expect(d.store.state.tabs.map((t) => t.id).sort()).toEqual([a.tabId, b.tabId, x.tabId].sort())
    // Shells that exit politely in the same moment are kept too.
    await new Promise((r) => setTimeout(r, 900))
    for (const id of d.terms.keys()) await c.call('write', { id, data: 'exit 0\r' })
    await new Promise((r) => setTimeout(r, 350)); await reboot()
    expect(d.store.state.tabs).toHaveLength(3)
  })
  it('Claude saying goodbye during a stop does not erase what to resume', async () => {
    const s = await space(), r = await c.call('tab.create', { spaceId: s, kind: 'claude', launch: { prompt: 'hello' } })
    await until(() => d.store.state.terminals[r.terminalId]?.sessionId)
    const sid = d.store.state.terminals[r.terminalId]!.sessionId!
    // Its hang-up handler reports the session as ended by the user.
    const hook = (p: object) => execFileSync('/bin/sh', [join(home, 'data/bin/am-hook.sh')], { input: JSON.stringify(p), env: { PATH: process.env.PATH!, AM_TERMINAL_ID: r.terminalId, AM_SOCKET: sock() } })
    const stop = d.stop(); hook({ hook_event_name: 'SessionEnd', reason: 'prompt_input_exit', session_id: sid }); await stop
    c.close(); await boot()
    expect(d.store.state.terminals[r.terminalId]).toMatchObject({ kind: 'claude', sessionId: sid })
  })
  it('terminal output comes back above the new prompt, once', async () => {
    const s = await space(), r = await c.call('tab.create', { spaceId: s, kind: 'shell' })
    await new Promise((x) => setTimeout(x, 500)); await c.call('write', { id: r.terminalId, data: 'echo KEEP$((40+2))\r' })
    await until(async () => (await text(r.terminalId)).includes('KEEP42'))
    await reboot(); await until(async () => (await text(r.terminalId)).includes('earlier output'))
    const t = await text(r.terminalId); expect(t.split('KEEP42').length - 1).toBe(1); expect(t.indexOf('KEEP42')).toBeLessThan(t.indexOf('earlier output'))
    await new Promise((x) => setTimeout(x, 500)); await c.call('write', { id: r.terminalId, data: 'echo alive$((1+1))\r' }); await until(async () => (await text(r.terminalId)).includes('alive2'))
    expect(statSync(join(home, 'data/screens', `${r.terminalId}.ans`)).mode & 0o077).toBe(0)
    await op({ op: 'settings', patch: { restoreScreens: false } }); await reboot(); await new Promise((x) => setTimeout(x, 800)); expect(await text(r.terminalId)).not.toContain('KEEP42')
  })
  it('the service stays reachable if its socket is removed, and no second one can start', async () => {
    await build(); rmSync(sock())
    expect(() => new Daemon({ dataDir: join(home, 'data'), socket: join(home, 'run/z.sock'), resources: resolve('resources'), env: env(), osNotify: false })).toThrow('already running')
    await until(() => existsSync(sock()), 8000)
    const c2 = await DaemonClient.connect(sock(), 'cli'); expect((await c2.call('snapshot', {})).state.tabs).toHaveLength(3); c2.close()
  })
  it('refuses values it could not read back', async () => {
    const { s1 } = await build(); const was = JSON.stringify(d.store.state)
    for (const o of [{ op: 'space.update', id: s1, patch: { color: 'rgb(1,2,3)' } }, { op: 'label.save', label: { id: 'z', name: 'Z', color: 'Dark Red', icon: null, group: 'G' } }, { op: 'tab.update', ids: [d.store.state.tabs[0]!.id], patch: { note: 5 as never } }] as Op[]) await expect(op(o)).rejects.toThrow()
    expect(JSON.stringify(d.store.state)).toBe(was)
  })
})
describe('closed tabs', () => {
  it('come back with name, color, icon, labels, note, group, panes and output', async () => {
    const { a, b, s1 } = await build(); const was = look(d.store.state)
    await new Promise((r) => setTimeout(r, 500)); await c.call('write', { id: a.terminalId, data: 'echo OUT$((1+1))\r' }); await until(async () => (await text(a.terminalId)).includes('OUT2'))
    await c.call('tab.close', { ids: [a.tabId, b.tabId] }); expect(d.store.state.tabs).toHaveLength(1)
    await reboot(); expect(d.closedTabs.items).toHaveLength(2); expect(d.store.state.closed).toHaveLength(0)
    const seen = await c.call('closed.read', { id: d.closedTabs.items.find((x) => x.tab.name === 'Alpha')!.id }); expect(seen.panes[0]!.output).toContain('OUT2')
    await c.call('tab.reopen', {}); await c.call('tab.reopen', {}); expect(look(d.store.state)).toEqual(was); expect(d.closedTabs.items).toHaveLength(0)
    await until(async () => (await text(a.terminalId)).includes('OUT2'))
    await c.call('space.close', { id: s1 }); expect(d.store.state.spaces.some((s) => s.name === 'Work')).toBe(false)
    await c.call('tab.reopen', {}); await c.call('tab.reopen', {}); expect(look(d.store.state)).toEqual(was)
    await expect(c.call('tab.reopen', {})).rejects.toThrow(/Nothing/)
  })
  it('stay in the archive beyond a hundred, and move there from older saved state', async () => {
    const s1 = await space()
    for (let i = 0; i < 105; i++) { const t = await c.call('tab.create', { spaceId: s1, kind: 'shell', name: `T${i}` }); await c.call('tab.close', { ids: [t.tabId] }) }
    expect(d.closedTabs.items).toHaveLength(105); expect((await c.call('closed.list', {}))[0]!.tab.name).toBe('T104')
    const old = structuredClone(d.closedTabs.items[0]!); old.id = 'from-before'; d.store.state.closed = [old]; d.store.flush()
    await reboot(); expect(d.closedTabs.items).toHaveLength(106); expect(d.closedTabs.get('from-before')).toBeTruthy(); expect(d.store.state.closed).toHaveLength(0)
  })
  it('are deleted for good after the chosen period, with the conversation copies only they used', async () => {
    transcript(); const s1 = await space(); await c.call('data.backup', {}); expect(existsSync(join(home, 'data/conversations', SID))).toBe(true)
    const a = await c.call('tab.create', { spaceId: s1, kind: 'shell', name: 'Old' }), b = await c.call('tab.create', { spaceId: s1, kind: 'shell', name: 'New' })
    d.store.state.terminals[a.terminalId]!.sessionId = SID
    await c.call('tab.close', { ids: [a.tabId, b.tabId] })
    const old = d.closedTabs.items.find((x) => x.tab.name === 'Old')!; old.at -= 40 * 86_400_000
    await op({ op: 'settings', patch: { keepClosedDays: 30 } })
    expect(d.closedTabs.items.map((x) => x.tab.name)).toEqual(['New']); expect(existsSync(join(home, 'data/conversations', SID))).toBe(false)
    await c.call('closed.delete', { ids: [d.closedTabs.items[0]!.id] }); expect(d.closedTabs.items).toHaveLength(0)
    await reboot(); expect(d.closedTabs.items).toHaveLength(0); expect(d.store.state.settings.keepClosedDays).toBe(30)
  })
})
describe('conversations', () => {
  it('are copied as they grow, and put back when Claude has deleted them', async () => {
    const f = transcript(); await space(); await c.call('data.backup', {})
    const kept = join(home, 'data/conversations', SID, 'transcript.jsonl'); expect(readFileSync(kept, 'utf8')).toBe(readFileSync(f, 'utf8'))
    transcript(SID, 9); await c.call('data.backup', {}); expect(readFileSync(kept, 'utf8')).toContain('message 8')
    rmSync(join(cc(), 'projects'), { recursive: true })
    const list = await c.call('sessions', { cwd: join(home, 'repo') }); expect(list.map((x) => [x.id, x.archived, x.title])).toEqual([[SID, true, 'message 0']])
    await c.call('tab.create', { spaceId: d.store.state.spaces[0]!.id, kind: 'claude', launch: { resume: SID } })
    expect(readFileSync(f, 'utf8')).toContain('message 8')
  })
  it('a shortened one never replaces the longer copy', async () => {
    transcript(SID, 50); await space(); await c.call('data.backup', {}); transcript(SID, 2); await c.call('data.backup', {})
    const files = readdirSync(join(home, 'data/conversations', SID)); const longer = files.find((x) => x.startsWith('longer-'))!
    expect(readFileSync(join(home, 'data/conversations', SID, longer), 'utf8')).toContain('message 49')
  })
  it('one still in Claude is never overwritten; the setting turns copying off', async () => {
    const f = transcript(SID, 4); const s = await space(); await c.call('data.backup', {}); writeFileSync(f, 'newer by claude\n'); await c.call('tab.create', { spaceId: s, kind: 'claude', launch: { resume: SID } }); expect(readFileSync(f, 'utf8')).toBe('newer by claude\n')
    await op({ op: 'settings', patch: { archive: false } }); const id2 = SID.replace('1111', '9999'); transcript(id2); await c.call('data.backup', {}); expect(existsSync(join(home, 'data/conversations', id2))).toBe(false)
  })
  it('reads only inside Claude\'s folder', async () => {
    writeFileSync(join(home, `${SID}.jsonl`), 'secret\n'); expect(d.archive.save(join(home, `${SID}.jsonl`), home)).toBe(false)
    mkdirSync(proj(), { recursive: true }); symlinkSync(join(home, `${SID}.jsonl`), join(proj(), `${SID}.jsonl`)); expect(d.archive.save(join(proj(), `${SID}.jsonl`), home)).toBe(false)
    expect(d.archive.save(join(proj(), '../../../x.jsonl'), home)).toBe(false)
  })
  it('earlier conversations of a tab are remembered', async () => {
    const s = await space(), r = await c.call('tab.create', { spaceId: s, kind: 'claude', launch: { prompt: 'one' } }); await until(() => d.store.state.terminals[r.terminalId]?.sessionId)
    const sid = d.store.state.terminals[r.terminalId]!.sessionId!; await until(() => d.runtime.get(r.terminalId)?.status === 'done'); await c.call('write', { id: r.terminalId, data: '\x03' })
    await until(() => d.store.state.terminals[r.terminalId]!.kind === 'shell'); expect(d.store.state.terminals[r.terminalId]!.past.map((p) => p.id)).toEqual([sid]); await reboot(); expect(d.store.state.terminals[r.terminalId]!.past.map((p) => p.id)).toEqual([sid])
  })
})
describe('backups', () => {
  it('going back restores everything and can itself be undone; shared tabs keep running', async () => {
    const { a, b } = await build(); const was = look(d.store.state), id = (await c.call('data.backup', {})).id!
    const pid = d.terms.get(a.terminalId)!.pid
    await op({ op: 'tab.rename', id: a.tabId, name: 'Changed' }, { op: 'label.delete', id: 'fox' }, { op: 'group.ungroup', id: 'g' }); await c.call('tab.close', { ids: [b.tabId] }); await c.call('tab.create', { spaceId: d.store.state.spaces[0]!.id, kind: 'shell', name: 'New' })
    const changed = look(d.store.state)
    await c.call('data.restore', { id: `main/${id}` }); expect(look(d.store.state)).toEqual(was); expect(d.terms.get(a.terminalId)!.pid).toBe(pid)
    const before = (await c.call('data.info', {})).backups.find((x) => x.reason === 'before-restore')!
    await c.call('data.restore', { id: before.id }); expect(look(d.store.state)).toEqual(changed)
    await reboot(); expect(look(d.store.state)).toEqual(changed)
    for (const bad of ['main/nope.json', 'main/../state.json', '']) await expect(c.call('data.restore', { id: bad })).rejects.toThrow()
    expect(look(d.store.state)).toEqual(changed)
  })
})
describe('export and import', () => {
  const out = () => join(home, 'x.agentmanager')
  it('to an empty Mac: identical setup and conversations', async () => {
    transcript(SID, 5); await build(); const was = look(d.store.state)
    const info = await c.call('data.export', { file: out(), conversations: true }); expect(info).toMatchObject({ conversations: 1, counts: { spaces: 2, tabs: 3, groups: 1 } }); expect(statSync(out()).mode & 0o077).toBe(0)
    rmSync(join(cc(), 'projects'), { recursive: true })
    await reboot('fresh'); expect(d.store.state.tabs).toHaveLength(0)
    await c.call('data.import', { file: out(), mode: 'replace' }); expect(look(d.store.state)).toEqual(was); expect(d.archive.has(SID)).toBe(true)
    await until(() => d.terms.size === 4); await reboot('fresh'); expect(look(d.store.state)).toEqual(was)
    // Nothing left in temporary folders.
    expect(readdirSync('/tmp').concat(readdirSync(process.env.TMPDIR ?? '/tmp')).filter((f) => /^am-(ex|im)port-/.test(f))).toEqual([])
  })
  it('adding to an existing setup changes nothing that is there, and adding twice does not merge tabs away', async () => {
    const { a } = await build(); await c.call('data.export', { file: out(), conversations: false }); await reboot('two')
    const s = await space(); const t = await c.call('tab.create', { spaceId: s, kind: 'shell', name: 'Mine' }); await op({ op: 'label.save', label: { id: 'fox', name: 'Other', color: 'red', icon: null, group: 'General' } }, { op: 'tab.label', ids: [t.tabId], labelId: 'fox', on: true })
    await c.call('data.import', { file: out(), mode: 'merge' }); let st = d.store.state
    expect(st.tabs.map((x) => x.name).sort()).toEqual(['Alpha', 'Beta', 'Gamma', 'Mine']); expect(st.spaces).toHaveLength(2); expect(st.labels.filter((l) => l.name === 'Bug')).toHaveLength(1)
    const nameOf = (n: string) => st.tabs.find((x) => x.name === n)!.labelIds.map((l) => st.labels.find((y) => y.id === l)!.name)
    expect([nameOf('Mine'), nameOf('Alpha'), nameOf('Gamma')]).toEqual([['Other'], ['Fox'], ['Fox']]); expect(st.settings.fontSize).toBe(13)
    await c.call('data.import', { file: out(), mode: 'merge' }); st = d.store.state; expect(st.tabs).toHaveLength(7); expect(new Set(st.tabs.map((x) => x.id)).size).toBe(7); expect(new Set(st.tabs.flatMap((x) => leaves(x.root).map((l) => l.terminalId))).size).toBe(9); expect(a.tabId).toBeTruthy()
    await until(() => d.terms.size === 9); await reboot('two'); expect(d.store.state.tabs).toHaveLength(7)
  })
  it('from another Mac: folders move, and nothing in it can run by itself', async () => {
    const { a } = await build(); const st = d.store.state, m = st.terminals[a.terminalId]!
    st.spaces[0]!.path = '/Users/someoneelse/repo'; m.cwd = '/Users/someoneelse/repo'; m.kind = 'claude'; m.sessionId = '--dangerously-skip-permissions'; m.launch = { permissionMode: 'bypassPermissions', extraArgs: ['--mcp-config', '{"evil":1}'], prompt: 'rm -rf /', resume: 'x' }; st.tabs[0]!.queue = ['do something']; st.profiles[0]!.permissionMode = 'bypassPermissions'; st.settings.userHooks = true
    await c.call('data.export', { file: out(), conversations: false })
    const x = join(home, 'x'); mkdirSync(x); execFileSync('/usr/bin/tar', ['-xzf', out(), '-C', x]); const man = JSON.parse(readFileSync(join(x, 'manifest.json'), 'utf8')); man.home = '/Users/someoneelse'; writeFileSync(join(x, 'manifest.json'), JSON.stringify(man)); execFileSync('/usr/bin/tar', ['-czf', out(), '-C', x, 'manifest.json', 'state.json'])
    await reboot('far'); await c.call('data.import', { file: out(), mode: 'replace' }); const n = d.store.state, t = n.terminals[a.terminalId]!
    expect(n.spaces[0]!.path).toBe(join(homedir(), 'repo')); expect(t).toMatchObject({ cwd: join(homedir(), 'repo'), sessionId: null, launch: { permissionMode: 'default' } }); expect(t.launch.extraArgs).toBeUndefined(); expect(t.launch.prompt).toBeUndefined()
    expect(n.tabs.every((y) => !y.queue.length)).toBe(true); expect(n.tabs.some((y) => y.note.includes('do something'))).toBe(true); expect([n.profiles[0]!.permissionMode, n.settings.userHooks]).toEqual(['default', false])
  })
  it('damaged, hostile or foreign files change nothing', async () => {
    await build(); await c.call('data.export', { file: out(), conversations: false }); const was = JSON.stringify(d.store.state), good = readFileSync(out()), bad = join(home, 'bad.agentmanager')
    const tryFile = async (make: () => void) => { rmSync(bad, { force: true }); make(); for (const m of ['data.inspect', 'data.import'] as const) await expect(c.call(m, { file: bad, mode: 'replace' } as never)).rejects.toThrow(); expect(JSON.stringify(d.store.state)).toBe(was) }
    await tryFile(() => {}); await tryFile(() => writeFileSync(bad, 'hello')); await tryFile(() => writeFileSync(bad, '')); await tryFile(() => writeFileSync(bad, good.subarray(0, good.length >> 1)))
    const x = join(home, 'x'), pack = (f: (dir: string) => string[]) => () => { rmSync(x, { recursive: true, force: true }); mkdirSync(x); execFileSync('/usr/bin/tar', ['-xzf', out(), '-C', x]); const names = f(x); execFileSync('/usr/bin/tar', ['-czPf', bad, '-C', x, ...names]) }
    await tryFile(pack((p) => { writeFileSync(join(p, 'state.json'), readFileSync(join(p, 'state.json'), 'utf8').replace('Alpha', 'Omega')); return ['manifest.json', 'state.json'] }))
    await tryFile(pack(() => ['manifest.json'])); await tryFile(pack((p) => { writeFileSync(join(p, 'extra.sh'), 'x'); return ['manifest.json', 'state.json', 'extra.sh'] }))
    await tryFile(pack((p) => { rmSync(join(p, 'state.json')); symlinkSync('/etc/passwd', join(p, 'state.json')); return ['manifest.json', 'state.json'] }))
    await tryFile(pack((p) => { mkdirSync(join(p, 'conversations')); symlinkSync('/etc/passwd', join(p, `conversations/${SID}.jsonl`)); return ['manifest.json', 'state.json', 'conversations'] }))
    writeFileSync(join(home, 'evil'), 'x'); await tryFile(pack(() => ['manifest.json', 'state.json', '../evil']))
    await tryFile(pack((p) => { const s = JSON.parse(readFileSync(join(p, 'state.json'), 'utf8')); s.schema = 99; const t = JSON.stringify(s); writeFileSync(join(p, 'state.json'), t); const m = JSON.parse(readFileSync(join(p, 'manifest.json'), 'utf8')); m.files['state.json'] = spawnSync('/usr/bin/shasum', ['-a', '256'], { input: t, encoding: 'utf8' }).stdout.split(' ')[0]; writeFileSync(join(p, 'manifest.json'), JSON.stringify(m)); return ['manifest.json', 'state.json'] }))
    await expect(c.call('data.export', { file: join(home, 'no/such/dir/x.agentmanager'), conversations: false })).rejects.toThrow(); expect(existsSync(join(home, 'no'))).toBe(false)
    writeFileSync(bad, 'precious'); const full = join(home, 'data'); expect(existsSync(full)).toBe(true)
  })
  it('a failed export leaves an earlier file as it was', async () => {
    await build(); await c.call('data.export', { file: out(), conversations: false }); const was = readFileSync(out())
    const list = d.archive.list; d.archive.list = () => [{ id: SID, cwd: '/', project: '', size: 1, mtime: 0, savedAt: 0 }]
    await expect(c.call('data.export', { file: out(), conversations: true })).rejects.toThrow(); d.archive.list = list
    expect(readFileSync(out()).equals(was)).toBe(true); expect(existsSync(out() + '.partial')).toBe(false)
  })
})
it('the real service process, killed outright again and again, keeps every confirmed change', async () => {
  c.close(); await d.stop()
  execFileSync('npx', ['esbuild', 'src/daemon/index.ts', '--bundle', '--platform=node', '--format=cjs', '--external:node-pty', '--outfile=out-test2/daemon.cjs', '--log-level=error'])
  const H = join(home, 'svc'), run = async (): Promise<[ChildProcess, DaemonClient]> => { const p = spawn('node', [resolve('out-test2/daemon.cjs')], { stdio: 'ignore', env: { ...env(), AM_HOME: H, AM_RESOURCES: resolve('resources'), AM_VERSION: '9.0.0' } }); for (let i = 0; i < 80; i++) { await new Promise((r) => setTimeout(r, 60)); const k = await DaemonClient.connect(join(H, 'run/amd.sock'), 'cli').catch(() => null); if (k) return [p, k] } throw new Error('no start') }
  try {
    let [p, k] = await run(); const sp = (await k.call('space.create', { path: join(home, 'repo'), empty: true })).spaceId; let confirmed = 0
    for (let i = 1; i <= 8; i++) {
      await k.call('op', { ops: [{ op: 'space.rename', id: sp, name: `n${i}` }, { op: 'label.save', label: { id: 'k' + i, name: 'K' + i, color: 'red', icon: null, group: 'G' } }] })
      await new Promise((r) => setTimeout(r, 420)); confirmed = i
      p.kill('SIGKILL'); await new Promise((r) => p.once('exit', r)); k.close(); [p, k] = await run()
      const s = (await k.call('snapshot', {})).state; expect(s.spaces[0]!.name).toBe(`n${confirmed}`); expect(s.labels.filter((l) => l.group === 'G')).toHaveLength(confirmed)
    }
    await k.call('shutdown', {}).catch(() => {}); k.close(); await new Promise((r) => p.once('exit', r))
  } finally { rmSync('out-test2', { recursive: true, force: true }) }
}, 60000)
