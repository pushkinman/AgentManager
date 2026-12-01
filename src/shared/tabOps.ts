import type { Group, Label, PaneNode, Profile, Runtime, Settings, Snippet, Space, State, Status, Tab } from './model'
import { rollup } from './status'
import { PALETTE, Settings as SettingsSchema } from './model'
import { cleanIcon, DEFAULT_LABELS, SYMBOLS } from './icons'
import { LABEL_COLORS } from './marks'
import { keepUnknown } from './keep'

export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)

/* ---------- pane tree ---------- */
export const leaves = (n: PaneNode): { id: string; terminalId: string }[] =>
  n.type === 'leaf' ? [{ id: n.id, terminalId: n.terminalId }] : [...leaves(n.a), ...leaves(n.b)]

export function mapPane(n: PaneNode, id: string, fn: (n: PaneNode) => PaneNode): PaneNode {
  if (n.id === id) return fn(n)
  return n.type === 'leaf' ? n : { ...n, a: mapPane(n.a, id, fn), b: mapPane(n.b, id, fn) }
}
export function removePane(n: PaneNode, id: string): PaneNode | null {
  if (n.id === id) return null
  if (n.type === 'leaf') return n
  const a = removePane(n.a, id), b = removePane(n.b, id)
  if (!a) return b
  if (!b) return a
  return { ...n, a, b }
}

/* ---------- ordering ---------- */
/**
 * Canonical order inside a space: pinned tabs, pinned groups, then everything
 * else. A group's tabs are always contiguous, placed where its first tab is.
 */
export function normalize(s: State): void {
  const groupById = new Map(s.groups.map((g) => [g.id, g]))
  for (const t of s.tabs) {
    const g = t.groupId ? groupById.get(t.groupId) : undefined
    if (!g || g.spaceId !== t.spaceId || t.pinned) t.groupId = null
  }
  const used = new Set(s.tabs.map((t) => t.groupId))
  s.groups = s.groups.filter((g) => used.has(g.id))
  const out: Tab[] = []
  for (const sp of s.spaces) {
    const mine = s.tabs.filter((t) => t.spaceId === sp.id)
    const units: { rank: number; tabs: Tab[] }[] = []
    const seen = new Map<string, Tab[]>()
    for (const t of mine) {
      if (!t.groupId) { units.push({ rank: t.pinned ? 0 : 2, tabs: [t] }); continue }
      const have = seen.get(t.groupId)
      if (have) { have.push(t); continue }
      const unit = [t]
      seen.set(t.groupId, unit)
      units.push({ rank: groupById.get(t.groupId)!.pinned ? 1 : 2, tabs: unit })
    }
    for (const rank of [0, 1, 2]) for (const u of units) if (u.rank === rank) out.push(...u.tabs)
  }
  s.tabs = out
}

/* ---------- operations ---------- */
export type Op =
  | { op: 'space.rename'; id: string; name: string }
  | { op: 'space.update'; id: string; patch: Partial<Pick<Space, 'color' | 'path'>> }
  | { op: 'space.move'; id: string; to: number }
  | { op: 'tab.rename'; id: string; name: string }
  | { op: 'tab.update'; ids: string[]; patch: Partial<Pick<Tab, 'color' | 'colorSource' | 'customLabel' | 'icon' | 'muted' | 'settled' | 'note' | 'focusedPane' | 'zoomedPane'>> }
  | { op: 'tab.pin'; ids: string[]; pinned: boolean }
  | { op: 'tab.move'; ids: string[]; before: string | null; groupId?: string | null }
  | { op: 'tab.space'; ids: string[]; spaceId: string }
  | { op: 'tab.label'; ids: string[]; labelId: string; on: boolean }
  | { op: 'tab.queue'; id: string; queue: string[] }
  | { op: 'group.create'; id?: string; tabIds: string[]; name?: string; color?: string }
  | { op: 'group.rename'; id: string; name: string }
  | { op: 'group.update'; id: string; patch: Partial<Pick<Group, 'color' | 'collapsed' | 'pinned'>> }
  | { op: 'group.ungroup'; id: string }
  | { op: 'group.move'; id: string; before: string | null }
  | { op: 'group.space'; id: string; spaceId: string }
  | { op: 'pane.ratio'; tabId: string; id: string; ratio: number }
  | { op: 'pane.swap'; tabId: string; a: string; b: string }
  | { op: 'pane.rename'; terminalId: string; name: string }
  | { op: 'pane.toTab'; tabId: string; pane: string; newTabId?: string }
  | { op: 'terminal.pin'; id: string; pinned: boolean }
  | { op: 'label.save'; label: Label }
  | { op: 'label.delete'; id: string }
  | { op: 'label.move'; id: string; before: string | null }
  | { op: 'label.defaults' }
  | { op: 'tab.clearLabels'; ids: string[] }
  | { op: 'label.merge'; from: string; into: string }
  | { op: 'profile.save'; profile: Profile } | { op: 'profile.delete'; id: string }
  | { op: 'snippet.save'; snippet: Snippet } | { op: 'snippet.delete'; id: string }
  | { op: 'settings'; patch: Partial<Settings> }
  | { op: 'ui'; patch: Record<string, unknown> }
  | { op: 'closed.forget'; ids: string[] }

