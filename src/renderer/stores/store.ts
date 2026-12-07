import { create } from 'zustand'
import { emptyState, type GitInfo, type Health, type Runtime, type State, type Status, type Tab } from '@shared/model'
import { leaves, rollupOf, spaceName, tabName, type Op } from '@shared/tabOps'
import { urgency } from '@shared/status'
import type { UpdateInfo } from '@shared/update'
import { plainColors } from '@shared/align'
import { call } from '../api'

export interface Toast { id: number; title: string; subtitle?: string; body?: string; kind: string; tabId?: string; terminalId?: string }
export interface MenuItem { label?: string; key?: string; icon?: string; danger?: boolean; checked?: boolean; disabled?: boolean; swatches?: boolean; current?: string | null; onColor?: (c: string | null) => void; sub?: MenuItem[]; run?: () => void }
export type Overlay =
  | { kind: 'palette' } | { kind: 'inbox' } | { kind: 'settings'; section?: string } | { kind: 'labels'; tabIds: string[] }
  | { kind: 'icon'; tabIds: string[] } | { kind: 'resume' } | { kind: 'queue'; tabId: string } | { kind: 'broadcast'; tabIds: string[] }
  | { kind: 'worktree'; spaceId: string } | { kind: 'snippets' } | { kind: 'peek'; terminalId: string } | { kind: 'archive' }
  | { kind: 'confirm'; title: string; body: string; action: string; run: () => void }
  | { kind: 'choose'; title: string; body: string; options: { label: string; danger?: boolean; run: () => void }[] }
  | { kind: 'color'; title: string; value: string | null; onPick: (c: string | null) => void }

interface UI {
  ready: boolean; up: boolean; state: State; runtime: Record<string, Runtime>; git: Record<string, GitInfo>
  spaceId: string | null; tabBySpace: Record<string, string>; selected: string[]; editing: string | null
  overlay: Overlay | null; menu: { x: number; y: number; items: MenuItem[] } | null; toasts: Toast[]
  sidebar: boolean; sidebarWidth: number; view: 'space' | 'urgency' | 'label'; tabPos: 'side' | 'top'; density: 'cozy' | 'compact'; glass: boolean; labelStyle: 'full' | 'icon' | 'text'; folded: string[]; compose: boolean; card: { tabId: string; ids?: string[]; x: number; y: number; note?: boolean } | null; update: UpdateInfo | null; health: Health | null; changes: boolean; find: string | null; labelFilter: string[]; focused: boolean; dark: boolean; flash: string | null
  /** How many closed tabs the archive holds, and a counter that moves whenever it changes. */
  closedCount: number; closedRev: number
  /** The Home page is showing instead of a tab. */
  home: boolean
  /** Moves whenever an agent finishes, fails or needs you, so the Home page refreshes its timeline. */
  activityRev: number
}
const KEY = 'am.ui'
/** View choices are kept by the service with everything else. The browser copy only avoids a flash at startup. */
const PREFS = ['spaceId', 'tabBySpace', 'sidebar', 'sidebarWidth', 'changes', 'view', 'tabPos', 'density', 'glass', 'labelStyle', 'folded', 'home'] as const
const prefs = (s: UI) => Object.fromEntries(PREFS.map((k) => [k, s[k]]))
const okPref: Record<(typeof PREFS)[number], (v: unknown) => boolean> = {
  spaceId: (v) => v === null || typeof v === 'string', tabBySpace: (v) => !!v && typeof v === 'object' && Object.values(v).every((x) => typeof x === 'string'),
  sidebar: (v) => typeof v === 'boolean', changes: (v) => typeof v === 'boolean', glass: (v) => typeof v === 'boolean', sidebarWidth: (v) => typeof v === 'number' && v >= 180 && v <= 600,
  view: (v) => ['space', 'urgency', 'label'].includes(v as string), tabPos: (v) => ['side', 'top'].includes(v as string), density: (v) => ['cozy', 'compact'].includes(v as string),
  labelStyle: (v) => ['full', 'icon', 'text'].includes(v as string), home: (v) => typeof v === 'boolean', folded: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string')
}
const goodPrefs = (v: Record<string, unknown>): Partial<UI> => Object.fromEntries(PREFS.filter((k) => k in v && okPref[k](v[k])).map((k) => [k, v[k]]))
const load = (): Partial<UI> => { try { return goodPrefs(JSON.parse(localStorage.getItem(KEY) ?? '{}')) } catch { return {} } }
/** A choice made just before quitting may have reached only the browser copy; the newer one wins. */
const bootPrefsAt = (() => { try { return Number(JSON.parse(localStorage.getItem(KEY) ?? '{}').at) || 0 } catch { return 0 } })()
const cachedAt = () => bootPrefsAt
export const useUI = create<UI>(() => ({
  ready: false, up: false, state: emptyState(), runtime: {}, git: {}, spaceId: null, tabBySpace: {}, selected: [], editing: null,
  overlay: null, menu: null, toasts: [], sidebar: true, sidebarWidth: 276, changes: false, find: null, labelFilter: [],
  view: 'space', tabPos: 'side', density: 'cozy', glass: false, labelStyle: 'full', folded: [], compose: false, card: null, update: null, health: null,
  focused: true, dark: matchMedia('(prefers-color-scheme: dark)').matches, flash: null, closedCount: 0, closedRev: 0, home: false, activityRev: 0, ...load()
}))
export const ui = useUI.getState
export const set = useUI.setState
let cachedPrefs = '', sentPrefs = '', prefTimer: ReturnType<typeof setTimeout> | null = null
useUI.subscribe((s) => {
  const p = JSON.stringify(prefs(s))
  if (p !== cachedPrefs) { cachedPrefs = p; localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(p), at: Date.now() })) }
  if (!s.ready || !s.up || p === sentPrefs || prefTimer) return
  prefTimer = setTimeout(() => {
    prefTimer = null
    const now = JSON.stringify(prefs(ui()))
    if (now !== sentPrefs && ui().up) { sentPrefs = now; void call('op', { ops: [{ op: 'ui', patch: { ...JSON.parse(now), at: Date.now() } }] }).catch(() => { sentPrefs = '' }) }
  }, 400)
})

