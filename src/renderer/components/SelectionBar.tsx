import { leaves } from '@shared/tabOps'
import { groupTabs } from '../stores/commands'
import { closeTabs, openCard, set, useUI } from '../stores/store'
import { Icon } from './icons'

/** What can be done with the tabs picked by ⌘-click or ⇧-click. */
export function SelectionBar({ row }: { row?: boolean }) {
  const s = useUI(), ids = s.selected, n = ids.length
  if (!n) return null
  const agents = s.state.tabs.some((t) => ids.includes(t.id) && leaves(t.root).some((l) => s.runtime[l.terminalId]?.app))
  return (
    <div className={`selbar ${row ? 'wide' : ''}`} role="toolbar" aria-label="Selected tabs">
      <header><b>{n} selected</b><button className="ib sm" aria-label="Clear selection" title="Clear selection (Esc)" onClick={() => set({ selected: [] })}><Icon n="close" size={12} /></button></header>
      <div className="selacts">
        <button title="Color, emoji, labels and more (⌘E)" onClick={(e) => openCard(ids[0]!, e.currentTarget.getBoundingClientRect())}><Icon n="palette" size={14} />Edit</button>
        <button title="Put them in a new group (⌘G)" onClick={() => groupTabs(ids)}><Icon n="group" size={14} />Group</button>
        <button disabled={!agents} title={agents ? 'Send one prompt to all of them' : 'No agent is running in these tabs'} onClick={() => set({ overlay: { kind: 'broadcast', tabIds: ids } })}><Icon n="broadcast" size={14} />Prompt</button>
        <button className="danger" title={`Close ${n} tab${n === 1 ? '' : 's'}`} onClick={() => closeTabs(ids)}><Icon n="close" size={14} />Close</button>
      </div>
    </div>
  )
}
