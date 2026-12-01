import * as pty from 'node-pty'
import { Terminal } from '@xterm/headless'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import type { TerminalMeta } from '../shared/model'
import { cleanEnv } from '../shared/env'
import { parseOsc7501, type OscReport } from '../shared/status'

export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

export interface LaunchContext { settingsFile: string; socket: string; binDir: string; env: NodeJS.ProcessEnv }

export function claudeArgs(meta: TerminalMeta, ctx: Pick<LaunchContext, 'settingsFile'>): string[] {
  const l = meta.launch, args = ['--settings', ctx.settingsFile]
  const resume = l.resume ?? meta.sessionId
  if (resume) { args.push('--resume', resume); if (l.fork) args.push('--fork-session') }
  if (l.model) args.push('--model', l.model)
  if (l.permissionMode && l.permissionMode !== 'default') args.push('--permission-mode', l.permissionMode)
  if (l.extraArgs) args.push(...l.extraArgs)
  // `--` so a prompt starting with a dash is never read as a flag.
  if (l.prompt && !meta.sessionId) args.push('--', l.prompt)
  return args
}

const signal = (pid: number, sig: NodeJS.Signals) => { try { process.kill(pid, sig) } catch { /* already gone */ } }
const running = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
/** A shell's descendants, and which of them must not outlive its tab: itself and its foreground group. */
function family(root: number): { all: number[]; must: number[] } {
  try {
    const rows = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,pgid=,tpgid='], { encoding: 'utf8', timeout: 3000 }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number))
    const all = [root]
    for (let i = 0; i < all.length; i++) for (const [pid, ppid] of rows) if (ppid === all[i] && pid !== all[i]) all.push(pid!)
    const front = rows.find(([pid]) => pid === root)?.[3] ?? 0
    return { all, must: all.filter((p) => p === root || (front > 1 && rows.find(([pid]) => pid === p)?.[2] === front)) }
  } catch (e) { console.error('could not list processes', e); return { all: [root], must: [root] } }
}

export interface TerminalEvents {
  out(id: string, data: string): void
  report(id: string, r: OscReport): void
  title(id: string, t: string): void
  cwd(id: string, p: string): void
  exit(id: string, code: number, signal: number): void
}

const TRACKED = [25, 1004, 1006, 1016]

export class Term {
  private proc: pty.IPty
  readonly screen: Terminal
  private ser = new SerializeAddon()
  private modes = new Map<number, boolean>()
  private pending = ''
  private flushTimer: NodeJS.Timeout | null = null
  alive = true
  lastOutput = Date.now()
  lastInput = 0

  constructor(readonly meta: TerminalMeta, ctx: LaunchContext, private ev: TerminalEvents,
    scrollback: number, private dark: () => boolean, public cols = 100, public rows = 30, before = '') {
    const shell = ctx.env.SHELL && existsSync(ctx.env.SHELL) ? ctx.env.SHELL : '/bin/zsh'
    const env = {
      ...cleanEnv(ctx.env), TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'AgentManager',
      LANG: ctx.env.LANG || 'en_US.UTF-8', AM_TERMINAL_ID: meta.id, AM_SOCKET: ctx.socket, AM_CLAUDE_SETTINGS: ctx.settingsFile
    } as Record<string, string>
    const zsh = basename(shell) === 'zsh' && existsSync(join(ctx.binDir, 'zsh', '.zshenv'))
    if (zsh) { if (env.ZDOTDIR) env.AM_USER_ZDOTDIR = env.ZDOTDIR; env.ZDOTDIR = join(ctx.binDir, 'zsh') }
    const cwd = existsSync(meta.cwd) ? meta.cwd : homedir()
    // After Claude exits the tab falls back to a normal shell instead of vanishing.
    const args = meta.kind === 'claude'
      ? ['-lic', `${['claude', ...claudeArgs(meta, ctx)].map(shq).join(' ')}; ${zsh ? 'ZDOTDIR=$AM_SHELL_DIR ' : ''}exec ${shq(shell)} -li`]
      : ['-li']
    this.screen = new Terminal({ cols, rows, scrollback, allowProposedApi: true })
    this.screen.loadAddon(this.ser)
    this.screen.loadAddon(new Unicode11Addon())
    this.screen.unicode.activeVersion = '11'
    // Earlier output goes in first, so it is simply further up in the scrollback.
    if (before) this.screen.write(before + '\x1b[0m\r\n\x1b[2m── earlier output ──\x1b[0m\r\n')
    this.proc = pty.spawn(shell, args, { cols, rows, cwd, env, name: 'xterm-256color' })
    this.hookParser()
    this.proc.onData((d) => { this.lastOutput = Date.now(); this.screen.write(d); this.queueOut(d) })
    this.proc.onExit(({ exitCode, signal: sig }) => {
      this.alive = false
      this.flushOut()
      // Let the parser finish so trailing status reports land before the exit.
      this.screen.write('', () => ev.exit(meta.id, exitCode, sig ?? 0))
    })
  }

