import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DaemonClient } from '../shared/client'
import { socketPath } from '../shared/paths'
import type { Runtime, State, Tab } from '../shared/model'
import { iconText, splitIcon } from '../shared/icons'
import { setLabel } from '../shared/marks'
import { leaves, rollupOf, spaceName, tabName, uid } from '../shared/tabOps'

const HELP = `am: control AgentManager from a terminal

  am ls [--json]                               list tabs and their status
  am new [--path DIR] [--shell] [--name N] [--model M] [--mode MODE] [PROMPT]
  am send TAB TEXT   (or - for stdin)          type a prompt and press Enter
  am read TAB [--lines N]                      print the terminal's text
  am wait TAB [--for done|blocked|idle|any] [--timeout SECONDS]
  am focus TAB | am rename TAB NAME | am close TAB
  am label TAB LABEL [--off] [--color COLOR] [--icon EMOJI]
  am notify TEXT                               show a message in the app

TAB is an id, a name, or "." for the tab this command runs in. Add --json for JSON output.
Sending to an agent that is waiting for a decision is refused.`

const argv = process.argv.slice(2), opt: Record<string, string | true> = {}, pos: string[] = []
const BOOL = new Set(['json', 'shell', 'off', 'help'])
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]!
  if (a === '--') { pos.push(...argv.slice(i + 1)); break }
  if (a.startsWith('--')) { const k = a.slice(2); opt[k] = BOOL.has(k) ? true : argv[++i] ?? '' } else pos.push(a)
}
const print = (o: unknown, text: string) => console.log(opt.json ? JSON.stringify(o, null, 2) : text)

async function main() {
  const [cmd, ...rest] = pos
  if (!cmd || opt.help || cmd === 'help') { console.log(HELP); return }
  const c = await DaemonClient.connect(process.env.AM_SOCKET || socketPath(), 'cli').catch(() => { throw new Error('AgentManager is not running.') })
  let { state, runtime } = await c.call('snapshot', {})
  const title = (id: string) => runtime[id]?.title ?? ''
  const name = (t: Tab) => tabName(t, state, title)
  const find = (q: string | undefined): Tab => {
    if (!q) throw new Error('Which tab?')
    if (q === '.') { const t = state.tabs.find((t) => leaves(t.root).some((l) => l.terminalId === process.env.AM_TERMINAL_ID)); if (t) return t; throw new Error('Not inside an AgentManager tab') }
    const hits = state.tabs.filter((t) => t.id === q || leaves(t.root).some((l) => l.terminalId === q))
    const m = hits.length ? hits : state.tabs.filter((t) => name(t).toLowerCase() === q.toLowerCase())
    if (m.length > 1) throw new Error(`"${q}" matches ${m.length} tabs; use an id: ${m.map((t) => t.id).join(', ')}`)
    if (!m[0]) throw new Error(`No tab "${q}"`)
    return m[0]
  }
  const term = (t: Tab) => (leaves(t.root).find((l) => l.id === t.focusedPane) ?? leaves(t.root)[0]!).terminalId
  switch (cmd) {
    case 'ls': {
      const rows = state.tabs.map((t) => ({ id: t.id, name: name(t), space: spaceName(state.spaces.find((s) => s.id === t.spaceId)!), group: state.groups.find((g) => g.id === t.groupId)?.name ?? null, labels: t.labelIds.map((l) => state.labels.find((x) => x.id === l)).filter((l) => !!l).map((l) => `${iconText(l.icon)} ${l.name}`.trim()), icon: t.icon, pinned: t.pinned, status: rollupOf(t, runtime) }))
      print(rows, rows.map((r) => `${r.id.padEnd(11)} ${r.status.padEnd(8)} ${r.space.padEnd(16)} ${r.name}${r.group ? `  (${r.group})` : ''}${r.labels.length ? `  [${r.labels.join(', ')}]` : ''}`).join('\n') || 'No tabs')
      break
    }
    case 'new': {
      const r = await c.call('tab.create', { path: resolve(String(opt.path ?? process.cwd())), kind: opt.shell ? 'shell' : 'claude', name: opt.name ? String(opt.name) : undefined, launch: { prompt: rest.join(' ') || undefined, model: opt.model ? String(opt.model) : undefined, permissionMode: opt.mode as never } })
      print(r, r.tabId); break
    }
    case 'send': {
      const t = find(rest[0]), text = rest[1] === '-' ? readFileSync(0, 'utf8') : rest.slice(1).join(' ')
      if (!text) throw new Error('Nothing to send')
      const id = term(t), since = runtime[id]?.since
      await c.call('send', { id, text })
      // Return once the agent has picked it up, so a following `am wait` sees this turn and not the last one.
      for (let i = 0; runtime[id]?.app && i < 25; i++) {
        await new Promise((r) => setTimeout(r, 200))
        ;({ state, runtime } = await c.call('snapshot', {}))
        if (runtime[id]?.since !== since) break
      }
      print({ ok: true }, 'sent'); break
    }
    case 'read': { const r = await c.call('read', { id: term(find(rest[0])), lines: Number(opt.lines) || 100 }); print(r, r.text); break }
    case 'wait': {
      const id = term(find(rest[0])), want = String(opt.for ?? 'any'), limit = Number(opt.timeout) * 1000 || 0, t0 = Date.now()
      const ok = (r?: Runtime) => !!r && (want === 'any' ? r.status !== 'working' && r.status !== 'none' : r.status === want || (want === 'done' && r.status === 'idle'))
      while (!ok(runtime[id])) {
        if (!runtime[id]) throw new Error('Tab closed')
        if (limit && Date.now() - t0 > limit) throw new Error('Timed out')
        await new Promise((r) => setTimeout(r, 300))
        ;({ state, runtime } = await c.call('snapshot', {}))
      }
      print(runtime[id], runtime[id]!.status); break
    }
    case 'focus': await c.call('focusTab', { tabId: find(rest[0]).id }); print({ ok: true }, 'ok'); break
    case 'close': await c.call('tab.close', { ids: [find(rest[0]).id] }); print({ ok: true }, 'closed'); break
    case 'rename': await c.call('op', { ops: [{ op: 'tab.rename', id: find(rest[0]).id, name: rest.slice(1).join(' ') }] }); print({ ok: true }, 'renamed'); break
    case 'label': {
      const t = find(rest[0]), n = rest.slice(1).join(' ')
      let l = state.labels.find((x) => x.name.toLowerCase() === n.toLowerCase())
      if (!l) { if (opt.off) throw new Error(`No label "${n}"`); const t2 = splitIcon(n); l = state.labels.find((x) => x.name.toLowerCase() === t2.name.toLowerCase()) ?? { id: uid(), name: t2.name || n, color: 'blue', icon: opt.icon ? String(opt.icon) : t2.icon, group: 'General', colorId: opt.color ? String(opt.color) : null, iconStyle: null, symbol: null }; await c.call('op', { ops: [{ op: 'label.save', label: l }] }) }
      ({ state } = await c.call('snapshot', {})); await c.call('op', { ops: setLabel([state.tabs.find((x) => x.id === t.id)!], state, opt.off ? null : l.id) }); print({ ok: true }, 'ok'); break
    }
    case 'notify': await c.call('notify', { id: process.env.AM_TERMINAL_ID, text: rest.join(' ') }); print({ ok: true }, 'ok'); break
    default: throw new Error(`Unknown command ${cmd}. Try: am help`)
  }
  c.close()
}
main().then(() => process.exit(0), (e: Error) => { console.error(`am: ${e.message}`); process.exit(1) })
export type { State }
