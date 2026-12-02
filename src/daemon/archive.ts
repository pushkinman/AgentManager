import { constants, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'
import { claudeConfigDir } from './hooks'
import { writeSafely } from './store'

export interface ArchiveMeta { id: string; cwd: string; project: string; size: number; mtime: number; savedAt: number }
export const SESSION = /^[0-9a-f]{8}-[0-9a-f-]{20,40}$/i
export const projectDir = (cwd: string) => cwd.replace(/[^A-Za-z0-9]/g, '-')
const real = (p: string) => { try { return realpathSync(p) } catch { return p } }

/**
 * Copies of Claude conversations. Claude Code deletes its own after a while (30 days unless changed);
 * these stay. On APFS a copy shares disk space with the original until either one changes.
 */
export class Archive {
  constructor(private dir: string) {}
  private metaOf(id: string): ArchiveMeta | null { try { return JSON.parse(readFileSync(join(this.dir, id, 'meta.json'), 'utf8')) } catch { return null } }
  file(id: string) { return join(this.dir, id, 'transcript.jsonl') }
  has(id: string) { return SESSION.test(id) && existsSync(this.file(id)) }

  /** Copies a conversation if it changed. Only files inside Claude's own projects folder are read. */
  save(transcript: string, cwd: string): boolean {
    const id = basename(transcript, '.jsonl'), root = real(join(claudeConfigDir(), 'projects'))
    if (!SESSION.test(id) || !transcript.endsWith('.jsonl') || !existsSync(transcript)) return false
    const src = real(transcript)
    if (!src.startsWith(root + sep)) return false
    const st = statSync(src), meta = this.metaOf(id)
    if (!st.isFile() || !st.size || (meta && meta.size === st.size && meta.mtime === st.mtimeMs && this.has(id))) return false
    const home = join(this.dir, id), tmp = join(home, '.new')
    mkdirSync(home, { recursive: true, mode: 0o700 })
    copyFileSync(src, tmp, constants.COPYFILE_FICLONE)
    // A conversation only grows. If it shrank, keep the longer one too.
    if (meta && st.size < meta.size && this.has(id)) {
      renameSync(this.file(id), join(home, `longer-${Date.now()}.jsonl`))
      for (const f of readdirSync(home).filter((f) => f.startsWith('longer-')).sort().reverse().slice(3)) rmSync(join(home, f), { force: true })
    }
    renameSync(tmp, this.file(id))
    const side = join(dirname(src), id)
    if (existsSync(side)) try { cpSync(side, join(home, 'files'), { recursive: true, force: true, mode: constants.COPYFILE_FICLONE, dereference: false, filter: (s) => !s.includes(`${sep}.`) }) } catch (e) { console.error('archive side files', id, e) }
    writeSafely(join(home, 'meta.json'), JSON.stringify({ id, cwd, project: basename(dirname(src)), size: st.size, mtime: st.mtimeMs, savedAt: Date.now() } satisfies ArchiveMeta))
    return true
  }
  /** Saves every conversation held in the given folders. */
  sweep(folders: string[]): number {
    const root = join(claudeConfigDir(), 'projects')
    let n = 0
    for (const cwd of new Set(folders.flatMap((f) => [f, real(f)]))) {
      const dir = join(root, projectDir(cwd))
      if (!existsSync(dir)) continue
      for (const f of readdirSync(dir)) if (f.endsWith('.jsonl')) try { if (this.save(join(dir, f), cwd)) n++ } catch (e) { console.error('archive', f, e) }
    }
    return n
  }
  /** Puts a conversation back where Claude looks for it, if Claude no longer has it anywhere. */
  restore(id: string, cwd: string): boolean {
    if (!this.has(id)) return false
    const root = join(claudeConfigDir(), 'projects')
    if (existsSync(root)) for (const d of readdirSync(root)) if (existsSync(join(root, d, `${id}.jsonl`))) return false
    const dir = join(root, projectDir(real(cwd)))
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const dest = join(dir, `${id}.jsonl`), tmp = `${dest}.am-tmp`
    copyFileSync(this.file(id), tmp, constants.COPYFILE_FICLONE)
    renameSync(tmp, dest)
    const files = join(this.dir, id, 'files')
    if (existsSync(files) && !existsSync(join(dir, id))) cpSync(files, join(dir, id), { recursive: true, mode: constants.COPYFILE_FICLONE })
    return true
  }
  /** Deletes the copy kept here. Claude's own file, if it still has one, is left alone. */
  remove(id: string) { if (SESSION.test(id)) rmSync(join(this.dir, id), { recursive: true, force: true }) }
  list(): ArchiveMeta[] {
    if (!existsSync(this.dir)) return []
    return readdirSync(this.dir).filter((d) => this.has(d)).map((d) => this.metaOf(d) ?? { id: d, cwd: '/', project: '', size: statSync(this.file(d)).size, mtime: 0, savedAt: 0 })
  }
  /** Accepts a conversation from an export. A longer copy already here wins. */
  adopt(id: string, from: string, cwd: string): boolean {
    if (!SESSION.test(id)) return false
    const size = statSync(from).size, home = join(this.dir, id)
    if (this.has(id) && statSync(this.file(id)).size >= size) return false
    mkdirSync(home, { recursive: true, mode: 0o700 })
    copyFileSync(from, join(home, '.new'), constants.COPYFILE_FICLONE)
    renameSync(join(home, '.new'), this.file(id))
    writeSafely(join(home, 'meta.json'), JSON.stringify({ id, cwd, project: projectDir(cwd), size, mtime: 0, savedAt: Date.now() } satisfies ArchiveMeta))
    return true
  }
}
