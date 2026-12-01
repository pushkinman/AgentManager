import { useRef, useState } from 'react'
import type { PaneNode, Tab } from '@shared/model'
import { bareTitle, leaves } from '@shared/tabOps'
import { call } from '../api'
import { activeTab, closePane, focusPane, guard, op, set, useUI } from '../stores/store'
import { InlineRename, openMenu, Ring, StatusIcon } from './bits'
import { Icon } from './icons'
import { FindBar, TerminalView } from './Terminal'
import { fork } from '../stores/commands'

const MIME = 'application/x-am-pane'
function Leaf({ t, n, solo }: { t: Tab; n: Extract<PaneNode, { type: 'leaf' }>; solo: boolean }) {
  const s = useUI(), rt = s.runtime[n.terminalId], m = s.state.terminals[n.terminalId]
  const active = activeTab(s)?.id === t.id && (t.zoomedPane ?? t.focusedPane) === n.id
  const [over, setOver] = useState(false)
  const name = m?.name ?? (bareTitle(rt?.title ?? '') || m?.cwd.split('/').pop() || 'Terminal')
  return (
    <div className={`pane ${active ? 'on' : ''} ${solo ? 'solo' : ''} ${over ? 'over' : ''} s-${rt?.status ?? 'none'}`} data-pane={n.id} onPointerDownCapture={() => focusPane(t, n.id)}
      onDragOver={(e) => { if (e.dataTransfer.types.includes(MIME)) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); const a = e.dataTransfer.getData(MIME); if (a && a !== n.id) void op({ op: 'pane.swap', tabId: t.id, a, b: n.id }) }}>
      {!(solo && s.tabPos === 'side') && <div className="phead" draggable={s.editing !== `pane:${n.terminalId}`} onDragStart={(e) => e.dataTransfer.setData(MIME, n.id)} onDoubleClick={() => set({ editing: `pane:${n.terminalId}` })}
        onContextMenu={(e) => openMenu(e, [
          { label: 'Rename pane', run: () => set({ editing: `pane:${n.terminalId}` }) },
          { label: 'Split right', run: () => void guard(call('pane.split', { tabId: t.id, pane: n.id, dir: 'row', kind: 'shell' })) },
          { label: 'Split down', run: () => void guard(call('pane.split', { tabId: t.id, pane: n.id, dir: 'col', kind: 'shell' })) },
          { label: 'Split right with Claude', run: () => void guard(call('pane.split', { tabId: t.id, pane: n.id, dir: 'row', kind: 'claude' })) },
          ...(m?.sessionId ? [{ label: 'Fork conversation', run: () => void fork(n.terminalId) }] : []),
          ...(solo ? [] : [{ label: t.zoomedPane ? 'Unzoom' : 'Zoom', run: () => void op({ op: 'tab.update', ids: [t.id], patch: { zoomedPane: t.zoomedPane ? null : n.id } }) }, { label: 'Move to its own tab', run: () => void op({ op: 'pane.toTab', tabId: t.id, pane: n.id }) }, {}, { label: 'Close pane', danger: true, run: () => void guard(call('pane.close', { tabId: t.id, pane: n.id })) }])
        ])}>
        <StatusIcon s={rt?.status ?? 'none'} size={10} />
        {s.editing === `pane:${n.terminalId}` ? <InlineRename value={name} label="Pane name" onSave={(v) => void op({ op: 'pane.rename', terminalId: n.terminalId, name: v })} /> : <span className="name">{name}</span>}
        {rt?.status === 'blocked' && rt.message && <span className="why">{rt.message}</span>}
        <span className="spring" />
        {rt?.meter.contextPct !== undefined && <span className={`pct ${rt.meter.contextPct > 80 ? 'hot' : ''}`} title="Context window used"><Ring pct={rt.meter.contextPct} size={13} />{Math.round(rt.meter.contextPct)}%</span>}
        {!!rt?.meter.costUsd && <span title="Estimated session cost, as reported by Claude Code">${rt.meter.costUsd.toFixed(2)}</span>}
        <span className="path" title={m?.cwd}>{m?.cwd.replace(/^\/Users\/[^/]+/, '~')}</span>
        {!solo && <span className="pacts">
          <button className="ib sm" aria-label={t.zoomedPane ? 'Unzoom pane' : 'Zoom pane'} onClick={() => void op({ op: 'tab.update', ids: [t.id], patch: { zoomedPane: t.zoomedPane ? null : n.id } })}><Icon n="zoom" size={12} /></button>
          <button className="ib sm" aria-label="Close this pane" onClick={() => { focusPane(t, n.id); setTimeout(closePane, 60) }}><Icon n="close" size={12} /></button>
        </span>}
      </div>}
      <div className="pbody">
        <TerminalView key={n.terminalId} id={n.terminalId} active={active} />
        {s.find === n.terminalId && <FindBar id={n.terminalId} />}
        {rt && !rt.alive && <div className="ended"><span>{rt.exitCode !== null ? `Exited with code ${rt.exitCode}` : rt.message ?? 'Not running'}</span><button onClick={() => void guard(call('restart', { id: n.terminalId }))}>Restart<kbd>↩</kbd></button></div>}
      </div>
    </div>
  )
}
function Split({ t, n }: { t: Tab; n: Extract<PaneNode, { type: 'split' }> }) {
  const box = useRef<HTMLDivElement>(null), [live, setLive] = useState<number | null>(null)
  const ratio = live ?? n.ratio
  return (
    <div ref={box} className={`split split-${n.dir}`}>
      <div style={{ flex: `${ratio} 1 0` }}><Node t={t} n={n.a} solo={false} /></div>
      <div className="divider" role="separator" aria-orientation={n.dir === 'row' ? 'vertical' : 'horizontal'} tabIndex={0}
        onDoubleClick={() => void op({ op: 'pane.ratio', tabId: t.id, id: n.id, ratio: 0.5 })}
        onKeyDown={(e) => { const d = ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -0.03 : ['ArrowRight', 'ArrowDown'].includes(e.key) ? 0.03 : 0; if (d) { e.preventDefault(); void op({ op: 'pane.ratio', tabId: t.id, id: n.id, ratio: n.ratio + d }) } }}
        onPointerDown={(e) => {
          const el = e.currentTarget, r = box.current!.getBoundingClientRect(); el.setPointerCapture(e.pointerId)
          let v = n.ratio
          el.onpointermove = (m) => { v = Math.min(0.9, Math.max(0.1, n.dir === 'row' ? (m.clientX - r.x) / r.width : (m.clientY - r.y) / r.height)); setLive(v) }
          el.onpointerup = () => { el.onpointermove = null; el.onpointerup = null; void op({ op: 'pane.ratio', tabId: t.id, id: n.id, ratio: v }).then(() => setLive(null)) }
        }} />
      <div style={{ flex: `${1 - ratio} 1 0` }}><Node t={t} n={n.b} solo={false} /></div>
    </div>
  )
}
const Node = ({ t, n, solo }: { t: Tab; n: PaneNode; solo: boolean }) => n.type === 'leaf' ? <Leaf t={t} n={n} solo={solo} /> : <Split t={t} n={n} />
export function Panes({ t }: { t: Tab }) {
  const z = t.zoomedPane ? leaves(t.root).find((l) => l.id === t.zoomedPane) : null
  return <div className="panes">{z ? <Leaf t={t} n={{ type: 'leaf', ...z }} solo={false} /> : <Node t={t} n={t.root} solo={t.root.type === 'leaf'} />}</div>
}
