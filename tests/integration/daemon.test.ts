import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DaemonClient } from '../../src/shared/client'
import { Daemon } from '../../src/daemon/server'
import type { Attention, Runtime } from '../../src/shared/model'
import { leaves } from '../../src/shared/tabOps'

let home: string, d: Daemon, c: DaemonClient, attn: Attention[], outs: Record<string, string>
const sock = () => join(home, 'run', 's.sock')
const env = () => ({ HOME: home, SHELL: '/bin/zsh', PATH: `${home}/bin:${process.env.PATH}`, LANG: 'en_US.UTF-8', USER: 'test', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'leak', ANTHROPIC_BASE_URL: 'leak' })
async function boot() {
  d = new Daemon({ dataDir: join(home, 'data'), socket: sock(), resources: resolve('resources'), env: env(), osNotify: false })
  await d.listen()
  c = await DaemonClient.connect(sock(), 'app')
  c.on('attention', (a) => attn.push(a))
  c.on('snap', (o) => { outs[o.id] = o.data })
  c.on('out', (o) => { outs[o.id] = (outs[o.id] ?? '') + o.data })
}
const until = async (f: () => unknown, ms = 10000) => {
  const t = Date.now()
  for (;;) { if (await f()) return; if (Date.now() - t > ms) throw new Error('timeout: ' + f); await new Promise((r) => setTimeout(r, 30)) }
}
const rt = (id: string) => d.runtime.get(id) as Runtime
const text = async (id: string) => (await c.call('read', { id, lines: 500 })).text
const space = async () => (await c.call('space.create', { path: join(home, 'repo'), empty: true })).spaceId
const claude = async (spaceId: string, prompt?: string) => {
  const r = await c.call('tab.create', { spaceId, kind: 'claude', launch: prompt ? { prompt } : {} })
  if (!prompt) await until(() => rt(r.terminalId)?.status === 'idle')
  return r
}
beforeEach(async () => {
  // Short path: macOS limits unix socket paths to about 104 bytes.
  home = realpathSync(mkdtempSync('/tmp/amt-')); attn = []; outs = {}
  mkdirSync(join(home, 'bin')); mkdirSync(join(home, 'repo'))
  copyFileSync(resolve('tests/integration/fake-claude'), join(home, 'bin/claude'))
  writeFileSync(join(home, '.zprofile'), `export PATH="${home}/bin:$PATH"\n`)
  writeFileSync(join(home, '.zshrc'), 'PS1="$ "\nsetopt no_beep\n')
  await boot()
})
afterEach(async () => { c.close(); await d.stop(); await new Promise((r) => setTimeout(r, 50)); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) })

describe('terminals', () => {
  it('runs a shell, scrubs inherited agent variables, and streams output once', async () => {
    const s = await space(), { terminalId: id } = await c.call('tab.create', { spaceId: s, kind: 'shell' })
    await c.call('attach', { id })
    await c.call('write', { id, data: 'echo "[$CLAUDE_CODE_SESSION_ID$ANTHROPIC_BASE_URL]$TERM_PROGRAM-$((40+2))"\r' })
    await until(() => outs[id]?.includes('[]AgentManager-42'))
    expect(outs[id]!.split('[]AgentManager-42').length - 1).toBe(1)
  })
  it('reattaches with an exact screen and no lost or repeated output under load', async () => {
    const s = await space(), { terminalId: id } = await c.call('tab.create', { spaceId: s, kind: 'shell' })
    await c.call('write', { id, data: 'for i in {1..3000}; do echo "n$i."; done; echo END$((1+1))\r' })
    await new Promise((r) => setTimeout(r, 120))
    await c.call('attach', { id })
    await until(async () => (await text(id)).includes('END2'))
    await new Promise((r) => setTimeout(r, 100))
    const all = outs[id] ?? ''
    for (const n of [1, 500, 1500, 2999, 3000]) expect(all.split(`n${n}.`).length - 1, `n${n}`).toBe(1)
  })
  it('preserves hidden cursor and mouse modes across reattach', async () => {
    const s = await space(), { terminalId: id } = await c.call('tab.create', { spaceId: s, kind: 'shell' })
    await c.call('write', { id, data: "printf '\\e[?25l\\e[?1000h\\e[?1006h'; echo ok$((1+1))\r" })
    await until(async () => (await text(id)).includes('ok2'))
    await c.call('attach', { id })
    const data = outs[id]!
    for (const m of ['\x1b[?25l', '\x1b[?1000h', '\x1b[?1006h']) expect(data).toContain(m)
  })
  it('closes the pane on a clean exit and keeps it on failure', async () => {
    const s = await space()
    const a = await c.call('tab.create', { spaceId: s, kind: 'shell' }), b = await c.call('tab.create', { spaceId: s, kind: 'shell' })
    await c.call('write', { id: a.terminalId, data: 'exit 0\r' })
    await c.call('write', { id: b.terminalId, data: 'exit 3\r' })
    await until(() => !d.store.state.tabs.some((t) => t.id === a.tabId))
    await until(() => rt(b.terminalId).exitCode === 3)
    await c.call('restart', { id: b.terminalId })
    await until(() => rt(b.terminalId).alive)
  })
  it('splits in the same folder and closes panes', async () => {
    const s = await space(), t = await c.call('tab.create', { spaceId: s, kind: 'shell' })
    await c.call('write', { id: t.terminalId, data: 'mkdir -p sub; cd sub; echo moved$((1+1))\r' })
    await until(async () => (await text(t.terminalId)).includes('moved2'))
    const pane = leaves(d.store.state.tabs[0]!.root)[0]!.id
    const sp = await c.call('pane.split', { tabId: t.tabId, pane, dir: 'row', kind: 'shell' })
    expect(d.store.state.terminals[sp.terminalId]!.cwd).toBe(join(home, 'repo/sub'))
    await c.call('pane.close', { tabId: t.tabId, pane })
    expect(leaves(d.store.state.tabs[0]!.root).map((l) => l.terminalId)).toEqual([sp.terminalId])
  })
})

