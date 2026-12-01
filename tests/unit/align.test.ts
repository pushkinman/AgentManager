import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript, kept as published
import { BUILTIN_COLORS, DEFAULT_LABELS as THEIRS } from '../fixtures/tabmarks/lib/constants.js'
import { COLORS, colorOf, fill, hex } from '../../src/shared/colors'
import { DEFAULT_LABELS, EMOJI } from '../../src/shared/icons'
import { readState } from '../../src/shared/state'

type C = { id: string; name: string; value?: string; gradient?: string[]; emoji: string }
type L = { emoji: string; text: string; group: string; colorId?: string }
const id = (x: string) => x.replace(/-/g, '')
describe('same colors, emoji and labels as TabMarks', () => {
  it('colors', () => {
    const want = (BUILTIN_COLORS as C[]).map((c) => [id(c.id), c.name, c.value ?? c.gradient![0], c.gradient?.[1], c.emoji])
    expect(COLORS.map((c) => [c.id, c.name, c.value, c.to, c.emoji]).sort()).toEqual(want.sort()); expect(COLORS).toHaveLength(24)
  })
  it('labels, each with its emoji, group and color', () => {
    expect(DEFAULT_LABELS.map(([e, n, c, g]) => [e, n, g, c])).toEqual((THEIRS as L[]).map((l) => [l.emoji, l.text, l.group, l.colorId ? id(l.colorId) : 'gray']))
  })
  it('the emoji picker offers all of them', () => { for (const e of [...COLORS.map((c) => c.emoji), ...DEFAULT_LABELS.map(([x]) => x)]) expect(EMOJI).toContain(e) })
  it('older color names and your own colors still paint', () => {
    expect([colorOf('slate')?.id, colorOf('amber')?.id, colorOf('violet')?.id]).toEqual(['gray', 'yellow', 'purple'])
    expect([hex('#12ab34'), hex(null), hex('nonsense'), fill('ocean'), hex('ocean')]).toEqual(['#12ab34', 'transparent', '#8b8d98', 'linear-gradient(135deg, #00c6ff, #0052d4)', '#00c6ff'])
  })
})
const pane = (n: string) => ({ root: { type: 'leaf', id: 'p' + n, terminalId: 't' + n }, focusedPane: 'p' + n, createdAt: 0 })
const tab = (n: string, x: object) => ({ id: n, spaceId: 's', ...pane(n), ...x })
const base = (x: object) => ({ version: 1, schema: 2, labelsSeeded: true, spaces: [{ id: 's', path: '/x', color: 'amber' }], ...x })
describe('data from earlier versions', () => {
  const from030 = () => base({
    labelsAligned: true,
    labels: [{ id: 'd', name: 'Draft', color: '#6e7781', icon: '📝', group: 'Pull requests', colorId: 'devdraft', iconStyle: null, symbol: null }, { id: 'm', name: 'Merged', color: '#8250df', icon: '🔀', group: 'Pull requests', colorId: 'devmerged', iconStyle: 'symbol', symbol: 'merge' },
      { id: 'o', name: 'Ours', color: 'blue', icon: 'img:abcde', group: 'Team', colorId: 'cmine', iconStyle: null, symbol: null }, { id: 'b', name: 'Bug', color: 'red', icon: '🐛', group: 'Work', colorId: null, iconStyle: null, symbol: null }],
    tabs: [tab('1', { name: 'One', groupId: 'g', color: 'cmine', colorSource: 'manual', labelIds: ['o'], note: 'keep', customLabel: '' }), tab('2', { color: 'cgrad', labelIds: [], customLabel: 'my words', icon: 'img:abcde' }), tab('3', { color: 'devreview', colorSource: 'label', labelIds: ['b'], icon: 'sym:rocket', customLabel: '' })],
    groups: [{ id: 'g', spaceId: 's', name: 'G', color: 'cmine' }],
    closed: [{ id: 'c', at: 1, spacePath: '/x', spaceColor: 'cgrad', terminals: {}, groupName: 'G', groupColor: 'cmine', tab: tab('9', { color: 'cgrad', customLabel: 'gone words', labelIds: [] }) }],
    settings: { fontSize: 17, optionKey: 'left', exclusiveGroups: [], marks: { iconStyle: 'tint' }, customColors: [{ id: 'cmine', name: 'Mine', value: '#123456', emoji: '🔷' }, { id: 'cgrad', name: 'Grad', gradient: ['#aa0000', '#00aa00'], emoji: '' }], customIcons: [{ id: 'abcde', name: 'X', data: 'data:image/png;base64,AAAA' }], colorPrefs: { emojis: {}, hidden: ['lime'] } }
  })
  it('0.3 keeps every name, note, label and color, as plain colors and emoji', () => {
    const { state: s, dropped, repaired } = readState(from030())
    expect([dropped, repaired]).toEqual([[], []])
    expect(s.labels.slice(0, 4).map((l) => [l.name, l.color, l.icon, l.group])).toEqual([['Draft', 'devdraft', '📝', 'Pull requests'], ['Merged', 'devmerged', '🔀', 'Pull requests'], ['Ours', '#123456', null, 'Team'], ['Bug', 'gray', '🐛', 'Work']])
    const names = (ids: string[]) => ids.map((i) => s.labels.find((l) => l.id === i)!.name)
    expect(s.tabs.map((t) => [t.name, t.color, t.icon, names(t.labelIds), t.note])).toEqual([['One', '#123456', null, ['Ours'], 'keep'], [null, '#aa0000', null, ['my words'], ''], [null, 'devreview', 'sym:rocket', ['Bug'], '']])
    expect([s.groups[0]!.color, s.closed[0]!.spaceColor, s.closed[0]!.groupColor, s.closed[0]!.tab.color, names(s.closed[0]!.tab.labelIds)]).toEqual(['#123456', '#aa0000', '#123456', '#aa0000', ['gone words']])
    expect([s.settings.fontSize, s.settings.optionKey, s.settings.exclusiveGroups]).toEqual([17, 'left', ['Pull requests']])
    expect(JSON.stringify(s)).not.toMatch(/colorId|iconStyle|customLabel|colorSource|customColors|customIcons|colorPrefs|labelsAligned/)
  })
  it('happens once: later changes of yours stay', () => {
    const one = JSON.parse(JSON.stringify(readState(from030()).state)); one.labels[0].color = 'pink'; one.settings.exclusiveGroups = []
    const two = readState(one).state; expect([two.labels[0]!.color, two.settings.exclusiveGroups]).toEqual(['pink', []]); expect(two).toEqual(one)
  })
  it('0.2 starter labels are aligned unless you changed them', () => {
    const s = readState(base({ labels: [{ id: 'a', name: 'Waiting', color: 'amber', icon: '⏳', group: 'General' }, { id: 'b', name: 'CI running', color: '#0969da', icon: '🧪', group: 'Pull requests' }, { id: 'c', name: 'Bug', color: 'pink', icon: '🐛', group: 'Work' }, { id: 'd', name: 'Deploy', color: 'blue', icon: '🛳️', group: 'Work' }, { id: 'e', name: 'Mine', color: 'violet', icon: null, group: 'General' }] })).state
    expect(s.labels.map((l) => l.color)).toEqual(['gray', 'devci', 'pink', 'blue', 'violet'])
  })
})
