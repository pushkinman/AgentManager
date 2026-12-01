import { leaves, spaceName } from '@shared/tabOps'
import { runCommand } from '../stores/commands'
import { activeLeaf, activeTab, nameOf, needsAttention, newTab, op, set, statusOf, useUI, visibleTabs } from '../stores/store'
import { InlineRename, openMenu, Ring, StatusIcon } from './bits'
import { Icon, IconButton } from './icons'
import { colorById, cssFill, renderMark } from '@shared/marks'
import { glyphOf, kindOf, Mark, MarkIcon, openMarks } from './marks'
import { keyFor, newMenu } from './Sidebar'
import { TabList, tabMenu } from './TabItem'

/** One click opens the card; a second one soon after renames in place. */
let wait: ReturnType<typeof setTimeout> | null = null
function titleClick(e: React.MouseEvent, id: string) {
  const r = e.currentTarget.getBoundingClientRect()
  if (wait) clearTimeout(wait)
  wait = null
  if (e.detail >= 2) { set({ editing: `title:${id}`, card: null }); return }
  // From the keyboard there is no second click to wait for.
  const open = () => { wait = null; set({ card: { tabId: id, x: r.left, y: r.bottom + 8 } }) }
  if (e.detail === 0) open(); else wait = setTimeout(open, 240)
}
export function Toolbar() {
  const s = useUI(), t = s.compose ? null : activeTab(s), sp = s.state.spaces.find((x) => x.id === s.spaceId), g = sp && s.git[sp.id]
  const leaf = activeLeaf(t), rt = leaf ? s.runtime[leaf.terminalId] : null, group = t?.groupId ? s.state.groups.find((x) => x.id === t.groupId) : null
  const mk = t && renderMark(t, s.state)
  const top = s.tabPos === 'top', wait = needsAttention(s).length
  return (
    <div className={`toolbar ${s.sidebar ? '' : 'nosb'}`}>
      {!s.sidebar && <><IconButton n="sidebar" label="Show sidebar" hint={keyFor('sidebar')} badge={wait} onClick={() => set({ sidebar: true })} /><IconButton n="plus" label="New tab" hint={keyFor('tab.new')} onClick={() => void newTab('shell')} /></>}
      {top ? <div className="strip" role="tablist" aria-label="Tabs" onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY }}><TabList tabs={visibleTabs(s)} strip /><button className="ib sm" aria-label="New tab" onClick={() => void newTab('shell')} onContextMenu={(e) => openMenu(e, newMenu())}><Icon n="plus" size={14} /></button></div>
        : t ? <div className="crumbs">
          {s.editing === `title:${t.id}` ? <span className="title"><InlineRename value={nameOf(t, s)} label="Tab name" onSave={(v) => void op({ op: 'tab.rename', id: t.id, name: v })} /></span> : <button className="title" data-title aria-label={`Edit tab ${nameOf(t, s)}`} title="Double-click to rename" onClick={(e) => titleClick(e, t.id)}>
            <StatusIcon s={statusOf(t, s.runtime)} size={13} />{mk!.icon ? <MarkIcon r={mk!} glyph={glyphOf(t, kindOf(t, s.state))} size={18} /> : <Mark icon={t.icon} color={t.color} size={16} />}<b>{mk!.marker && <span className="mk">{mk!.marker}</span>}{nameOf(t, s)}</b><Icon n="down" size={12} />
          </button>}
          {group && <span className="crumb"><i className="gdot" style={{ ['--gc' as string]: cssFill(colorById(s.state.settings, group.color)) }} />{group.name}</span>}
          {mk!.labels.length > 0 && <button className="tagbtn" aria-label="Marks for this tab" onClick={() => openMarks([t.id])}>{mk!.labels.map((l, i) => <span key={i} className="tag flat">{l.emoji && <span className="emo">{l.emoji}</span>}{l.text}</span>)}</button>}
          {sp && <span className="crumb place">{spaceName(sp)}{g?.branch && <><Icon n="branch" size={12} />{g.branch}</>}</span>}
        </div> : <div className="crumbs"><b className="plain">{!sp ? '' : s.compose ? 'Start Claude' : spaceName(sp)}</b></div>}
      <span className="spring" />
      {t && !top && rt?.app && <div className="meters">
        {rt.meter.model && <span className="m-model">{rt.meter.model}</span>}
        {!!rt.meter.costUsd && <span title="Estimated session cost, as reported by Claude Code">${rt.meter.costUsd.toFixed(2)}</span>}
        {rt.meter.contextPct !== undefined && <span className={rt.meter.contextPct > 80 ? 'hot' : ''} title={`${Math.round(rt.meter.contextPct)}% of the context window used`}><Ring pct={rt.meter.contextPct} />{Math.round(rt.meter.contextPct)}%</span>}
      </div>}
      {t && <>
        {rt?.app && <IconButton n="queue" label="Queue a prompt" hint={keyFor('tab.queue')} badge={t.queue.length} onClick={() => set({ overlay: { kind: 'queue', tabId: t.id } })} />}
        <IconButton n="splitRight" label="Split right" hint={keyFor('pane.right')} onClick={() => runCommand('pane.right')} />
        <IconButton n="splitDown" label="Split down" hint={keyFor('pane.down')} onClick={() => runCommand('pane.down')} />
      </>}
      {sp && <IconButton n="diff" label="Changes" hint={keyFor('changes')} on={s.changes} badge={g?.dirty} className="quiet" onClick={() => set({ changes: !s.changes })} />}
      {t && <IconButton n="more" label="More for this tab" onClick={(e) => openMenu(e, tabMenu(t))} />}
    </div>
  )
}
export { leaves }
