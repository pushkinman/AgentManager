import { app, net, powerMonitor } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, copyFileSync, createWriteStream, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { dirname, join } from 'node:path'
import { BUNDLE_ID, FEED, fileUrl, newer, openManifest, type Manifest, type UpdateState } from '../shared/update'
import { UPDATE_PUBLIC_KEY } from './updateKey'

const run = (cmd: string, args: string[]) => new Promise<string>((res, rej) => execFile(cmd, args, { timeout: 120_000 }, (e, out, err) => (e ? rej(new Error(err.trim() || e.message)) : res(out.trim()))))

interface Saved { auto: boolean; lastVersion: string | null; notes: Record<string, string> }

/** Checks GitHub releases, downloads and verifies in the background, and installs only when asked. */
export class Updater {
  state: UpdateState = { kind: 'idle', checkedAt: null }
  private saved: Saved
  private dir: string
  private staged: { m: Manifest; app: string } | null = null
  private busy = false
  private feed = FEED
  private key = UPDATE_PUBLIC_KEY
  private test = !!process.env.AM_HOME
  constructor(private dataDir: string, private resources: string, private changed: () => void) {
    this.dir = join(dataDir, 'updates')
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    this.saved = { auto: true, lastVersion: null, notes: {} }
    try { Object.assign(this.saved, JSON.parse(readFileSync(join(this.dir, 'updater.json'), 'utf8'))) } catch { /* first run */ }
    // Only an isolated test instance, talking to this machine, may use another feed or key.
    const f = process.env.AM_UPDATE_FEED
    if (this.test && f && process.env.AM_UPDATE_KEY && new URL(f).hostname === '127.0.0.1') { this.feed = f; this.key = process.env.AM_UPDATE_KEY }
    else if (this.test) this.set({ kind: 'off', reason: 'Updates are off in test instances.' })
    if (!app.isPackaged) this.set({ kind: 'off', reason: 'Updates are off in development builds.' })
    else if (!this.key) this.set({ kind: 'off', reason: 'This build has no update key.' })
  }
  get auto() { return this.saved.auto }
  setAuto(v: boolean) { this.saved.auto = v; this.save(); this.changed() }
  private save() { writeFileSync(join(this.dir, 'updater.json'), JSON.stringify(this.saved)) }
  private set(s: UpdateState) { this.state = s; this.changed() }

  /** Returns what changed if this is the first run after an update. */
  start(): { version: string; notes: string } | null {
    const v = app.getVersion(), was = this.saved.lastVersion
    if (was !== v) { this.saved.lastVersion = v; this.save() }
    if (this.state.kind !== 'off') {
      for (const f of readdirSync(this.dir)) if (f.endsWith('.part') || f.startsWith('staged-')) rmSync(join(this.dir, f), { recursive: true, force: true })
      const tick = () => { if (this.saved.auto) void this.check() }
      setTimeout(tick, this.test ? 500 : 15_000)
      setInterval(tick, 4 * 3600_000)
      powerMonitor.on('resume', () => setTimeout(tick, 30_000))
    }
    return was && was !== v && newer(v, was) ? { version: v, notes: this.saved.notes[v] ?? '' } : null
  }

  private async get(url: string): Promise<Response> {
    const r = await net.fetch(url, { credentials: 'omit', cache: 'no-store', headers: { 'user-agent': 'AgentManager-Updater' }, redirect: 'follow' })
    if (!this.test && r.url && !r.url.startsWith('https://')) throw new Error('Update server did not use https')
    return r as unknown as Response
  }

  async check(): Promise<void> {
    if (this.busy || this.state.kind === 'off' || this.state.kind === 'ready') return
    this.busy = true
    this.set({ kind: 'checking' })
    try {
      const r = await this.get(this.feed)
      // No release has been published yet.
      if (r.status === 404) return this.set({ kind: 'idle', checkedAt: Date.now() })
      if (!r.ok) throw new Error(`Update server answered ${r.status}`)
      const m = openManifest(await r.text(), this.key, process.arch)
      if (!newer(m.version, app.getVersion())) return this.set({ kind: 'idle', checkedAt: Date.now() })
      await this.download(m)
    } catch (e) {
      this.set({ kind: 'error', message: e instanceof Error ? e.message : String(e), checkedAt: Date.now() })
    } finally { this.busy = false }
  }