describe('agents', () => {
  it('answers the status query exactly once, even with a client attached', async () => {
    const s = await space(), { terminalId: id } = await c.call('tab.create', { spaceId: s, kind: 'claude' })
    await c.call('attach', { id })
    await until(async () => (await text(id)).includes('REPLIES7501='))
    expect(await text(id)).toContain('REPLIES7501=1')
  })
  it('finishes: one notification, with the last message; seen clears it', async () => {
    const { terminalId: id } = await claude(await space())
    await c.call('send', { id, text: 'hello' })
    await until(() => attn.length === 1)
    expect(attn[0]).toMatchObject({ trigger: 'done', terminalId: id, detail: 'Finished: hello' })
    await new Promise((r) => setTimeout(r, 700))
    expect(attn).toHaveLength(1)
    expect(rt(id).status).toBe('done')
    await c.call('viewing', { id })
    expect(rt(id).status).toBe('idle')
  })
  it('needs you: says what it wants, and refuses to press Enter on it', async () => {
    const { terminalId: id } = await claude(await space())
    await c.call('send', { id, text: 'ask me' })
    await until(() => attn.length === 1)
    expect(attn[0]).toMatchObject({ trigger: 'blocked', detail: 'wants to use Bash: npm test' })
    await expect(c.call('send', { id, text: 'y' })).rejects.toThrow(/waiting for your decision/)
  })
  it('errors notify; an Esc interrupt does not', async () => {
    const { terminalId: id } = await claude(await space())
    await c.call('send', { id, text: 'long task' })
    await until(() => rt(id).status === 'working')
    await c.call('write', { id, data: '\x1b' })
    await until(() => rt(id).status === 'idle')
    await new Promise((r) => setTimeout(r, 500))
    expect(attn).toHaveLength(0)
    await c.call('send', { id, text: 'fail now' })
    await until(() => attn.length === 1)
    expect(attn[0]!.trigger).toBe('error')
  })
  it('holds a prompt sent before Claude has started, instead of losing it', async () => {
    const r = await c.call('tab.create', { spaceId: await space(), kind: 'claude' })
    await c.call('send', { id: r.terminalId, text: 'early bird' })
    await until(async () => (await text(r.terminalId)).includes('PROMPT<early bird>'))
  })
  it('reads cost, context and limits', async () => {
    const { terminalId: id } = await claude(await space())
    await until(() => rt(id).meter.costUsd === 1.25)
    expect(rt(id).meter).toMatchObject({ model: 'Fake 1', contextPct: 42, fiveHourPct: 17, sevenDayPct: 8 })
  })
  it('sends queued prompts one per turn, holding while blocked or while you type', async () => {
    const { tabId, terminalId: id } = await claude(await space())
    await c.call('write', { id, data: 'draft' })
    await c.call('op', { ops: [{ op: 'tab.queue', id: tabId, queue: ['one', 'ask two', 'three'] }] })
    await new Promise((r) => setTimeout(r, 1300))
    expect(d.store.state.tabs[0]!.queue).toHaveLength(3)
    await c.call('write', { id, data: '\r' })
    await until(() => rt(id).status === 'blocked')
    expect(await text(id)).toContain('PROMPT<one>')
    await new Promise((r) => setTimeout(r, 1300))
    expect(d.store.state.tabs[0]!.queue).toEqual(['three'])
  })
  it('falls back to a shell when Claude quits, and forgets the session', async () => {
    const { terminalId: id } = await claude(await space())
    await c.call('send', { id, text: 'hi' })
    await until(() => d.store.state.terminals[id]!.sessionId)
    await until(() => rt(id).status === 'done')
    await c.call('write', { id, data: '\x03' })
    await until(() => d.store.state.terminals[id]!.kind === 'shell')
    expect(d.store.state.terminals[id]!.sessionId).toBeNull()
    await c.call('write', { id, data: 'echo back$((1+1))\r' })
    await until(async () => (await text(id)).includes('back2'))
  })
  it('shares tab names with Claude both ways: a rename here is typed as /rename once Claude is free, and /rename there renames the tab', async () => {
    const { tabId, terminalId: id } = await claude(await space())
    const tab = () => d.store.state.tabs.find((t) => t.id === tabId)!
    // Not while you have something typed; at once when the box is empty, even before the first prompt.
    await c.call('write', { id, data: 'half' })
    await c.call('op', { ops: [{ op: 'tab.rename', id: tabId, name: 'Billing fix' }] })
    await new Promise((r) => setTimeout(r, 900))
    expect(await text(id)).not.toContain('RENAMED<')
    await c.call('write', { id, data: '\x15' })
    await until(async () => (await text(id)).includes('RENAMED<Billing fix>'))
    expect(d.store.state.terminals[id]).toMatchObject({ claudeName: 'Billing fix' })
    // A rename is not a turn: no alert.
    await new Promise((r) => setTimeout(r, 700))
    expect(attn).toHaveLength(0)
    await c.call('send', { id, text: 'hello' })
    await until(() => attn.length === 1)
    // Renamed inside Claude, which leaves the terminal title alone: the tab follows within a few seconds.
    await c.call('write', { id, data: '/rename From Claude\r' })
    await until(() => tab().name === 'From Claude', 12000)
    await new Promise((r) => setTimeout(r, 900))
    expect((await text(id)).match(/RENAMED</g)).toHaveLength(2)
    expect(attn).toHaveLength(1)
    expect((await c.call('activity', {})).map((x) => [x.trigger, x.name])).toEqual([['done', 'Billing fix']])
  }, 30000)
  it('a prompt is data, not flags or shell', async () => {
    const { terminalId: id } = await claude(await space(), `--evil '$(touch ${home}/pwned)'`)
    await until(async () => (await text(id)).replace(/\n/g, '').includes('"--","--evil'))
    expect(existsSync(join(home, 'pwned'))).toBe(false)
  })
})

