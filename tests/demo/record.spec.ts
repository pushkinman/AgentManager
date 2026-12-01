import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Rig } from '../e2e/app'

// Records the landing page media: `pnpm build && pnpm demo`. Everything shown is made up.
const OUT = resolve('docs/media'), W = 1180, H = 780
let r: Rig, page: Page, t: Record<string, { tabId: string; terminalId: string }>, s1: string
const tab = (k: string) => page.locator(`[data-tab="${t[k]!.tabId}"]`)

/** Draws what the window server would: window buttons, and the pointer for clips. */
async function dress(pointer = false) {
  await page.evaluate((pointer) => {
    document.querySelectorAll('[data-demo]').forEach((e) => e.remove())
    ;['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { const d = document.createElement('div'); d.dataset.demo = ''; Object.assign(d.style, { position: 'fixed', left: `${18 + i * 20}px`, top: '19px', width: '12px', height: '12px', borderRadius: '50%', background: c, zIndex: '99' }); document.body.append(d) })
    if (!pointer) return
    const p = document.createElement('div'); p.dataset.demo = 'p'
    Object.assign(p.style, { position: 'fixed', width: '16px', height: '22px', zIndex: '9999', pointerEvents: 'none', left: '600px', top: '420px', transition: 'left .32s cubic-bezier(.3,.7,.2,1),top .32s cubic-bezier(.3,.7,.2,1)', background: '#fff', clipPath: 'polygon(0 0,0 82%,22% 62%,40% 100%,56% 93%,40% 57%,70% 57%)', filter: 'drop-shadow(0 1px 2px #000)' })
    document.body.append(p)
  }, pointer)
}
async function point(sel: string | { x: number; y: number }, nth = 0) {
  const b = typeof sel === 'string' ? await page.locator(sel).nth(nth).boundingBox() : { ...sel, width: 0, height: 0 }
  if (!b) throw new Error(`nothing at ${sel}`)
  const x = b.x + Math.min(b.width / 2, 120), y = b.y + b.height / 2
  await page.evaluate(([x, y]) => { const p = document.querySelector<HTMLElement>('[data-demo=p]'); if (p) { p.style.left = `${x}px`; p.style.top = `${y}px` } }, [x, y] as const)
  await page.waitForTimeout(380)
  return { x, y }
}
async function click(sel: string, o: { count?: number; button?: 'right' } = {}) { await point(sel); const { x, y } = await point(sel); await page.mouse.click(x, y, { clickCount: o.count ?? 1, button: o.button ?? 'left' }) }
const type = (s: string, d = 75) => page.keyboard.type(s, { delay: d })

/** A clip: frames with their real timing, then a palette-optimised GIF. */
async function clip(name: string, act: () => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), 'am-clip-')), frames: { f: string; at: number }[] = []
  let on = true
  const shoot = (async () => { while (on) { const f = join(dir, `${String(frames.length).padStart(4, '0')}.jpg`), at = Date.now(); await page.screenshot({ path: f, scale: 'css', type: 'jpeg', quality: 95 }); frames.push({ f, at }); await new Promise((x) => setTimeout(x, 25)) } })()
  await act(); await page.waitForTimeout(1300); on = false; await shoot
  const list = frames.map((x, i) => `file '${x.f}'\nduration ${(((frames[i + 1]?.at ?? x.at + 900) - x.at) / 1000).toFixed(3)}`).join('\n') + `\nfile '${frames.at(-1)!.f}'\n`
  writeFileSync(join(dir, 'l.txt'), list)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'l.txt'), '-vf', 'fps=12,scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', join(OUT, `${name}.gif`)])
  rmSync(dir, { recursive: true, force: true })
}
async function still(name: string, clipSel?: string, pad = 0) {
  await dress(); await page.waitForTimeout(250)
  const file = join(OUT, `${name}.png`)
  if (!clipSel) { await page.screenshot({ path: file, scale: 'device' }); return }
  const b = (await page.locator(clipSel).first().boundingBox())!
  await page.screenshot({ path: file, scale: 'device', clip: { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 } })
}
const theme = async (v: 'dark' | 'light') => { await r.c.call('op', { ops: [{ op: 'settings', patch: { theme: v } }] }); await expect(page.locator('html')).toHaveAttribute('data-theme', v); await page.waitForTimeout(350) }
const quiet = () => page.evaluate(() => document.querySelectorAll<HTMLElement>('.toast .ib').forEach((b) => b.click()))
/** Rounded corners and a soft shadow, on a transparent background. */
async function frameAll(names: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'am-frame-')), pick = r.app.waitForEvent('window')
  writeFileSync(join(dir, 'b.html'), '<body></body>')
  await r.app.evaluate(({ BrowserWindow }, f) => { const w = new BrowserWindow({ width: 1300, height: 860, transparent: true, frame: false, backgroundColor: '#00000000' }); void w.loadFile(f) }, join(dir, 'b.html'))
  const p = await pick
  for (const n of names) {
    copyFileSync(join(OUT, `${n}.png`), join(dir, `${n}.png`))
    const light = n.includes('light')
    writeFileSync(join(dir, 'b.html'), `<style>html,body{margin:0;background:transparent}div{padding:26px 34px 44px;display:inline-block}img{display:block;width:${W}px;border-radius:12px;box-shadow:0 0 0 1px ${light ? '#0000001f' : '#ffffff26'},0 18px 40px #0000004d,0 4px 10px #00000033}</style><div><img src="${n}.png"></div>`)
    await p.goto('file://' + join(dir, 'b.html')); await p.waitForFunction(() => document.images[0]!.complete)
    await p.locator('div').screenshot({ path: join(OUT, `${n}.png`), omitBackground: true, scale: 'device' })
  }
  await p.close(); rmSync(dir, { recursive: true, force: true })
}

