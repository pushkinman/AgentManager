import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir, socketPath } from '../shared/paths'
import { Daemon } from './server'

const dir = dataDir()
mkdirSync(dir, { recursive: true, mode: 0o700 })
const log = join(dir, 'daemon.log')
const write = (...a: unknown[]) => {
  try {
    if ((statSync(log, { throwIfNoEntry: false })?.size ?? 0) > 2_000_000) writeFileSync(log, '')
    appendFileSync(log, `${new Date().toISOString()} ${a.map((x) => (x instanceof Error ? x.stack : String(x))).join(' ')}\n`)
  } catch { /* logging must never take agents down */ }
}
console.error = write
process.on('uncaughtException', (e) => write('uncaught', e))
process.on('unhandledRejection', (e) => write('unhandled', e))
process.on('SIGHUP', () => {})

const d = new Daemon({ dataDir: dir, socket: socketPath(), resources: process.env.AM_RESOURCES!, version: process.env.AM_VERSION })
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => void d.stop().then(() => process.exit(0)))
d.listen().catch((e) => { write('listen', e); process.exit(1) })
