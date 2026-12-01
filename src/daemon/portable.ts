import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { State } from '../shared/model'
import { countsOf, readState, type Counts, type ReadResult } from '../shared/state'
import { uid } from '../shared/tabOps'
import { type Archive, SESSION } from './archive'

export interface ExportInfo { at: number; app: string; counts: Counts; conversations: number; bytes: number; repaired: number }
interface Manifest { format: 'agentmanager-export'; v: 1; at: number; app: string; home: string; files: Record<string, string>; sessions: Record<string, string> }
const MAX = 8_000_000_000
const tar = (args: string[]) => new Promise<string>((res, rej) => execFile('/usr/bin/tar', args, { env: { PATH: '/usr/bin:/bin', COPYFILE_DISABLE: '1', LC_ALL: 'en_US.UTF-8' }, timeout: 600_000, maxBuffer: 64e6 }, (e, o, err) => (e ? rej(new Error(err.trim() || e.message)) : res(o))))
const hash = (f: string) => new Promise<string>((res, rej) => { const h = createHash('sha256'); createReadStream(f).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej) })

/** Writes one file holding everything, then reopens and checks it before calling it done. */
export async function exportTo(file: string, state: State, archive: Archive | null, app: string): Promise<ExportInfo> {
  const stage = mkdtempSync(join(tmpdir(), 'am-export-')), out = `${file}.partial`
  try {
    const m: Manifest = { format: 'agentmanager-export', v: 1, at: Date.now(), app, home: homedir(), files: {}, sessions: {} }
    writeFileSync(join(stage, 'state.json'), JSON.stringify(state), { mode: 0o600 })
    if (archive) {
      mkdirSync(join(stage, 'conversations'))
      for (const c of archive.list()) { copyFileSync(archive.file(c.id), join(stage, 'conversations', `${c.id}.jsonl`), constants.COPYFILE_FICLONE); m.sessions[c.id] = c.cwd }
    }
    m.files['state.json'] = await hash(join(stage, 'state.json'))
    for (const id of Object.keys(m.sessions)) m.files[`conversations/${id}.jsonl`] = await hash(join(stage, 'conversations', `${id}.jsonl`))
    writeFileSync(join(stage, 'manifest.json'), JSON.stringify(m), { mode: 0o600 })
    writeFileSync(out, '', { mode: 0o600 })
    await tar(['-czf', out, '-C', stage, 'manifest.json', 'state.json', ...(archive ? ['conversations'] : [])])
    const info = await openExport(out, async (x) => x.info)
    renameSync(out, file)
    return info
  } finally { rmSync(stage, { recursive: true, force: true }); rmSync(out, { force: true }) }
}

