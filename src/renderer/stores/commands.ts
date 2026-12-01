import { leaves } from '@shared/tabOps'
import { cycleColor, cycleStatus, isMarked, removeMark } from '@shared/marks'
import { call } from '../api'
import { openMarks } from '../components/marks'
import { compose, openNote, activeLeaf, activeTab, closePane, goSpace, goTab, guard, movePaneFocus, newTab, nextAttention, op, openSpace, set, stepTab, targets, toast, ui } from './store'

export interface Command { id: string; title: string; key?: string; run: () => void }
const split = (dir: 'row' | 'col') => {
  const t = activeTab(), l = activeLeaf(t)
  if (t && l) void guard(call('pane.split', { tabId: t.id, pane: l.id, dir, kind: 'shell' }))
}
const withTab = (f: (id: string) => void) => () => { const t = activeTab(); if (t) f(t.id) }
export const groupTabs = (ids: string[]) => { const id = 'g' + Date.now().toString(36); void op({ op: 'group.create', id, tabIds: ids }).then(() => set({ editing: `group:${id}`, selected: [] })) }
export const fork = async (terminalId: string) => {
  const s = ui(), m = s.state.terminals[terminalId], t = activeTab()
  if (!m?.sessionId) return toast({ title: 'No conversation to fork yet', kind: 'info' })
  const r = await guard(call('tab.create', { spaceId: t?.spaceId, kind: 'claude', cwd: m.cwd, groupId: t?.groupId ?? null, launch: { resume: m.sessionId, fork: true, model: m.launch.model, permissionMode: m.launch.permissionMode } }))
  if (r) goTab(r.tabId)
}

