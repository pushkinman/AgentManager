import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// The reference is TabMarks itself, copied unchanged into tests/fixtures.
// @ts-expect-error plain JavaScript
import * as ref from '../fixtures/tabmarks/lib/constants.js'
// @ts-expect-error plain JavaScript
import { SYMBOLS as REF_SYMBOLS } from '../fixtures/tabmarks/lib/symbols.js'
import { emptyState, Tab, type State } from '../../src/shared/model'
import { allColors, BUILTIN_COLORS, colorById, cycleColor, cycleStatus, ICON_STYLES, LABEL_STYLES, MAX_LABELS, quickItems, removeMark, renderMark, rowOrder, setColor, setCustomLabel, setLabel, SHOW_ON, SYMBOL_TEXT, symbolNames, TITLE_MARKERS, visibleColors } from '../../src/shared/marks'
import { readState } from '../../src/shared/state'
import { addDefaultLabels, applyOp, type Op } from '../../src/shared/tabOps'

const flat = (id: string | undefined) => id?.replace('-', '') ?? null
function st(n = 2): State { const s = emptyState(); s.spaces = [{ id: 's', name: null, path: '/x', color: 'blue', parentSpaceId: null, worktreeBranch: null }]; s.tabs = Array.from({ length: n }, (_, i) => Tab.parse({ id: 't' + i, spaceId: 's', name: 'T' + i, root: { type: 'leaf', id: 'p' + i, terminalId: 'x' + i }, focusedPane: 'p' + i, createdAt: 0 })); addDefaultLabels(s); return s }
const run = (s: State, ops: Op[]) => { for (const o of ops) applyOp(s, o) }
const id = (s: State, n: string) => s.labels.find((l) => l.name === n)!.id
const lab = (s: State, n: string | null, t = 0) => run(s, setLabel([s.tabs[t]!], s, n && id(s, n)))

