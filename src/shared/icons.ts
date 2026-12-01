import { COLORS } from './colors'

/** Symbol ids come from TabMarks (MIT, Anton Pushkin), https://github.com/pushkinman/TabMarks */
export const SYMBOLS = {
  circle: 'Circle', square: 'Square', diamond: 'Diamond', star: 'Star', heart: 'Heart', bookmark: 'Bookmark',
  pr: 'Pull request', merge: 'Merge', eye: 'Review', check: 'Check', cross: 'Cross', hourglass: 'Hourglass',
  comment: 'Comment', bug: 'Bug', flame: 'Flame', lock: 'Blocked', rocket: 'Rocket', flag: 'Flag'
} as const
export type SymbolId = keyof typeof SYMBOLS

const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
/** The first character of the text if it is an emoji, whole (flags, skin tones and joined emoji included). */
export function leadingEmoji(text: string): string | null {
  const g = seg.segment(text.trimStart())[Symbol.iterator]().next().value?.segment ?? ''
  if (g.length > 32) return null
  return /^(?:\p{Regional_Indicator}{2}|[0-9#*]️?⃣)$/u.test(g) || /\p{Extended_Pictographic}/u.test(g) ? g : null
}
/** An icon is one emoji, or `sym:` plus a known symbol id. Anything else is refused. */
export function cleanIcon(v: unknown): string | null {
  if (typeof v !== 'string') return null
  if (v.startsWith('sym:')) return Object.hasOwn(SYMBOLS, v.slice(4)) ? v : null
  const e = leadingEmoji(v)
  return e && e === v.trim() ? e : null
}
/** "🦊 Fox den" → icon and name. */
export function splitIcon(text: string): { icon: string | null; name: string } {
  const t = text.trim(), e = leadingEmoji(t)
  return e ? { icon: e, name: t.slice(e.length).trim() } : { icon: null, name: t }
}
export const iconText = (icon: string | null | undefined) => (!icon || icon.startsWith('sym:') ? '' : icon)

/** The label sets TabMarks ships: emoji, text, color and group. Gray where TabMarks gives none. */
export const DEFAULT_LABELS: readonly (readonly [icon: string, name: string, color: string, group: string])[] = [
  ['❗', 'Important', 'gray', 'General'], ['✏️', 'To do', 'gray', 'General'], ['⏳', 'Waiting', 'gray', 'General'], ['📖', 'Read later', 'gray', 'General'],
  ['📝', 'Draft', 'devdraft', 'Pull requests'], ['👀', 'Awaiting review', 'devreview', 'Pull requests'], ['🔍', 'Reviewing', 'indigo', 'Pull requests'],
  ['🔁', 'Changes requested', 'devblocked', 'Pull requests'], ['💬', 'Needs reply', 'orange', 'Pull requests'], ['✅', 'Approved', 'devapproved', 'Pull requests'],
  ['🚀', 'Ready to merge', 'devapproved', 'Pull requests'], ['🔀', 'Merged', 'devmerged', 'Pull requests'], ['🧪', 'CI running', 'devci', 'Pull requests'],
  ['❌', 'CI failing', 'devblocked', 'Pull requests'], ['⛔', 'Blocked', 'devblocked', 'Pull requests'], ['🧑‍💻', 'My PR', 'gray', 'Pull requests'],
  ['🐛', 'Bug', 'gray', 'Work'], ['🔥', 'Hotfix', 'orange', 'Work'], ['🚧', 'WIP', 'gray', 'Work'], ['📦', 'Release', 'gray', 'Work'],
  ['🚢', 'Deploy', 'gray', 'Work'], ['📌', 'Reference', 'gray', 'Work'], ['🧭', 'Investigating', 'gray', 'Work']
]
/** Offered in the picker: the color emoji, the label emoji, and a few more. Any other can be typed. */
export const EMOJI = [...new Set([...COLORS.map((c) => c.emoji), ...DEFAULT_LABELS.map(([e]) => e), '⭐', '❓', '🔒', '🤖', '💡', '🎨', '🧹', '🗄️', '🌐', '📊', '🎯', '☕', '🎉'])]
