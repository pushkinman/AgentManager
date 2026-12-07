import { describe, expect, it } from 'vitest'
import { emptyState, State, Tab } from '../../src/shared/model'
import { applyOp, leaves, removePane, tabName } from '../../src/shared/tabOps'

const tab = (id: string, spaceId = 's1', extra = {}): Tab =>
  Tab.parse({ id, spaceId, root: { type: 'leaf', id: 'p' + id, terminalId: 't' + id }, focusedPane: 'p' + id, createdAt: 0, ...extra })
function state(...ids: string[]): State {
  const s = emptyState()
  s.spaces = [{ id: 's1', name: null, path: '/x/repo', color: 'slate', parentSpaceId: null, worktreeBranch: null },
    { id: 's2', name: 'Two', path: '/y', color: 'slate', parentSpaceId: null, worktreeBranch: null }]
  s.tabs = ids.map((i) => tab(i))
  for (const i of ids) s.terminals['t' + i] = { id: 't' + i, cwd: '/x/repo', kind: 'shell', launch: {}, name: null, sessionId: null, past: [], pinned: false, claudeName: null, namedSession: null }
  return s
}
const order = (s: State) => s.tabs.map((t) => t.id).join('')

describe('rename', () => {
  it('keeps the user name over automatic titles and reverts on empty', () => {
    const s = state('a')
    expect(tabName(s.tabs[0]!, s, () => '✳ Fix login')).toBe('Fix login')
    applyOp(s, { op: 'tab.rename', id: 'a', name: '  My   tab ' })
    expect(tabName(s.tabs[0]!, s, () => 'other')).toBe('My tab')
    applyOp(s, { op: 'tab.rename', id: 'a', name: '  ' })
    expect(tabName(s.tabs[0]!, s, () => 'other')).toBe('other')
  })
})
describe('pins and groups', () => {
  it('pins to the front and leaves the group', () => {
    const s = state('a', 'b', 'c')
    applyOp(s, { op: 'group.create', id: 'g', tabIds: ['b', 'c'] })
    applyOp(s, { op: 'tab.pin', ids: ['c'], pinned: true })
    expect(order(s)).toBe('cab')
    expect(s.tabs[0]!.groupId).toBeNull()
  })
  it('keeps groups contiguous and removes empty ones', () => {
    const s = state('a', 'b', 'c', 'd')
    applyOp(s, { op: 'group.create', id: 'g', tabIds: ['a', 'd'], name: 'G' })
    expect(order(s)).toBe('adbc')
    applyOp(s, { op: 'group.ungroup', id: 'g' })
    expect(s.groups).toHaveLength(0)
  })
  it('moves pinned groups after pinned tabs and before the rest', () => {
    const s = state('a', 'b', 'c', 'd')
    applyOp(s, { op: 'group.create', id: 'g', tabIds: ['c', 'd'] })
    applyOp(s, { op: 'group.update', id: 'g', patch: { pinned: true } })
    applyOp(s, { op: 'tab.pin', ids: ['b'], pinned: true })
    expect(order(s)).toBe('bcda')
  })
  it('drags tabs in and out of a group and reorders', () => {
    const s = state('a', 'b', 'c')
    applyOp(s, { op: 'group.create', id: 'g', tabIds: ['a'] })
    applyOp(s, { op: 'tab.move', ids: ['c'], before: null, groupId: 'g' })
    expect(order(s)).toBe('acb')
    applyOp(s, { op: 'tab.move', ids: ['c'], before: 'a', groupId: null })
    expect(order(s)).toBe('cab')
    expect(s.tabs.find((t) => t.id === 'c')!.groupId).toBeNull()
  })
  it('moves a group with its tabs to another space', () => {
    const s = state('a', 'b')
    applyOp(s, { op: 'group.create', id: 'g', tabIds: ['a', 'b'] })
    applyOp(s, { op: 'group.space', id: 'g', spaceId: 's2' })
    expect(s.tabs.every((t) => t.spaceId === 's2' && t.groupId === 'g')).toBe(true)
  })
  it('ignores moves to unknown spaces, groups and tabs', () => {
    const s = state('a', 'b')
    applyOp(s, { op: 'tab.space', ids: ['a'], spaceId: 'nope' })
    applyOp(s, { op: 'tab.move', ids: ['zzz'], before: 'a' })
    applyOp(s, { op: 'tab.move', ids: ['a'], before: null, groupId: 'nope' })
    expect(s.tabs.every((t) => t.spaceId === 's1' && t.groupId === null)).toBe(true)
  })
})
describe('labels', () => {
  it('merges without duplicates and deletes everywhere', () => {
    const s = state('a', 'b')
    for (const id of ['x', 'y']) applyOp(s, { op: 'label.save', label: { id, name: id, color: 'red', icon: null, group: 'General' } })
    applyOp(s, { op: 'tab.label', ids: ['a', 'b'], labelId: 'x', on: true })
    applyOp(s, { op: 'tab.label', ids: ['a'], labelId: 'y', on: true })
    applyOp(s, { op: 'label.merge', from: 'x', into: 'y' })
    expect(s.tabs.map((t) => t.labelIds)).toEqual([['y'], ['y']])
    applyOp(s, { op: 'label.delete', id: 'y' })
    expect(s.tabs.every((t) => t.labelIds.length === 0)).toBe(true)
  })
})
describe('panes', () => {
  it('collapses the split when one side is removed', () => {
    const root = { type: 'split', id: 'x', dir: 'row', ratio: 0.5, a: { type: 'leaf', id: '1', terminalId: 'a' }, b: { type: 'leaf', id: '2', terminalId: 'b' } } as const
    expect(removePane(root, '1')).toEqual(root.b)
  })
  it('moves a pane to its own tab', () => {
    const s = state('a')
    s.tabs[0]!.root = { type: 'split', id: 'x', dir: 'row', ratio: 0.5, a: s.tabs[0]!.root, b: { type: 'leaf', id: 'p2', terminalId: 'tz' } }
    applyOp(s, { op: 'pane.toTab', tabId: 'a', pane: 'p2', newTabId: 'n' })
    expect(order(s)).toBe('an')
    expect(leaves(s.tabs[1]!.root)[0]!.terminalId).toBe('tz')
  })
})
it('rejects invalid settings', () => {
  const s = state('a')
  expect(() => applyOp(s, { op: 'settings', patch: { fontSize: 900 } })).toThrow()
  expect(s.settings.fontSize).toBe(13)
})

describe('groups you keep', () => {
  it('stay when their last tab leaves, go when ungrouped or when their space closes; others vanish as before', () => {
    const s = state('a', 'b')
    applyOp(s, { op: 'group.create', id: 'g1', tabIds: ['a'] })
    applyOp(s, { op: 'group.create', id: 'g2', tabIds: ['b'] })
    applyOp(s, { op: 'group.update', id: 'g1', patch: { keep: true } })
    applyOp(s, { op: 'tab.move', ids: ['a', 'b'], before: null, groupId: null })
    expect(s.groups.map((g) => g.id)).toEqual(['g1'])
    applyOp(s, { op: 'tab.move', ids: ['a'], before: null, groupId: 'g1' })
    expect(s.tabs.find((t) => t.id === 'a')!.groupId).toBe('g1')
    applyOp(s, { op: 'group.ungroup', id: 'g1' })
    expect(s.groups).toEqual([])
    applyOp(s, { op: 'group.create', id: 'g3', tabIds: ['a'] })
    applyOp(s, { op: 'group.update', id: 'g3', patch: { keep: true } })
    s.tabs = []; s.spaces = []
    applyOp(s, { op: 'ui', patch: {} })
    expect(s.groups).toEqual([])
  })
})
