import { expect, test } from '@playwright/test'
import { Rig } from './app'
test('boots, opens a Claude tab and renders it', async () => {
  const r = new Rig()
  try {
    await r.launch()
    await expect(r.page.getByRole('heading', { name: 'Open a folder to begin' })).toBeVisible()
    await r.space()
    const s = (await r.state()).state.spaces[0]!.id
    await expect(r.page.getByRole('heading', { name: 'No tabs in repo' })).toBeVisible()
    await r.page.getByRole('button', { name: /New terminal/ }).click()
    await expect(r.page.locator('.xterm-screen')).toBeVisible()
    expect(s).toBeTruthy()
    await r.page.waitForTimeout(700)
    await r.page.keyboard.type('claude'); await r.page.keyboard.press('Enter')
    await expect(r.page.locator('.xterm-screen')).toBeVisible()
    await expect(r.page.locator('[data-tab] .st-idle')).toBeVisible()
    await r.page.locator('.xterm-helper-textarea').focus()
    await r.page.keyboard.type('hello there')
    await r.page.keyboard.press('Enter')
    await expect(r.page.locator('[data-tab] .st-working')).toBeVisible()
    // Finished, or idle if the test window happens to be in front.
    await expect(r.page.locator('[data-tab] :is(.st-idle, .st-done)')).toBeVisible()
    await r.page.screenshot({ path: 'test-results/smoke.png' })
    expect(r.errors).toEqual([])
  } finally { await r.dispose() }
})