describe('nothing is left running', () => {
  const running = () => spawnSync('/usr/bin/pgrep', ['-f', home + '/bin/(claude|stubborn)'], { encoding: 'utf8' }).stdout.trim()
  const typed = async (cmd: string) => {
    const r = await c.call('tab.create', { spaceId: await space(), kind: 'shell' })
    await new Promise((x) => setTimeout(x, 400))
    await c.call('write', { id: r.terminalId, data: cmd + '\r' })
    await until(() => running() !== '')
    await new Promise((x) => setTimeout(x, 400))
    return r
  }
  it('after closing a tab where claude was typed', async () => {
    const r = await typed('claude')
    await c.call('tab.close', { ids: [r.tabId] })
    await until(() => running() === '', 5000)
  })
  it('after stopping the service', async () => {
    await typed('claude')
    await d.stop()
    expect(running()).toBe('')
  })
  it('even when the foreground program ignores hang-up and terminate', async () => {
    writeFileSync(join(home, 'bin/stubborn'), '#!/bin/sh\ntrap "" HUP TERM INT\nwhile :; do sleep 1; done\n', { mode: 0o755 })
    const r = await typed('stubborn')
    await c.call('tab.close', { ids: [r.tabId] })
    await until(() => running() === '', 6000)
    await typed('stubborn')
    await d.stop()
    expect(running()).toBe('')
  })
  it('ordinary background jobs end with the tab; nohup jobs are yours to keep', async () => {
    const r = await c.call('tab.create', { spaceId: await space(), kind: 'shell' }), up = (n: string) => spawnSync('/usr/bin/pgrep', ['-f', `sleep ${n}`]).status === 0
    await new Promise((x) => setTimeout(x, 400))
    await c.call('write', { id: r.terminalId, data: 'sleep 47.11 &\rnohup sleep 47.31 >/dev/null 2>&1 &\r' })
    try {
      await until(() => up('47.11') && up('47.31'))
      await c.call('tab.close', { ids: [r.tabId] })
      await until(() => !up('47.11'), 4000)
      await new Promise((x) => setTimeout(x, 2000))
      expect(up('47.31')).toBe(true)
    } finally { spawnSync('/usr/bin/pkill', ['-f', 'sleep 47.[13]1']) }
  })
  it('state is saved and a second stop is harmless', async () => {
    const r = await typed('claude')
    await c.call('op', { ops: [{ op: 'tab.rename', id: r.tabId, name: 'kept' }] })
    await Promise.all([d.stop(), d.stop()])
    expect(JSON.parse(readFileSync(join(home, 'data/state.json'), 'utf8')).tabs[0].name).toBe('kept')
  })
})
describe('claude typed in a terminal', () => {
  const shell = async () => { const r = await c.call('tab.create', { spaceId: await space(), kind: 'shell' }); await new Promise((x) => setTimeout(x, 400)); return r.terminalId }
  const type = (id: string, s: string) => c.call('write', { id, data: s + '\r' })
  const flat = async (id: string) => (await text(id)).replace(/\n/g, '')
  it('reports details and session, then resumes after a restart', async () => {
    const id = await shell()
    await type(id, 'claude --model haiku')
    await until(() => rt(id).status === 'idle')
    await c.call('send', { id, text: 'hello' })
    await until(() => attn.length === 1)
    expect(attn[0]).toMatchObject({ trigger: 'done', detail: 'Finished: hello' })
    await until(() => rt(id).meter.costUsd === 1.25)
    const sid = d.store.state.terminals[id]!.sessionId!
    c.close(); await d.stop(); await boot()
    await until(async () => d.terms.has(id) && (await flat(id)).includes(`"--resume","${sid}"`))
    // Leaving Claude falls back to a shell that still knows the function.
    await until(() => rt(id).status === 'idle')
    await type(id, '\x03'); await until(() => d.store.state.terminals[id]!.kind === 'shell')
    await new Promise((x) => setTimeout(x, 500)); await type(id, 'whence -w claude')
    await until(async () => (await flat(id)).includes('claude: function'))
  })
  it('loads your zsh files, history and ZDOTDIR exactly as a normal shell does', async () => {
    writeFileSync(join(home, '.zshenv'), 'export E1=env\n'); writeFileSync(join(home, '.zprofile'), `export PATH="${home}/bin:$PATH"\nexport E2=prof\n`)
    writeFileSync(join(home, '.zshrc'), 'PS1="$ "\nalias hi="echo aliased"\nE3=rc$ZDOTDIR\n'); writeFileSync(join(home, '.zlogin'), 'E4=login\n')
    const id = await shell()
    await type(id, 'print -r -- "<$E1 $E2 $E3 $E4 z=${ZDOTDIR-unset} h=$HISTFILE>"; hi')
    await until(async () => (await flat(id)).includes(`<env prof rc${home} login z=unset h=${home}/.zsh_history>`))
    await until(async () => (await text(id)).split('\n').includes('aliased'))
  })
  it('respects a custom ZDOTDIR', async () => {
    mkdirSync(join(home, 'zd')); writeFileSync(join(home, '.zshenv'), `export ZDOTDIR=${home}/zd\n`); writeFileSync(join(home, 'zd/.zshrc'), 'PS1="$ "\nCUSTOM=yes\n')
    const id = await shell()
    await type(id, 'print -r -- "<$CUSTOM h=$HISTFILE $+functions[claude]>"')
    await until(async () => (await flat(id)).includes(`<yes h=${home}/zd/.zsh_history 1>`))
  })
  it('leaves subcommands, explicit settings, print mode and your own function alone', async () => {
    writeFileSync(join(home, 'bin/claude'), '#!/bin/sh\necho "ARGS[$*]"\n')
    const id = await shell()
    await type(id, 'claude mcp list; claude -p hi; claude --settings mine x; claude --version; claude update; claude "fix mcp" -- --help')
    await until(async () => (await flat(id)).includes('fix mcp -- --help]'))
    const out = (await flat(id))
    for (const a of ['ARGS[mcp list]', 'ARGS[-p hi]', 'ARGS[--settings mine x]', 'ARGS[--version]', 'ARGS[update]']) expect(out).toContain(a)
    expect(out).toMatch(/ARGS\[--settings \S*claude-settings\.json fix mcp -- --help\]/)
    writeFileSync(join(home, '.zshrc'), 'PS1="$ "\nclaude() { echo MINE "$@"; }\n')
    const id2 = await shell()
    await type(id2, 'claude hello')
    await until(async () => (await flat(id2)).includes('MINE hello'))
  })
  it('passes exit codes and works when the settings file is missing', async () => {
    writeFileSync(join(home, 'bin/claude'), '#!/bin/sh\necho "ARGS[$*]"\nexit 7\n')
    const id = await shell()
    await type(id, 'rm -f "$AM_CLAUDE_SETTINGS"; claude hi; echo "code=$?"')
    await until(async () => (await flat(id)).includes('code=7'))
    expect(await flat(id)).toContain('ARGS[hi]')
  })
})
it('starter labels are added once and stay deleted after a restart', async () => {
  expect(d.store.state.labels).toHaveLength(23)
  await c.call('op', { ops: [{ op: 'label.delete', id: d.store.state.labels[0]!.id }] })
  c.close(); await d.stop(); await boot()
  expect(d.store.state.labels).toHaveLength(22)
})