  private hookParser() {
    const p = this.screen.parser, id = this.meta.id
    const reply = (s: string) => { if (this.alive) this.proc.write(s) }
    this.screen.onData(reply)
    p.registerOscHandler(7501, (d) => {
      if (d.startsWith('?')) reply('\x1b]7501;?\x1b\\')
      else { const r = parseOsc7501(d); if (r) this.ev.report(id, r) }
      return true
    })
    p.registerOscHandler(7, (d) => {
      const m = /^file:\/\/[^/]*(\/.*)$/.exec(d)
      if (m) try { this.ev.cwd(id, decodeURIComponent(m[1]!)) } catch { /* malformed */ }
      return true
    })
    const color = (code: number, dark: string, light: string) => p.registerOscHandler(code, (d) => {
      if (d !== '?') return false
      reply(`\x1b]${code};rgb:${this.dark() ? dark : light}\x1b\\`)
      return true
    })
    color(10, 'e0e0/e3e3/e8e8', '2020/2424/2c2c')
    color(11, '1414/1515/1717', 'ffff/ffff/ffff')
    color(12, 'e3e3/e4e4/e8e8', '2222/2323/2727')
    p.registerCsiHandler({ prefix: '>', final: 'q' }, () => { reply('\x1bP>|AgentManager 0.1\x1b\\'); return true })
    for (const final of ['h', 'l']) p.registerCsiHandler({ prefix: '?', final }, (ps) => {
      for (const n of ps) if (typeof n === 'number' && TRACKED.includes(n)) this.modes.set(n, final === 'h')
      return false
    })
    this.screen.onTitleChange((t) => this.ev.title(id, t))
  }

  private queueOut(d: string) {
    this.pending += d
    if (this.pending.length > 65536) this.flushOut()
    else if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flushOut(), 6)
  }
  private flushOut() {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
    if (!this.pending) return
    const d = this.pending
    this.pending = ''
    this.ev.out(this.meta.id, d)
  }

  /** Exact screen at this moment; output after the call is not part of it. */
  snapshot(cb: (data: string) => void, flushed?: () => void) {
    this.flushOut()
    flushed?.()
    this.screen.write('', () => {
      let data = this.ser.serialize()
      for (const [n, on] of this.modes) if (n === 25 ? !on : on) data += `\x1b[?${n}${on ? 'h' : 'l'}`
      cb(data)
    })
  }
  /** The screen and recent scrollback as text with colors; null while a full-screen program is showing. */
  screenText(): string | null {
    if (this.screen.buffer.active.type === 'alternate') return null
    return this.ser.serialize({ scrollback: 2000, excludeModes: true, excludeAltBuffer: true })
  }
  text(lines: number): string {
    const b = this.screen.buffer.active, out: string[] = []
    for (let i = Math.max(0, b.length - lines - this.rows); i < b.length; i++) out.push(b.getLine(i)?.translateToString(true) ?? '')
    while (out.length && !out[out.length - 1]) out.pop()
    return out.slice(-lines).join('\n')
  }
  write(d: string) { if (this.alive) { this.lastInput = Date.now(); this.proc.write(d) } }
  resize(cols: number, rows: number) {
    cols = Math.max(2, Math.min(1000, Math.floor(cols))); rows = Math.max(1, Math.min(500, Math.floor(rows)))
    if (cols === this.cols && rows === this.rows) return
    this.cols = cols; this.rows = rows
    this.screen.resize(cols, rows)
    if (this.alive) this.proc.resize(cols, rows)
  }
  get pid() { return this.proc.pid }
  bracketedPaste() { return this.screen.modes.bracketedPasteMode }
  get foreground() { try { return this.proc.process } catch { return '' } }
  pause() { if (this.alive) this.proc.pause() }
  resume() { if (this.alive) this.proc.resume() }
  private ending: Promise<void> | null = null
  /**
   * Ends the tab the way closing a terminal does: everything gets a hang-up. The shell and the
   * foreground program are forced if they stay; background jobs that ignore hang-up (nohup) are left alone.
   */
  kill(): Promise<void> {
    if (!this.alive) return Promise.resolve()
    return this.ending ??= (async () => {
      const { all, must } = family(this.proc.pid)
      for (const p of all) signal(p, 'SIGHUP')
      for (let i = 0; i < 30 && must.some(running); i++) await new Promise((r) => setTimeout(r, 50))
      for (const p of must) signal(p, 'SIGKILL')
    })()
  }
  dispose() { void this.kill(); setTimeout(() => this.screen.dispose(), 3000).unref() }
}