function nextMarked() {
  const all = ui().state.tabs.filter((t) => !t.settled), cur = activeTab(), i = all.findIndex((t) => t.id === cur?.id)
  const t = [...all.slice(i + 1), ...all.slice(0, Math.max(i, 0))].find((x) => (cur?.color ? x.color === cur.color : isMarked(x)))
  if (t) goTab(t.id); else toast({ title: 'No other marked tab', kind: 'info' }, 1800)
}
export const COMMANDS: Command[] = [
  { id: 'palette', title: 'Command palette', key: 'Cmd+Shift+P', run: () => set({ overlay: { kind: 'palette' } }) },
  { id: 'attention', title: 'Go to next agent that needs you', key: 'Cmd+J', run: nextAttention },
  { id: 'inbox', title: 'Inbox: everything waiting for you', key: 'Cmd+I', run: () => set({ overlay: { kind: 'inbox' } }) },
  { id: 'tab.new', title: 'New tab', key: 'Cmd+T', run: () => void newTab('shell') },
  { id: 'tab.new2', title: 'New tab (second shortcut)', key: 'Cmd+N', run: () => void newTab('shell') },
  { id: 'tab.reopen', title: 'Reopen closed tab', key: 'Cmd+Shift+T', run: () => void guard(call('tab.reopen', {})).then((r) => r && goTab(r.tabId)) },
  { id: 'tab.claude', title: 'New tab running Claude', key: 'Cmd+Alt+T', run: () => void newTab('claude') },
  { id: 'compose', title: 'Start Claude with a prompt and options…', key: 'Cmd+Shift+N', run: () => ui().spaceId ? compose() : void openSpace() },
  { id: 'resume', title: 'Resume a past Claude session…', key: 'Cmd+Shift+R', run: () => set({ overlay: { kind: 'resume' } }) },
  { id: 'fork', title: 'Fork this conversation into a new tab', run: () => { const l = activeLeaf(); if (l) void fork(l.terminalId) } },
  { id: 'tab.edit', title: 'Edit tab: name, color, labels, group', key: 'Cmd+E', run: withTab((id) => { const e = document.querySelector(`[data-title]`) ?? document.querySelector(`[data-tab="${id}"]`); const r = e?.getBoundingClientRect(); set({ card: { tabId: id, x: r ? r.left : 300, y: r ? r.bottom + 8 : 60 } }) }) },
  { id: 'tab.rename', title: 'Rename tab', key: 'F2', run: withTab((id) => set({ editing: `tab:${id}` })) },
  { id: 'tab.pin', title: 'Pin or unpin tab', key: 'Cmd+Shift+K', run: withTab((id) => void op({ op: 'tab.pin', ids: targets(id), pinned: !activeTab()!.pinned })) },
  { id: 'tab.group', title: 'Group selected tabs', key: 'Cmd+G', run: withTab((id) => groupTabs(targets(ui().selected.length ? ui().selected[0]! : id))) },
  { id: 'tab.labels', title: 'Marks for this tab: color, label, icon, note', key: 'Cmd+L', run: withTab((id) => openMarks(targets(id))) },
  { id: 'marks.tabs', title: 'All marked tabs', run: withTab((id) => openMarks([id], 'tabs')) },
  { id: 'marks.settings', title: 'Mark settings: icon style, symbol, title', run: withTab((id) => openMarks([id], 'settings')) },
  { id: 'marks.cycle', title: 'Cycle colors', run: withTab(() => void op(...cycleColor(activeTab()!, ui().state.settings))) },
  { id: 'marks.status', title: 'Cycle PR status', run: withTab(() => void op(...cycleStatus(activeTab()!, ui().state))) },
  { id: 'marks.next', title: 'Next marked tab', run: nextMarked },
  { id: 'marks.remove', title: 'Unmark tab', run: withTab((id) => void op(...removeMark(targets(id)))) },
  { id: 'tab.icon', title: 'Icon for this tab…', run: withTab((id) => set({ overlay: { kind: 'icon', tabIds: targets(id) } })) },
  { id: 'labels', title: 'Labels, colors and icons…', run: () => set({ overlay: { kind: 'labels' } }) },
  { id: 'tab.mute', title: 'Mute or unmute notifications for this tab', run: withTab((id) => void op({ op: 'tab.update', ids: targets(id), patch: { muted: !activeTab()!.muted } })) },
  { id: 'tab.settle', title: 'Put tab away until it needs you', run: withTab((id) => void op({ op: 'tab.update', ids: targets(id), patch: { settled: true } })) },
  { id: 'tab.note', title: 'Note for this tab', run: withTab((tabId) => openNote(tabId)) },
  { id: 'tab.queue', title: 'Queue a prompt for when Claude is free…', key: 'Cmd+Shift+Enter', run: withTab((tabId) => set({ overlay: { kind: 'queue', tabId } })) },
  { id: 'broadcast', title: 'Send a prompt to several tabs…', run: () => set({ overlay: { kind: 'broadcast', tabIds: ui().selected } }) },
  { id: 'snippets', title: 'Insert or manage prompt snippets…', key: 'Cmd+Shift+S', run: () => set({ overlay: { kind: 'snippets' } }) },
  { id: 'tab.next', title: 'Next tab', key: 'Cmd+Shift+]', run: () => stepTab(1) },
  { id: 'tab.prev', title: 'Previous tab', key: 'Cmd+Shift+[', run: () => stepTab(-1) },
  { id: 'pane.right', title: 'Split right', key: 'Cmd+D', run: () => split('row') },
  { id: 'pane.down', title: 'Split down', key: 'Cmd+Shift+D', run: () => split('col') },
  { id: 'pane.zoom', title: 'Zoom or unzoom pane', key: 'Cmd+Enter', run: () => { const t = activeTab(), l = activeLeaf(t); if (t && l && leaves(t.root).length > 1) void op({ op: 'tab.update', ids: [t.id], patch: { zoomedPane: t.zoomedPane ? null : l.id } }) } },
  { id: 'pane.close', title: 'Close pane', key: 'Cmd+W', run: closePane },
  { id: 'pane.toTab', title: 'Move pane to its own tab', run: () => { const t = activeTab(), l = activeLeaf(t); if (t && l) void op({ op: 'pane.toTab', tabId: t.id, pane: l.id }) } },
  { id: 'pane.rename', title: 'Rename pane', run: () => { const l = activeLeaf(); if (l) set({ editing: `pane:${l.terminalId}` }) } },
  { id: 'pane.left', title: 'Focus pane left', key: 'Cmd+Alt+ArrowLeft', run: () => movePaneFocus('left') },
  { id: 'pane.rightFocus', title: 'Focus pane right', key: 'Cmd+Alt+ArrowRight', run: () => movePaneFocus('right') },
  { id: 'pane.up', title: 'Focus pane above', key: 'Cmd+Alt+ArrowUp', run: () => movePaneFocus('up') },
  { id: 'pane.downFocus', title: 'Focus pane below', key: 'Cmd+Alt+ArrowDown', run: () => movePaneFocus('down') },
  { id: 'find', title: 'Find in terminal', key: 'Cmd+F', run: () => { const l = activeLeaf(); if (l) set({ find: l.terminalId }) } },
  { id: 'changes', title: 'Show or hide changes', key: 'Cmd+Shift+G', run: () => set((s) => ({ changes: !s.changes })) },
  { id: 'sidebar', title: 'Show or hide sidebar', key: 'Cmd+B', run: () => set((s) => ({ sidebar: !s.sidebar })) },
  { id: 'space.new', title: 'Open folder as space…', key: 'Cmd+O', run: () => void openSpace() },
  { id: 'space.rename', title: 'Rename space', run: () => { const id = ui().spaceId; if (id) set({ editing: `space:${id}`, sidebar: true }) } },
  { id: 'worktree', title: 'New git worktree…', run: () => { const id = ui().spaceId; if (id) set({ overlay: { kind: 'worktree', spaceId: id } }) } },
  { id: 'zoomIn', title: 'Larger text', key: 'Cmd+=', run: () => void op({ op: 'settings', patch: { fontSize: Math.min(32, ui().state.settings.fontSize + 1) } }) },
  { id: 'zoomOut', title: 'Smaller text', key: 'Cmd+-', run: () => void op({ op: 'settings', patch: { fontSize: Math.max(8, ui().state.settings.fontSize - 1) } }) },
  { id: 'settings', title: 'Settings', key: 'Cmd+,', run: () => set({ overlay: { kind: 'settings' } }) },
  { id: 'data', title: 'Backups, export and import…', run: () => set({ overlay: { kind: 'settings', section: 'Data' } }) },
  { id: 'updates', title: 'Check for updates', run: () => { set({ overlay: { kind: 'settings', section: 'Updates' } }); void window.am.updateCheck() } },
  { id: 'stop', title: 'Stop all terminals and quit…', run: () => void window.am.stopAll() }
]
export const keyOf = (c: Command) => ui().state.settings.keys[c.id] ?? c.key ?? ''
export const runCommand = (id: string) => COMMANDS.find((c) => c.id === id)?.run()