describe('persistence', () => {
  it('restores layout, names, groups and labels, and resumes Claude without repeating the prompt', async () => {
    const s = await space(), a = await claude(s, 'first job'), b = await c.call('tab.create', { spaceId: s, kind: 'shell' })
    await until(() => rt(a.terminalId).status === 'done')
    const sid = d.store.state.terminals[a.terminalId]!.sessionId!
    await c.call('op', { ops: [
      { op: 'tab.rename', id: a.tabId, name: 'Mine' }, { op: 'label.save', label: { id: 'l', name: 'urgent', color: 'red', icon: '🔥', group: 'General' } },
      { op: 'tab.label', ids: [a.tabId], labelId: 'l', on: true }, { op: 'tab.update', ids: [b.tabId], patch: { color: '#123456' } },
      { op: 'group.create', id: 'g', tabIds: [a.tabId, b.tabId], name: 'Grp' }
    ] })
    c.close(); await d.stop(); await boot()
    expect(d.store.state.tabs.map((t) => [t.name, t.groupId, t.color, t.labelIds])).toEqual([['Mine', 'g', null, ['l']], [null, 'g', '#123456', []]])
    await until(async () => d.terms.has(a.terminalId) && (await text(a.terminalId)).includes('FAKE-CLAUDE'))
    const t = (await text(a.terminalId)).replace(/\n/g, '')
    expect(t).toContain(`"--resume","${sid}"`)
    expect(t).not.toContain('first job')
  })
  it('recovers from a corrupt state file using the backup', async () => {
    await space()
    d.store.flush(); d.store.flush()
    c.close(); await d.stop()
    writeFileSync(join(home, 'data/state.json'), '{broken')
    await boot()
    expect(d.store.state.spaces).toHaveLength(1)
  })
  it('stops cleanly even if its data folder is gone', async () => {
    const two = new Daemon({ dataDir: join(home, 'two'), socket: join(home, 'run/t.sock'), resources: resolve('resources'), env: env(), osNotify: false })
    await two.listen()
    rmSync(join(home, 'two'), { recursive: true })
    await two.stop()
  })
  it('a bad operation changes nothing', async () => {
    const s = await space()
    const before = JSON.stringify(d.store.state)
    await expect(c.call('op', { ops: [{ op: 'space.rename', id: s, name: 'x' }, { op: 'settings', patch: { fontSize: 999 } }] })).rejects.toThrow()
    expect(JSON.stringify(d.store.state)).toBe(before)
  })
  it('refuses to start twice on one socket', async () => {
    const two = new Daemon({ dataDir: join(home, 'two'), socket: sock(), resources: resolve('resources'), env: env(), osNotify: false })
    await expect(two.listen()).rejects.toThrow(/already running/)
  })
})

