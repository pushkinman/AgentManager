import { useEffect, useState } from 'react'
import type { ChangeFile } from '@shared/protocol'
import { call } from '../api'
import { activeLeaf, activeTab, set, useUI } from '../stores/store'
import { useNow } from './bits'
import { Icon, IconButton } from './icons'

export function Changes() {
  const s = useUI(), leaf = activeLeaf(activeTab(s)), path = (leaf && s.state.terminals[leaf.terminalId]?.cwd) || s.state.spaces.find((x) => x.id === s.spaceId)?.path
  const tick = Math.floor(useNow(true, 3000) / 3000)
  const [st, setSt] = useState<{ branch: string | null; files: ChangeFile[]; isRepo: boolean } | null>(null)
  const [sel, setSel] = useState<ChangeFile | null>(null), [diff, setDiff] = useState(''), [err, setErr] = useState('')
  useEffect(() => { setSel(null) }, [path])
  useEffect(() => { let on = true; if (path) call('git.status', { path }).then((r) => { if (on) { setSt(r); setErr('') } }, (e) => on && setErr(e.message)); return () => { on = false } }, [path, tick])
  const key = sel && `${sel.path}:${sel.staged}:${sel.status}`
  useEffect(() => {
    let on = true
    if (!sel || !path) { setDiff(''); return }
    call('git.diff', { path, file: sel.path, staged: sel.staged, untracked: sel.status === '?' }).then((r) => on && setDiff(r.diff), (e) => on && setDiff(e.message))
    return () => { on = false }
  }, [key, path, tick])
  const word: Record<string, string> = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', U: 'conflict', '?': 'new' }
  return (
    <aside className="changes" aria-label="Changes">
      <header><b>Changes</b>{st?.branch && <span className="crumb"><Icon n="branch" size={12} />{st.branch}</span>}<span className="spring" />{!!st?.files.length && <span className="sub">{st.files.length} file{st.files.length === 1 ? '' : 's'}</span>}<IconButton n="close" label="Close changes" onClick={() => set({ changes: false })} /></header>
      {err ? <p className="hint">{err}</p> : !st ? null : !st.isRepo ? <p className="hint">This folder is not a git repository.</p> : !st.files.length ? <div className="clear"><Icon n="check" size={24} /><b>Nothing uncommitted</b><span>Edits show up here as agents make them.</span></div> : (
        <div className="files">{st.files.map((f) => <button key={`${f.path}${f.staged}`} className={sel?.path === f.path && sel.staged === f.staged ? 'on' : ''} onClick={() => setSel(f)} title={`${word[f.status] ?? f.status}${f.staged ? ', staged' : ''}`}><b className={`g-${f.status === '?' ? 'N' : f.status}`}>{f.status}</b><span className="name">{f.path.split('/').pop()}</span><span className="sub dir">{f.path.split('/').slice(0, -1).join('/')}</span>{f.staged && <span className="sub">staged</span>}</button>)}</div>
      )}
      {sel && <pre className="diff" tabIndex={0}>{diff.split('\n').filter((l) => !/^(diff --git|index |--- |\+\+\+ )/.test(l)).slice(0, 5000).map((l, i) => <div key={i} className={/^(diff|index|---|\+\+\+|new file|deleted)/.test(l) ? 'm' : l[0] === '+' ? 'a' : l[0] === '-' ? 'd' : l.startsWith('@@') ? 'h' : ''}>{l || ' '}</div>)}</pre>}
    </aside>
  )
}
