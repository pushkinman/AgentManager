import { _electron, type ElectronApplication, type Page } from '@playwright/test'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DaemonClient } from '../../src/shared/client'

export class Rig {
  home = realpathSync(mkdtempSync('/tmp/ame-'))
  app!: ElectronApplication; page!: Page; c!: DaemonClient
  errors: string[] = []
  extra: Record<string, string> = {}
  constructor() {
    mkdirSync(join(this.home, 'bin')); mkdirSync(join(this.home, 'repo')); mkdirSync(join(this.home, 'am')); mkdirSync(join(this.home, 'other'))
    copyFileSync(resolve('tests/integration/fake-claude'), join(this.home, 'bin/claude'))
    writeFileSync(join(this.home, '.zprofile'), `export PATH="${this.home}/bin:$PATH"\n`)
    writeFileSync(join(this.home, '.zshrc'), 'PS1="$ "\n')
  }
  async launch() {
    const env: Record<string, string> = { HOME: this.home, USER: 'test', SHELL: '/bin/zsh', LANG: 'en_US.UTF-8', PATH: `${this.home}/bin:${process.env.PATH}`, TMPDIR: process.env.TMPDIR ?? '/tmp', AM_HOME: join(this.home, 'am'), ...this.extra }
    const exe = process.env.AM_APP
    this.app = await _electron.launch(exe ? { executablePath: exe, env } : { args: ['.'], env })
    this.page = await this.app.firstWindow()
    this.page.on('pageerror', (e) => this.errors.push(e.message))
    this.page.on('console', (m) => { if (m.type() === 'error') this.errors.push(m.text()) })
    await this.page.waitForSelector('.app')
    this.c = await DaemonClient.connect(join(this.home, 'am/run/amd.sock'), 'cli')
  }
  async space(dir = 'repo') { return (await this.c.call('space.create', { path: join(this.home, dir), empty: true })).spaceId }
  async tab(spaceId: string, name: string, kind: 'shell' | 'claude' = 'shell') {
    const r = await this.c.call('tab.create', { spaceId, kind, name })
    await this.page.waitForSelector(`[data-tab="${r.tabId}"]`)
    return r
  }
  state() { return this.c.call('snapshot', {}) }
  /** Quits the app only; the daemon stays. */
  async quit() { this.c.close(); await this.app.evaluate(({ app }) => { app.quit() }).catch(() => {}); await this.app.close().catch(() => {}) }
  async dispose() {
    // App first: while it runs, it restarts a daemon that goes away.
    await this.quit()
    try { const c = await DaemonClient.connect(join(this.home, 'am/run/amd.sock'), 'cli'); await c.call('shutdown', {}); c.close() } catch { /* gone */ }
    await new Promise((r) => setTimeout(r, 500))
    rmSync(this.home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  notes() { return this.app.evaluate(() => (globalThis as any).__notifications.map((n: any) => ({ title: n.title, body: n.body, terminalId: n.terminalId }))) as Promise<{ title: string; body: string; terminalId: string }[]> }
  clickNote(i: number) { return this.app.evaluate((_e, i) => (globalThis as any).__notifications[i].click(), i) }
}
