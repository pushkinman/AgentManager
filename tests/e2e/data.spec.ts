import { expect, test } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Rig } from './app'
let r: Rig, sp: string
test.beforeEach(async () => { r = new Rig(); await r.launch(); sp = await r.space() })
test.afterEach(async () => { const e = r.errors; await r.dispose(); expect(e).toEqual([]) })
const names = async () => (await r.state()).state.tabs.map((t) => t.name).sort()
const openData = async () => { await r.page.keyboard.press('Meta+,'); await r.page.getByRole('button', { name: 'Data', exact: true }).click(); await expect(r.page.getByText('Everything is saved')).toBeVisible() }
const dialogs = (file: string) => r.app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as never; dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as never }, file)

test('export, lose everything, import it back; then add it a second time', async () => {
  const a = await r.tab(sp, 'Alpha'); await r.tab(sp, 'Beta')
  await r.c.call('op', { ops: [{ op: 'tab.update', ids: [a.tabId], patch: { icon: '🦊', color: 'teal', note: 'hi' } }] })
  const f = join(r.home, 'mine.agentmanager'); await dialogs(f)
  await openData(); await r.page.getByRole('button', { name: 'Export…' }).click()
  await expect(r.page.locator('.toast')).toContainText('Exported and checked'); expect(existsSync(f)).toBe(true)
  await r.page.screenshot({ path: 'test-results/data.png' })
  await r.page.keyboard.press('Escape'); await r.c.call('space.close', { id: sp }); await r.c.call('closed.delete', { ids: (await r.c.call('closed.list', {})).map((c) => c.id) })
  expect(await names()).toEqual([])
  await openData(); await r.page.getByRole('button', { name: 'Import…' }).click()
  const d = r.page.getByRole('dialog', { name: 'Import this file?' }); await expect(d).toContainText('1 space, 2 tabs, 23 labels')
  await r.page.screenshot({ path: 'test-results/import.png' })
  await d.getByRole('button', { name: 'Cancel' }).click(); expect(await names()).toEqual([])
  await openData(); await r.page.getByRole('button', { name: 'Import…' }).click(); await d.getByRole('button', { name: 'Replace everything' }).click()
  await expect.poll(names).toEqual(['Alpha', 'Beta']); expect((await r.state()).state.tabs.find((t) => t.name === 'Alpha')).toMatchObject({ icon: '🦊', color: 'teal', note: 'hi' })
  await r.page.getByRole('button', { name: 'Import…' }).click(); await d.getByRole('button', { name: 'Add to what is here' }).click(); await expect.poll(names).toEqual(['Alpha', 'Alpha', 'Beta', 'Beta'])
})
test('a bad import explains itself and changes nothing', async () => {
  await r.tab(sp, 'Alpha'); await dialogs(join(r.home, 'repo')); await openData(); await r.page.getByRole('button', { name: 'Import…' }).click()
  await expect(r.page.locator('.toast')).toContainText('not an AgentManager export'); expect(await names()).toEqual(['Alpha'])
})
test('back up, change things, go back, and undo going back', async () => {
  const a = await r.tab(sp, 'Alpha'); await openData(); await r.page.getByRole('button', { name: 'Back up now' }).click()
  const row = r.page.getByRole('list', { name: 'Backups' }).getByRole('listitem').filter({ hasText: 'Made by you' }); await expect(row).toBeVisible()
  await r.c.call('op', { ops: [{ op: 'tab.rename', id: a.tabId, name: 'Changed' }] }); await r.tab(sp, 'Extra')
  await row.getByRole('button', { name: 'Restore…' }).click(); await r.page.getByRole('dialog', { name: 'Go back to this backup?' }).getByRole('button', { name: 'Restore' }).click(); await expect.poll(names).toEqual(['Alpha'])
  const back = r.page.getByRole('list', { name: 'Backups' }).getByRole('listitem').filter({ hasText: 'Before a restore' }); await back.getByRole('button', { name: 'Restore…' }).click(); await r.page.getByRole('dialog', { name: 'Go back to this backup?' }).getByRole('button', { name: 'Restore' }).click(); await expect.poll(names).toEqual(['Changed', 'Extra'])
})
test('reopen a closed tab with the keyboard and from the list', async () => {
  const a = await r.tab(sp, 'Alpha'), b = await r.tab(sp, 'Beta'); await r.c.call('tab.close', { ids: [a.tabId] }); await r.c.call('tab.close', { ids: [b.tabId] })
  await r.page.keyboard.press('Meta+Shift+t'); await expect.poll(names).toEqual(['Beta']); await expect(r.page.locator(`[data-tab="${b.tabId}"]`)).toHaveAttribute('aria-selected', 'true')
  await r.page.keyboard.press('Meta+Shift+a'); const ar = r.page.getByRole('dialog', { name: 'Archive' }); await ar.getByRole('list', { name: 'Archived tabs' }).getByText('Alpha').click()
  await ar.getByRole('button', { name: 'Restore', exact: true }).click(); await expect.poll(names).toEqual(['Alpha', 'Beta']); await expect(ar).toHaveCount(0)
})
test('view choices survive the browser cache being wiped', async () => {
  const a = await r.tab(sp, 'Alpha'), b = await r.tab(sp, 'Beta'); await r.page.locator(`[data-tab="${b.tabId}"]`).click()
  await r.page.keyboard.press('Meta+,'); await r.page.getByRole('button', { name: 'Look' }).click(); await r.page.getByRole('radio', { name: 'Compact' }).click(); await r.page.getByRole('radio', { name: 'Emoji only' }).click(); await r.page.keyboard.press('Escape')
  await expect.poll(async () => (await r.state()).state.ui).toMatchObject({ density: 'compact', labelStyle: 'icon', tabBySpace: { [sp]: b.tabId } })
  await r.quit(); for (const x of ['Local Storage', 'Session Storage', 'Preferences', 'Cache']) rmSync(join(r.home, 'am/app', x), { recursive: true, force: true })
  await r.launch(); await expect(r.page.locator('.list-scroll.compact')).toBeVisible(); await expect(r.page.locator(`[data-tab="${b.tabId}"]`)).toHaveAttribute('aria-selected', 'true'); expect(a.tabId).toBeTruthy()
})
test('says so when it cannot save, and when it can again', async () => {
  const a = await r.tab(sp, 'Alpha'); await r.page.waitForTimeout(600); chmodSync(join(r.home, 'am'), 0o500)
  try { await r.c.call('op', { ops: [{ op: 'tab.rename', id: a.tabId, name: 'Later' }] }); await expect(r.page.getByRole('alert')).toContainText('not being saved'); await r.page.screenshot({ path: 'test-results/cannot-save.png' }) } finally { chmodSync(join(r.home, 'am'), 0o700) }
  await expect(r.page.getByRole('alert')).toHaveCount(0, { timeout: 8000 })
})
test('a recovered file is mentioned once', async () => {
  await r.tab(sp, 'Alpha'); await r.c.call('data.backup', {}); await r.quit()
  const { DaemonClient } = await import('../../src/shared/client'); const c = await DaemonClient.connect(join(r.home, 'am/run/amd.sock'), 'cli'); await c.call('shutdown', {}).catch(() => {}); c.close()
  await expect.poll(() => existsSync(join(r.home, 'am/daemon.lock'))).toBe(false)
  const { writeFileSync } = await import('node:fs'); writeFileSync(join(r.home, 'am/state.json'), '{oops')
  await r.launch(); await expect(r.page.getByText(/main data file was damaged/)).toBeVisible(); expect(await names()).toEqual(['Alpha'])
  await r.page.getByRole('button', { name: 'OK' }).click(); await expect(r.page.getByText(/main data file was damaged/)).toHaveCount(0); expect(readdirSync(join(r.home, 'am')).some((f) => f.startsWith('damaged-state'))).toBe(true); mkdirSync(join(r.home, 'ok'))
})
test('a view choice made the instant before quitting is kept', async () => {
  await r.tab(sp, 'Alpha'); await r.page.keyboard.press('Meta+,'); await r.page.getByRole('button', { name: 'Look' }).click(); await r.page.waitForTimeout(900)
  await r.page.getByRole('radio', { name: 'Compact' }).click(); await r.page.getByRole('radio', { name: 'Text only' }).click()
  await r.quit(); await r.launch(); await expect(r.page.locator('.list-scroll.compact')).toBeVisible()
  await expect.poll(async () => (await r.state()).state.ui).toMatchObject({ density: 'compact', labelStyle: 'text' })
})
