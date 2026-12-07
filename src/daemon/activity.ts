import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ActivityItem } from '../shared/protocol'
import { writeSafely } from './store'

const KEEP = 1000

/** A short history of what agents did, so the Home page can show today at a glance. */
export class Activity {
  items: ActivityItem[] = []
  private file: string
  private timer: NodeJS.Timeout | null = null
  constructor(dir: string) {
    this.file = join(dir, 'activity.json')
    try { if (existsSync(this.file)) { const j = JSON.parse(readFileSync(this.file, 'utf8')); if (Array.isArray(j?.items)) this.items = j.items.filter((x: ActivityItem) => x && typeof x.at === 'number' && typeof x.terminalId === 'string').slice(0, KEEP) } } catch { /* start over */ }
  }
  add(x: ActivityItem): ActivityItem {
    this.items = [x, ...this.items].slice(0, KEEP)
    this.timer ??= setTimeout(() => { try { this.flush() } catch (e) { console.error('activity', e) } }, 2000)
    return x
  }
  flush() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    writeSafely(this.file, JSON.stringify({ v: 1, items: this.items }))
  }
}
