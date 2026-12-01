import type { Runtime, Status, Trigger } from './model'

/** Most urgent first; used to roll panes up into tabs, groups and spaces. */
const ORDER: Status[] = ['blocked', 'error', 'done', 'working', 'idle', 'exited', 'none']
export const urgency = (s: Status) => ORDER.indexOf(s)
export const rollup = (list: Status[]): Status =>
  list.reduce<Status>((best, s) => (urgency(s) < urgency(best) ? s : best), 'none')

/** Strip control characters and cap length: this text comes from programs. */
export function clean(text: unknown, max = 300): string {
  if (typeof text !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  const t = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

export interface OscReport {
  state: string; app?: string; id?: string; kind?: string; progress?: number; title?: string; msg?: string
}
const b64 = (v: string) => {
  if (!/^[A-Za-z0-9+/=_-]*$/.test(v)) return ''
  try { return new TextDecoder().decode(Uint8Array.from(atob(v), (c) => c.charCodeAt(0))) } catch { return '' }
}
/** Parse the body of `OSC 7501 ; key=value:key=value`. Returns null if unusable. */
export function parseOsc7501(data: string): OscReport | null {
  if (data.length > 8192) return null
  const out: Record<string, string> = {}
  for (const part of data.split(':')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i)] = part.slice(i + 1)
  }
  if (!out.state) return null
  const r: OscReport = { state: clean(out.state, 32) }
  if (out.app) r.app = clean(out.app, 48)
  if (out.id) r.id = clean(out.id, 48)
  if (out.kind) r.kind = clean(out.kind, 48)
  const p = Number(out.progress)
  if (out.progress && Number.isFinite(p)) r.progress = Math.min(100, Math.max(0, Math.round(p)))
  if (out.title) r.title = clean(b64(out.title), 192)
  if (out.msg) r.msg = clean(b64(out.msg), 500)
  return r
}

export interface HookPayload { hook_event_name?: string; [k: string]: unknown }

export function newRuntime(id: string, cwd: string, now: number): Runtime {
  return {
    id, alive: true, exitCode: null, status: 'none', kind: null, message: null, app: null, source: null,
    since: now, turnStartedAt: null, lastMessage: null, title: '', cwd, progress: null, meter: {}, lost: false, stopAt: null, idleAt: null
  }
}

export interface Change { runtime: Runtime; trigger: Trigger | null; turnMs: number | null; sessionId?: string | null }

function move(r: Runtime, status: Status, now: number, patch: Partial<Runtime> = {}): Change {
  const prev = r.status
  const next: Runtime = { ...r, ...patch, status, since: prev === status ? r.since : now }
  let turnMs: number | null = null
  if (status === 'working' && prev !== 'working' && prev !== 'blocked') next.turnStartedAt = now
  if (status === 'working' && next.turnStartedAt === null) next.turnStartedAt = now
  if ((status === 'done' || status === 'idle' || status === 'error') && r.turnStartedAt !== null) {
    turnMs = now - r.turnStartedAt
    next.turnStartedAt = null
  }
  const trigger: Trigger | null =
    status !== prev && (status === 'done' || status === 'blocked' || status === 'error' || status === 'exited') ? status : null
  return { runtime: next, trigger, turnMs }
}

/** How far apart a Stop hook and the matching idle report may be. */
export const PAIR_MS = 4000

export function applyOsc(r: Runtime, rep: OscReport, now: number): Change {
  const base: Partial<Runtime> = {
    source: 'osc', app: rep.app ?? r.app, kind: rep.kind ?? null,
    progress: rep.progress ?? null, message: rep.msg || null
  }
  switch (rep.state) {
    case 'clear':
      return move(r, 'none', now, { source: null, app: null, kind: null, progress: null, message: null, turnStartedAt: null })
    case 'working': return move(r, 'working', now, { ...base, stopAt: null, idleAt: null })
    case 'blocked': {
      // Keep richer hook detail ("wants to run Bash: …") when the report has no text.
      if (!base.message && r.status === 'blocked') base.message = r.message
      return move(r, 'blocked', now, base)
    }
    case 'error': return move(r, 'error', now, base)
    case 'done': return move(r, 'done', now, base)
    case 'idle':
      // "done" is finished-but-unseen: an idle report must not clear it, only a viewer does.
      if (r.status === 'done' || r.status === 'error') return move(r, r.status, now, { ...base, message: r.message })
      // An idle report alone may be an Esc interrupt. Only a Stop hook means "finished".
      if (r.stopAt !== null && now - r.stopAt < PAIR_MS) return move(r, 'done', now, { ...base, stopAt: null })
      return move(r, 'idle', now, { ...base, idleAt: r.status === 'working' ? now : r.idleAt })
    default: return { runtime: r, trigger: null, turnMs: null }
  }
}

