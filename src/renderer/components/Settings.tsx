import { useEffect, useState } from 'react'
import { TRIGGERS } from '@shared/model'
import { call } from '../api'
import { chord, COMMANDS, keyOf, pretty, type Command } from '../stores/commands'
import { guard, op, set, useUI } from '../stores/store'
import { Modal, StatusIcon, Toggle } from './bits'
import { Data } from './Data'
import { Icon } from './icons'
import { Labels } from './Labels'
import { AUTHOR, AUTHOR_URL, COPYRIGHT, REPO_URL } from '@shared/about'
import appIcon from '../../../resources/icon.png'

const SECTIONS = [['Alerts', 'bell'], ['Look', 'palette'], ['Labels', 'tag'], ['Claude', 'spark'], ['Keys', 'keyboard'], ['Data', 'folder'], ['Updates', 'away'], ['Service', 'server'], ['About', 'info']] as const
const FONTS = [['SF Mono', 'ui-monospace, Menlo, monospace'], ['Menlo', 'Menlo, Monaco, monospace'], ['Monaco', 'Monaco, monospace'], ['JetBrains Mono', '"JetBrains Mono", ui-monospace, monospace'], ['Fira Code', '"Fira Code", ui-monospace, monospace']] as const

function KeyRow({ c }: { c: Command }) {
  const s = useUI(), [cap, setCap] = useState(false), k = keyOf(c), clash = k && COMMANDS.find((x) => x.id !== c.id && keyOf(x) === k)
  return <div className="srow"><span>{c.title}{clash && <small className="warn">Also used by {clash.title}</small>}</span>
    <button data-capture-key={cap ? '' : undefined} className={`keycap ${cap ? 'lit' : ''}`} onClick={() => setCap(true)} onBlur={() => setCap(false)} onKeyDown={(e) => {
      if (!cap || ['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) return
      e.preventDefault(); e.stopPropagation(); setCap(false)
      if (e.key !== 'Escape') void op({ op: 'settings', patch: { keys: { ...s.state.settings.keys, [c.id]: e.key === 'Backspace' ? '' : chord(e.nativeEvent) } } })
    }}>{cap ? 'Press keys…' : pretty(k) || 'None'}</button></div>
}
function Seg<T extends string>({ value, options, onPick, label }: { value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void; label: string }) {
  return <div className="seg" role="radiogroup" aria-label={label}>{options.map(([v, t]) => <button key={v} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onPick(v)}>{t}</button>)}</div>
}
function Updates() {
  const u = useUI((s) => s.update)
  if (!u) return null
  const st = u.state, when = 'checkedAt' in st && st.checkedAt ? new Date(st.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null
  const line = { off: () => (st as { reason: string }).reason, idle: () => when ? `You have the latest version. Checked at ${when}.` : 'Not checked yet.', checking: () => 'Checking…', downloading: () => `Downloading ${(st as { version: string }).version}, ${(st as { pct: number }).pct}%`, ready: () => `Version ${(st as { version: string }).version} is downloaded and verified.`, blocked: () => (st as { reason: string }).reason, error: () => `Could not update: ${(st as { message: string }).message}` }[st.kind]()
  return <>
    <div className="box">
      <div className="srow"><span>AgentManager {u.version}<small className={st.kind === 'error' || st.kind === 'blocked' ? 'warn' : ''}>{line}</small></span>{st.kind === 'ready' ? <button className="primary" onClick={() => void guard(window.am.updateInstall())}>Restart to update</button> : <button disabled={['off', 'checking', 'downloading'].includes(st.kind)} onClick={() => void window.am.updateCheck()}>Check now</button>}</div>
      <Toggle on={u.auto} label="Check automatically" onChange={(v) => void window.am.updateAuto(v)}>At launch and every four hours. Downloads in the background and asks before installing.</Toggle>
    </div>
    {st.kind === 'ready' && st.notes && <div className="box"><div className="srow col"><span>What's new in {st.version}</span><pre className="notes">{st.notes}</pre></div></div>}
    {u.service && u.service !== u.version && <div className="box"><div className="srow"><span>Background service is still on {u.service}<small>It was left running so your agents were not interrupted. Restart it when they are idle to finish the update.</small></span><button onClick={() => void window.am.serviceRestart()}>Restart service…</button></div></div>}
  </>
}
function About() {
  const v = useUI((s) => s.update?.version)
  return <>
    <div className="about">
      <img src={appIcon} alt="" width={72} height={72} />
      <h3>AgentManager</h3>
      {v && <small>Version {v}</small>}
      <p className="by">Created by <b>{AUTHOR}</b></p>
      <small>Designed, written and maintained by {AUTHOR}. {COPYRIGHT}. Released under the MIT License.</small>
    </div>
    <div className="box">
      <div className="srow"><span>Source code<small>{REPO_URL.replace('https://', '')}</small></span><button onClick={() => void window.am.openUrl(REPO_URL)}>Open on GitHub</button></div>
      <div className="srow"><span>Author<small>{AUTHOR} · {AUTHOR_URL.replace('https://', '')}</small></span><button onClick={() => void window.am.openUrl(AUTHOR_URL)}>Profile</button></div>
    </div>
  </>
}
export function SettingsPanel({ start }: { start?: string }) {
  const s = useUI(), st = s.state.settings, [sec, setSec] = useState<string>(start ?? 'Alerts'), [sounds, setSounds] = useState<string[]>([]), [cli, setCli] = useState('')
  useEffect(() => { void window.am.sounds().then(setSounds); void window.am.cliPath().then(setCli) }, [])
  const put = (patch: Partial<typeof st>) => void op({ op: 'settings', patch })
  const sound = (k: 'soundDone' | 'soundBlocked' | 'soundError', label: string) => <div className="srow"><span>{label}</span><span className="row"><select aria-label={label} value={st[k]} onChange={(e) => { put({ [k]: e.target.value }); if (e.target.value) void window.am.playSound(e.target.value) }}><option value="">None</option>{sounds.map((x) => <option key={x}>{x}</option>)}</select><button onClick={() => void window.am.playSound(st[k])}>Play</button></span></div>
  const num = (k: 'minTurnSeconds' | 'remindMinutes', label: string, unit: string) => <div className="srow"><span>{label}</span><span className="row"><input aria-label={label} className="n" type="number" min={0} value={st[k]} onChange={(e) => put({ [k]: Math.max(0, Number(e.target.value) || 0) })} /><small>{unit}</small></span></div>
  const knownFont = FONTS.find(([, f]) => f === st.fontFamily)
  return (
    <Modal title="Settings" wide>
      <div className="settings">
        <nav>{SECTIONS.map(([x, icon]) => <button key={x} data-autofocus={x === (start ?? 'Alerts') ? '' : undefined} className={x === sec ? 'on' : ''} aria-current={x === sec} onClick={() => setSec(x)}><Icon n={icon} />{x}</button>)}<span className="spring" /><button className="credit" onClick={() => setSec('About')}>AgentManager{s.update?.version ? ` ${s.update.version}` : ''}<br />by {AUTHOR}</button></nav>
        <div className="spane">
          {sec === 'Alerts' && <>
            <div className="box"><table><thead><tr><th>When an agent</th><th>macOS alert</th><th>In app</th><th>Sound</th></tr></thead><tbody>{TRIGGERS.map((t) => <tr key={t}><td><StatusIcon s={t} size={14} /> {{ done: 'finishes', blocked: 'needs you', error: 'hits an error', exited: 'exits unexpectedly' }[t]}</td>{(['system', 'toast', 'sound'] as const).map((c) => <td key={c}><input type="checkbox" role="switch" aria-label={`${t} ${c}`} checked={st.notify[t][c]} onChange={(e) => put({ notify: { ...st.notify, [t]: { ...st.notify[t], [c]: e.target.checked } } })} /></td>)}</tr>)}</tbody></table></div>
            <div className="box">{sound('soundBlocked', 'Needs-you sound')}{sound('soundDone', 'Finished sound')}{sound('soundError', 'Error sound')}</div>
            <div className="box">
              {num('minTurnSeconds', 'Skip turns shorter than', 'seconds')}{num('remindMinutes', 'Remind me while waiting', st.remindMinutes ? 'minutes' : 'off')}
              <Toggle on={st.quietHours.enabled} label="Quiet hours" onChange={(enabled) => put({ quietHours: { ...st.quietHours, enabled } })}>No sounds or macOS alerts</Toggle>
              {st.quietHours.enabled && <div className="srow"><span>From and to</span><span className="row">{(['from', 'to'] as const).map((k) => <input key={k} type="time" aria-label={k} value={st.quietHours[k]} onChange={(e) => put({ quietHours: { ...st.quietHours, [k]: e.target.value } })} />)}</span></div>}
              <Toggle on={st.hideContent} label="Hide message contents" onChange={(hideContent) => put({ hideContent })}>Alerts show the tab name only</Toggle>
            </div>
            <div className="srow plain"><small>Nothing appears? Allow AgentManager in System Settings, Notifications.</small><button onClick={() => void window.am.testNotification()}>Send a test</button></div>
          </>}
          {sec === 'Look' && <>
            <div className="themes" role="radiogroup" aria-label="Theme">{(['auto', 'light', 'dark'] as const).map((t) => <button key={t} role="radio" aria-checked={st.theme === t} className={`theme t-${t} ${st.theme === t ? 'on' : ''}`} onClick={() => put({ theme: t })}><span className="tprev"><i /><b><u /><u /><u /></b></span>{{ auto: 'Match system', light: 'Light', dark: 'Dark' }[t]}</button>)}</div>
            <div className="box">
              <div className="srow"><span>Tabs</span><Seg label="Tabs" value={s.tabPos} options={[['side', 'In the sidebar'], ['top', 'Along the top']]} onPick={(tabPos) => set({ tabPos })} /></div>
              <div className="srow"><span>List density</span><Seg label="List density" value={s.density} options={[['cozy', 'Comfortable'], ['compact', 'Compact']]} onPick={(density) => set({ density })} /></div>
              <div className="srow"><span>Labels on tabs</span><Seg label="Labels on tabs" value={s.labelStyle} options={[['full', 'Emoji and text'], ['icon', 'Emoji only'], ['text', 'Text only']]} onPick={(labelStyle) => set({ labelStyle })} /></div>
              <Toggle on={s.glass} label="Translucent sidebar" onChange={(glass) => set({ glass })} />
            </div>
            <div className="box">
              <div className="srow"><span>Terminal font</span><select aria-label="Terminal font" value={knownFont?.[1] ?? '*'} onChange={(e) => put({ fontFamily: e.target.value === '*' ? 'monospace' : e.target.value })}>{FONTS.map(([n, f]) => <option key={n} value={f}>{n}</option>)}<option value="*">Custom</option></select></div>
              {!knownFont && <div className="srow"><span>Font name</span><input aria-label="Font name" defaultValue={st.fontFamily} onBlur={(e) => put({ fontFamily: e.target.value || 'ui-monospace, Menlo, monospace' })} /></div>}
              <div className="srow"><span>Text size</span><span className="row"><button aria-label="Smaller text" onClick={() => put({ fontSize: Math.max(8, st.fontSize - 1) })}>−</button><span className="nval">{st.fontSize}</span><button aria-label="Larger text" onClick={() => put({ fontSize: Math.min(32, st.fontSize + 1) })}>＋</button></span></div>
              <div className="srow"><span>Scrollback<small>Lines, for new terminals</small></span><input aria-label="Scrollback" className="n wide" type="number" min={500} max={50000} defaultValue={st.scrollback} onBlur={(e) => put({ scrollback: Math.min(50000, Math.max(500, Number(e.target.value) || 8000)) })} /></div>
              <Toggle on={st.copyOnSelect} label="Copy when text is selected" onChange={(copyOnSelect) => put({ copyOnSelect })} />
            </div>
          </>}
          {sec === 'Labels' && <Labels />}
          {sec === 'Claude' && <>
            <div className="box">
              <Toggle on={st.userHooks} label="Track claude in plain terminals" onChange={(on) => void guard(call('userHooks', { on }))}>Adds hooks to ~/.claude/settings.json and saves a backup beside it. They do nothing outside AgentManager, and turning this off removes them.</Toggle>
              <Toggle on={st.keepAwake} label="Keep this Mac awake while agents work" onChange={(keepAwake) => put({ keepAwake })} />
              <div className="srow"><span>Worktree folder</span><input aria-label="Worktree folder" defaultValue={st.worktreeDir} onBlur={(e) => put({ worktreeDir: e.target.value || '~/.agentmanager/worktrees' })} /></div>
            </div>
            <div className="srow plain"><small>Claude tabs started here report status, cost and session without changing your Claude settings.</small></div>
          </>}
          {sec === 'Keys' && <><div className="box"><div className="srow"><span>Option key in terminals<small>Shortcuts sends ⌥ to the program, such as ⌥P for Claude's model switcher. Symbols types π, é and the like.</small></span><Seg label="Option key in terminals" value={st.optionKey ?? 'meta'} options={[['meta', 'Shortcuts'], ['left', 'Left only'], ['symbols', 'Symbols']]} onPick={(optionKey) => put({ optionKey })} /></div></div><div className="srow plain"><small>Click a shortcut to change it. Backspace clears it. ⌘1 to ⌘9 switch tabs, ⌘⌥1 to ⌘⌥9 switch spaces.</small><button onClick={() => put({ keys: {} })}>Reset all</button></div><div className="box">{COMMANDS.map((c) => <KeyRow key={c.id} c={c} />)}</div></>}
          {sec === 'Data' && <Data />}
          {sec === 'Updates' && <Updates />}
          {sec === 'About' && <About />}
          {sec === 'Service' && <>
            <div className="box"><div className="srow"><span>Background service<small>Terminals keep running when you quit or update the app.</small></span><button className="danger" onClick={() => void window.am.stopAll()}>Stop everything…</button></div></div>
            <div className="box"><div className="srow col"><span>Command line<small>Add this alias to your shell profile, then run am help.</small></span><textarea readOnly rows={3} aria-label="Command line alias" value={`alias am="${cli}"`} onFocus={(e) => e.target.select()} /></div></div>
          </>}
        </div>
      </div>
    </Modal>
  )
}
