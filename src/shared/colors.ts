/*
 * Color names, values and emoji are those of TabMarks (MIT, Copyright (c) 2026 Anton Pushkin),
 * https://github.com/pushkinman/TabMarks. Ids have no dashes so that older versions accept them.
 */
export interface NamedColor { id: string; name: string; emoji: string; value: string; to?: string }
export const COLORS: readonly NamedColor[] = [
  { id: 'red', name: 'Red', value: '#e5484d', emoji: '🔴' }, { id: 'orange', name: 'Orange', value: '#f76b15', emoji: '🟠' },
  { id: 'yellow', name: 'Yellow', value: '#f2b705', emoji: '🟡' }, { id: 'green', name: 'Green', value: '#30a46c', emoji: '🟢' },
  { id: 'blue', name: 'Blue', value: '#0090ff', emoji: '🔵' }, { id: 'purple', name: 'Purple', value: '#8e4ec6', emoji: '🟣' },
  { id: 'devdraft', name: 'Draft', value: '#6e7781', emoji: '⬜' }, { id: 'devreview', name: 'Review', value: '#d4a72c', emoji: '🟨' },
  { id: 'devapproved', name: 'Approved', value: '#1f883d', emoji: '🟩' }, { id: 'devmerged', name: 'Merged', value: '#8250df', emoji: '🟪' },
  { id: 'devblocked', name: 'Blocked', value: '#cf222e', emoji: '🟥' }, { id: 'devci', name: 'CI', value: '#0969da', emoji: '🟦' },
  { id: 'pink', name: 'Pink', value: '#ff8fb1', emoji: '🩷' }, { id: 'magenta', name: 'Magenta', value: '#c2298a', emoji: '🌺' },
  { id: 'teal', name: 'Teal', value: '#12a594', emoji: '🩵' }, { id: 'cyan', name: 'Cyan', value: '#00a2c7', emoji: '💎' },
  { id: 'indigo', name: 'Indigo', value: '#3e63dd', emoji: '🫐' }, { id: 'lime', name: 'Lime', value: '#8cc21b', emoji: '🍏' },
  { id: 'brown', name: 'Brown', value: '#ad7f58', emoji: '🟤' }, { id: 'gray', name: 'Gray', value: '#8b8d98', emoji: '🩶' },
  { id: 'sunset', name: 'Sunset', value: '#ff7a18', to: '#d6336c', emoji: '🌅' }, { id: 'ocean', name: 'Ocean', value: '#00c6ff', to: '#0052d4', emoji: '🌊' },
  { id: 'aurora', name: 'Aurora', value: '#00e0a1', to: '#8e4ec6', emoji: '🌌' }, { id: 'twilight', name: 'Twilight', value: '#3a1c71', to: '#d76d77', emoji: '🌆' }
]
/** Names used before 0.3. */
const ALIAS: Record<string, string> = { slate: 'gray', amber: 'yellow', violet: 'purple' }
export const colorOf = (c: string | null | undefined) => (c ? COLORS.find((x) => x.id === (ALIAS[c] ?? c)) ?? null : null)
/** One flat color, for lines, tints and text. */
export const hex = (c: string | null | undefined) => (!c ? 'transparent' : colorOf(c)?.value ?? (/^#[0-9a-f]{6}$/i.test(c) ? c : '#8b8d98'))
/** The color as painted, gradients included. */
export const fill = (c: string | null | undefined) => { const n = colorOf(c); return n?.to ? `linear-gradient(135deg, ${n.value}, ${n.to})` : hex(c) }
