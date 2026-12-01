import type { Attention, Settings, Tab } from './model'

export interface NotifyContext {
  settings: Settings; tab: Tab | null; now: Date
  /** Terminal the user is looking at right now, if a window is focused. */
  viewing: string | null
}
export interface NotifyPlan { system: boolean; toast: boolean; sound: string | null; attention: boolean }

export function inQuietHours(q: Settings['quietHours'], now: Date): boolean {
  if (!q.enabled) return false
  const mins = (s: string) => { const [h = 0, m = 0] = s.split(':').map(Number); return h * 60 + m }
  const t = now.getHours() * 60 + now.getMinutes(), from = mins(q.from), to = mins(q.to)
  if (from === to) return false
  return from < to ? t >= from && t < to : t >= from || t < to
}

const SILENT: NotifyPlan = { system: false, toast: false, sound: null, attention: false }

export function planNotification(a: Attention, c: NotifyContext): NotifyPlan {
  if (c.viewing === a.terminalId) return SILENT
  const s = c.settings
  if (c.tab?.muted) return { ...SILENT, attention: true }
  if (a.trigger === 'done' && a.turnMs !== null && a.turnMs < s.minTurnSeconds * 1000) return { ...SILENT, attention: true }
  const ch = s.notify[a.trigger]
  const quiet = inQuietHours(s.quietHours, c.now)
  const name = a.trigger === 'blocked' ? s.soundBlocked : a.trigger === 'done' ? s.soundDone : s.soundError
  return { system: ch.system && !quiet, toast: ch.toast, sound: ch.sound && !quiet && name ? name : null, attention: true }
}

export function notificationText(a: Attention, tabName: string, spaceName: string, hide: boolean) {
  const verb = { done: 'finished', blocked: 'needs you', error: 'hit an error', exited: 'exited' }[a.trigger]
  return { title: `${tabName} ${a.reminder ? 'still ' : ''}${verb}`, subtitle: spaceName, body: hide ? '' : a.detail }
}