interface Opened { info: ExportInfo; read: ReadResult; manifest: Manifest; dir: string }
/** Unpacks into a private folder and verifies names, types and checksums before anything is used. */
export async function openExport<T>(file: string, use: (x: Opened) => Promise<T>): Promise<T> {
  if (!existsSync(file)) throw new Error('File not found')
  const names = (await tar(['-tzf', file]).catch(() => { throw new Error('This is not an AgentManager export.') })).split('\n').filter(Boolean)
  const ok = (n: string) => n === 'manifest.json' || n === 'state.json' || n === 'conversations/' || /^conversations\/[0-9a-f-]{20,50}\.jsonl$/i.test(n)
  if (names.length > 100_000 || !names.every(ok) || !names.includes('manifest.json') || !names.includes('state.json')) throw new Error('This is not an AgentManager export.')
  // Only plain files and folders: no links, devices or anything that could point elsewhere.
  if ((await tar(['-tvzf', file])).split('\n').filter(Boolean).some((l) => !/^[-d]/.test(l))) throw new Error('This export contains something unexpected.')
  const dir = mkdtempSync(join(tmpdir(), 'am-import-'))
  try {
    await tar(['-xzf', file, '-C', dir, '--no-same-owner', '--no-same-permissions'])
    let bytes = 0
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f), s = lstatSync(p); if (s.isDirectory()) walk(p); else if (!s.isFile()) throw new Error('This export contains something unexpected.'); else bytes += s.size } }
    walk(dir)
    if (bytes > MAX) throw new Error('This export is too large.')
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest
    if (manifest.format !== 'agentmanager-export' || typeof manifest.files !== 'object') throw new Error('This is not an AgentManager export.')
    if (manifest.v !== 1) throw new Error('This export was made by a newer version of AgentManager.')
    for (const n of names) if (n !== 'manifest.json' && !n.endsWith('/') && manifest.files[n] !== (await hash(join(dir, n)))) throw new Error(`This export is damaged (${n}).`)
    for (const n of Object.keys(manifest.files)) if (!names.includes(n)) throw new Error(`This export is incomplete (${n}).`)
    const read = readState(JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')))
    const info: ExportInfo = { at: manifest.at, app: manifest.app, counts: countsOf(read.state), conversations: Object.keys(manifest.sessions ?? {}).length, bytes: statSync(file).size, repaired: read.repaired.length + read.dropped.length }
    return await use({ info, read, manifest, dir })
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

/** An export may come from another Mac, or from someone else: fix paths, and take nothing that could run by itself. */
export function adapt(s: State, fromHome: string): State {
  const here = homedir(), move = (p: string) => (fromHome && fromHome !== here && (p === fromHome || p.startsWith(fromHome + '/')) ? here + p.slice(fromHome.length) : p)
  const term = (t: State['terminals'][string]) => {
    t.cwd = move(t.cwd)
    const mode = t.launch.permissionMode
    t.launch = { model: t.launch.model, permissionMode: mode === 'bypassPermissions' || mode === 'dontAsk' || mode === 'auto' || mode === 'acceptEdits' ? 'default' : mode }
    if (t.sessionId && !SESSION.test(t.sessionId)) t.sessionId = null
  }
  // Waiting prompts would be sent on their own, so they become notes.
  const calm = (t: State['tabs'][number]) => { if (t.queue.length) { t.note = [t.note, 'Queued prompts from the import:', ...t.queue].filter(Boolean).join('\n').slice(0, 20_000); t.queue = [] } }
  for (const x of s.spaces) x.path = move(x.path)
  for (const t of Object.values(s.terminals)) term(t)
  for (const t of s.tabs) calm(t)
  for (const c of s.closed) { c.spacePath = move(c.spacePath); calm(c.tab); for (const t of Object.values(c.terminals)) term(t) }
  for (const p of s.profiles) if (p.permissionMode === 'bypassPermissions' || p.permissionMode === 'dontAsk') p.permissionMode = 'default'
  if (!existsSync(s.settings.backupDir)) s.settings.backupDir = ''
  s.settings.userHooks = false
  s.settings.worktreeDir = move(s.settings.worktreeDir)
  return s
}

/** Adds an import to what is here. Nothing existing is changed; same-path spaces and same-name labels are joined. */
export function merge(into: State, add: State): void {
  const fresh = (taken: Set<string>, id: string) => { let n = id; while (taken.has(n)) n = uid(); taken.add(n); return n }
  const spaces = new Map<string, string>(), groups = new Map<string, string>(), labels = new Map<string, string>(), terms = new Map<string, string>()
  const spaceIds = new Set(into.spaces.map((x) => x.id)), groupIds = new Set(into.groups.map((x) => x.id)), labelIds = new Set(into.labels.map((x) => x.id)), termIds = new Set(Object.keys(into.terminals)), tabIds = new Set(into.tabs.map((x) => x.id)), paneIds = new Set<string>()
  for (const x of add.spaces) { const same = into.spaces.find((y) => y.path === x.path); if (same) spaces.set(x.id, same.id); else { const id = fresh(spaceIds, x.id); spaces.set(x.id, id); into.spaces.push({ ...x, id, parentSpaceId: x.parentSpaceId ? spaces.get(x.parentSpaceId) ?? null : null }) } }
  for (const x of add.groups) { const id = fresh(groupIds, x.id); groups.set(x.id, id); into.groups.push({ ...x, id, spaceId: spaces.get(x.spaceId) ?? x.spaceId }) }
  for (const x of add.labels) { const same = into.labels.find((y) => y.name.toLowerCase() === x.name.toLowerCase()); if (same) labels.set(x.id, same.id); else { const id = fresh(labelIds, x.id); labels.set(x.id, id); into.labels.push({ ...x, id }) } }
  const open = new Set(Object.values(into.terminals).map((t) => t.sessionId).filter(Boolean))
  const pane = (n: State['tabs'][number]['root']): State['tabs'][number]['root'] => {
    if (n.type === 'split') return { ...n, id: uid(), a: pane(n.a), b: pane(n.b) }
    const id = fresh(termIds, n.terminalId), m = add.terminals[n.terminalId]
    terms.set(n.terminalId, id)
    // One conversation cannot be open in two tabs at once.
    if (m) into.terminals[id] = { ...m, id, sessionId: m.sessionId && open.has(m.sessionId) ? null : m.sessionId }
    return { type: 'leaf', id: fresh(paneIds, n.id), terminalId: id }
  }
  for (const t of add.tabs) {
    const root = pane(t.root), first = (n: typeof root): string => (n.type === 'leaf' ? n.id : first(n.a))
    into.tabs.push({ ...t, id: fresh(tabIds, t.id), spaceId: spaces.get(t.spaceId) ?? t.spaceId, groupId: t.groupId ? groups.get(t.groupId) ?? null : null, labelIds: t.labelIds.map((l) => labels.get(l) ?? l), root, focusedPane: first(root), zoomedPane: null })
  }
  const byName = <T extends { id: string; name: string }>(a: T[], b: T[]) => { for (const x of b) if (!a.some((y) => y.name === x.name)) a.push({ ...x, id: fresh(new Set(a.map((y) => y.id)), x.id) }) }
  byName(into.profiles, add.profiles); byName(into.snippets, add.snippets)
  for (const c of add.closed) if (!into.closed.some((x) => x.id === c.id)) into.closed.push(c)
  into.closed = into.closed.sort((a, b) => b.at - a.at).slice(0, 100)
}
