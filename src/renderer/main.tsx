import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@xterm/xterm/css/xterm.css'
import './styles.css'
import { onKey, runCommand } from './stores/commands'
import { call } from './api'
import { activeTab, afterSecondClick, guard, secondClick, serviceBehind, set, start, useUI } from './stores/store'
import { ContextMenu } from './components/bits'
import { Changes } from './components/Changes'
import { Overlays, Toasts } from './components/Overlays'
import { Panes } from './components/Panes'
import { SelectionBar } from './components/SelectionBar'
import { Sidebar } from './components/Sidebar'
import { Composer, EmptySpace, Welcome } from './components/Composer'
import { TabCard } from './components/TabCard'
import { Home } from './components/Home'
import { Toolbar } from './components/Toolbar'

function App() {
  const s = useUI(), tab = activeTab(s), [oldLater, setOldLater] = useState(false)
  const dark = s.state.settings.theme === 'auto' ? s.dark : s.state.settings.theme === 'dark'
  useEffect(() => { const d = document.documentElement.dataset; d.theme = dark ? 'dark' : 'light'; d.glass = String(s.glass); d.focused = String(s.focused) }, [dark, s.glass, s.focused])
  if (!s.ready) return <div className="boot" />
  return (
    <div className="app">
      {s.sidebar && <Sidebar />}
      <main className={s.sidebar ? '' : 'full'}>
        <Toolbar />
        {!s.sidebar && <SelectionBar row />}
        {s.health?.error && <div className="banner bad" role="alert">{s.health.error} <button onClick={() => set({ overlay: { kind: 'settings', section: 'Data' } })}>Details</button></div>}
        {!s.health?.error && !!s.health?.notes.length && <div className="banner" role="status">{s.health.notes[s.health.notes.length - 1]} <button onClick={() => set({ overlay: { kind: 'settings', section: 'Data' } })}>See backups</button><button onClick={() => void guard(call('health.seen', {}))}>OK</button></div>}
        {!s.up && <div className="banner" role="alert">Reconnecting to the background service…</div>}
        {s.up && !oldLater && serviceBehind(s) && <div className="banner" role="status">The background service is still on {s.update!.service}, so some of what's new in {s.update!.version} won't work yet. Restarting it resumes your Claude tabs. <button onClick={() => void window.am.serviceRestart()}>Restart service…</button><button onClick={() => setOldLater(true)}>Later</button></div>}
        <div className="work">
          {!s.state.spaces.length ? <Welcome /> : s.home ? <Home /> : s.compose ? <Composer /> : tab ? <Panes t={tab} /> : <EmptySpace />}
          {s.changes && s.spaceId && !s.compose && !s.home && <Changes />}
        </div>
      </main>
      <Overlays /><TabCard /><ContextMenu /><Toasts />
    </div>
  )
}
start(runCommand)
addEventListener('keydown', onKey, true)
addEventListener('click', secondClick, true)
addEventListener('dblclick', afterSecondClick, true)
addEventListener('dragover', (e) => e.preventDefault())
addEventListener('drop', (e) => e.preventDefault())
createRoot(document.getElementById('root')!).render(<App />)