describe('hook script', () => {
  const run = (extra: NodeJS.ProcessEnv) => {
    const t = Date.now()
    const r = spawnSync('/bin/sh', [resolve('resources/am-hook.sh')], { input: '{"hook_event_name":"Stop"}', env: { PATH: process.env.PATH!, ...extra }, timeout: 8000 })
    return { ms: Date.now() - t, code: r.status, out: String(r.stdout) + String(r.stderr) }
  }
  it('is silent and quick with no daemon, a dead socket, or a hostile id', () => {
    for (const e of <NodeJS.ProcessEnv[]>[{}, { AM_TERMINAL_ID: 'a', AM_SOCKET: '/nope' }, { AM_TERMINAL_ID: 'a"b', AM_SOCKET: sock() }]) {
      const r = run(e)
      expect([r.code, r.out]).toEqual([0, ''])
      expect(r.ms).toBeLessThan(500)
    }
  })
  it('does not hang when the daemon accepts but never reads', async () => {
    const p = join(home, 'run/h.sock'), srv = createServer((s) => s.pause())
    await new Promise<void>((r) => srv.listen(p, r))
    const { execFile } = await import('node:child_process')
    const t = Date.now()
    await new Promise<void>((res) => { const k = execFile('/bin/sh', [resolve('resources/am-hook.sh')], { env: { PATH: process.env.PATH!, AM_TERMINAL_ID: 'a', AM_SOCKET: p } }, () => res()); k.stdin!.end('{}') })
    expect(Date.now() - t).toBeLessThan(2500)
    srv.close()
  })
})

