import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { SessionInfo } from '../shared/protocol'
import { clean } from '../shared/status'
import { claudeConfigDir } from './hooks'

const text = (c: unknown): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x?.type === 'text' ? x.text : '')).join(' ') : ''

/** Best effort: the transcript format is internal to Claude Code and may change. */
export function listSessions(cwd?: string, limit = 60, extra: { file: string; id: string; cwd: string; mtime: number }[] = []): SessionInfo[] {
  const root = join(claudeConfigDir(), 'projects')
  const dirs = !existsSync(root) ? [] : cwd ? [cwd.replace(/[^A-Za-z0-9]/g, '-')] : readdirSync(root)
  const files: { f: string; id: string; m: number; archived?: boolean }[] = []
  for (const d of dirs) {
    const dir = join(root, d)
    if (!existsSync(dir)) continue
    for (const n of readdirSync(dir)) if (n.endsWith('.jsonl')) {
      const f = join(dir, n)
      try { files.push({ f, id: n.slice(0, -6), m: statSync(f).mtimeMs }) } catch { /* raced */ }
    }
  }
  const here = new Set(files.map((x) => x.id))
  for (const x of extra) if (!here.has(x.id)) files.push({ f: x.file, id: x.id, m: x.mtime, archived: true })
  files.sort((a, b) => b.m - a.m)
  const out: SessionInfo[] = []
  for (const { f, id, m, archived } of files) {
    if (out.length >= limit) break
    let title = '', where = '', n = 0
    try {
      const fd = openSync(f, 'r'), buf = Buffer.alloc(131072)
      const len = readSync(fd, buf, 0, buf.length, 0)
      closeSync(fd)
      for (const line of buf.toString('utf8', 0, len).split('\n')) {
        let j: any
        try { j = JSON.parse(line) } catch { continue }
        if (!where && typeof j.cwd === 'string') where = j.cwd
        if (j.type === 'user' && !j.isMeta && !j.isSidechain) {
          const t = text(j.message?.content)
          if (t) { n++; if (!title && !t.startsWith('<')) title = clean(t, 120) }
        }
      }
    } catch { continue }
    if (n && title && where) out.push({ id, cwd: where, title, updated: m, messages: n, ...(archived ? { archived } : {}) })
  }
  return out
}