  private async download(m: Manifest) {
    this.set({ kind: 'downloading', version: m.version, pct: 0 })
    const part = join(this.dir, `${m.file}.part`), stage = join(this.dir, `staged-${m.version}`)
    rmSync(stage, { recursive: true, force: true })
    try {
      const r = await this.get(fileUrl(this.feed, m))
      if (!r.ok || !r.body) throw new Error(`Download failed (${r.status})`)
      const out = createWriteStream(part, { mode: 0o600 }), hash = createHash('sha256')
      let got = 0, shown = 0
      try {
        for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
          got += chunk.length
          if (got > m.size) throw new Error('Download is larger than expected')
          hash.update(chunk)
          if (!out.write(chunk)) await once(out, 'drain')
          const pct = Math.floor((got / m.size) * 100)
          if (pct >= shown + 2) { shown = pct; this.set({ kind: 'downloading', version: m.version, pct }) }
        }
      } finally { out.end(); await once(out, 'close') }
      if (got !== m.size || hash.digest('hex') !== m.sha256) throw new Error('Download does not match the signed checksum')
      mkdirSync(stage, { mode: 0o700 })
      await run('/usr/bin/ditto', ['-xk', part, stage])
      await this.inspect(join(stage, 'AgentManager.app'), m.version)
      this.staged = { m, app: join(stage, 'AgentManager.app') }
      this.saved.notes = { [m.version]: m.notes }
      this.save()
      const why = this.cannotInstall()
      this.set(why ? { kind: 'blocked', version: m.version, reason: why } : { kind: 'ready', version: m.version, notes: m.notes })
    } catch (e) { rmSync(stage, { recursive: true, force: true }); throw e } finally { rmSync(part, { force: true }) }
  }
  private async inspect(bundle: string, version: string) {
    const plist = join(bundle, 'Contents/Info.plist')
    if (!existsSync(plist)) throw new Error('Update does not contain the app')
    const val = (k: string) => run('/usr/bin/plutil', ['-extract', k, 'raw', '-o', '-', plist])
    if ((await val('CFBundleIdentifier')) !== BUNDLE_ID) throw new Error('Update is a different app')
    if ((await val('CFBundleShortVersionString')) !== version) throw new Error('Update version does not match')
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle])
  }

  private bundle() { return dirname(dirname(dirname(app.getPath('exe')))) }
  private cannotInstall(): string | null {
    const b = this.bundle()
    if (!b.endsWith('.app')) return 'The app is not running from an app bundle.'
    if (b.includes('/AppTranslocation/') || b.startsWith('/Volumes/')) return 'Move AgentManager to your Applications folder first, then reopen it.'
    try { accessSync(b, constants.W_OK); accessSync(dirname(b), constants.W_OK) } catch { return `No permission to replace ${b}.` }
    return null
  }

  /** Hands over to a helper that swaps the bundle once this process has exited. */
  async install(quit: () => void): Promise<void> {
    const s = this.staged
    if (!s || this.state.kind !== 'ready') throw new Error('No update is ready')
    const why = this.cannotInstall()
    if (why) return this.set({ kind: 'blocked', version: s.m.version, reason: why })
    await this.inspect(s.app, s.m.version)
    // A copy outside the bundle, because the bundle is what gets replaced.
    const helper = join(this.dir, 'am-update.sh')
    copyFileSync(join(this.resources, 'am-update.sh'), helper)
    chmodSync(helper, 0o700)
    const env: Record<string, string> = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: process.env.HOME ?? '' }
    if (this.test) for (const k of ['AM_HOME', 'SHELL', 'USER']) if (process.env[k]) env[k] = process.env[k]!
    spawn('/bin/sh', [helper, String(process.pid), this.bundle(), s.app, join(this.dir, 'previous'), join(this.dir, 'update.log')], { detached: true, stdio: 'ignore', cwd: '/', env }).unref()
    quit()
  }
}