test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true })
  r = new Rig(); copyFileSync(resolve('tests/demo/agent'), join(r.home, 'bin/claude'))
  writeFileSync(join(r.home, '.zshrc'), 'PS1="%F{cyan}%1~%f %F{8}❯%f "\n')
  for (const d of ['storefront', 'docs-site']) { const p = join(r.home, d), git = (...x: string[]) => execFileSync('git', ['-C', p, '-c', 'user.email=demo@example.com', '-c', 'user.name=Demo', ...x]); mkdirSync(join(p, 'src/checkout'), { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main', p]); writeFileSync(join(p, 'src/checkout/totals.ts'), "import { api } from '../api'\n\nexport async function submit(cart: Cart) {\n  refreshTotals(cart)\n  return api.post('/orders', cart)\n}\n"); writeFileSync(join(p, 'src/session.ts'), 'export const ttl = 60\n'); git('add', '.'); git('commit', '-qm', 'start'); if (d === 'storefront') { writeFileSync(join(p, 'src/checkout/totals.ts'), "import { api } from '../api'\n\nexport async function submit(cart: Cart) {\n  await refreshTotals(cart)\n  return api.post('/orders', cart)\n}\n"); writeFileSync(join(p, 'src/session.ts'), 'export const ttl = 60 * 60\nexport const sliding = true\n') } }
  await r.launch(); page = r.page
  await r.app.evaluate(({ BrowserWindow }, [w, h]) => { BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!) }, [W, H])
  s1 = await r.space('storefront'); const s2 = await r.space('docs-site'); t = {}
  for (const [k, n, kind, sp] of [['logs', 'Server logs', 'shell', s1], ['login', 'Login API', 'claude', s1], ['schema', 'Database schema', 'claude', s1], ['landing', 'Landing page', 'claude', s1], ['flaky', 'Flaky checkout test', 'claude', s1], ['docs', 'Rewrite quickstart', 'claude', s2]] as const) t[k] = await r.tab(sp, n, kind)
  await r.c.call('op', { ops: [{ op: 'tab.pin', ids: [t.logs!.tabId], pinned: true }, { op: 'group.create', id: 'g', tabIds: [t.login!.tabId, t.schema!.tabId], name: 'Backend', color: 'blue' }, { op: 'group.create', id: 'h', tabIds: [t.landing!.tabId], name: 'Frontend', color: 'orange' }, { op: 'tab.update', ids: [t.flaky!.tabId], patch: { color: 'pink', icon: '🐛' } }, { op: 'tab.update', ids: [t.landing!.tabId], patch: { icon: '🎨' } }] })
  for (const [k, n] of [['login', 'Awaiting review'], ['schema', 'Ready to merge']] as const) { const st = (await r.state()).state; await r.c.call('op', { ops: [{ op: 'tab.label', ids: [t[k]!.tabId], labelId: st.labels.find((l) => l.name === n)!.id, on: true }] }) }
  await tab('flaky').click()
  for (const k of ['login', 'schema', 'landing', 'flaky', 'docs']) await expect.poll(async () => (await r.state()).runtime[t[k]!.terminalId]?.status).toBe('idle')
})
test.afterAll(async () => { await r.dispose() })

