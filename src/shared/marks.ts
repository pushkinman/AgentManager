import { cleanIcon, leadingEmoji, SYMBOLS } from './icons'
import type { Label, Settings, State, Tab } from './model'
import type { Op } from './tabOps'

/*
 * Colors, labels and the rules for applying them, matching TabMarks (MIT, Copyright (c) 2026 Anton Pushkin),
 * https://github.com/pushkinman/TabMarks. Color ids have no dashes so that older versions accept them.
 */
export interface MarkColor { id: string; name: string; value?: string; gradient?: [string, string]; emoji: string; group: string; builtin?: boolean; hidden?: boolean }
export const BUILTIN_COLORS: readonly MarkColor[] = [
  { id: 'red', name: 'Red', value: '#e5484d', emoji: '🔴', group: 'Basic' }, { id: 'orange', name: 'Orange', value: '#f76b15', emoji: '🟠', group: 'Basic' },
  { id: 'yellow', name: 'Yellow', value: '#f2b705', emoji: '🟡', group: 'Basic' }, { id: 'green', name: 'Green', value: '#30a46c', emoji: '🟢', group: 'Basic' },
  { id: 'blue', name: 'Blue', value: '#0090ff', emoji: '🔵', group: 'Basic' }, { id: 'purple', name: 'Purple', value: '#8e4ec6', emoji: '🟣', group: 'Basic' },
  { id: 'pink', name: 'Pink', value: '#ff8fb1', emoji: '🩷', group: 'Extended' }, { id: 'magenta', name: 'Magenta', value: '#c2298a', emoji: '🌺', group: 'Extended' },
  { id: 'teal', name: 'Teal', value: '#12a594', emoji: '🩵', group: 'Extended' }, { id: 'cyan', name: 'Cyan', value: '#00a2c7', emoji: '💎', group: 'Extended' },
  { id: 'indigo', name: 'Indigo', value: '#3e63dd', emoji: '🫐', group: 'Extended' }, { id: 'lime', name: 'Lime', value: '#8cc21b', emoji: '🍏', group: 'Extended' },
  { id: 'brown', name: 'Brown', value: '#ad7f58', emoji: '🟤', group: 'Extended' }, { id: 'gray', name: 'Gray', value: '#8b8d98', emoji: '🩶', group: 'Extended' },
  { id: 'sunset', name: 'Sunset', gradient: ['#ff7a18', '#d6336c'], emoji: '🌅', group: 'Gradients' }, { id: 'ocean', name: 'Ocean', gradient: ['#00c6ff', '#0052d4'], emoji: '🌊', group: 'Gradients' },
  { id: 'aurora', name: 'Aurora', gradient: ['#00e0a1', '#8e4ec6'], emoji: '🌌', group: 'Gradients' }, { id: 'twilight', name: 'Twilight', gradient: ['#3a1c71', '#d76d77'], emoji: '🌆', group: 'Gradients' },
  { id: 'devdraft', name: 'Draft', value: '#6e7781', emoji: '⬜', group: 'Dev' }, { id: 'devreview', name: 'Review', value: '#d4a72c', emoji: '🟨', group: 'Dev' },
  { id: 'devapproved', name: 'Approved', value: '#1f883d', emoji: '🟩', group: 'Dev' }, { id: 'devmerged', name: 'Merged', value: '#8250df', emoji: '🟪', group: 'Dev' },
  { id: 'devblocked', name: 'Blocked', value: '#cf222e', emoji: '🟥', group: 'Dev' }, { id: 'devci', name: 'CI', value: '#0969da', emoji: '🟦', group: 'Dev' }
]
/** Names used before 0.3. */
const ALIAS: Record<string, string> = { slate: 'gray', amber: 'yellow', violet: 'purple' }
export const COLOR_ROWS = ['Basic', 'Dev', 'Extended', 'Gradients', 'Custom']
export const MAX_LABELS = 40
export const ICON_STYLES = [['halo', 'Halo ring'], ['tint', 'Full color'], ['badge', 'Badge dot'], ['emoji', 'Label emoji badge'], ['symbol', 'Symbol'], ['none', 'None']] as const
export const SHOW_ON = [['both', 'Icon + title'], ['icon', 'Icon only'], ['title', 'Title only']] as const
export const TITLE_MARKERS = [['emoji', 'Color emoji'], ['symbol', 'Symbol'], ['none', 'None']] as const
export const LABEL_STYLES = [['full', 'Emoji + text'], ['emoji', 'Emoji only'], ['none', 'Hidden']] as const
export const SYMBOL_TEXT: Record<string, string> = { circle: '●', square: '■', diamond: '◆', star: '★', heart: '♥', bookmark: '🔖', pr: '⤴', merge: '🔀', eye: '👁', check: '✔', cross: '✖', hourglass: '⏳', comment: '💬', bug: '🐛', flame: '🔥', lock: '🔒', rocket: '🚀', flag: '🚩' }

