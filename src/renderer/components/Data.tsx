import { useEffect, useState } from 'react'
import type { DataInfo, ExportRow } from '@shared/protocol'
import type { Counts } from '@shared/state'
import { call } from '../api'
import { fail, goTab, guard, op, set, toast, useUI } from '../stores/store'
import { dur, StatusIcon, Toggle, useNow } from './bits'

const many = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
export const describe = (c: Counts) => [many(c.spaces, 'space'), many(c.tabs, 'tab'), ...(c.groups ? [many(c.groups, 'group')] : []), many(c.labels, 'label')].join(', ')
const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`)
const WHY: Record<string, string> = { auto: 'Automatic', upgrade: 'Before an update', manual: 'Made by you', 'before-restore': 'Before a restore', 'before-import': 'Before an import', recovery: 'Recovery' }

export function Data() {
  const s = useUI(), st = s.state.settings, [d, setD] = useState<DataInfo | null>(null), [err, setErr] = useState(''), [conv, setConv] = useState(true), [busy, setBusy] = useState('')
  const now = useNow(true, 2000)
  const load = () => call('data.info', {}).then((x) => { setD(x); setErr('') }, (e) => setErr(/Unknown method/.test(e.message) ? 'The background service is from an older version. Restart it in Updates to use this.' : e.message))
  useEffect(() => { void load() }, [s.health?.savedAt])
  const run = async (what: string, f: () => Promise<unknown>) => { setBusy(what); try { await f() } catch (e) { fail(e) } finally { setBusy(''); void load() } }
  const reopenHere = () => set({ overlay: { kind: 'settings', section: 'Data' } })
  const exportAll = () => run('export', async () => {
    const file = await window.am.saveDialog(`AgentManager-${new Date().toISOString().slice(0, 10)}.agentmanager`)
    if (!file) return
    const r = await call('data.export', { file, conversations: conv })
    toast({ title: 'Exported and checked', body: `${describe(r.counts)}${r.conversations ? `, ${many(r.conversations, 'conversation')}` : ''} · ${size(r.bytes)}`, kind: 'done' })
  })
  const importFrom = () => run('import', async () => {
    const file = await window.am.openDialog()
    if (!file) return
    const x: ExportRow = await call('data.inspect', { file })
    const go = (mode: 'merge' | 'replace') => void call('data.import', { file, mode }).then((r) => { toast({ title: mode === 'merge' ? 'Import added' : 'Import restored', body: `Now: ${describe(r.counts)}`, kind: 'done' }); reopenHere() }, fail)
    set({ overlay: { kind: 'choose', title: 'Import this file?', body: `Made ${new Date(x.at).toLocaleString()} with version ${x.app || 'unknown'}. It holds ${describe(x.counts)}${x.conversations ? ` and ${many(x.conversations, 'conversation')}` : ''}.${x.repaired ? ` ${many(x.repaired, 'damaged item')} will be repaired.` : ''} A backup is made first. Queued prompts become notes, and permission modes return to asking.`, options: [{ label: 'Add to what is here', run: () => go('merge') }, { label: 'Replace everything', danger: true, run: () => go('replace') }] } })
  })
  if (err) return <div className="srow plain"><small className="warn">{err}</small></div>
  if (!d) return <div className="srow plain"><small>Loading…</small></div>
  return <>
    <div className="box">
      <div className="srow"><span><span className="saved">{d.health.error ? <StatusIcon s="error" size={14} /> : <StatusIcon s="done" size={14} />}{d.health.error ?? `Everything is saved${d.health.savedAt ? `, last change ${dur(now - d.health.savedAt)} ago` : ''}`}</span><small>{describe(d.counts)}, {many(d.conversations.count, 'kept conversation')}{d.conversations.count ? ` (${size(d.conversations.bytes)})` : ''}</small></span><button disabled={!!busy} onClick={() => void run('backup', async () => { await call('data.backup', {}); toast({ title: 'Backup made', kind: 'info' }, 2000) })}>Back up now</button></div>
      {d.health.notes.map((n, i) => <div key={i} className="srow"><small className="warn">{n}</small></div>)}
    </div>
    <div className="box">
      <div className="srow"><span>Export<small>One file with your setup, for safekeeping or another Mac. It can contain private conversations, so store it accordingly.</small></span><button className="primary" disabled={!!busy} onClick={() => void exportAll()}>{busy === 'export' ? 'Exporting…' : 'Export…'}</button></div>
      <Toggle on={conv} label="Include Claude conversations" onChange={setConv} />
      <div className="srow"><span>Import<small>Checks the file, shows what is in it, then asks.</small></span><button disabled={!!busy} onClick={() => void importFrom()}>Import…</button></div>
    </div>
    <div className="box">
      <div className="srow"><span>Backups<small>Every ten minutes while things change, before updates, restores and imports. Kept for a year, with a second copy in {d.mirror?.replace(/^\/Users\/[^/]+/, '~') ?? 'another folder'}.</small></span></div>
      <div className="bk" role="list" aria-label="Backups">{d.backups.map((b) => <div key={b.id} role="listitem" className="srow"><span>{new Date(b.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}<small>{WHY[b.reason] ?? b.reason}{b.where === 'mirror' ? ' · second copy' : ''} · {describe(b.counts)}</small></span><button onClick={() => set({ overlay: { kind: 'choose', title: 'Go back to this backup?', body: `${new Date(b.at).toLocaleString()}: ${describe(b.counts)}. You have ${describe(d.counts)} now. The current setup is backed up first, so you can return to it. Tabs that are not in the backup close.`, options: [{ label: 'Restore', danger: true, run: () => void call('data.restore', { id: b.id }).then(() => { toast({ title: 'Backup restored', kind: 'done' }); reopenHere() }, fail) }] } })}>Restore…</button></div>)}
        {!d.backups.length && <small className="hint">The first one is made shortly.</small>}</div>
      <div className="srow"><span>Also copy to a folder<small>{st.backupDir ? st.backupDir.replace(/^\/Users\/[^/]+/, '~') : 'For example in iCloud Drive or on another disk. One file a day, 30 days. Setup only, no conversations.'}{d.extraError && <span className="warn"> {d.extraError}</span>}</small></span><span className="row">{st.backupDir && <button onClick={() => void op({ op: 'settings', patch: { backupDir: '' } })}>Stop</button>}<button onClick={() => void window.am.pickFolder().then(async (f) => { if (f) { await op({ op: 'settings', patch: { backupDir: f } }); await guard(call('data.backup', {})); void load() } })}>Choose…</button></span></div>
    </div>
    <div className="box">
      <Toggle on={st.archive} label="Keep copies of Claude conversations" onChange={(archive) => void op({ op: 'settings', patch: { archive } })}>Claude Code deletes its own after 30 days by default. Copies stay on this Mac and are put back when you resume one.</Toggle>
      <Toggle on={st.restoreScreens} label="Bring back terminal output" onChange={(restoreScreens) => void op({ op: 'settings', patch: { restoreScreens } })}>After a restart, earlier output shows above the new prompt. It is stored in a private file on this Mac.</Toggle>
    </div>
    {s.state.closed.length > 0 && <div className="box"><div className="srow"><span>Recently closed tabs<small>Name, color, labels, note, folder and conversation come back.</small></span></div><div className="bk" role="list" aria-label="Closed tabs">{s.state.closed.map((c) => <div key={c.id} role="listitem" className="srow"><span>{c.tab.name ?? Object.values(c.terminals)[0]?.name ?? c.spacePath.split('/').pop()}<small>{c.spaceName ?? c.spacePath.split('/').pop()} · {dur(now - c.at)} ago</small></span><button onClick={() => void guard(call('tab.reopen', { id: c.id })).then((r) => { if (r) { goTab(r.tabId); set({ overlay: null }) } })}>Reopen</button></div>)}</div></div>}
  </>
}
