import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { Rig } from './app'

// Needs two packaged builds: AM_APP_OLD and AM_APP_NEW (the newer version), as .app paths.
const OLD = process.env.AM_APP_OLD, NEW = process.env.AM_APP_NEW
test.skip(!OLD || !NEW, 'needs two packaged builds')
const ver = (a: string) => execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(a, 'Contents/Info.plist')], { encoding: 'utf8' }).trim()
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const pub = publicKey.export({ type: 'spki', format: 'pem' }) as string, pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
let r: Rig, srv: Server, rel: string, target: string, hits: string[]
test.beforeEach(async () => {
  r = new Rig(); hits = []
  rel = join(r.home, 'rel'); target = join(r.home, 'Apps/AgentManager.app')
  mkdirSync(rel); mkdirSync(join(r.home, 'Apps'))
  execFileSync('/usr/bin/ditto', [OLD!, target])
  const v = ver(NEW!)
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', NEW!, join(rel, `AgentManager-${v}-arm64.zip`)])
  writeFileSync(join(rel, 'notes.md'), '- Something better')
  execFileSync('node', ['scripts/manifest.mjs', rel, v, join(rel, 'notes.md')], { env: { ...process.env, UPDATE_SIGNING_KEY: pem, UPDATE_PUBLIC_KEY: pub } })
  srv = createServer((q, s) => { hits.push(q.url!); const f = join(rel, q.url!.slice(1)); if (existsSync(f)) s.end(readFileSync(f)); else { s.statusCode = 404; s.end() } })
  await new Promise<void>((x) => srv.listen(0, '127.0.0.1', x))
  process.env.AM_APP = join(target, 'Contents/MacOS/AgentManager')
  r.extra = { AM_UPDATE_FEED: `http://127.0.0.1:${(srv.address() as { port: number }).port}/latest.json`, AM_UPDATE_KEY: pub }
})
test.afterEach(async () => {
  // The reopened app is not Playwright's child, so it is ended by its unique path.
  try { execFileSync('/usr/bin/pkill', ['-f', `${target}/Contents/MacOS/AgentManager$`]) } catch { /* not running */ }
  await new Promise((x) => setTimeout(x, 800))
  await r.dispose(); srv.close()
})
const info = () => r.page.evaluate(() => window.am.update())

test('finds, verifies and installs an update; the program in a tab keeps running', async () => {
  await r.launch()
  const sp = await r.space(), t = await r.tab(sp, 'Survivor')
  await r.c.call('write', { id: t.terminalId, data: 'X=alive; echo pid-$$\r' })
  await expect.poll(async () => (await r.c.call('read', { id: t.terminalId })).text).toMatch(/pid-\d+/)
  await expect(r.page.locator('.upd')).toContainText(`Version ${ver(NEW!)} is ready`, { timeout: 30000 })
  await r.page.screenshot({ path: 'test-results/update-ready.png' })
  await r.page.keyboard.press('Meta+,'); await r.page.getByRole('button', { name: 'Updates' }).click()
  await expect(r.page.locator('.notes')).toHaveText('- Something better')
  await r.page.screenshot({ path: 'test-results/update-settings.png' })
  r.c.close()
  const gone = new Promise((x) => r.app.process().once('exit', x))
  await r.page.getByRole('button', { name: 'Restart to update' }).click().catch(() => {})
  await gone
  // The bundle is briefly absent between the helper's two renames.
  await expect.poll(() => { try { return ver(target) } catch { return '' } }, { timeout: 30000 }).toBe(ver(NEW!))
  const running = () => { try { return execFileSync('/usr/bin/pgrep', ['-f', `${target}/Contents/MacOS/AgentManager$`], { encoding: 'utf8' }).trim() } catch { return '' } }
  await expect.poll(running, { timeout: 20000 }).not.toBe('')
  await expect.poll(() => readFileSync(join(r.home, 'am/updates/update.log'), 'utf8')).toContain('done')
  console.log('LOG', readFileSync(join(r.home, 'am/updates/update.log'), 'utf8').trim().replace(/\n/g, ' | '))
  expect(readdirSync(join(r.home, 'am/updates/previous'))).toHaveLength(1)
  expect(readdirSync(join(r.home, 'Apps'))).toEqual(['AgentManager.app'])
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', target])
  // Same shell, same variable, and the old service can still open new tabs from the new bundle.
  const { DaemonClient } = await import('../../src/shared/client')
  r.c = await DaemonClient.connect(join(r.home, 'am/run/amd.sock'), 'cli')
  expect(r.c.version).toBe(ver(OLD!))
  await r.c.call('write', { id: t.terminalId, data: 'echo "$X-again"\r' })
  await expect.poll(async () => (await r.c.call('read', { id: t.terminalId })).text).toContain('alive-again')
  const n = await r.c.call('tab.create', { spaceId: sp, kind: 'shell' })
  await r.c.call('write', { id: n.terminalId, data: 'echo new$((1+1))\r' })
  await expect.poll(async () => (await r.c.call('read', { id: n.terminalId })).text).toContain('new2')
})
test('refuses a tampered download', async () => {
  appendFileSync(join(rel, `AgentManager-${ver(NEW!)}-arm64.zip`), 'x')
  await r.launch()
  await expect.poll(async () => (await info()).state, { timeout: 30000 }).toMatchObject({ kind: 'error', message: 'Download is larger than expected' })
  expect(ver(target)).toBe(ver(OLD!))
  expect(readdirSync(join(r.home, 'am/updates')).filter((f) => /part|staged/.test(f))).toEqual([])
})
test('refuses a release signed by someone else, and downloads nothing', async () => {
  const other = generateKeyPairSync('ed25519')
  r.extra.AM_UPDATE_KEY = other.publicKey.export({ type: 'spki', format: 'pem' }) as string
  await r.launch()
  await expect.poll(async () => (await info()).state, { timeout: 15000 }).toMatchObject({ kind: 'error', message: 'Update signature does not match' })
  expect(hits.every((h) => h === '/latest.json')).toBe(true)
})
test('no release yet is not an error; an older release is ignored', async () => {
  writeFileSync(join(rel, 'latest.json.bak'), readFileSync(join(rel, 'latest.json'))); execFileSync('rm', [join(rel, 'latest.json')])
  await r.launch()
  await expect.poll(async () => (await info()).state, { timeout: 15000 }).toMatchObject({ kind: 'idle', checkedAt: expect.any(Number) })
  expect((await info()).version).toBe(ver(OLD!))
})
