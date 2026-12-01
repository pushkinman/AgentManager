import { describe, expect, it } from 'vitest'
import { cleanIcon, DEFAULT_LABELS, EMOJI, leadingEmoji, splitIcon, SYMBOLS } from '../../src/shared/icons'
import { emptyState, Label, PALETTE, State, Tab } from '../../src/shared/model'
import { addDefaultLabels, applyOp, labelGroups } from '../../src/shared/tabOps'

describe('icons', () => {
  it('reads whole emoji: plain, variation, skin tone, joined, flag, keycap', () => {
    for (const e of ['👀', '✏️', '👋🏽', '🧑‍💻', '👩‍👩‍👧', '🇺🇦', '1️⃣', '❗']) expect(leadingEmoji(`${e} x`), e).toBe(e)
  })
  it('refuses text, digits, unknown symbols, several emoji and markup', () => {
    for (const v of ['a', '1', '#', '', ' ', 'sym:nope', 'sym:__proto__', 'sym:constructor', '👀👀', '<b>', 'x👀', '\u202E', 5, null, {}]) expect(cleanIcon(v), String(v)).toBeNull()
    expect(cleanIcon('sym:merge')).toBe('sym:merge'); expect(cleanIcon('🦊')).toBe('🦊')
    expect(leadingEmoji('👨' + '\u200d👨'.repeat(40))).toBeNull()
  })
  it('splits an icon from a typed name', () => {
    expect(splitIcon('🦊 Fox den')).toEqual({ icon: '🦊', name: 'Fox den' })
    expect(splitIcon('  plain ')).toEqual({ icon: null, name: 'plain' })
    expect(splitIcon('3 tasks')).toEqual({ icon: null, name: '3 tasks' })
    expect(splitIcon('🦊')).toEqual({ icon: '🦊', name: '' })
  })
  it('ships only valid icons, colors and unique names', () => {
    for (const [icon, name, color] of DEFAULT_LABELS) { expect(cleanIcon(icon), name).toBe(icon); expect(PALETTE.includes(color as never) || /^#[0-9a-f]{6}$/.test(color), color).toBe(true) }
    expect(new Set(DEFAULT_LABELS.map((l) => l[1])).size).toBe(23)
    for (const e of EMOJI) expect(cleanIcon(e), e).toBe(e)
    expect(Object.keys(SYMBOLS)).toHaveLength(18)
  })
})
describe('label rules', () => {
  const st = () => { const s = emptyState(); s.spaces = [{ id: 's', name: null, path: '/x', color: 'slate', parentSpaceId: null, worktreeBranch: null }]; s.tabs = ['a', 'b'].map((id) => Tab.parse({ id, spaceId: 's', root: { type: 'leaf', id: 'p' + id, terminalId: 't' + id }, focusedPane: 'p' + id, createdAt: 0 })); addDefaultLabels(s); return s }
  const id = (s: State, n: string) => s.labels.find((l) => l.name === n)!.id
  const on = (s: State, n: string, t = ['a']) => applyOp(s, { op: 'tab.label', ids: t, labelId: id(s, n), on: true })
  it('replaces within a one-at-a-time group and nowhere else', () => {
    const s = st(); applyOp(s, { op: 'settings', patch: { exclusiveGroups: ['Pull requests'] } })
    on(s, 'Draft'); on(s, 'Bug'); on(s, 'Approved'); on(s, 'Hotfix')
    expect(s.tabs[0]!.labelIds).toEqual(['Bug', 'Approved', 'Hotfix'].map((n) => id(s, n)))
    applyOp(s, { op: 'tab.label', ids: ['a'], labelId: id(s, 'Approved'), on: false })
    expect(s.tabs[0]!.labelIds).toEqual(['Bug', 'Hotfix'].map((n) => id(s, n)))
    applyOp(s, { op: 'settings', patch: { exclusiveGroups: [] } }); on(s, 'Draft'); on(s, 'Merged')
    expect(s.tabs[0]!.labelIds).toHaveLength(4)
    applyOp(s, { op: 'tab.clearLabels', ids: ['a'] }); expect(s.tabs[0]!.labelIds).toEqual([])
  })
  it('seeding never duplicates or overwrites a label you already have', () => {
    const s = emptyState(); s.labels = [{ id: 'mine', name: 'bug', color: 'teal', icon: null, group: 'Mine', colorId: null, iconStyle: null, symbol: null }]
    addDefaultLabels(s); addDefaultLabels(s)
    expect(s.labels).toHaveLength(23)
    expect(s.labels.find((l) => l.id === 'mine')).toMatchObject({ color: 'teal', group: 'Mine' })
    expect(labelGroups(s)).toEqual(['Mine', 'General', 'Pull requests', 'Work'])
  })
  it('cleans icons on save and update, defaults the group, moves labels', () => {
    const s = st()
    applyOp(s, { op: 'label.save', label: { id: 'x', name: ' N ', color: 'red', icon: 'evil<script>', group: '  ', colorId: null, iconStyle: null, symbol: 'nope' } })
    expect(s.labels.find((l) => l.id === 'x')).toMatchObject({ name: 'N', icon: null, group: 'General' })
    applyOp(s, { op: 'tab.update', ids: ['a'], patch: { icon: 'zzz' } }); expect(s.tabs[0]!.icon).toBeNull()
    applyOp(s, { op: 'tab.update', ids: ['a'], patch: { icon: '🦊' } }); applyOp(s, { op: 'tab.update', ids: ['a'], patch: { color: 'red' } }); expect(s.tabs[0]!.icon).toBe('🦊')
    applyOp(s, { op: 'label.move', id: 'x', before: s.labels[0]!.id }); expect(s.labels[0]!.id).toBe('x')
    applyOp(s, { op: 'label.move', id: 'x', before: 'x' }); applyOp(s, { op: 'label.move', id: 'nope', before: null }); expect(s.labels[0]!.id).toBe('x')
    applyOp(s, { op: 'label.move', id: 'x', before: null }); expect(s.labels.at(-1)!.id).toBe('x')
  })
  it('reads labels and tabs saved by version 0.1.1', () => {
    expect(Label.parse({ id: 'o', name: 'old', color: 'red' })).toEqual({ id: 'o', name: 'old', color: 'red', icon: null, group: 'General', colorId: null, iconStyle: null, symbol: null })
    const s = State.parse({ version: 1, labels: [{ id: 'o', name: 'old', color: 'red' }] })
    expect([s.labelsSeeded, s.settings.exclusiveGroups]).toEqual([false, []])
  })
})