const trimName = (n: string) => n.replace(/\s+/g, ' ').trim().slice(0, 80)
const upsert = <T extends { id: string }>(list: T[], item: T) => {
  const i = list.findIndex((x) => x.id === item.id)
  if (i < 0) list.push(item); else list[i] = item
}

export function applyOp(s: State, o: Op): void {
  const tab = (id: string) => s.tabs.find((t) => t.id === id)
  const tabsOf = (ids: string[]) => ids.map(tab).filter((t): t is Tab => !!t)
  const group = (id: string) => s.groups.find((g) => g.id === id)
  switch (o.op) {
    case 'space.rename': { const x = s.spaces.find((p) => p.id === o.id); if (x) x.name = trimName(o.name) || null; break }
    case 'space.update': { const x = s.spaces.find((p) => p.id === o.id); if (x) Object.assign(x, o.patch); break }
    case 'space.move': {
      const i = s.spaces.findIndex((p) => p.id === o.id)
      if (i >= 0) { const [x] = s.spaces.splice(i, 1); s.spaces.splice(Math.max(0, Math.min(o.to, s.spaces.length)), 0, x!) }
      break
    }
    // An empty name hands the title back to the program.
    case 'tab.rename': { const t = tab(o.id); if (t) t.name = trimName(o.name) || null; break }
    case 'tab.update': for (const t of tabsOf(o.ids)) Object.assign(t, o.patch, 'icon' in o.patch ? { icon: cleanIcon(o.patch.icon) } : {}); break
    case 'tab.pin':
      for (const t of tabsOf(o.ids)) { t.pinned = o.pinned; if (o.pinned) t.groupId = null }
      break
    case 'tab.move': {
      const moving = tabsOf(o.ids)
      if (!moving.length) break
      if (o.groupId !== undefined) {
        const g = o.groupId ? group(o.groupId) : null
        for (const t of moving) {
          if (o.groupId && !g) continue
          t.groupId = o.groupId
          if (g) { t.pinned = false; t.spaceId = g.spaceId }
        }
      }
      const set = new Set(moving.map((t) => t.id))
      const rest = s.tabs.filter((t) => !set.has(t.id))
      let at = o.before ? rest.findIndex((t) => t.id === o.before) : rest.length
      if (at < 0) at = rest.length
      if (!o.before && o.groupId) {
        const last = rest.map((t) => t.groupId).lastIndexOf(o.groupId)
        if (last >= 0) at = last + 1
      }
      s.tabs = [...rest.slice(0, at), ...moving, ...rest.slice(at)]
      break
    }
    case 'tab.space':
      if (!s.spaces.some((p) => p.id === o.spaceId)) break
      for (const t of tabsOf(o.ids)) if (t.spaceId !== o.spaceId) { t.spaceId = o.spaceId; t.groupId = null }
      break
    case 'tab.clearLabels': for (const t of tabsOf(o.ids)) t.labelIds = []; break
    case 'tab.label': {
      const picked = s.labels.find((l) => l.id === o.labelId)
      if (!picked) break
      const rivals = o.on && s.settings.exclusiveGroups.includes(picked.group) ? s.labels.filter((l) => l.group === picked.group).map((l) => l.id) : [o.labelId]
      for (const t of tabsOf(o.ids)) {
        t.labelIds = t.labelIds.filter((x) => !rivals.includes(x))
        if (o.on) t.labelIds.push(o.labelId)
      }
      break
    }
    case 'tab.queue': { const t = tab(o.id); if (t) t.queue = o.queue.map((q) => q.slice(0, 20000)).slice(0, 50); break }
    case 'group.create': {
      const members = tabsOf(o.tabIds)
      const first = members[0]
      if (!first) break
      const n = s.groups.filter((g) => g.spaceId === first.spaceId).length
      const g: Group = {
        id: o.id ?? uid(), spaceId: first.spaceId, name: trimName(o.name ?? '') || `Group ${n + 1}`,
        color: o.color ?? PALETTE[(n % (PALETTE.length - 1)) + 1]!, collapsed: false, pinned: false
      }
      s.groups.push(g)
      for (const t of members) { t.groupId = g.id; t.pinned = false; t.spaceId = g.spaceId }
      break
    }
    case 'group.rename': { const g = group(o.id); if (g) g.name = trimName(o.name) || g.name; break }
    case 'group.update': { const g = group(o.id); if (g) Object.assign(g, o.patch); break }
    case 'group.ungroup': for (const t of s.tabs) if (t.groupId === o.id) t.groupId = null; break
    case 'group.move': {
      const moving = s.tabs.filter((t) => t.groupId === o.id)
      const rest = s.tabs.filter((t) => t.groupId !== o.id)
      let at = o.before ? rest.findIndex((t) => t.id === o.before) : rest.length
      if (at < 0) at = rest.length
      s.tabs = [...rest.slice(0, at), ...moving, ...rest.slice(at)]
      break
    }
    case 'group.space': {
      const g = group(o.id)
      if (!g || !s.spaces.some((p) => p.id === o.spaceId)) break
      g.spaceId = o.spaceId
      for (const t of s.tabs) if (t.groupId === g.id) t.spaceId = o.spaceId
      break
    }
    case 'pane.ratio': {
      const t = tab(o.tabId)
      if (t) t.root = mapPane(t.root, o.id, (n) => n.type === 'split' ? { ...n, ratio: Math.min(0.9, Math.max(0.1, o.ratio)) } : n)
      break
    }
    case 'pane.swap': {
      const t = tab(o.tabId)
      if (!t) break
      const ls = leaves(t.root), a = ls.find((l) => l.id === o.a), b = ls.find((l) => l.id === o.b)
      if (!a || !b || a === b) break
      const swap = (n: PaneNode): PaneNode =>
        n.type === 'split' ? { ...n, a: swap(n.a), b: swap(n.b) } : n.id === a.id ? { type: 'leaf', ...b } : n.id === b.id ? { type: 'leaf', ...a } : n
      t.root = swap(t.root)
      break
    }
    case 'pane.rename': { const m = s.terminals[o.terminalId]; if (m) m.name = trimName(o.name) || null; break }
    case 'pane.toTab': {
      const t = tab(o.tabId)
      const leaf = t && leaves(t.root).find((l) => l.id === o.pane)
      if (!t || !leaf || t.root.type === 'leaf') break
      t.root = removePane(t.root, leaf.id)!
      t.focusedPane = leaves(t.root)[0]!.id
      t.zoomedPane = null
      s.tabs.splice(s.tabs.indexOf(t) + 1, 0, {
        id: o.newTabId ?? uid(), spaceId: t.spaceId, groupId: t.groupId, name: null, color: null, icon: null, colorSource: null, customLabel: '', labelIds: [], pinned: false,
        muted: false, settled: false, note: '', queue: [], root: { type: 'leaf', ...leaf }, focusedPane: leaf.id, zoomedPane: null, createdAt: Date.now()
      })
      break
    }
    case 'terminal.pin': { const m = s.terminals[o.id]; if (m) m.pinned = o.pinned; break }
    case 'label.save': { const name = trimName(o.label.name); if (name && (s.labels.length < 300 || s.labels.some((l) => l.id === o.label.id))) upsert(s.labels, { ...o.label, name, icon: cleanIcon(o.label.icon), group: trimName(o.label.group ?? '').slice(0, 40) || 'General', colorId: o.label.colorId ?? null, iconStyle: o.label.iconStyle || null, symbol: o.label.symbol && Object.hasOwn(SYMBOLS, o.label.symbol) ? o.label.symbol : null }); break }
    case 'label.move': {
      const l = s.labels.find((x) => x.id === o.id)
      if (!l || o.before === o.id) break
      s.labels = s.labels.filter((x) => x !== l)
      const at = o.before ? s.labels.findIndex((x) => x.id === o.before) : -1
      s.labels.splice(at < 0 ? s.labels.length : at, 0, l)
      break
    }
    case 'label.defaults': addDefaultLabels(s); break
    case 'label.delete':
      s.labels = s.labels.filter((l) => l.id !== o.id)
      for (const t of s.tabs) t.labelIds = t.labelIds.filter((x) => x !== o.id)
      break
    case 'label.merge':
      if (o.from === o.into || !s.labels.some((l) => l.id === o.into)) break
      for (const t of s.tabs) if (t.labelIds.includes(o.from)) t.labelIds = [...new Set(t.labelIds.map((x) => (x === o.from ? o.into : x)))]
      s.labels = s.labels.filter((l) => l.id !== o.from)
      break
    case 'profile.save': upsert(s.profiles, o.profile); break
    case 'profile.delete': s.profiles = s.profiles.filter((p) => p.id !== o.id); break
    case 'snippet.save': upsert(s.snippets, o.snippet); break
    case 'snippet.delete': s.snippets = s.snippets.filter((p) => p.id !== o.id); break
    case 'ui': { const n = { ...s.ui, ...o.patch }; if (JSON.stringify(n).length < 200_000) s.ui = n; break }
    case 'closed.forget': s.closed = s.closed.filter((x) => !o.ids.includes(x.id)); break
    case 'settings': { const want = { ...s.settings, ...o.patch }, next = SettingsSchema.parse(want); keepUnknown(want, next); s.settings = next; break }
  }
  normalize(s)
}

