import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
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

export interface Said { role: 'user' | 'assistant'; text: string; at: number | null }
/** The spoken part of a conversation: your prompts and Claude's replies, without tool traffic. Best effort. */
export function readConversation(file: string, limit = 300): Said[] {
  let body: string
  try {
    const size = statSync(file).size, max = 24 * 1024 * 1024, fd = openSync(file, 'r'), len = Math.min(size, max), buf = Buffer.alloc(len)
    readSync(fd, buf, 0, len, size - len)
    closeSync(fd)
    body = buf.toString('utf8')
    if (size > max) body = body.slice(body.indexOf('\n') + 1)
  } catch { return [] }
  const out: Said[] = []
  for (const line of body.split('\n')) {
    let j: any
    try { j = JSON.parse(line) } catch { continue }
    if ((j.type !== 'user' && j.type !== 'assistant') || j.isMeta || j.isSidechain) continue
    const t = text(j.message?.content).trim()
    if (!t || (j.type === 'user' && t.startsWith('<'))) continue
    const at = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN
    out.push({ role: j.type, text: t.length > 8000 ? `${t.slice(0, 8000)}…` : t, at: Number.isFinite(at) ? at : null })
  }
  return out.slice(-limit)
}
/** Where a conversation lives: Claude's own folder first, then the copy kept here. */
export function findConversation(id: string, cwd: string, kept: string | null): string | null {
  const root = join(claudeConfigDir(), 'projects'), first = join(root, cwd.replace(/[^A-Za-z0-9]/g, '-'), `${id}.jsonl`)
  if (existsSync(first)) return first
  if (existsSync(root)) for (const d of readdirSync(root)) { const f = join(root, d, `${id}.jsonl`); if (existsSync(f)) return f }
  return kept && existsSync(kept) ? kept : null
}

/** Reads `bytes` from the end of a file, starting at a whole line. */
function tail(file: string, bytes: number): string {
  try {
    const size = statSync(file).size, len = Math.min(size, bytes), fd = openSync(file, 'r'), buf = Buffer.alloc(len)
    readSync(fd, buf, 0, len, size - len)
    closeSync(fd)
    const s = buf.toString('utf8')
    return size > len ? s.slice(s.indexOf('\n') + 1) : s
  } catch { return '' }
}
/** The name a conversation was given with /rename or --name, if any. Only the end of the file is read. */
export function customTitle(file: string, bytes = 512 * 1024): string | null {
  const body = tail(file, bytes)
  let at = body.lastIndexOf('"custom-title"')
  while (at >= 0) {
    const start = body.lastIndexOf('\n', at) + 1, end = body.indexOf('\n', at)
    try {
      const j = JSON.parse(body.slice(start, end < 0 ? undefined : end))
      if (j?.type === 'custom-title' && typeof j.customTitle === 'string') return clean(j.customTitle.replace(/\s+/g, ' '), 80) || null
    } catch { /* a line still being written */ }
    at = body.lastIndexOf('"custom-title"', start - 1)
  }
  return null
}
/** A name for a conversation: the one you gave it, else its first prompt. */
export function conversationTitle(file: string): string | null {
  const named = customTitle(file, 4 * 1024 * 1024)
  if (named) return named
  try {
    const fd = openSync(file, 'r'), buf = Buffer.alloc(131072), len = readSync(fd, buf, 0, buf.length, 0)
    closeSync(fd)
    for (const line of buf.toString('utf8', 0, len).split('\n')) {
      let j: any
      try { j = JSON.parse(line) } catch { continue }
      if (j.type !== 'user' || j.isMeta || j.isSidechain) continue
      const t = text(j.message?.content)
      if (t && !t.startsWith('<')) return clean(t, 80)
    }
  } catch { /* gone */ }
  return null
}

/** The name Claude saved for a conversation in its own small file, if any. */
export function savedTitle(file: string): string | null {
  try { const j = JSON.parse(readFileSync(file, 'utf8')); return typeof j?.customTitle === 'string' ? clean(j.customTitle.replace(/\s+/g, ' '), 80) || null : null } catch { return null }
}
