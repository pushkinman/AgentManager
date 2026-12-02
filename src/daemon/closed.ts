import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ClosedTab } from '../shared/model'
import { writeSafely } from './store'

const FORMAT = 'agentmanager-archive'
export const DAY = 24 * 60 * 60 * 1000

/**
 * Closed tabs, kept in a file of their own so a year of them does not weigh on
 * every save and backup of the main state. Newest first.
 */
export class ClosedTabs {
  items: ClosedTab[] = []
  readonly file: string
  /** Last lines each terminal showed, one folder per closed tab. */
  readonly texts: string
  /** Set when the file could not be read, so it is never overwritten with less. */
  private broken = false

  constructor(dir: string) {
    this.file = join(dir, 'archive.json')
    this.texts = join(dir, 'archive')
    const main = this.read(this.file)
    this.broken = main === null && existsSync(this.file)
    this.items = main ?? this.read(`${this.file}.bak`) ?? []
  }
  private read(f: string): ClosedTab[] | null {
    if (!existsSync(f)) return null
    try {
      const j = JSON.parse(readFileSync(f, 'utf8'))
      if (j?.format !== FORMAT || !Array.isArray(j.items)) return null
      // A damaged entry is skipped; the rest still load.
      return j.items.map((x: unknown) => ClosedTab.safeParse(x)).filter((r: { success: boolean }) => r.success).map((r: { data: ClosedTab }) => r.data)
    } catch { return null }
  }
  save() {
    if (this.broken) { try { renameSync(this.file, `${this.file}.damaged-${Date.now()}`) } catch { /* gone */ } this.broken = false }
    else if (existsSync(this.file)) try { copyFileSync(this.file, `${this.file}.bak`) } catch (e) { console.error('archive backup', e) }
    writeSafely(this.file, JSON.stringify({ format: FORMAT, v: 1, items: this.items }))
  }
  get(id: string) { return this.items.find((x) => x.id === id) }
  /** Adds entries not already here, keeping newest first. */
  add(list: ClosedTab[]): number {
    const have = new Set(this.items.map((x) => x.id)), fresh = list.filter((x) => !have.has(x.id))
    if (fresh.length) this.items = [...fresh, ...this.items].sort((a, b) => b.at - a.at)
    return fresh.length
  }
  take(ids: string[]): ClosedTab[] {
    const out = this.items.filter((x) => ids.includes(x.id))
    if (out.length) this.items = this.items.filter((x) => !ids.includes(x.id))
    return out
  }
  dirOf(id: string) { return join(this.texts, id.replace(/[^A-Za-z0-9_-]/g, '')) }
  writeText(id: string, terminalId: string, text: string) {
    if (!/^[A-Za-z0-9_-]+$/.test(terminalId) || !text.trim()) return
    const d = this.dirOf(id)
    mkdirSync(d, { recursive: true, mode: 0o700 })
    writeSafely(join(d, `${terminalId}.txt`), text)
  }
  readText(id: string, terminalId: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(terminalId)) return ''
    try { return readFileSync(join(this.dirOf(id), `${terminalId}.txt`), 'utf8') } catch { return '' }
  }
  dropText(id: string) { rmSync(this.dirOf(id), { recursive: true, force: true }) }
}
