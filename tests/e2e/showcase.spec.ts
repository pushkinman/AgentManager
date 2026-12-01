import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Rig } from './app'
test('design review screenshots', async () => {
  test.setTimeout(120000)
  const r = new Rig()
  const shot = (n: string) => r.page.screenshot({ path: `test-results/design-${n}.png`, scale: 'css' })
  try {
    const repo = join(r.home, 'repo'), git = (...x: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.email=t@t', '-c', 'user.name=t', ...x])
    git('init', '-q', '-b', 'main'); writeFileSync(join(repo, 'session.ts'), 'export const ttl = 60\n'); git('add', '.'); git('commit', '-qm', 'x'); writeFileSync(join(repo, 'session.ts'), 'export const ttl = 3600\nexport const sliding = true\n')
    await r.launch()
    await r.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 800))
    await shot('welcome')
    const s = await r.space(), o = await r.space('other')
    await r.c.call('op', { ops: [{ op: 'space.rename', id: s, name: 'storefront' }, { op: 'space.rename', id: o, name: 'docs-site' }] })
    await r.page.locator(`[data-space="${s}"]`).click()
    await shot('composer')
    const t: Record<string, { tabId: string; terminalId: string }> = {}
    for (const [k, n, kind, sp] of [['p', 'Scratch notes', 'shell', s], ['a', 'Login API', 'claude', s], ['b', 'Database schema', 'claude', s], ['c', 'Landing page', 'claude', s], ['d', 'Flaky checkout tests', 'claude', s], ['e', 'Server logs', 'shell', s], ['f', 'Rewrite quickstart', 'claude', o]] as const) t[k] = await r.tab(sp, n, kind)
    const lab = (id: string, name: string, color: string, icon: string) => ({ op: 'label.save' as const, label: { id, name, color, icon, group: 'General', colorId: null, iconStyle: null, symbol: null } })
    await r.c.call('op', { ops: [lab('u', 'urgent', 'red', '🔥'), lab('r', 'review', 'violet', '👀'), { op: 'tab.pin', ids: [t.p!.tabId], pinned: true }, { op: 'group.create', id: 'g', tabIds: [t.a!.tabId, t.b!.tabId], name: 'Backend', color: 'blue' }, { op: 'group.create', id: 'h', tabIds: [t.c!.tabId], name: 'Frontend', color: 'orange' }, { op: 'tab.label', ids: [t.a!.tabId], labelId: 'u', on: true }, { op: 'tab.label', ids: [t.c!.tabId], labelId: 'r', on: true }, { op: 'tab.update', ids: [t.d!.tabId], patch: { color: 'pink', icon: 'sym:bug' } }, { op: 'tab.update', ids: [t.c!.tabId], patch: { icon: '🎨' } }] })
    await r.page.locator(`[data-tab="${t.d!.tabId}"]`).click()
    await expect.poll(async () => (await r.state()).runtime[t.f!.terminalId]?.status).toBe('idle')
    for (const [k, p] of [['a', 'ask to run the tests'], ['b', 'design the tables'], ['c', 'long redesign'], ['d', 'long investigation'], ['f', 'rewrite it']] as const) await r.c.call('send', { id: t[k]!.terminalId, text: p })
    await r.page.waitForTimeout(2200)
    for (const theme of ['dark', 'light'] as const) {
      await r.c.call('op', { ops: [{ op: 'settings', patch: { theme } }] })
      await expect(r.page.locator('html')).toHaveAttribute('data-theme', theme)
      await r.page.waitForTimeout(300)
      await shot(`${theme}-main`)
      await r.page.keyboard.press('Meta+e'); await r.page.waitForTimeout(250); await shot(`${theme}-card`); await r.page.keyboard.press('Escape')
      await r.page.keyboard.press('Meta+Shift+p'); await r.page.waitForTimeout(250); await shot(`${theme}-palette`); await r.page.keyboard.press('Escape')
      await r.page.keyboard.press('Meta+i'); await r.page.waitForTimeout(250); await shot(`${theme}-inbox`); await r.page.keyboard.press('Escape')
      await r.page.keyboard.press('Meta+,'); await r.page.waitForTimeout(250); await shot(`${theme}-settings`)
      await r.page.getByRole('button', { name: 'Look' }).click(); await r.page.waitForTimeout(150); await shot(`${theme}-look`)
      if (theme === 'light') { await r.page.getByRole('radio', { name: 'Along the top' }).click() }
      await r.page.keyboard.press('Escape')
    }
    await r.page.waitForTimeout(300); await shot('light-top')
    await r.c.call('op', { ops: [{ op: 'settings', patch: { theme: 'dark' } }] })
    await r.page.keyboard.press('Meta+,'); await r.page.getByRole('button', { name: 'Look' }).click(); await r.page.getByRole('radio', { name: 'In the sidebar' }).click(); await r.page.keyboard.press('Escape')
    await r.page.keyboard.press('Meta+d'); await r.page.keyboard.press('Meta+Shift+g'); await r.page.waitForTimeout(900)
    await r.page.locator('.files button').first().click(); await r.page.waitForTimeout(500); await shot('dark-split-changes')
    await r.page.locator(`[data-tab="${t.a!.tabId}"]`).click({ button: 'right' }); await r.page.waitForTimeout(200); await shot('dark-menu'); await r.page.keyboard.press('Escape')
    await r.page.keyboard.press('Meta+n'); await r.page.waitForTimeout(300); await shot('dark-composer')
    expect(r.errors).toEqual([])
  } finally { await r.dispose() }
})