export function chord(e: KeyboardEvent): string {
  const k = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5)
    : ({ BracketLeft: '[', BracketRight: ']', Equal: '=', Minus: '-', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Backslash: '\\', Backquote: '`' } as Record<string, string>)[e.code] ?? e.key
  return [e.metaKey && 'Cmd', e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('+')
}
export const pretty = (k: string) => k.replace('Cmd', '⌘').replace('Ctrl', '⌃').replace('Alt', '⌥').replace('Shift', '⇧').replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('ArrowUp', '↑').replace('ArrowDown', '↓').replace('Enter', '↩').replace(/\+(?!$)/g, '')
export function onKey(e: KeyboardEvent) {
  if (document.querySelector('[data-capture-key]')) return
  const k = chord(e)
  const o = ui().overlay
  if (k === 'Escape' && (ui().menu || o || ui().card || ui().marks)) { e.preventDefault(); e.stopPropagation(); set(ui().menu ? { menu: null } : ui().marks ? { marks: null } : ui().card ? { card: null } : { overlay: null }); return }
  const m = /^(Cmd|Cmd\+Alt)\+([1-9])$/.exec(k)
  if (m) {
    e.preventDefault(); e.stopPropagation()
    const s = ui(), i = Number(m[2]) - 1
    if (m[1] === 'Cmd') { const list = s.state.tabs.filter((t) => t.spaceId === s.spaceId && !t.settled); const t = list[i]; if (t) goTab(t.id) }
    else if (s.state.spaces[i]) goSpace(s.state.spaces[i]!.id)
    return
  }
  const c = COMMANDS.find((x) => keyOf(x) === k)
  if (!c || (o && c.id !== 'palette' && c.id !== 'inbox' && c.id !== 'attention')) return
  e.preventDefault(); e.stopPropagation()
  c.run()
}