test('record', async () => {
  test.setTimeout(170000)
  const send = (k: string, text: string) => r.c.call('send', { id: t[k]!.terminalId, text })
  await theme('dark'); await dress(true)
  // 1. Several agents at once; one needs you; jump straight to it.
  await send('landing', 'landing page headline'); await send('docs', 'shorten the docs quickstart')
  await clip('attention', async () => {
    await page.locator('.xterm-helper-textarea').first().focus(); await type('find why the checkout test is flaky', 38); await page.keyboard.press('Enter')
    await page.waitForTimeout(1300); await send('schema', 'schema for orders'); await page.waitForTimeout(700); await send('login', 'login sessions expire too soon')
    await expect(page.locator('.waiting.hot')).toBeVisible({ timeout: 15000 }); await page.waitForTimeout(1500)
    await click('.waiting .wrow'); await page.waitForTimeout(1700)
  })
  // 2. Labels by keyboard, then a color.
  await quiet(); await tab('flaky').click(); await dress(true)
  await clip('labels', async () => {
    await page.waitForTimeout(400); await page.keyboard.press('Meta+l'); await page.waitForTimeout(900); await type('hotf', 130); await page.waitForTimeout(500); await page.keyboard.press('Enter'); await page.waitForTimeout(800)
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(600); await page.keyboard.press('3'); await page.waitForTimeout(900); await page.keyboard.press('2'); await page.waitForTimeout(1000); await page.keyboard.press('Escape'); await page.waitForTimeout(500)
    await page.keyboard.press('Meta+e'); await page.waitForTimeout(700); await click('.card .sw[aria-label=Teal]'); await page.waitForTimeout(700); await page.keyboard.press('Escape'); await page.waitForTimeout(600)
  })
  await r.c.call('op', { ops: [{ op: 'tab.clearLabels', ids: [t.flaky!.tabId] }, { op: 'tab.update', ids: [t.flaky!.tabId], patch: { color: 'pink' } }] })
  // 3. Rename by double-click, then everything else in the edit card.
  await dress(true)
  await clip('edit', async () => {
    const at = await point(`[data-tab="${t.landing!.tabId}"] .name`); await page.mouse.click(at.x, at.y); await page.waitForTimeout(120); await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 }); await page.waitForTimeout(700); await type(' v2', 110); await page.waitForTimeout(350); await page.keyboard.press('Enter'); await page.waitForTimeout(700)
    await click('[data-title]'); await page.waitForTimeout(800); await click('.card textarea'); await type('check it on a small screen', 55); await page.waitForTimeout(700); await click('.card .sw[aria-label=Teal]'); await page.waitForTimeout(700); await click('.card .pills .lab.pick[aria-label="To do"]'); await page.waitForTimeout(900); await page.keyboard.press('Escape')
  })
  await r.c.call('op', { ops: [{ op: 'tab.rename', id: t.landing!.tabId, name: 'Landing page' }, { op: 'tab.update', ids: [t.landing!.tabId], patch: { note: 'check it on a small screen' } }] })
  // Several at once: a whole group and one more tab, then one color for all.
  await dress(true)
  await clip('select', async () => {
    await page.waitForTimeout(300); await page.keyboard.down('Meta'); await click('.gchip >> nth=0'); await page.waitForTimeout(800); await click(`[data-tab="${t.landing!.tabId}"] .name`); await page.keyboard.up('Meta'); await page.waitForTimeout(900)
    await click('.selacts button >> nth=0'); await page.waitForTimeout(800); await click('.card .sw[aria-label=Purple]'); await page.waitForTimeout(900); await click('.card .pills:not(.assigned) .lab.pick[aria-label=Reviewing]'); await page.waitForTimeout(900); await page.keyboard.press('Escape'); await page.waitForTimeout(700)
  })
  await r.c.call('op', { ops: [{ op: 'tab.update', ids: [t.login!.tabId, t.schema!.tabId, t.landing!.tabId], patch: { color: null } }, ...['login', 'schema', 'landing'].map((k) => ({ op: 'tab.clearLabels' as const, ids: [t[k]!.tabId] }))] })
  for (const [k, n] of [['login', 'Awaiting review'], ['schema', 'Ready to merge'], ['landing', 'To do']] as const) { const st = (await r.state()).state; await r.c.call('op', { ops: [{ op: 'tab.label', ids: [t[k]!.tabId], labelId: st.labels.find((l) => l.name === n)!.id, on: true }] }) }
  await page.locator('.selbar .ib').click(); await tab('flaky').click()
  // 4. Closing a tab by mistake, and quitting without stopping anything.
  await dress(true)
  await clip('reopen', async () => { await tab('landing').hover(); await page.waitForTimeout(400); await r.c.call('tab.close', { ids: [t.landing!.tabId] }); await page.waitForTimeout(1300); await page.keyboard.press('Meta+Shift+t'); await page.waitForTimeout(900) })
  // Stills.
  const nap = () => page.waitForTimeout(400)
  await quiet(); await tab('flaky').click(); await page.mouse.move(700, 500)
  for (const th of ['dark', 'light'] as const) { await theme(th); await quiet(); await still(`main-${th}`) }
  const blur = () => page.evaluate(() => (document.activeElement as HTMLElement)?.blur())
  await tab('schema').click(); await page.keyboard.press('Meta+e'); await nap(); await blur(); await still('card-light', '.card'); await page.keyboard.press('Escape')
  await page.keyboard.press('Meta+Shift+p'); await page.getByLabel('Search commands').fill('manage labels'); await page.keyboard.press('Enter'); await nap(); await blur(); await still('labels-light', '.modal'); await page.keyboard.press('Escape'); await tab('flaky').click()
  await page.keyboard.press('Meta+Shift+p'); await page.getByLabel('Search commands').fill('tab'); await nap(); await still('palette', '.modal'); await page.keyboard.press('Escape')
  await theme('dark'); await page.keyboard.press('Meta+i'); await nap(); await still('inbox', '.modal'); await page.keyboard.press('Escape')
  await page.keyboard.press('Meta+,'); await page.getByRole('button', { name: 'Alerts' }).click(); await nap(); await page.evaluate(() => (document.activeElement as HTMLElement)?.blur()); await still('alerts', '.modal')
  await r.c.call('data.backup', {}); await page.getByRole('button', { name: 'Data', exact: true }).click(); await nap()
  // The demo keeps its files in a temporary folder; show the place the app really uses.
  await page.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue!.includes('/tmp/')) n.nodeValue = n.nodeValue!.replace(/\/\S*\/mirror/, '~/.agentmanager/backups'); (document.activeElement as HTMLElement)?.blur() })
  await still('data', '.modal'); await page.keyboard.press('Escape')
  await page.keyboard.press('Meta+d'); await page.waitForTimeout(1100); await page.locator('.xterm-helper-textarea').nth(1).focus(); await page.keyboard.type('git status --short'); await page.keyboard.press('Enter'); await nap(); await page.keyboard.press('Meta+Shift+g'); await expect(page.locator('.files button').first()).toBeVisible(); await page.locator('.files button').first().click(); await page.waitForTimeout(700); await quiet(); await still('changes-dark')
  await frameAll(['main-dark', 'main-light', 'changes-dark'])
})
