import { describe, expect, it } from 'vitest'
import { emptyState, Tab } from '../../src/shared/model'
import { applyExit, applyHook, applyInterrupt, applyOsc, applySeen, clean, newRuntime, parseOsc7501, rollup } from '../../src/shared/status'
import { inQuietHours, notificationText, planNotification } from '../../src/shared/notify'

const osc = (r: ReturnType<typeof newRuntime>, d: string, t: number) => applyOsc(r, parseOsc7501(d)!, t)
const start = () => newRuntime('t', '/x', 0)

describe('OSC 7501 parsing', () => {
  it('reads the report Claude Code actually sends', () => {
    expect(parseOsc7501('state=blocked:app=claude-code:kind=auth:msg=TG9naW4gZXhwaXJlZCDCtyBQbGVhc2UgcnVuIC9sb2dpbg=='))
      .toEqual({ state: 'blocked', app: 'claude-code', kind: 'auth', msg: 'Login expired · Please run /login' })
  })
  it('rejects junk, oversized input, and neutralises control characters', () => {
    expect(parseOsc7501('')).toBeNull()
    expect(parseOsc7501('foo=bar')).toBeNull()
    expect(parseOsc7501('state=' + 'x'.repeat(9000))).toBeNull()
    expect(parseOsc7501('state=idle:msg=%%%')!.msg).toBe('')
    expect(parseOsc7501('state=idle:msg=' + btoa('a\x1b]0;evil\x07b\x1b[31mc'))!.msg).toBe('a ]0;evil bc')
    expect(parseOsc7501('state=working:progress=250')!.progress).toBe(100)
    expect(clean('abc‮gnp')).toBe('abc gnp')
  })
})
describe('status reducer', () => {
  it('working → done triggers once, and idle does not clear unseen done', () => {
    let r = osc(start(), 'state=working:app=claude-code', 10).runtime
    const c = osc(r, 'state=done', 5010)
    expect([c.trigger, c.turnMs]).toEqual(['done', 5000])
    expect(osc(c.runtime, 'state=done', 5020).trigger).toBeNull()
    r = osc(c.runtime, 'state=idle', 5030).runtime
    expect(r.status).toBe('done')
    expect(applySeen(r, 6000).status).toBe('idle')
  })
  it('keeps the turn clock across a block', () => {
    let r = osc(start(), 'state=working', 0).runtime
    r = osc(r, 'state=blocked:kind=permission', 1000).runtime
    r = osc(r, 'state=working', 2000).runtime
    expect(osc(r, 'state=done', 3000).turnMs).toBe(3000)
  })
  it('Esc interrupt over OSC (working → idle) is not reported as finished', () => {
    const c = osc(osc(start(), 'state=working', 0).runtime, 'state=idle', 900)
    expect([c.runtime.status, c.trigger]).toEqual(['idle', null])
  })
  it('hooks enrich but do not override OSC', () => {
    let r = osc(start(), 'state=working', 0).runtime
    const c = applyHook(r, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' } }, 5)
    expect([c.runtime.status, c.trigger, c.runtime.message]).toEqual(['working', null, 'wants to use Bash: npm test'])
    r = osc(c.runtime, 'state=blocked', 6).runtime
    expect(r.status).toBe('blocked')
    const stop = applyHook(osc(r, 'state=working', 7).runtime, { hook_event_name: 'Stop', last_assistant_message: 'All good' }, 8)
    expect([stop.runtime.status, stop.runtime.lastMessage]).toEqual(['working', 'All good'])
  })
  it('works from hooks alone', () => {
    let r = applyHook(start(), { hook_event_name: 'SessionStart', session_id: 'abc' }, 0)
    expect(r.sessionId).toBe('abc')
    r = applyHook(r.runtime, { hook_event_name: 'UserPromptSubmit' }, 1)
    r = applyHook(r.runtime, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'ls' } }, 2)
    expect([r.trigger, r.runtime.message]).toEqual(['blocked', 'wants to use Bash: ls'])
    expect(applyHook(r.runtime, { hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'x' }, 3).trigger).toBeNull()
    r = applyHook(r.runtime, { hook_event_name: 'PostToolUse' }, 4)
    expect(r.runtime.status).toBe('working')
    expect(applyInterrupt(r.runtime, 9).status).toBe('idle')
    expect(applyHook(r.runtime, { hook_event_name: 'Stop' }, 5).trigger).toBe('done')
    expect(applyHook(r.runtime, { hook_event_name: 'Stop', agent_id: 'sub' }, 5).trigger).toBeNull()
    expect(applyHook(r.runtime, { hook_event_name: 'StopFailure', error: 'x' }, 5).trigger).toBe('error')
  })
  it('pairs Stop with an idle report in either order', () => {
    const w = osc(start(), 'state=working', 0).runtime
    const stopFirst = applyHook(w, { hook_event_name: 'Stop' }, 100).runtime
    expect(osc(stopFirst, 'state=idle', 200).trigger).toBe('done')
    const idleFirst = osc(w, 'state=idle', 100).runtime
    expect(applyHook(idleFirst, { hook_event_name: 'Stop' }, 200).trigger).toBe('done')
    expect(applyHook(idleFirst, { hook_event_name: 'Stop' }, 9000).trigger).toBeNull()
  })
  it('a plain shell exit is quiet, an agent exit is not', () => {
    expect(applyExit(start(), 0, 1).trigger).toBeNull()
    expect(applyExit(osc(start(), 'state=working', 0).runtime, 0, 1).trigger).toBe('exited')
  })
  it('rolls up by urgency', () => expect(rollup(['idle', 'working', 'blocked', 'done'])).toBe('blocked'))
})
describe('notification policy', () => {
  const settings = emptyState().settings
  const a = { terminalId: 't', trigger: 'done' as const, at: 0, detail: 'x', turnMs: 4000 }
  const ctx = { settings, tab: null, now: new Date(2026, 0, 1, 12), viewing: null }
  const tab = (m: boolean) => Tab.parse({ id: 'a', spaceId: 's', muted: m, root: { type: 'leaf', id: 'p', terminalId: 't' }, focusedPane: 'p', createdAt: 0 })
  it('fires normally, stays silent when viewed, muted, short or quiet', () => {
    expect(planNotification(a, ctx)).toMatchObject({ system: true, toast: true, sound: 'Glass', attention: true })
    expect(planNotification(a, { ...ctx, viewing: 't' }).attention).toBe(false)
    expect(planNotification(a, { ...ctx, tab: tab(true) })).toMatchObject({ system: false, sound: null, attention: true })
    expect(planNotification(a, { ...ctx, settings: { ...settings, minTurnSeconds: 10 } }).system).toBe(false)
    const q = { ...settings, quietHours: { enabled: true, from: '11:00', to: '13:00' } }
    expect(planNotification(a, { ...ctx, settings: q })).toMatchObject({ system: false, toast: true, sound: null })
  })
  it('handles quiet hours past midnight', () => {
    const q = { enabled: true, from: '22:00', to: '08:00' }
    expect(inQuietHours(q, new Date(2026, 0, 1, 23))).toBe(true)
    expect(inQuietHours(q, new Date(2026, 0, 1, 7))).toBe(true)
    expect(inQuietHours(q, new Date(2026, 0, 1, 12))).toBe(false)
  })
  it('hides content on request', () => expect(notificationText(a, 'Tab', 'Space', true)).toEqual({ title: 'Tab finished', subtitle: 'Space', body: '' }))
})
