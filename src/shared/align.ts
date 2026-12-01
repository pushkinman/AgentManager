import { isObj } from './keep'
import { DEFAULT_LABELS } from './icons'
import type { State, Tab } from './model'

/** Raised when saved colors and labels need bringing in line again. */
export const MARKS = 1
/** Colors the starter labels had in 0.2. A label still wearing one was never changed by hand. */
const OLD: Record<string, string> = {
  Important: 'red', 'To do': 'blue', Waiting: 'amber', 'Read later': 'teal', Draft: '#6e7781', 'Awaiting review': '#d4a72c', 'Changes requested': '#cf222e', Approved: '#1f883d', 'Ready to merge': '#1f883d',
  Merged: '#8250df', 'CI running': '#0969da', 'CI failing': '#cf222e', Blocked: '#cf222e', 'My PR': 'slate', Bug: 'red', WIP: 'amber', Release: 'violet', Deploy: 'blue', Reference: 'pink', Investigating: 'teal'
}
/** Version 0.3 let you define named colors. They become plain colors. */
export function plainColors(settings: unknown): (c: string) => string {
  const map = new Map<string, string>(), list = isObj(settings) && Array.isArray(settings.customColors) ? settings.customColors : []
  for (const c of list) if (isObj(c) && typeof c.id === 'string') { const v = typeof c.value === 'string' ? c.value : Array.isArray(c.gradient) ? c.gradient[0] : null; if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) map.set(c.id, v) }
  return (c) => map.get(c) ?? c
}
const rows = (raw: Record<string, unknown>, key: string) => new Map((Array.isArray(raw[key]) ? raw[key] : []).filter(isObj).map((x) => [x.id, x]))

/** Runs once on saved state. Called before unknown fields are copied over, so it reads them from the raw file. */
export function alignMarks(s: State, raw: Record<string, unknown>): void {
  const plain = plainColors(raw.settings), labels = rows(raw, 'labels'), tabs = rows(raw, 'tabs'), closed = rows(raw, 'closed')
  for (const l of s.labels) {
    const own = labels.get(l.id)?.colorId, d = DEFAULT_LABELS.find(([icon, name, , group]) => name === l.name && group === l.group && icon === l.icon)
    if (typeof own === 'string' && /^([a-z]+|#[0-9a-fA-F]{6})$/.test(own)) l.color = own
    else if (d && OLD[l.name] === l.color) l.color = d[2]
    l.color = plain(l.color)
    if (l.icon?.startsWith('img:')) l.icon = null
  }
  const tab = (t: Tab, r: unknown) => {
    if (t.color) t.color = plain(t.color)
    if (t.icon?.startsWith('img:')) t.icon = null
    const text = isObj(r) && typeof r.customLabel === 'string' ? r.customLabel.trim() : ''
    if (!text || t.labelIds.length) return
    let l = s.labels.find((x) => x.name.toLowerCase() === text.toLowerCase())
    if (!l) { l = { id: `c${s.labels.length}${text.length}${t.id}`, name: text, color: 'gray', icon: null, group: 'General' }; s.labels.push(l) }
    t.labelIds = [l.id]
  }
  for (const t of s.tabs) tab(t, tabs.get(t.id))
  for (const c of s.closed) { const r = closed.get(c.id); tab(c.tab, r?.tab); c.spaceColor = plain(c.spaceColor); if (c.groupColor) c.groupColor = plain(c.groupColor) }
  for (const x of [...s.spaces, ...s.groups]) x.color = plain(x.color)
  if (raw.labelsAligned === true && !s.settings.exclusiveGroups.length) s.settings.exclusiveGroups = ['Pull requests']
}
/** Fields only 0.3 used. The backup made before the upgrade still has them. */
export function dropOld(s: State): void {
  const gone = (o: unknown, ...k: string[]) => { if (isObj(o)) for (const x of k) delete o[x] }
  for (const l of s.labels) gone(l, 'colorId', 'iconStyle', 'symbol')
  for (const t of [...s.tabs, ...s.closed.map((c) => c.tab)]) gone(t, 'colorSource', 'customLabel')
  gone(s, 'labelsAligned'); gone(s.settings, 'marks', 'customColors', 'customIcons', 'colorPrefs')
}