/* ---------- selectors ---------- */
export const title = (rt: Record<string, Runtime>) => (id: string) => rt[id]?.title ?? ''
export const nameOf = (t: Tab, s: Pick<UI, 'state' | 'runtime'> = ui()) => tabName(t, s.state, title(s.runtime))
export const statusOf = (t: Tab, rt: Record<string, Runtime> = ui().runtime): Status => rollupOf(t, rt)
export function activeTab(s: UI = ui()): Tab | null {
  if (!s.spaceId) return null
  const mine = s.state.tabs.filter((t) => t.spaceId === s.spaceId && !t.settled)
  return mine.find((t) => t.id === s.tabBySpace[s.spaceId!]) ?? mine[0] ?? null
}
export const activeLeaf = (t: Tab | null = activeTab()) => t ? leaves(t.root).find((l) => l.id === (t.zoomedPane ?? t.focusedPane)) ?? leaves(t.root)[0]! : null
export const tabOfTerminal = (id: string, st: State = ui().state) => st.tabs.find((t) => leaves(t.root).some((l) => l.terminalId === id)) ?? null
export const spaceOf = (t: Tab) => ui().state.spaces.find((s) => s.id === t.spaceId)
export const spaceLabel = (t: Tab) => { const s = spaceOf(t); return s ? spaceName(s) : '' }
export function visibleTabs(s: UI): Tab[] {
  return s.state.tabs.filter((t) => t.spaceId === s.spaceId && !t.settled && (!s.labelFilter.length || s.labelFilter.some((l) => t.labelIds.includes(l))))
}
export interface AgentRow { id: string; tab: Tab; rt: Runtime; pinned: boolean }
export function agents(s: UI): AgentRow[] {
  const out: AgentRow[] = []
  for (const tab of s.state.tabs) for (const l of leaves(tab.root)) {
    const rt = s.runtime[l.terminalId], m = s.state.terminals[l.terminalId]
    if (rt && m && (rt.app || m.kind === 'claude')) out.push({ id: l.terminalId, tab, rt, pinned: m.pinned })
  }
  return out
}
export const byUrgency = (a: AgentRow, b: AgentRow) => Number(b.pinned) - Number(a.pinned) || urgency(a.rt.status) - urgency(b.rt.status) || a.rt.since - b.rt.since
/** Tabs you marked unread, other than those already waiting for you. */
export const unreadTabs = (s: UI) => { const wait = new Set(needsAttention(s).map((a) => a.tab.id)); return s.state.tabs.filter((t) => t.unread && !wait.has(t.id)) }
export const needsAttention = (s: UI) => agents(s).filter((a) => ['blocked', 'error', 'done'].includes(a.rt.status)).sort((a, b) => urgency(a.rt.status) - urgency(b.rt.status) || a.rt.since - b.rt.since)

