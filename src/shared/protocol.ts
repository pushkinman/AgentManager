import type { Attention, ClaudeLaunch, ClosedTab, GitInfo, Health, Runtime, State, Tab } from './model'
import type { Counts } from './state'
import type { Op } from './tabOps'

export const PROTOCOL = 1

export interface BackupRow { id: string; at: number; reason: string; app: string; counts: Counts; where: string; bytes: number }
export interface ExportRow { at: number; app: string; counts: Counts; conversations: number; bytes: number; repaired: number }
export interface DataInfo { dir: string; mirror: string | null; health: Health; counts: Counts; backups: BackupRow[]; conversations: { count: number; bytes: number }; extraError: string | null }
export interface SessionInfo { archived?: boolean; id: string; cwd: string; title: string; updated: number; messages: number }
export interface Worktree { path: string; branch: string | null; main: boolean; locked: boolean; dirty: boolean }
export interface ChangeFile { path: string; status: string; staged: boolean }
/** What a closed tab left behind, for viewing it in the archive. */
export interface ClosedDetail {
  panes: { terminalId: string; name: string | null; kind: 'shell' | 'claude'; cwd: string; sessionId: string | null; output: string; messages: { role: 'user' | 'assistant'; text: string; at: number | null }[] }[]
}

/** Something an agent did: finished, failed, stopped or needed you. */
export interface ActivityItem { id: string; at: number; terminalId: string; tabId: string; trigger: Attention['trigger']; name: string; space: string; detail: string; turnMs: number | null }

export interface NewTab {
  spaceId?: string; path?: string; kind: 'shell' | 'claude'; cwd?: string
  launch?: ClaudeLaunch; name?: string; groupId?: string | null
}

/** Every daemon request: params → result. The same map types the app, the CLI and the daemon. */
export interface Api {
  hello: (p: { protocol: number; role: 'app' | 'cli' }) => { protocol: number; version: string; pid: number }
  snapshot: (p: object) => { state: State; runtime: Record<string, Runtime>; git: Record<string, GitInfo>; health?: Health; closed?: number }
  op: (p: { ops: Op[] }) => null
  'space.create': (p: { path: string; name?: string; parentSpaceId?: string; worktreeBranch?: string; empty?: boolean }) => { spaceId: string; tabId: string | null }
  'space.close': (p: { id: string }) => null
  'tab.create': (p: NewTab) => { tabId: string; terminalId: string }
  'tab.close': (p: { ids: string[] }) => null
  'pane.split': (p: { tabId: string; pane: string; dir: 'row' | 'col'; kind: 'shell' | 'claude' }) => { pane: string; terminalId: string }
  'pane.close': (p: { tabId: string; pane: string }) => null
  /** The screen arrives as a `snap` event, strictly ordered before any `out` for that terminal. */
  attach: (p: { id: string }) => null
  detach: (p: { id: string }) => null
  write: (p: { id: string; data: string }) => null
  resize: (p: { id: string; cols: number; rows: number }) => null
  restart: (p: { id: string }) => null
  send: (p: { id: string; text: string; enter?: boolean }) => null
  read: (p: { id: string; lines?: number }) => { text: string }
  viewing: (p: { id: string | null }) => null
  appearance: (p: { dark: boolean }) => null
  focusTab: (p: { tabId: string }) => null
  notify: (p: { id?: string; text: string }) => null
  'git.status': (p: { path: string }) => { branch: string | null; files: ChangeFile[]; isRepo: boolean }
  'git.diff': (p: { path: string; file: string; staged: boolean; untracked: boolean }) => { diff: string }
  'worktree.list': (p: { path: string }) => Worktree[]
  'worktree.create': (p: { spaceId: string; branch: string; base?: string; launch?: ClaudeLaunch }) => { spaceId: string; tabId: string | null; path: string }
  'worktree.remove': (p: { spaceId: string }) => null
  sessions: (p: { cwd?: string }) => SessionInfo[]
  'tab.reopen': (p: { id?: string }) => { tabId: string }
  /** The archive of closed tabs, newest first. */
  'closed.list': (p: object) => ClosedTab[]
  'closed.read': (p: { id: string }) => ClosedDetail
  /** Deletes for good: the entry, its saved output and its conversation copies. */
  'closed.delete': (p: { ids: string[] }) => null
  /** What agents did lately, newest first. */
  activity: (p: { since?: number }) => ActivityItem[]
  /** Clears what you marked unread, and finished-but-unseen, for these terminals. */
  seen: (p: { ids: string[] }) => null
  'data.info': (p: object) => DataInfo
  'data.backup': (p: object) => { id: string | null }
  'data.restore': (p: { id: string }) => { counts: Counts }
  'data.export': (p: { file: string; conversations: boolean }) => ExportRow
  'data.inspect': (p: { file: string }) => ExportRow
  'data.import': (p: { file: string; mode: 'merge' | 'replace' }) => { counts: Counts }
  'health.seen': (p: object) => null
  userHooks: (p: { on: boolean }) => null
  shutdown: (p: object) => null
}
export type Method = keyof Api
export type Params<M extends Method> = Parameters<Api[M]>[0]
export type Result<M extends Method> = ReturnType<Api[M]>

export interface Events {
  state: State
  runtime: Runtime
  gone: { id: string }
  git: { spaceId: string; info: GitInfo }
  snap: { id: string; data: string; cols: number; rows: number }
  out: { id: string; data: string }
  attention: Attention
  message: { id: string | null; text: string }
  focus: { tabId: string }
  health: Health
  closed: { count: number }
  activity: ActivityItem
}
export type EventName = keyof Events

export interface Request { id: number; method: Method; params: unknown }
export type Reply = { id: number; result: unknown } | { id: number; error: string }
export type Push = { [E in EventName]: { event: E; data: Events[E] } }[EventName]
export type { Tab }

/** Split a byte stream into newline-delimited JSON, refusing absurd lines. */
export function lineReader(onLine: (line: string) => void, max = 32 * 1024 * 1024) {
  let parts: string[] = [], size = 0
  return (chunk: string) => {
    let start = 0, i: number
    while ((i = chunk.indexOf('\n', start)) >= 0) {
      parts.push(chunk.slice(start, i))
      const line = parts.join('')
      parts = []; size = 0
      if (line) onLine(line)
      start = i + 1
    }
    if (start < chunk.length) { parts.push(chunk.slice(start)); size += chunk.length - start }
    if (size > max) throw new Error('line too long')
  }
}
