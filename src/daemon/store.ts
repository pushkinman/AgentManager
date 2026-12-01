import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { emptyState, State } from '../shared/model'
import { normalize } from '../shared/tabOps'

/** Owns state.json: atomic writes, one rolling backup, and quarantine of unreadable files. */
export class Store {
  state: State
  private timer: NodeJS.Timeout | null = null
  private file: string
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.file = join(dir, 'state.json')
    this.state = this.load()
  }
  private load(): State {
    for (const f of [this.file, this.file + '.bak']) {
      if (!existsSync(f)) continue
      try {
        const s = State.parse(JSON.parse(readFileSync(f, 'utf8')))
        normalize(s)
        return s
      } catch (e) {
        console.error('unreadable state', f, e)
        try { copyFileSync(f, `${f}.corrupt-${Date.now()}`) } catch { /* best effort */ }
      }
    }
    return emptyState()
  }
  save() { if (!this.timer) this.timer = setTimeout(() => { try { this.flush() } catch (e) { console.error('save failed', e) } }, 250) }
  flush() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const tmp = this.file + '.tmp'
    const fd = openSync(tmp, 'w', 0o600)
    try { writeSync(fd, JSON.stringify(this.state, null, 1)); fsyncSync(fd) } finally { closeSync(fd) }
    if (existsSync(this.file)) copyFileSync(this.file, this.file + '.bak')
    renameSync(tmp, this.file)
  }
}