describe('identical to TabMarks', () => {
  it('the 24 colors: names, values, gradients, emoji, groups and order', () => {
    expect(BUILTIN_COLORS.map((c) => ({ ...c }))).toEqual(ref.BUILTIN_COLORS.map((c: { id: string }) => ({ ...c, id: flat(c.id) })))
    const rows = ['Basic', 'Dev', 'Extended', 'Gradients', 'Custom'], want = [...ref.BUILTIN_COLORS].sort((a, b) => rows.indexOf(a.group) - rows.indexOf(b.group)).map((c) => c.name)
    expect(rowOrder(visibleColors(emptyState().settings)).map((c) => c.name)).toEqual(want)
  })
  it('the labels: emoji, text, group, order, color, icon style and symbol', () => {
    const s = emptyState(); addDefaultLabels(s)
    expect(s.labels.map((l) => ({ emoji: l.icon, text: l.name, group: l.group, colorId: l.colorId, iconStyle: l.iconStyle, symbol: l.symbol }))).toEqual(ref.DEFAULT_LABELS.map((l: Record<string, string>) => ({ emoji: l.emoji, text: l.text, group: l.group, colorId: flat(l.colorId), iconStyle: l.iconStyle ?? null, symbol: l.symbol ?? null })))
  })
  it('the 18 symbols, icon styles, title markers, label styles, limits and defaults', () => {
    expect(Object.entries(symbolNames)).toEqual(REF_SYMBOLS.map((x: { id: string; name: string }) => [x.id, x.name])); expect(SYMBOL_TEXT).toEqual(Object.fromEntries(REF_SYMBOLS.map((x: { id: string; text: string }) => [x.id, x.text])))
    const pairs = (l: { id: string; name: string }[]) => l.map((x) => [x.id, x.name])
    expect([ICON_STYLES, SHOW_ON, TITLE_MARKERS, LABEL_STYLES]).toEqual([pairs(ref.ICON_STYLES), pairs(ref.SHOW_ON), pairs(ref.TITLE_MARKERS), pairs(ref.LABEL_STYLES)]); expect(MAX_LABELS).toBe(ref.MAX_LABELS)
    const { iconStyle, symbol, showOn, titleMarker, labelStyle, prCycleGroup } = ref.DEFAULT_SETTINGS; expect(emptyState().settings.marks).toEqual({ iconStyle, symbol, showOn, titleMarker, labelStyle, prCycleGroup })
  })
  it('the drawing code is TabMarks\' own, line for line', () => {
    for (const f of ['symbols', 'favicon']) { const ours = readFileSync(`src/renderer/marks/${f}.js`, 'utf8'), theirs = readFileSync(`tests/fixtures/tabmarks/lib/${f}.js`, 'utf8'); expect(ours.endsWith(theirs), f).toBe(true) }
    expect(readFileSync('src/renderer/marks/symbols.js', 'utf8')).toContain('Copyright (c) 2026 Anton Pushkin')
  })
})
describe('rules for marks', () => {
  it('one label per tab; a label brings its color; a color chosen by hand stays', () => {
    const s = st(), t = () => s.tabs[0]!
    lab(s, 'Awaiting review'); expect([t().labelIds, t().color, t().colorSource]).toEqual([[id(s, 'Awaiting review')], 'devreview', 'label'])
    lab(s, 'Approved'); expect([t().labelIds, t().color]).toEqual([[id(s, 'Approved')], 'devapproved'])
    lab(s, 'Bug'); expect([t().labelIds, t().color, t().colorSource]).toEqual([[id(s, 'Bug')], null, null])
    run(s, setColor(['t0'], 'pink')); lab(s, 'Merged'); expect([t().color, t().colorSource]).toEqual(['pink', 'manual'])
    run(s, setColor(['t0'], null)); lab(s, 'Merged'); expect(t().color).toBe('devmerged'); lab(s, null); expect([t().labelIds, t().color]).toEqual([[], null])
  })
  it('free text replaces a label and drops the color the label brought', () => {
    const s = st(), t = () => s.tabs[0]!
    lab(s, 'Blocked'); run(s, setCustomLabel([t()], '  ask Sam  ')); expect([t().labelIds, t().customLabel, t().color]).toEqual([[], 'ask Sam', null])
    lab(s, 'Draft'); expect([t().customLabel, t().color]).toEqual(['', 'devdraft']); run(s, setCustomLabel([t()], 'x'.repeat(200))); expect(t().customLabel).toHaveLength(60)
    run(s, removeMark(['t0'])); expect([t().labelIds, t().customLabel, t().color]).toEqual([[], '', null])
  })
  it('several tabs at once, each keeping its own hand-picked color', () => {
    const s = st(3); run(s, setColor(['t1'], 'lime')); run(s, setLabel(s.tabs, s, id(s, 'Hotfix'))); expect(s.tabs.map((t) => t.color)).toEqual(['orange', 'lime', 'orange'])
  })
  it('titles and icons exactly as TabMarks writes them, for every setting', () => {
    const s = st(), t = () => s.tabs[0]!, m = s.settings.marks, p = () => renderMark(t(), s)
    expect([p().prefix, p().icon]).toEqual(['', null])
    lab(s, 'Awaiting review'); expect(p().prefix).toBe('🟨 [👀 Awaiting review] '); expect(p().icon).toMatchObject({ style: 'halo', emoji: '👀' })
    m.labelStyle = 'emoji'; expect(p().prefix).toBe('🟨 👀 '); m.labelStyle = 'none'; expect(p().prefix).toBe('🟨 '); m.titleMarker = 'symbol'; m.symbol = 'star'; expect(p().prefix).toBe('★ '); m.titleMarker = 'none'; expect(p().prefix).toBe('')
    m.labelStyle = 'full'; m.titleMarker = 'emoji'; m.showOn = 'icon'; expect([p().prefix, !!p().icon]).toEqual(['', true]); m.showOn = 'title'; expect([p().prefix, p().icon]).toEqual(['🟨 [👀 Awaiting review] ', null]); m.showOn = 'both'
    lab(s, 'Merged'); expect(p().prefix).toBe('🟪 [🔀 Merged] '); expect(p().icon).toMatchObject({ style: 'symbol', symbol: 'merge' })
    run(s, setCustomLabel([t()], 'ask Sam')); m.labelStyle = 'emoji'; expect(p().prefix).toBe('[ask Sam] '); expect(p().icon).toBeNull()
    m.iconStyle = 'emoji'; expect(p().icon).toBeNull(); run(s, setColor(['t0'], 'sunset')); expect(p().icon).toMatchObject({ style: 'badge' }); m.iconStyle = 'none'; expect(p().icon).toBeNull()
    run(s, removeMark(['t0'])); lab(s, 'Bug'); m.iconStyle = 'emoji'; expect(p().icon).toMatchObject({ style: 'emoji', emoji: '🐛', color: null }); m.iconStyle = 'halo'; expect(p().icon).toBeNull()
  })
  it('cycling, quick pick order, hidden and custom colors', () => {
    const s = st(), t = () => s.tabs[0]!
    run(s, cycleColor(t(), s.settings)); expect(t().color).toBe('red'); for (let i = 0; i < 23; i++) run(s, cycleColor(t(), s.settings)); expect(t().color).toBe('devci'); run(s, cycleColor(t(), s.settings)); expect(t().color).toBeNull()
    run(s, cycleStatus(t(), s)); expect(t().labelIds).toEqual([id(s, 'Draft')]); run(s, cycleStatus(t(), s)); expect(t().labelIds).toEqual([id(s, 'Awaiting review')])
    expect(quickItems('awa', s).map((x) => x.label?.name ?? x.text)).toEqual(['Awaiting review', 'awa']); expect(quickItems('rev', s).slice(0, 3).map((x) => x.label?.name ?? x.color?.name)).toEqual(['Reviewing', 'Review', 'Awaiting review']); expect(quickItems('👀', s)[0]!.label!.name).toBe('Awaiting review'); expect(quickItems('  ', s)).toEqual([])
    applyOp(s, { op: 'settings', patch: { customColors: [{ id: 'cabc', name: 'Mine', gradient: ['#111111', '#222222'], emoji: '🔷' }], colorPrefs: { emojis: { red: '🍎' }, hidden: ['blue'] } } })
    expect(allColors(s.settings).at(-1)).toMatchObject({ name: 'Mine', group: 'Custom' }); expect(visibleColors(s.settings).some((c) => c.id === 'blue')).toBe(false); expect(colorById(s.settings, 'red')!.emoji).toBe('🍎'); run(s, setColor(['t0'], 'cabc')); expect(renderMark(t(), s).prefix).toBe('🔷 [👀 Awaiting review] ')
  })
})
describe('what you already have', () => {
  it('older color names still show, tabs with several labels keep them until changed', () => {
    const s = st(); for (const [o, n] of [['slate', 'Gray'], ['amber', 'Yellow'], ['violet', 'Purple']]) expect(colorById(s.settings, o)!.name).toBe(n)
    expect(colorById(s.settings, '#12ab34')).toMatchObject({ value: '#12ab34' })
    s.tabs[0]!.labelIds = [id(s, 'Bug'), id(s, 'Draft')]; s.tabs[0]!.color = 'teal'; expect(renderMark(s.tabs[0]!, s).labelText).toEqual(['[🐛 Bug]', '[📝 Draft]']); lab(s, 'Hotfix'); expect([s.tabs[0]!.labelIds.length, s.tabs[0]!.color]).toEqual([1, 'teal'])
  })
  it('starter labels from 0.2 gain TabMarks\' colors once; labels you changed do not', () => {
    const s = st(); for (const l of s.labels) { l.colorId = null; l.iconStyle = null; l.symbol = null }
    s.labels.find((l) => l.name === 'Draft')!.icon = '🗒️'; const raw = JSON.parse(JSON.stringify({ ...s, labelsAligned: undefined })); for (const l of raw.labels) { delete l.colorId; delete l.iconStyle; delete l.symbol }
    const r = readState(raw).state, get = (n: string) => r.labels.find((l) => l.name === n)!
    expect([get('Approved').colorId, get('Merged').iconStyle, get('Merged').symbol, get('Draft').colorId, get('Bug').colorId]).toEqual(['devapproved', 'symbol', 'merge', null, null])
    get('Approved').colorId = null; expect(readState(JSON.parse(JSON.stringify(r))).state.labels.find((l) => l.name === 'Approved')!.colorId).toBeNull()
  })
  it('every color id is one an older service accepts', () => { for (const c of BUILTIN_COLORS) expect(c.id).toMatch(/^[a-z]+$/) })
})