describe('git', () => {
  const git = (...a: string[]) => execFileSync('git', ['-C', join(home, 'repo'), '-c', 'user.email=t@t', '-c', 'user.name=t', ...a])
  beforeEach(() => { git('init', '-q', '-b', 'main'); writeFileSync(join(home, 'repo/a.txt'), 'one\n'); git('add', '.'); git('commit', '-qm', 'x') })
  it('lists changes and diffs, including untracked and odd names', async () => {
    const path = join(home, 'repo')
    writeFileSync(join(path, 'a.txt'), 'two\n'); writeFileSync(join(path, '-odd name.txt'), 'new\n')
    const r = await c.call('git.status', { path })
    expect(r.files.map((f) => [f.path, f.status])).toEqual([['a.txt', 'M'], ['-odd name.txt', '?']])
    expect((await c.call('git.diff', { path, file: 'a.txt', staged: false, untracked: false })).diff).toContain('+two')
    expect((await c.call('git.diff', { path, file: '-odd name.txt', staged: false, untracked: true })).diff).toContain('+new')
  })
  it('creates a worktree space; refuses dirty and main; removal keeps the branch', async () => {
    const s = await space()
    await c.call('op', { ops: [{ op: 'settings', patch: { worktreeDir: join(home, 'wt') } }] })
    const w = await c.call('worktree.create', { spaceId: s, branch: 'feat/x' })
    expect(w.path).toBe(join(home, 'wt/repo/feat-x'))
    expect(d.store.state.spaces.find((x) => x.id === w.spaceId)!.parentSpaceId).toBe(s)
    writeFileSync(join(w.path, 'dirty'), '1')
    await expect(c.call('worktree.remove', { spaceId: w.spaceId })).rejects.toThrow(/uncommitted/)
    expect(d.store.state.spaces).toHaveLength(2)
    rmSync(join(w.path, 'dirty'))
    await expect(c.call('worktree.remove', { spaceId: s })).rejects.toThrow()
    await c.call('worktree.remove', { spaceId: w.spaceId })
    expect(existsSync(w.path)).toBe(false)
    expect(String(git('branch', '--list', 'feat/x'))).toContain('feat/x')
    await expect(c.call('worktree.create', { spaceId: s, branch: '--bad' })).rejects.toThrow()
  })
})

it('user hooks toggle preserves other settings and is fully reversible', async () => {
  const prev = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = join(home, 'cc')
  try {
    mkdirSync(join(home, 'cc'))
    const orig = { theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine' }] }] } }
    const f = join(home, 'cc/settings.json')
    writeFileSync(f, JSON.stringify(orig))
    await c.call('userHooks', { on: true }); await c.call('userHooks', { on: true })
    const on = JSON.parse(readFileSync(f, 'utf8'))
    expect(on.hooks.Stop).toHaveLength(2)
    expect(on.theme).toBe('dark')
    await c.call('userHooks', { on: false })
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual(orig)
  } finally { if (prev === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prev }
})