/** The background service is older than the app, after an update that left your agents running. */
export const serviceBehind = (s: Pick<UI, 'update'>) => !!s.update?.service && s.update.service !== s.update.version

/* ---------- actions ---------- */
let n = 0
export function toast(t: Omit<Toast, 'id'>, ms = 7000) {
  const id = ++n
  set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }))
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), ms)
}
export const fail = (e: unknown) => toast({ title: e instanceof Error ? e.message : String(e), kind: 'error' })
export const guard = <T,>(p: Promise<T>): Promise<T | undefined> => p.catch((e) => { fail(e); return undefined })
export const op = (...ops: Op[]) => guard(call('op', { ops }))

/** Clicking a tab or space means "take me there", so typing should land in its terminal. */
export const focusTerminal = () => setTimeout(() => {
  const s = ui()
  if (!s.editing && !s.overlay && !s.card && !s.menu && !s.compose) termBus.dispatchEvent(new Event('focus'))
}, 0)
/** A create reply can arrive before the state that contains the new tab; go there once it does. */
let pendingTab: string | null = null
export function goTab(id: string) {
  const t = ui().state.tabs.find((x) => x.id === id)
  pendingTab = t ? null : id
  if (!t) return
  set((s) => ({ spaceId: t.spaceId, tabBySpace: { ...s.tabBySpace, [t.spaceId]: id }, selected: [], compose: false, home: false, folded: s.folded.filter((x) => x !== t.spaceId), labelFilter: s.labelFilter.length && !t.labelIds.some((l) => s.labelFilter.includes(l)) ? [] : s.labelFilter }))
  if (t.settled) void op({ op: 'tab.update', ids: [id], patch: { settled: false } })
  focusTerminal()
  const g = ui().state.groups.find((x) => x.id === t.groupId)
  if (g?.collapsed) void op({ op: 'group.update', id: g.id, patch: { collapsed: false } })
}
export function goTerminal(id: string) {
  const t = tabOfTerminal(id)
  if (!t) return
  const leaf = leaves(t.root).find((l) => l.terminalId === id)!
  if (t.focusedPane !== leaf.id || (t.zoomedPane && t.zoomedPane !== leaf.id)) void op({ op: 'tab.update', ids: [t.id], patch: { focusedPane: leaf.id, zoomedPane: null } })
  goTab(t.id)
  set({ overlay: null })
}
export const focusPane = (t: Tab, pane: string) => { if (t.focusedPane !== pane) void op({ op: 'tab.update', ids: [t.id], patch: { focusedPane: pane, ...(t.zoomedPane ? { zoomedPane: pane } : {}) } }) }

/** Unread means marked by you, or finished while you were away. */
export const isUnread = (t: Tab, s: Pick<UI, 'runtime'> = ui()) => t.unread || ['done', 'error'].includes(statusOf(t, s.runtime))
export function markRead(ids: string[]) {
  const tabs = ui().state.tabs.filter((t) => ids.includes(t.id))
  if (tabs.some((t) => t.unread)) void op({ op: 'tab.update', ids, patch: { unread: false } })
  const terms = tabs.flatMap((t) => leaves(t.root).map((l) => l.terminalId))
  // An older background service does not know this request; the flag above is still cleared.
  if (terms.length) void call('seen', { ids: terms }).catch(() => {})
}
export const markUnread = (ids: string[]) => void op({ op: 'tab.update', ids, patch: { unread: true } })

/** The tab an action applies to: the multi-selection when it includes the clicked tab. */
/** Adds these to the selection, or takes them out if they all are in it. */
export const pickTabs = (ids: string[]) => set((s) => ({ selected: ids.every((i) => s.selected.includes(i)) ? s.selected.filter((i) => !ids.includes(i)) : [...new Set([...s.selected, ...ids])] }))
export const targets = (id: string) => { const sel = ui().selected; return sel.includes(id) ? sel : [id] }

