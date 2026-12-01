import { z } from 'zod'

export const STATE_VERSION = 1

export const PALETTE = ['slate', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'violet', 'pink'] as const
/** Palette key or #rrggbb. */
export const Color = z.string().regex(/^([a-z]+|#[0-9a-fA-F]{6})$/)
export type Color = z.infer<typeof Color>

export const Label = z.object({ id: z.string(), name: z.string(), color: Color })
export type Label = z.infer<typeof Label>

export type PaneNode =
  | { type: 'leaf'; id: string; terminalId: string }
  | { type: 'split'; id: string; dir: 'row' | 'col'; ratio: number; a: PaneNode; b: PaneNode }
export const PaneNode: z.ZodType<PaneNode> = z.lazy(() =>
  z.union([
    z.object({ type: z.literal('leaf'), id: z.string(), terminalId: z.string() }),
    z.object({
      type: z.literal('split'), id: z.string(), dir: z.enum(['row', 'col']),
      ratio: z.number(), a: PaneNode, b: PaneNode
    })
  ])
)

export const Tab = z.object({
  id: z.string(), spaceId: z.string(),
  groupId: z.string().nullable().default(null),
  /** null means "follow the automatic title". */
  name: z.string().nullable().default(null),
  color: Color.nullable().default(null),
  labelIds: z.array(z.string()).default([]),
  pinned: z.boolean().default(false),
  muted: z.boolean().default(false),
  settled: z.boolean().default(false),
  note: z.string().default(''),
  queue: z.array(z.string()).default([]),
  root: PaneNode, focusedPane: z.string(),
  zoomedPane: z.string().nullable().default(null),
  createdAt: z.number()
})
export type Tab = z.infer<typeof Tab>

export const Group = z.object({
  id: z.string(), spaceId: z.string(), name: z.string(), color: Color,
  collapsed: z.boolean().default(false), pinned: z.boolean().default(false)
})
export type Group = z.infer<typeof Group>

export const Space = z.object({
  id: z.string(), name: z.string().nullable().default(null), path: z.string(),
  color: Color.default('slate'), parentSpaceId: z.string().nullable().default(null),
  worktreeBranch: z.string().nullable().default(null)
})
export type Space = z.infer<typeof Space>

export const PERMISSION_MODES = ['default', 'manual', 'plan', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions'] as const
export const ClaudeLaunch = z.object({
  model: z.string().optional(),
  permissionMode: z.enum(PERMISSION_MODES).optional(),
  prompt: z.string().optional(),
  resume: z.string().optional(),
  fork: z.boolean().optional(),
  extraArgs: z.array(z.string()).optional()
})
export type ClaudeLaunch = z.infer<typeof ClaudeLaunch>

export const TerminalMeta = z.object({
  id: z.string(), cwd: z.string(), kind: z.enum(['shell', 'claude']),
  launch: ClaudeLaunch.default({}),
  name: z.string().nullable().default(null),
  sessionId: z.string().nullable().default(null),
  pinned: z.boolean().default(false)
})
export type TerminalMeta = z.infer<typeof TerminalMeta>

export const Profile = z.object({
  id: z.string(), name: z.string(), model: z.string().default(''),
  permissionMode: z.enum(PERMISSION_MODES).default('default'),
  prompt: z.string().default('')
})
export type Profile = z.infer<typeof Profile>
export const Snippet = z.object({ id: z.string(), name: z.string(), text: z.string() })
export type Snippet = z.infer<typeof Snippet>

const Channels = z.object({
  system: z.boolean().default(true), toast: z.boolean().default(true), sound: z.boolean().default(true)
})
export const TRIGGERS = ['done', 'blocked', 'error', 'exited'] as const
export type Trigger = (typeof TRIGGERS)[number]

export const Settings = z.object({
  theme: z.enum(['auto', 'dark', 'light']).default('auto'),
  fontFamily: z.string().default('ui-monospace, Menlo, monospace'),
  fontSize: z.number().min(8).max(32).default(13),
  scrollback: z.number().min(500).max(50000).default(8000),
  copyOnSelect: z.boolean().default(false),
  keepAwake: z.boolean().default(false),
  hideContent: z.boolean().default(false),
  userHooks: z.boolean().default(false),
  minTurnSeconds: z.number().min(0).default(0),
  remindMinutes: z.number().min(0).default(0),
  quietHours: z.object({
    enabled: z.boolean().default(false), from: z.string().default('22:00'), to: z.string().default('08:00')
  }).prefault({}),
  soundDone: z.string().default('Glass'),
  soundBlocked: z.string().default('Ping'),
  soundError: z.string().default('Basso'),
  notify: z.object({
    done: Channels.prefault({}), blocked: Channels.prefault({}), error: Channels.prefault({}),
    exited: Channels.prefault({ sound: false })
  }).prefault({}),
  worktreeDir: z.string().default('~/.agentmanager/worktrees'),
  keys: z.record(z.string(), z.string()).default({})
})
export type Settings = z.infer<typeof Settings>

export const State = z.object({
  version: z.literal(STATE_VERSION),
  spaces: z.array(Space).default([]),
  groups: z.array(Group).default([]),
  tabs: z.array(Tab).default([]),
  terminals: z.record(z.string(), TerminalMeta).default({}),
  labels: z.array(Label).default([]),
  profiles: z.array(Profile).default([]),
  snippets: z.array(Snippet).default([]),
  settings: Settings.prefault({})
})
export type State = z.infer<typeof State>

export const emptyState = (): State => State.parse({ version: STATE_VERSION })

export interface Meter {
  model?: string; costUsd?: number; contextPct?: number
  fiveHourPct?: number; fiveHourResets?: number; sevenDayPct?: number; sevenDayResets?: number
}
export const STATUSES = ['blocked', 'error', 'done', 'working', 'idle', 'exited', 'none'] as const
export type Status = (typeof STATUSES)[number]

/** Live, unsaved facts about one terminal. */
export interface Runtime {
  id: string; alive: boolean; exitCode: number | null
  status: Status; kind: string | null; message: string | null
  app: string | null; source: 'osc' | 'hook' | null
  since: number; turnStartedAt: number | null
  lastMessage: string | null; title: string; cwd: string
  progress: number | null; meter: Meter; lost: boolean
  /** When a Stop hook arrived, and when OSC last went working → idle; pairs the two in either order. */
  stopAt: number | null; idleAt: number | null
}

export interface GitInfo { branch: string | null; dirty: number; isRepo: boolean }
export interface Attention {
  terminalId: string; trigger: Trigger; at: number; detail: string; turnMs: number | null; reminder?: boolean
}
