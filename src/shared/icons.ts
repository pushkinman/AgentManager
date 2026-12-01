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
/** An icon is one emoji, `sym:` plus a known symbol id, or `img:` plus one of your own pictures. Anything else is refused. */
export function cleanIcon(v: unknown): string | null {
  if (typeof v !== 'string') return null
  if (v.startsWith('img:')) return /^img:[a-z]{4,20}$/.test(v) ? v : null
  if (v.startsWith('sym:')) return Object.hasOwn(SYMBOLS, v.slice(4)) ? v : null
  const e = leadingEmoji(v)
  return e && e === v.trim() ? e : null
}
/** "🦊 Fox den" → icon and name. */
export function splitIcon(text: string): { icon: string | null; name: string } {
  const t = text.trim(), e = leadingEmoji(t)
  return e ? { icon: e, name: t.slice(e.length).trim() } : { icon: null, name: t }
}
export const iconText = (icon: string | null | undefined) => (!icon || /^(sym|img):/.test(icon) ? '' : icon)

/** The label sets TabMarks ships: emoji, text, color and group. */
export const DEFAULT_LABELS: readonly (readonly [icon: string, name: string, color: string, group: string])[] = [
  ['❗', 'Important', 'red', 'General'], ['✏️', 'To do', 'blue', 'General'], ['⏳', 'Waiting', 'amber', 'General'], ['📖', 'Read later', 'teal', 'General'],
  ['📝', 'Draft', '#6e7781', 'Pull requests'], ['👀', 'Awaiting review', '#d4a72c', 'Pull requests'], ['🔍', 'Reviewing', 'indigo', 'Pull requests'],
  ['🔁', 'Changes requested', '#cf222e', 'Pull requests'], ['💬', 'Needs reply', 'orange', 'Pull requests'], ['✅', 'Approved', '#1f883d', 'Pull requests'],
  ['🚀', 'Ready to merge', '#1f883d', 'Pull requests'], ['🔀', 'Merged', '#8250df', 'Pull requests'], ['🧪', 'CI running', '#0969da', 'Pull requests'],
  ['❌', 'CI failing', '#cf222e', 'Pull requests'], ['⛔', 'Blocked', '#cf222e', 'Pull requests'], ['🧑‍💻', 'My PR', 'slate', 'Pull requests'],
  ['🐛', 'Bug', 'red', 'Work'], ['🔥', 'Hotfix', 'orange', 'Work'], ['🚧', 'WIP', 'amber', 'Work'], ['📦', 'Release', 'violet', 'Work'],
  ['🚢', 'Deploy', 'blue', 'Work'], ['📌', 'Reference', 'pink', 'Work'], ['🧭', 'Investigating', 'teal', 'Work']
]
export const EMOJI = ['⭐', '❗', '❓', '✅', '❌', '⛔', '⏳', '👀', '🔍', '💬', '🔁', '🔀', '🚀', '🔥', '🐛', '🧪', '🚧', '📦', '🚢', '📌', '📝', '📖', '✏️', '🧭', '🔒', '🧑‍💻', '🤖', '💡', '🎨', '🧹', '🗄️', '🌐', '📊', '🎯', '☕', '🎉']
