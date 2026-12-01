import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { GitInfo } from '../shared/model'
import type { ChangeFile, Worktree } from '../shared/protocol'

export function git(cwd: string, args: string[], ok: number[] = [0]): Promise<string> {
  return new Promise((res, rej) => {
    execFile('/usr/bin/env', ['git', '-C', cwd, ...args],
      { timeout: 30000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } },
      (e, out, err) => {
        const code = e ? (typeof e.code === 'number' ? e.code : 1) : 0
        if (ok.includes(code)) res(out)
        else rej(new Error((err || e?.message || 'git failed').trim().split('\n').slice(-2).join(' ')))
      })
  })
}

export async function info(path: string): Promise<GitInfo> {
  try {
    const out = await git(path, ['status', '--porcelain=v2', '--branch', '-z'])
    const rows = out.split('\0')
    const head = rows.find((l) => l.startsWith('# branch.head '))?.slice(14) ?? null
    return { isRepo: true, branch: head, dirty: rows.filter((l) => /^[12u?] /.test(l)).length }
  } catch { return { isRepo: false, branch: null, dirty: 0 } }
}

export async function changes(path: string) {
  const i = await info(path)
  if (!i.isRepo) return { branch: null, files: [] as ChangeFile[], isRepo: false }
  const rows = (await git(path, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])).split('\0')
  const files: ChangeFile[] = []
  for (let k = 0; k < rows.length; k++) {
    const l = rows[k]!
    if (l.length < 4) continue
    const x = l[0]!, y = l[1]!, file = l.slice(3)
    if (x === 'R' || x === 'C') k++ // the next record is the old name
    if (x === '?') { files.push({ path: file, status: '?', staged: false }); continue }
    if (x !== ' ') files.push({ path: file, status: x, staged: true })
    if (y !== ' ') files.push({ path: file, status: y, staged: false })
  }
  return { branch: i.branch, files: files.slice(0, 2000), isRepo: true }
}

export async function diff(path: string, file: string, staged: boolean, untracked: boolean) {
  const top = (await git(path, ['rev-parse', '--show-toplevel'])).trim()
  const args = untracked
    ? ['diff', '--no-ext-diff', '--no-color', '--no-index', '--', '/dev/null', file]
    : ['diff', '--no-ext-diff', '--no-color', ...(staged ? ['--cached'] : []), '--', file]
  return (await git(top, args, untracked ? [0, 1] : [0])).slice(0, 400_000)
}

export async function worktrees(path: string): Promise<Worktree[]> {
  const blocks = (await git(path, ['worktree', 'list', '--porcelain'])).trim().split('\n\n')
  return Promise.all(blocks.map(async (b, i) => {
    const p = /^worktree (.+)$/m.exec(b)?.[1] ?? ''
    return {
      path: p, branch: /^branch refs\/heads\/(.+)$/m.exec(b)?.[1] ?? null, main: i === 0,
      locked: /^locked/m.test(b), dirty: existsSync(p) ? (await info(p)).dirty > 0 : false
    }
  }))
}

export async function addWorktree(repo: string, root: string, branch: string, base?: string): Promise<string> {
  await git(repo, ['check-ref-format', '--branch', branch])
  if (base?.startsWith('-')) throw new Error('Invalid base')
  const main = (await worktrees(repo))[0]!.path
  const dest = join(root, basename(main), branch.replace(/[^A-Za-z0-9._-]+/g, '-'))
  if (existsSync(dest)) throw new Error(`Folder already exists: ${dest}`)
  mkdirSync(dirname(dest), { recursive: true })
  const exists = await git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then(() => true, () => false)
  await git(repo, ['worktree', 'add', ...(exists ? [dest, branch] : ['-b', branch, dest, ...(base ? [base] : [])])])
  return realpathSync(dest)
}

/** Throws unless the checkout is a clean, unlocked, linked worktree. Never deletes the branch. */
export async function checkRemovable(path: string): Promise<string> {
  const list = await worktrees(path), real = realpathSync(path)
  const w = list.find((x) => existsSync(x.path) && realpathSync(x.path) === real)
  if (!w) throw new Error('Not a git worktree')
  if (w.main) throw new Error('Refusing to remove the main checkout')
  if (w.locked) throw new Error('This worktree is locked')
  if (w.dirty) throw new Error('This worktree has uncommitted changes')
  return list[0]!.path
}
export async function removeWorktree(path: string) {
  const main = await checkRemovable(path)
  await git(main, ['worktree', 'remove', path])
}