/** Adds the starter labels, leaving any label that already has the same name as it is. */
export function addDefaultLabels(s: State): void {
  const have = new Set(s.labels.map((l) => l.name.toLowerCase()))
  DEFAULT_LABELS.forEach(([icon, name, color, group], i) => { if (!have.has(name.toLowerCase())) s.labels.push({ id: `d${i}${uid()}`, name, color, icon, group, colorId: LABEL_COLORS[name] ?? null, iconStyle: name === 'Merged' ? 'symbol' : null, symbol: name === 'Merged' ? 'merge' : null }) })
}
/** Gives the starter labels from 0.2 the colors and symbol TabMarks gives them. Labels you changed are left alone. */
export function alignLabels(s: State): void {
  for (const l of s.labels) {
    const d = DEFAULT_LABELS.find(([icon, name, color, group]) => name === l.name && group === l.group && icon === l.icon && color === l.color)
    if (!d || l.colorId || l.iconStyle) continue
    l.colorId = LABEL_COLORS[l.name] ?? null
    if (l.name === 'Merged') { l.iconStyle = 'symbol'; l.symbol = 'merge' }
  }
}
export const labelGroups = (s: Pick<State, 'labels'>) => [...new Set(s.labels.map((l) => l.group))]

/* ---------- names ---------- */
export const spaceName = (s: Space) => s.name ?? (s.path.split('/').filter(Boolean).pop() || '/')
/** Drop Claude's leading status glyph: the interface already shows status. */
export const bareTitle = (t: string) => t.replace(/^[^\p{L}\p{N}~/.]+\s*/u, '').trim()
export function autoTitle(tab: Tab, st: State, title: (terminalId: string) => string): string {
  const leaf = leaves(tab.root).find((l) => l.id === tab.focusedPane) ?? leaves(tab.root)[0]!
  const meta = st.terminals[leaf.terminalId]
  const t = bareTitle(title(leaf.terminalId))
  return meta?.name || t || (meta?.kind === 'claude' ? 'Claude Code' : meta?.cwd.split('/').filter(Boolean).pop() || 'Terminal')
}
export const tabName = (tab: Tab, st: State, title: (id: string) => string) => tab.name ?? autoTitle(tab, st, title)

export const rollupOf = (tab: Tab, rt: Record<string, Runtime>): Status => rollup(leaves(tab.root).map((l) => rt[l.terminalId]?.status ?? 'none'))
