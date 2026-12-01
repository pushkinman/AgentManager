import { createPublicKey, verify } from 'node:crypto'

export const REPO = 'pushkinman/AgentManager'
export const FEED = `https://github.com/${REPO}/releases/latest/download/latest.json`
export const BUNDLE_ID = 'app.agentmanager.desktop'
const MAX_SIZE = 600_000_000

export interface Manifest { app: 'AgentManager'; version: string; arch: string; file: string; size: number; sha256: string; notes: string; date: string }
export type UpdateState =
  | { kind: 'off'; reason: string } | { kind: 'idle'; checkedAt: number | null } | { kind: 'checking' }
  | { kind: 'downloading'; version: string; pct: number } | { kind: 'ready'; version: string; notes: string }
  | { kind: 'blocked'; version: string; reason: string } | { kind: 'error'; message: string; checkedAt: number }
export interface UpdateInfo { state: UpdateState; version: string; auto: boolean; service: string | null }

const parts = (v: string) => { const m = /^(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec(v); if (!m) throw new Error(`Bad version: ${v}`); return m.slice(1).map(Number) }
export function newer(a: string, b: string): boolean {
  const x = parts(a), y = parts(b)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!
  return false
}

/** The signature is checked over the exact bytes before anything in them is read. */
export function openManifest(text: string, publicKey: string, arch: string): Manifest {
  if (text.length > 200_000) throw new Error('Update manifest is too large')
  let env: { payload?: unknown; sig?: unknown }
  try { env = JSON.parse(text) } catch { throw new Error('Update manifest is not readable') }
  if (typeof env.payload !== 'string' || typeof env.sig !== 'string') throw new Error('Update manifest is incomplete')
  const bytes = Buffer.from(env.payload, 'base64')
  if (!verify(null, bytes, createPublicKey(publicKey), Buffer.from(env.sig, 'base64'))) throw new Error('Update signature does not match')
  const m = JSON.parse(bytes.toString('utf8')) as Manifest
  parts(m.version)
  if (m.app !== 'AgentManager') throw new Error('Update is for a different app')
  if (m.arch !== arch) throw new Error(`Update is for ${m.arch}, this Mac is ${arch}`)
  if (m.file !== `AgentManager-${m.version}-${m.arch}.zip`) throw new Error('Unexpected update file name')
  if (!/^[0-9a-f]{64}$/.test(m.sha256) || !Number.isInteger(m.size) || m.size < 1 || m.size > MAX_SIZE) throw new Error('Update details are invalid')
  return { ...m, notes: typeof m.notes === 'string' ? m.notes.slice(0, 8000) : '', date: String(m.date) }
}

/** Where a manifest's file lives: derived from the trusted feed, never from the manifest. */
export function fileUrl(feed: string, m: Manifest): string {
  return feed === FEED ? `https://github.com/${REPO}/releases/download/v${m.version}/${m.file}` : new URL(m.file, feed).href
}