type Cfg = Pick<State, 'labels' | 'settings'>
export function allColors(s: Settings): MarkColor[] {
  return [...BUILTIN_COLORS.map((c) => ({ ...c, builtin: true, emoji: s.colorPrefs.emojis[c.id] ?? c.emoji, hidden: s.colorPrefs.hidden.includes(c.id) })),
    ...s.customColors.map((c) => ({ ...c, builtin: false, group: 'Custom', hidden: s.colorPrefs.hidden.includes(c.id) }))]
}
export const visibleColors = (s: Settings) => allColors(s).filter((c) => !c.hidden)
export const rowOrder = (l: MarkColor[]) => [...l].sort((a, b) => COLOR_ROWS.indexOf(a.group) - COLOR_ROWS.indexOf(b.group))
export function colorById(s: Settings, id: string | null | undefined): MarkColor | null {
  if (!id) return null
  if (id.startsWith('#')) return { id, name: id, value: id, emoji: '', group: 'Custom' }
  return allColors(s).find((c) => c.id === (ALIAS[id] ?? id)) ?? null
}
export const cssFill = (c: MarkColor | null) => (!c ? 'transparent' : c.gradient ? `linear-gradient(135deg, ${c.gradient[0]}, ${c.gradient[1]})` : c.value!)
export const cssSolid = (c: MarkColor | null) => (!c ? null : c.gradient ? c.gradient[0] : c.value!)

export interface ResolvedLabel { emoji: string; text: string; def: Label | null }
const emojiOf = (l: Label) => (l.icon && !/^(sym|img):/.test(l.icon) ? l.icon : '')
/** Normally one. A tab marked before 0.3 may still carry several until you change it. */
export function labelsOf(t: Tab, cfg: Cfg): ResolvedLabel[] {
  const out = t.labelIds.map((id) => cfg.labels.find((l) => l.id === id)).filter((l) => !!l).map((l) => ({ emoji: emojiOf(l), text: l.name, def: l }))
  return out.length ? out : t.customLabel ? [{ emoji: '', text: t.customLabel, def: null }] : []
}
export interface Render { color: MarkColor | null; labels: ResolvedLabel[]; style: string; symbol: string; marker: string; labelText: string[]; prefix: string; icon: { style: string; symbol: string; emoji: string; color: MarkColor | null } | null }
/** What a mark looks like: title prefix and icon, decided the way TabMarks decides it. */
export function renderMark(t: Tab, cfg: Cfg): Render {
  const m = cfg.settings.marks, color = colorById(cfg.settings, t.color), labels = labelsOf(t, cfg), def = labels[0]?.def
  const own = t.icon?.startsWith('sym:') ? t.icon.slice(4) : null
  const style = own ? 'symbol' : def?.iconStyle || m.iconStyle, symbol = own ?? def?.symbol ?? m.symbol
  let marker = '', labelText: string[] = []
  if (m.showOn !== 'icon') {
    if (color) marker = m.titleMarker === 'emoji' ? color.emoji : m.titleMarker === 'symbol' ? SYMBOL_TEXT[symbol] ?? '' : ''
    if (m.labelStyle !== 'none') labelText = labels.map((l) => (m.labelStyle === 'emoji' && l.emoji ? l.emoji : `[${l.emoji ? l.emoji + ' ' : ''}${l.text}]`))
  }
  const prefix = [marker, ...labelText].filter(Boolean).join(' ')
  let icon: Render['icon'] = null
  if (m.showOn !== 'title' || own) {
    let st: string | null = style
    if (st === 'none') st = null
    if (st === 'emoji' && !labels[0]?.emoji) st = color ? 'badge' : null
    if (st && st !== 'emoji' && !color && !own) st = null
    if (st) icon = { style: st, symbol, emoji: labels[0]?.emoji ?? '', color: color ?? (own ? colorById(cfg.settings, 'gray') : null) }
  }
  return { color, labels, style, symbol, marker, labelText, prefix: prefix ? prefix + ' ' : '', icon }
}
export const isMarked = (t: Tab) => !!(t.color || t.labelIds.length || t.customLabel)

