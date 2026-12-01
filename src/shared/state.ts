import type { z } from 'zod'
import { Group, Label, Profile, Settings, Snippet, Space, State, STATE_VERSION, Tab, TerminalMeta, ClosedTab } from './model'
import { isObj, keepUnknown } from './keep'
import { alignMarks, dropOld, MARKS } from './align'
import { leaves, normalize } from './tabOps'

/** Raised only when older versions could misread newer data. `version` stays 1 so 0.1.x can still open the file. */
export const SCHEMA = 2
export class NewerStateError extends Error {}

export interface ReadResult { state: State; repaired: string[]; dropped: { where: string; value: unknown }[] }
export interface Counts { spaces: number; tabs: number; groups: number; labels: number; closed: number; profiles: number; snippets: number }
export const countsOf = (s: Partial<State>): Counts => ({ spaces: s.spaces?.length ?? 0, tabs: s.tabs?.length ?? 0, groups: s.groups?.length ?? 0, labels: s.labels?.length ?? 0, closed: s.closed?.length ?? 0, profiles: s.profiles?.length ?? 0, snippets: s.snippets?.length ?? 0 })

/** Parses one item. A bad optional field falls back to its default instead of costing the whole item. */
function mend<T>(schema: z.ZodType<T>, value: unknown, where: string, r: ReadResult): T | null {
  let v = value
  for (let i = 0; i < 20; i++) {
    const p = schema.safeParse(v)
    if (p.success) return p.data
    if (!isObj(v)) break
    const copy: Record<string, unknown> = { ...v }
    let changed = false
    for (const issue of p.error.issues) {
      const k = String(issue.path[0] ?? '')
      if (!(k in copy)) continue
      if (k === 'color') { if (copy.color === 'gray') continue; copy.color = 'gray' } else if (k === 'path' || k === 'name') { if (typeof copy[k] === 'string') continue; copy[k] = String(copy[k] ?? '') } else delete copy[k]
      changed = true
      r.repaired.push(`${where}.${k}`)
    }
    if (!changed) break
    v = copy
  }
  r.dropped.push({ where, value })
  return null
}

/**
 * Reads saved state without ever discarding good data because of bad data next to it.
 * Throws only for something that is not state at all, or that a newer version wrote.
 */
export function readState(raw: unknown): ReadResult {
  if (!isObj(raw)) throw new Error('not a state file')
  if (typeof raw.version !== 'number') throw new Error('no version')
  if (raw.version > STATE_VERSION || (typeof raw.schema === 'number' && raw.schema > SCHEMA)) throw new NewerStateError('This data was saved by a newer version of AgentManager.')
  const r: ReadResult = { state: State.parse({ version: STATE_VERSION }), repaired: [], dropped: [] }, s = r.state
  const list = <T extends { id: string }>(key: string, schema: z.ZodType<T>): T[] => {
    const v = raw[key]
    if (v === undefined) return []
    if (!Array.isArray(v)) { r.dropped.push({ where: key, value: v }); return [] }
    const seen = new Set<string>(), out: T[] = []
    v.forEach((x, i) => {
      const item = mend(schema, x, `${key}[${i}]`, r)
      if (!item) return
      if (seen.has(item.id)) { r.dropped.push({ where: `${key}[${i}] (duplicate)`, value: x }); return }
      seen.add(item.id); out.push(item)
    })
    return out
  }
  s.spaces = list('spaces', Space as z.ZodType<Space>); s.groups = list('groups', Group as z.ZodType<Group>); s.tabs = list('tabs', Tab as z.ZodType<Tab>)
  s.labels = list('labels', Label as z.ZodType<Label>); s.profiles = list('profiles', Profile as z.ZodType<Profile>); s.snippets = list('snippets', Snippet as z.ZodType<Snippet>)
  s.closed = list('closed', ClosedTab as z.ZodType<ClosedTab>)
  if (isObj(raw.terminals)) for (const [id, v] of Object.entries(raw.terminals)) { const m = id === '__proto__' ? null : mend(TerminalMeta as z.ZodType<TerminalMeta>, isObj(v) ? { ...v, id } : v, `terminals.${id}`, r); if (m) s.terminals[id] = m }
  if (isObj(raw.settings)) {
    const good: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(raw.settings)) {
      const f = Object.hasOwn(Settings.shape, k) ? (Settings.shape as Record<string, z.ZodType>)[k] : undefined
      if (k === '__proto__') continue
      if (!f || f.safeParse(v).success) good[k] = v; else { r.repaired.push(`settings.${k}`); r.dropped.push({ where: `settings.${k}`, value: v }) }
    }
    s.settings = Settings.parse(good)
  }
  if (isObj(raw.ui)) s.ui = raw.ui
  s.labelsSeeded = raw.labelsSeeded === true
  const old = !(typeof raw.marks === 'number' && raw.marks >= MARKS)
  if (old) alignMarks(s, raw)
  s.marks = MARKS
  if (typeof raw.savedBy === 'string') s.savedBy = raw.savedBy
  if (typeof raw.deviceId === 'string' && /^[a-z0-9]{4,20}$/.test(raw.deviceId)) s.deviceId = raw.deviceId
  // A tab whose space is missing would otherwise vanish when tabs are put in order.
  const spaces = new Set(s.spaces.map((x) => x.id))
  for (const t of s.tabs) if (!spaces.has(t.spaceId)) {
    const path = s.terminals[leaves(t.root)[0]!.terminalId]?.cwd ?? '/'
    s.spaces.push(Space.parse({ id: t.spaceId, path, name: 'Recovered' })); spaces.add(t.spaceId)
    r.repaired.push(`space of tab ${t.id}`)
  }
  const tabs = new Set(s.tabs.map((t) => t.id))
  normalize(s)
  for (const id of tabs) if (!s.tabs.some((t) => t.id === id)) throw new Error('ordering lost a tab')
  const labels = new Set(s.labels.map((l) => l.id))
  for (const t of s.tabs) { if (!leaves(t.root).some((l) => l.id === t.focusedPane)) t.focusedPane = leaves(t.root)[0]!.id; if (s.labels.length) t.labelIds = t.labelIds.filter((l) => labels.has(l)) }
  keepUnknown(raw, s)
  if (old) dropOld(s)
  s.schema = SCHEMA
  return r
}
