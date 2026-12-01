import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { shq } from './terminals'

export const HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure',
  'PermissionRequest', 'Notification', 'Stop', 'StopFailure', 'SessionEnd']

export const claudeConfigDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const readJson = (f: string): Record<string, any> => JSON.parse(readFileSync(f, 'utf8'))

/** Copy helper scripts somewhere stable, since the app bundle may move while agents run. */
export function installScripts(resources: string, binDir: string) {
  mkdirSync(binDir, { recursive: true, mode: 0o700 })
  for (const f of ['am-hook.sh', 'am-statusline.sh']) {
    copyFileSync(join(resources, f), join(binDir, f))
    chmodSync(join(binDir, f), 0o755)
  }
  mkdirSync(join(binDir, 'zsh'), { recursive: true, mode: 0o700 })
  for (const f of ['.zshenv', '.zprofile', '.zshrc', '.zlogin']) copyFileSync(join(resources, 'zsh', f), join(binDir, 'zsh', f))
}

const entry = (binDir: string) => ({ hooks: [{ type: 'command', command: shq(join(binDir, 'am-hook.sh')), timeout: 3 }] })

/** Per-session settings for `claude --settings`; the user's own files are untouched. */
export function writeSessionSettings(dataDir: string, binDir: string): string {
  let user: string | null = null
  try {
    const c = readJson(join(claudeConfigDir(), 'settings.json')).statusLine?.command
    if (typeof c === 'string' && !c.includes('am-statusline.sh')) user = c
  } catch { /* none */ }
  const uf = join(binDir, 'user-statusline.sh')
  if (user) writeFileSync(uf, user + '\n', { mode: 0o700 }); else rmSync(uf, { force: true })
  const f = join(dataDir, 'claude-settings.json')
  writeFileSync(f, JSON.stringify({
    hooks: Object.fromEntries(HOOK_EVENTS.map((e) => [e, [entry(binDir)]])),
    statusLine: { type: 'command', command: shq(join(binDir, 'am-statusline.sh')), padding: 0 }
  }, null, 2), { mode: 0o600 })
  return f
}

/** Opt-in: add or remove our hooks in ~/.claude/settings.json, leaving everything else as it is. */
export function setUserHooks(on: boolean, binDir: string) {
  const f = join(claudeConfigDir(), 'settings.json')
  // An unparsable file throws here and is left alone.
  const s: Record<string, any> = existsSync(f) ? readJson(f) : {}
  if (existsSync(f)) copyFileSync(f, `${f}.agentmanager-backup`)
  const hooks: Record<string, any[]> = { ...(s.hooks ?? {}) }
  for (const e of HOOK_EVENTS) {
    const list = (hooks[e] ?? []).filter((m) => !JSON.stringify(m).includes('am-hook.sh'))
    if (on) list.push(entry(binDir))
    if (list.length) hooks[e] = list; else delete hooks[e]
  }
  if (Object.keys(hooks).length) s.hooks = hooks; else delete s.hooks
  mkdirSync(claudeConfigDir(), { recursive: true })
  writeFileSync(f + '.am-tmp', JSON.stringify(s, null, 2) + '\n')
  renameSync(f + '.am-tmp', f)
}