const describeTool = (p: HookPayload): string => {
  const tool = clean(p.tool_name, 60) || 'a tool'
  const input = (p.tool_input ?? {}) as Record<string, unknown>
  if (tool === 'AskUserQuestion') {
    const q = (input.questions as Array<{ question?: string }> | undefined)?.[0]?.question
    return q ? clean(q, 200) : 'has a question for you'
  }
  if (tool === 'ExitPlanMode') return 'has a plan ready for review'
  const arg = clean(input.command ?? input.file_path ?? input.url ?? input.pattern ?? '', 160)
  return `wants to use ${tool}${arg ? `: ${arg}` : ''}`
}

const BLOCKING = new Set(['permission_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input'])

/** Hooks add detail always, but only decide the state if OSC 7501 is not doing so. */
export function applyHook(r: Runtime, p: HookPayload, now: number): Change {
  const osc = r.source === 'osc'
  const set = (s: Status, patch: Partial<Runtime> = {}): Change =>
    osc ? { runtime: { ...r, ...patch, source: 'osc' }, trigger: null, turnMs: null }
        : move(r, s, now, { source: 'hook', app: r.app ?? 'claude-code', ...patch })
  const none: Change = { runtime: r, trigger: null, turnMs: null }
  // Subagent activity must not finish or restart the parent's turn.
  const sub = typeof p.agent_id === 'string'
  switch (p.hook_event_name) {
    case 'SessionStart': {
      const c = set('idle')
      c.sessionId = typeof p.session_id === 'string' ? clean(p.session_id, 80) : null
      return c
    }
    case 'UserPromptSubmit': return sub ? none : set('working', { message: null, kind: null })
    case 'PreToolUse': return set('working', osc ? {} : { message: null })
    case 'PostToolUse': case 'PostToolUseFailure':
      return r.status === 'blocked' && !osc ? set('working', { message: null, kind: null }) : none
    case 'PermissionRequest': return set('blocked', { message: describeTool(p), kind: r.kind ?? 'permission' })
    case 'Notification': {
      const t = String(p.notification_type ?? '')
      if (!BLOCKING.has(t)) return none
      if (r.status === 'blocked') return none
      return set('blocked', { message: clean(p.message) || null, kind: t })
    }
    case 'Stop': {
      if (sub) return none
      const patch: Partial<Runtime> = { lastMessage: clean(p.last_assistant_message, 600) || null, message: null }
      if (osc && r.status === 'idle' && r.idleAt !== null && now - r.idleAt < PAIR_MS) return move(r, 'done', now, { ...patch, idleAt: null })
      return set('done', osc ? { ...patch, stopAt: now } : patch)
    }
    case 'StopFailure':
      return sub ? none : set('error', { message: clean(p.last_assistant_message) || clean(p.error) || 'Turn failed', lastMessage: clean(p.last_assistant_message, 600) || null })
    case 'SessionEnd': return osc ? none : move(r, 'none', now, { source: null, app: null, message: null, kind: null, turnStartedAt: null })
    default: return none
  }
}

/** Someone looked at the terminal. */
export function applySeen(r: Runtime, now: number): Runtime {
  return r.status === 'done' || r.status === 'error' ? { ...r, status: 'idle', since: now, message: null } : r
}

/** Stop never fires on Esc, so without OSC 7501 an interrupt is inferred from quiet output. */
export function applyInterrupt(r: Runtime, now: number): Runtime {
  if (r.source !== 'hook' || (r.status !== 'working' && r.status !== 'blocked')) return r
  return { ...r, status: 'idle', since: now, turnStartedAt: null, message: null, kind: null }
}

export function applyExit(r: Runtime, code: number, now: number): Change {
  const wasAgent = r.status !== 'none'
  const c = move(r, 'exited', now, { alive: false, exitCode: code, turnStartedAt: null, source: null })
  // A plain `exit` in a shell is not news; an agent dying or a failure is.
  if (!wasAgent && code === 0) c.trigger = null
  return c
}