/** The folder a new tab opens in: always its space's own folder, wherever other tabs have moved to. */
export const newTabFolder = (s: UI = ui()) => s.state.spaces.find((x) => x.id === s.spaceId)?.path ?? null
export async function newTab(kind: 'shell' | 'claude', extra: Record<string, unknown> = {}) {
  const s = ui()
  if (!s.spaceId) return openSpace()
  const r = await guard(call('tab.create', { spaceId: s.spaceId, kind, groupId: s.home ? null : activeTab()?.groupId ?? null, ...extra }))
  if (r) goTab(r.tabId)
}
export async function openSpace(known?: string) {
  const path = known ?? await window.am.pickFolder()
  if (!path) return
  const have = ui().state.spaces.find((s) => s.path === path)
  if (have) { set((s) => ({ spaceId: have.id, compose: false, folded: s.folded.filter((x) => x !== have.id) })); return }
  const r = await guard(call('space.create', { path }))
  if (r) { set({ spaceId: r.spaceId, compose: false }); if (r.tabId) goTab(r.tabId) }
}
export function closeTabs(ids: string[]) {
  const s = ui(), busy = s.state.tabs.filter((t) => ids.includes(t.id) && ['working', 'blocked'].includes(statusOf(t)))
  const go = () => { void guard(call('tab.close', { ids })); set({ selected: [] }) }
  // Closing a group's last tab asks once whether the group goes too; a group you keep is never asked about again.
  const emptied = s.state.groups.filter((g) => !g.keep && s.state.tabs.some((t) => t.groupId === g.id) && s.state.tabs.every((t) => t.groupId !== g.id || ids.includes(t.id)))
  if (emptied.length) {
    const one = emptied.length === 1, names = emptied.map((g) => `"${g.name}"`).join(', ')
    const stops = busy.length ? ` ${busy.length === 1 ? 'An agent is' : `${busy.length} agents are`} still running and will be stopped.` : ''
    // A service from before this version would drop the flag and the group with it.
    const keep = () => serviceBehind(ui()) ? toast({ title: 'Restart the background service first', body: 'It is still on the previous version, which cannot keep empty groups. Nothing was closed.', kind: 'error' }, 9000)
      : void op(...emptied.map((g) => ({ op: 'group.update' as const, id: g.id, patch: { keep: true } }))).then(go)
    set({ overlay: { kind: 'choose', title: one ? `Delete the group ${names} too?` : `Delete ${emptied.length} groups too?`,
      body: `${ids.length === 1 ? 'This is the last tab' : 'These are the last tabs'} in ${names}. Delete ${one ? 'the group' : 'them'} too, or keep ${one ? 'it' : 'them'} empty for new tabs? If you keep ${one ? 'it' : 'them'}, you won't be asked again: ${one ? 'it stays' : 'they stay'} until you delete ${one ? 'it' : 'them'} from the group menu.${stops}`,
      options: [{ label: one ? 'Keep group' : 'Keep groups', run: keep }, { label: one ? 'Delete group' : 'Delete groups', danger: true, run: go }] } })
    return
  }
  if (!busy.length && ids.length === 1) return go()
  set({ overlay: { kind: 'confirm', title: ids.length > 1 ? `Close ${ids.length} tabs?` : `Close "${nameOf(busy[0]!)}"?`, body: busy.length ? `${busy.length === 1 ? 'An agent is' : `${busy.length} agents are`} still running and will be stopped.` : 'Programs running in these tabs will be stopped.', action: 'Close', run: go } })
}
export function closePane() {
  const t = activeTab(), l = activeLeaf(t)
  if (!t || !l) return
  if (leaves(t.root).length === 1) return closeTabs([t.id])
  const go = () => void guard(call('pane.close', { tabId: t.id, pane: l.id }))
  if (['working', 'blocked'].includes(ui().runtime[l.terminalId]?.status ?? '')) set({ overlay: { kind: 'confirm', title: 'Close this pane?', body: 'Its agent is still running and will be stopped.', action: 'Close', run: go } })
  else go()
}
export function nextAttention() {
  const list = needsAttention(ui()), cur = activeLeaf()?.terminalId
  const i = list.findIndex((a) => a.id === cur), next = list[(i + 1) % Math.max(1, list.length)]
  if (next && next.id !== cur) goTerminal(next.id)
  else toast({ title: 'Nothing else needs you', kind: 'info' }, 1800)
}
export function stepTab(d: number) {
  const list = visibleTabs(ui()).filter((t) => !ui().state.groups.find((g) => g.id === t.groupId)?.collapsed), cur = activeTab()
  if (!list.length) return
  goTab(list[(list.findIndex((t) => t.id === cur?.id) + d + list.length) % list.length]!.id)
}
export function movePaneFocus(dir: 'left' | 'right' | 'up' | 'down') {
  const t = activeTab(), l = activeLeaf(t)
  if (!t || !l) return
  const rects = [...document.querySelectorAll<HTMLElement>('[data-pane]')].map((e) => ({ id: e.dataset.pane!, r: e.getBoundingClientRect() }))
  const me = rects.find((x) => x.id === l.id)?.r
  if (!me) return
  const cx = me.x + me.width / 2, cy = me.y + me.height / 2
  const best = rects.filter((x) => x.id !== l.id).map((x) => ({ id: x.id, dx: x.r.x + x.r.width / 2 - cx, dy: x.r.y + x.r.height / 2 - cy }))
    .filter((x) => (dir === 'left' ? x.dx < -5 : dir === 'right' ? x.dx > 5 : dir === 'up' ? x.dy < -5 : x.dy > 5))
    .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))[0]
  if (best) focusPane(t, best.id)
}

