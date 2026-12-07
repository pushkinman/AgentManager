import { expect, test } from '@playwright/test'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { DaemonClient } from '../../src/shared/client'
import { Rig } from './app'

// After an update the window is new but the service keeps running the old version.
const OLD = process.env.AM_APP_OLD
test.skip(!OLD, 'needs an older packaged build')
test('a new window works with a service left running by an older version', async () => {
  const r = new Rig(), sock = join(r.home, 'am/run/amd.sock')
  const d = spawn(join(OLD!, 'Contents/MacOS/AgentManager'), [join(OLD!, 'Contents/Resources/app.asar/out/main/daemon.js')], { stdio: 'ignore', env: { HOME: r.home, USER: 'test', SHELL: '/bin/zsh', LANG: 'en_US.UTF-8', PATH: `${r.home}/bin:${process.env.PATH}`, AM_HOME: join(r.home, 'am'), AM_RESOURCES: join(OLD!, 'Contents/Resources/resources'), AM_VERSION: '0.1.0', ELECTRON_RUN_AS_NODE: '1' } })
  try {
    let c: DaemonClient | null = null
    for (let i = 0; i < 50 && !c; i++) { await new Promise((x) => setTimeout(x, 200)); c = await DaemonClient.connect(sock, 'cli').catch(() => null) }
    const sp = (await c!.call('space.create', { path: join(r.home, 'repo'), empty: true })).spaceId, t = await c!.call('tab.create', { spaceId: sp, kind: 'shell', name: 'Old tab' })
    await c!.call('op', { ops: [{ op: 'label.save', label: { id: 'o', name: 'oldlabel', color: 'red' } as never }, { op: 'tab.label', ids: [t.tabId], labelId: 'o', on: true }] })
    expect((await c!.call('snapshot', {})).state.labels.find((l) => l.id === 'o')).toMatchObject({ name: 'oldlabel', color: 'red' })
    await r.launch()
    expect(r.c.version).toBe('0.1.0')
    // Said where you look, not only in Settings.
    await expect(r.page.locator('.banner', { hasText: 'still on 0.1.0' })).toBeVisible()
    const chip = r.page.locator(`[data-tab="${t.tabId}"]`)
    await expect(chip.locator('.lab')).toHaveText('oldlabel')
    await chip.click()
    await r.page.keyboard.press('Meta+l'); await expect(r.page.getByRole('dialog', { name: 'Labels for Old tab' })).toBeVisible()
    await r.page.keyboard.type('🦊 fresh'); await r.page.keyboard.press('Enter')
    await expect(chip).toContainText('fresh'); await expect(chip).toContainText('🦊')
    await r.page.getByRole('button', { name: 'Manage labels' }).click(); await expect(r.page.getByRole('dialog', { name: 'Settings' })).toContainText('General'); await r.page.keyboard.press('Escape')
    await r.page.keyboard.press('Meta+e'); await r.page.getByRole('dialog', { name: 'Edit tab' }).getByRole('button', { name: 'Add an emoji' }).click(); await r.page.getByRole('button', { name: '🚀', exact: true }).click(); await r.page.keyboard.press('Escape')
    await expect(chip.locator('.tmark')).toHaveText('🚀')
    await r.page.keyboard.press('Meta+t'); await expect(r.page.locator('[data-tab]')).toHaveCount(2)
    // Restarting the service moves to the new version, keeps everything and adds the starter labels.
    await r.page.keyboard.press('Meta+,'); await r.page.getByRole('button', { name: 'Updates' }).click()
    await expect(r.page.getByRole('dialog', { name: 'Settings' }).getByText('Background service is still on 0.1.0')).toBeVisible()
    r.c.close(); await r.page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: /Restart service/ }).click()
    await expect.poll(async () => { r.c = await DaemonClient.connect(sock, 'cli').catch(() => r.c); return r.c.version }, { timeout: 20000 }).not.toBe('0.1.0')
    const st = (await r.c.call('snapshot', {})).state
    expect(st.labels.length).toBe(25)
    expect(st.tabs.find((x) => x.id === t.tabId)).toMatchObject({ name: 'Old tab', icon: '🚀' })
    expect((await r.c.call('data.info', {})).backups.some((b) => b.reason === 'upgrade')).toBe(true)
    expect(st.labels.find((l) => l.name === 'fresh')).toMatchObject({ icon: '🦊', group: 'General' })
    await r.page.keyboard.press('Escape'); await expect(chip.locator('.lab').first()).toBeVisible()
    await expect(r.page.locator('.banner', { hasText: 'still on' })).toHaveCount(0)
    expect(r.errors).toEqual([])
  } finally { d.kill(); await r.dispose() }
})
