import { expect, test } from '@playwright/test'
import { execSync } from 'node:child_process'
import { join } from 'node:path'
import { Rig } from './app'
test.skip(!process.env.AM_APP, 'packaged app only')
test('macOS notification outcome and CLI from the bundle', async () => {
  const r = new Rig()
  try {
    await r.launch()
    const res = await r.app.evaluate(({ Notification }) => new Promise<string>((done) => {
      const n = new Notification({ title: 'AgentManager', body: 'Packaged notification test', silent: true })
      n.on('show', () => done('shown')); n.on('failed', (_e, m) => done('failed: ' + m)); setTimeout(() => done('no answer in 8s'), 8000); n.show()
    }))
    console.log('NOTIFICATION:', res)
    const cli = await r.page.evaluate(() => window.am.cliPath())
    const sp = await r.space(); await r.tab(sp, 'Bundle tab')
    expect(execSync(`${cli} ls`, { encoding: 'utf8', env: { ...process.env, AM_HOME: join(r.home, 'am') } })).toContain('Bundle tab')
  } finally { await r.dispose() }
})