/* ---------- wiring ---------- */
/** A service left running by an older version sends state without newer fields. */
function fill(st: State): State {
  const d = emptyState().settings, plain = plainColors(st.settings), paint = <T extends { color: string | null }>(x: T): T => (x.color ? { ...x, color: plain(x.color) } : x)
  return { ...st, settings: { ...d, ...st.settings }, closed: st.closed ?? [], ui: st.ui ?? {}, labels: st.labels.map((l) => paint({ ...l, icon: l.icon ?? null, group: l.group ?? 'General' })), tabs: st.tabs.map(paint), groups: st.groups.map((g) => paint({ ...g, keep: g.keep ?? false })), spaces: st.spaces.map(paint) }
}
export const termBus = new EventTarget()
function applyBoot(d: any) {
  set((s) => {
    const st = fill(d.state), saved = s.ready || cachedAt() > Number(st.ui?.at ?? 0) ? {} : goodPrefs(st.ui ?? {}), want = { ...s, ...saved }.spaceId, ok = st.spaces.some((x) => x.id === want)
    if (Object.keys(saved).length) sentPrefs = JSON.stringify(prefs({ ...s, ...saved } as UI))
    return { ...saved, ready: true, up: true, health: d.health ?? null, closedCount: d.closed ?? st.closed.length, closedRev: s.closedRev + 1, state: st, runtime: d.runtime, git: d.git, spaceId: ok ? want : st.spaces[0]?.id ?? null }
  })
  termBus.dispatchEvent(new Event('reconnect'))
}
export function start(run: (id: string) => void) {
  window.am.onEvent((ev, d) => {
    switch (ev) {
      case 'connection': if (d.up) applyBoot(d); else set({ up: false }); break
      case 'state': set((s) => ({ state: fill(d), spaceId: d.spaces.some((x: any) => x.id === s.spaceId) ? s.spaceId : d.spaces[0]?.id ?? null, selected: s.selected.filter((i) => d.tabs.some((t: Tab) => t.id === i)), labelFilter: s.labelFilter.filter((i) => d.labels.some((l: any) => l.id === i)) })); if (pendingTab) goTab(pendingTab); break
      case 'runtime': set((s) => ({ runtime: { ...s.runtime, [d.id]: d } })); break
      case 'gone': set((s) => { const r = { ...s.runtime }; delete r[d.id]; return { runtime: r } }); break
      case 'git': set((s) => ({ git: { ...s.git, [d.spaceId]: d.info } })); break
      case 'snap': case 'out': termBus.dispatchEvent(new CustomEvent(d.id, { detail: { ev, ...d } })); break
      case 'toast': toast({ title: d.title, subtitle: d.subtitle, body: d.body, kind: d.trigger, tabId: d.tabId, terminalId: d.terminalId }, d.trigger === 'blocked' ? 15000 : 7000); break
      case 'message': toast({ title: d.text, kind: 'info', terminalId: d.id ?? undefined }); break
      case 'goto': if (d.terminalId) goTerminal(d.terminalId); else goTab(d.tabId); break
      case 'command': run(d.id); break
      case 'health': set({ health: d }); break
      case 'closed': set((s) => ({ closedCount: d.count, closedRev: s.closedRev + 1 })); break
      case 'activity': set((s) => ({ activityRev: s.activityRev + 1 })); break
      case 'update': set({ update: d }); break
      case 'window': set({ focused: d.focused }); break
      case 'dark': set({ dark: d }); break
    }
  })
  void window.am.boot().then((d) => { if (d.up) applyBoot(d); if (d.accent) document.documentElement.style.setProperty('--accent', d.accent) })
  void window.am.update().then((u) => set({ update: u }))
  // Tell the daemon which terminal is on screen, so "done" clears and alerts stay quiet.
  let last: string | null | undefined
  const report = () => {
    const o = ui().overlay
    // On the Home page nothing counts as watched, so every agent that finishes tells you.
    const id = o?.kind === 'peek' ? o.terminalId : o || ui().compose || ui().home ? null : activeLeaf()?.terminalId ?? null
    if (id !== last) { last = id; void window.am.viewing(id) }
  }
  useUI.subscribe(report)
  // A tab you marked unread stays so until you go to it again; the one on screen when the app opens is not "gone to".
  let shown: string | null | undefined
  useUI.subscribe((s) => {
    if (!s.ready) return
    const t = s.home ? null : activeTab(s), id = t?.id ?? null
    if (id === shown) return
    const first = shown === undefined
    shown = id
    if (!first && t?.unread) void op({ op: 'tab.update', ids: [t.id], patch: { unread: false } })
  })
}

