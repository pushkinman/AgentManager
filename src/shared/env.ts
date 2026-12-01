/** Variables of an outer agent session must not leak into the agents we start. */
export function cleanEnv(src: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined) continue
    if (k !== 'CLAUDE_CONFIG_DIR' && /^(CLAUDE|ELECTRON|AI_AGENT|AM_)/.test(k)) continue
    if (src.CLAUDECODE && k === 'ANTHROPIC_BASE_URL') continue
    if (/^npm_|^VITE|^NODE_ENV$|^TERM_PROGRAM|^TERM_SESSION_ID$|^TMUX/.test(k)) continue
    out[k] = v
  }
  return out
}