/* ---------- applying marks: plain operations, so a service from an older version understands them ---------- */
const byHand = (t: Tab) => !!t.color && t.colorSource !== 'label'
export const setColor = (ids: string[], color: string | null): Op[] => [{ op: 'tab.update', ids, patch: { color, colorSource: color ? 'manual' : null } }]
export function setLabel(tabs: Tab[], cfg: Cfg, labelId: string | null): Op[] {
  const def = labelId ? cfg.labels.find((l) => l.id === labelId) ?? null : null, ops: Op[] = []
  for (const t of tabs) {
    const patch: Extract<Op, { op: 'tab.update' }>['patch'] = { customLabel: '' }
    // A label's own color applies unless the color was picked by hand.
    if (!byHand(t)) { if (def?.colorId) { patch.color = def.colorId; patch.colorSource = 'label' } else if (t.colorSource === 'label') { patch.color = null; patch.colorSource = null } }
    ops.push({ op: 'tab.clearLabels', ids: [t.id] }, { op: 'tab.update', ids: [t.id], patch })
    if (def) ops.push({ op: 'tab.label', ids: [t.id], labelId: def.id, on: true })
  }
  return ops
}
export function setCustomLabel(tabs: Tab[], text: string): Op[] {
  return tabs.flatMap((t): Op[] => [{ op: 'tab.clearLabels', ids: [t.id] }, { op: 'tab.update', ids: [t.id], patch: { customLabel: text.trim().slice(0, 60), ...(t.colorSource === 'label' ? { color: null, colorSource: null } : {}) } }])
}
export const removeMark = (ids: string[]): Op[] => [{ op: 'tab.clearLabels', ids }, { op: 'tab.update', ids, patch: { color: null, colorSource: null, customLabel: '' } }]
export function cycleColor(t: Tab, s: Settings): Op[] {
  const l = visibleColors(s), cur = colorById(s, t.color)?.id, i = l.findIndex((c) => c.id === cur)
  return l.length ? setColor([t.id], i === -1 ? l[0]!.id : l[i + 1]?.id ?? null) : []
}
export function cycleStatus(t: Tab, cfg: Cfg): Op[] {
  const l = cfg.labels.filter((x) => x.group === cfg.settings.marks.prCycleGroup), i = l.findIndex((x) => x.id === t.labelIds[0])
  return l.length ? setLabel([t], cfg, i === -1 ? l[0]!.id : l[i + 1]?.id ?? null) : []
}
export interface QuickItem { kind: 'label' | 'color' | 'custom'; sc: number; label?: Label; color?: MarkColor; text?: string }
export function quickItems(raw: string, cfg: Cfg): QuickItem[] {
  const q = raw.trim().toLowerCase()
  if (!q) return []
  const score = (x: string | null | undefined) => { const s = (x || '').toLowerCase(); return !s ? 9 : s.startsWith(q) ? 0 : s.split(/[\s/-]+/).some((w) => w.startsWith(q)) ? 1 : s.includes(q) ? 2 : 9 }
  const out: QuickItem[] = []
  for (const l of cfg.labels) { const sc = Math.min(score(l.name), score(l.group) + 1.5, emojiOf(l) && emojiOf(l) === raw.trim() ? 0 : 9); if (sc < 9) out.push({ kind: 'label', sc, label: l }) }
  for (const c of visibleColors(cfg.settings)) { const sc = score(c.name); if (sc < 9) out.push({ kind: 'color', sc: sc + 0.25, color: c }) }
  out.sort((a, b) => a.sc - b.sc)
  out.push({ kind: 'custom', sc: 99, text: raw.trim().slice(0, 60) })
  return out
}
/** The color each starter label carries. Null means it leaves the tab's color alone. */
export const LABEL_COLORS: Record<string, string | null> = { Draft: 'devdraft', 'Awaiting review': 'devreview', Reviewing: 'indigo', 'Changes requested': 'devblocked', 'Needs reply': 'orange', Approved: 'devapproved', 'Ready to merge': 'devapproved', Merged: 'devmerged', 'CI running': 'devci', 'CI failing': 'devblocked', Blocked: 'devblocked', Hotfix: 'orange' }
export const symbolNames = SYMBOLS
export { cleanIcon, leadingEmoji }