/* ---------- view helpers ---------- */
export const goHome = () => set({ home: true, compose: false, overlay: null, card: null, selected: [], find: null })
export const compose = (spaceId?: string) => set((s) => ({ compose: true, home: false, overlay: null, card: null, spaceId: spaceId ?? s.spaceId }))
export const goSpace = (id: string) => { set((s) => ({ spaceId: id, selected: [], compose: false, home: false, folded: s.folded.filter((x) => x !== id) })); focusTerminal() }
export const foldSpace = (id: string) => set((s) => ({ folded: s.folded.includes(id) ? s.folded.filter((x) => x !== id) : [...s.folded, id] }))
export const openCard = (tabId: string, at: DOMRect | { right: number; top: number }, note = false) => set({ card: { tabId, ids: note ? [tabId] : targets(tabId), x: at.right + 8, y: at.top, note }, menu: null })
export const openNote = (tabId: string) => { const r = document.querySelector(`[data-tab="${tabId}"]`)?.getBoundingClientRect(); openCard(tabId, r ?? { right: 300, top: 60 }, true) }
/** The pane that best explains a tab's status. */
export function leadPane(t: Tab, rt: Record<string, Runtime>): Runtime | null {
  return leaves(t.root).map((l) => rt[l.terminalId]).filter((r): r is Runtime => !!r).sort((a, b) => urgency(a.status) - urgency(b.status))[0] ?? null
}
export const reasonOf = (r: Runtime | null) => !r ? null : r.status === 'blocked' || r.status === 'error' ? r.message ?? (r.status === 'blocked' ? 'Waiting for your answer' : 'The last turn failed') : r.status === 'done' ? r.lastMessage : null

/** Renaming by double-click uses the tab first clicked, even if the list shifted before the second click. */
let lastClick = { id: '', at: 0, x: 0, y: 0 }
export function clickedTab(id: string, e: { clientX: number; clientY: number }) { lastClick = { id, at: performance.now(), x: e.clientX, y: e.clientY } }
let renamedAt = -1000
/** The browser's own double-click event follows, and may land on a different row by then. */
export function afterSecondClick(e: MouseEvent) { if (performance.now() - renamedAt < 300) { e.preventDefault(); e.stopPropagation() } }
/** Runs before any other click handler: the second click of a double-click opens the tab's edit card, wherever it lands. */
export function secondClick(e: MouseEvent) {
  if (e.detail < 2 || e.button !== 0 || e.metaKey || e.shiftKey || e.altKey || !lastClick.id) return
  if (performance.now() - lastClick.at > 700 || Math.hypot(e.clientX - lastClick.x, e.clientY - lastClick.y) > 8) return
  if ((e.target as Element | null)?.closest('input,textarea,.ib')) return
  e.preventDefault(); e.stopPropagation()
  const id = lastClick.id
  lastClick = { id: '', at: 0, x: 0, y: 0 }
  renamedAt = performance.now()
  const row = document.querySelector(`[data-tab="${id}"]`)?.getBoundingClientRect()
  if (row) openCard(id, row)
}
