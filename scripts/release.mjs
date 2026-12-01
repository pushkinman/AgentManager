// Builds, tests, signs and publishes a release from this Mac. GitHub only hosts the files.
//   pnpm release patch|minor|major     a new version
//   pnpm release resume                finish a version whose tag was pushed but not published
//   add --dry-run                      everything except pushing and publishing
// All work happens in a temporary clone, so a failure leaves your checkout and GitHub as they were.
import { execFileSync, spawnSync } from 'node:child_process'
import { createPrivateKey, createPublicKey } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = 'pushkinman/AgentManager', SITE = process.env.RELEASE_SITE ?? `https://github.com/${REPO}`
const kind = process.argv[2], dry = process.argv.includes('--dry-run')
const keyFile = process.env.RELEASE_KEY ?? join(homedir(), '.agentmanager-release/update-key.pem')
class Stop extends Error {}
const stop = (m) => { throw new Stop(m) }
const say = (m) => console.log(`\n▸ ${m}`)
// Nothing from the terminal this runs in may leak into the build or the tests.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(AM_|ELECTRON_|CLAUDE|npm_|RELEASE_|UPDATE_|ZDOTDIR$)/.test(k)))
const out = (cmd, args, cwd) => execFileSync(cmd, args, { encoding: 'utf8', cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const run = (cmd, args, cwd, extra = {}) => { const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', env: { ...env, ...extra } }); if (r.status !== 0) stop(`"${cmd} ${args.join(' ')}" failed`) }
const git = (...a) => out('git', a)
const ok = (f) => { try { f(); return true } catch { return false } }

function checks() {
  if (!['patch', 'minor', 'major', 'resume'].includes(kind)) stop('say patch, minor, major or resume')
  if (process.platform !== 'darwin' || process.arch !== 'arm64') stop('releases are built on an Apple Silicon Mac')
  if (git('status', '--porcelain')) stop('commit or stash your changes first')
  if (git('branch', '--show-current') !== 'main') stop('switch to main first')
  git('fetch', '--quiet', 'origin', 'main', '--tags')
  if (git('rev-list', 'HEAD..origin/main', '--count') !== '0') stop('origin/main has commits you do not; pull first')
  if (!existsSync(keyFile)) stop(`the signing key is not on this Mac (${keyFile})`)
  if (statSync(keyFile).mode & 0o077) stop(`the signing key can be read by others; run: chmod 600 ${keyFile}`)
  const pub = (k) => createPublicKey(k).export({ type: 'spki', format: 'der' }).toString('base64')
  const shipped = /`([^`]+)`/.exec(readFileSync('src/main/updateKey.ts', 'utf8'))?.[1]
  if (!shipped || pub(createPrivateKey(readFileSync(keyFile))) !== pub(shipped)) stop('the signing key does not match the one installed apps trust')
  if (!ok(() => out('gh', ['auth', 'status', '--hostname', 'github.com']))) stop('sign in to GitHub first: gh auth login')
}
const published = (v) => { try { return JSON.parse(out('gh', ['release', 'view', `v${v}`, '--repo', REPO, '--json', 'isDraft'])).isDraft ? 'draft' : 'yes' } catch { return 'no' } }
function nextVersion(cur) {
  const [a, b, c] = cur.split('.').map(Number)
  return kind === 'major' ? `${a + 1}.0.0` : kind === 'minor' ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`
}

/** The version people have now, so the new one can be tested updating from it. */
function previousApp(dir, v) {
  if (process.env.RELEASE_PREVIOUS) return process.env.RELEASE_PREVIOUS
  const to = join(dir, 'previous'); mkdirSync(to)
  if (!ok(() => out('gh', ['release', 'download', '--repo', REPO, '--pattern', '*-arm64.zip', '--dir', to]))) stop('could not download the current release to test updating from it')
  const zip = readdirSync(to).find((f) => f.endsWith('.zip'))
  if (zip.includes(`-${v}-`)) stop(`${v} is already published`)
  out('/usr/bin/ditto', ['-xk', join(to, zip), join(to, 'x')])
  return join(to, 'x/AgentManager.app')
}
function build(src, v) {
  say('Installing dependencies'); run('pnpm', ['install', '--frozen-lockfile'], src)
  say('Type check and tests'); run('pnpm', ['typecheck'], src); run('pnpm', ['test'], src)
  say(`Building ${v}`); run('pnpm', ['dist'], src, { CSC_IDENTITY_AUTO_DISCOVERY: 'false' })
  const app = join(src, 'dist/mac-arm64/AgentManager.app')
  out('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  if (out('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(app, 'Contents/Info.plist')]) !== v) stop('the built app has the wrong version')
  if (spawnSync('/usr/bin/grep', ['-rlaqF', homedir(), app]).status !== 1) stop('the built app contains your home folder path')
  return app
}
function testApp(src, app, prev) {
  say('Testing the built app, including an update from the published version')
  run('npx', ['playwright', 'test', '-c', 'tests/e2e', '--reporter=line'], src, { AM_APP: join(app, 'Contents/MacOS/AgentManager'), AM_APP_OLD: prev, AM_APP_NEW: app })
}
function pack(src, app, v) {
  const rel = join(src, 'release'), zip = `AgentManager-${v}-arm64.zip`
  mkdirSync(rel); out('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, join(rel, zip)]); cpSync(join(src, `dist/AgentManager-${v}-arm64.dmg`), join(rel, `AgentManager-${v}-arm64.dmg`))
  const tag = ok(() => out('git', ['rev-parse', '--verify', '--quiet', `v${v}`], src)) ? `v${v}` : 'HEAD'
  let since = ''
  try { since = out('git', ['describe', '--tags', '--abbrev=0', `${tag}^`], src) } catch { /* first release */ }
  const notes = out('git', ['log', '--no-merges', '--pretty=- %s', since ? `${since}..${tag}` : tag], src).split('\n').filter((l) => l && !l.startsWith('- Release v')).slice(0, 40).join('\n') || '- First release'
  writeFileSync(join(src, 'notes.md'), notes + '\n')
  execFileSync('node', ['scripts/manifest.mjs', 'release', v, 'notes.md'], { cwd: src, stdio: 'inherit', env: { PATH: env.PATH, UPDATE_SIGNING_KEY: readFileSync(keyFile, 'utf8') } })
  return rel
}
const same = (a, b) => readFileSync(a).equals(readFileSync(b))
/** Uploaded as a draft and compared first, so apps never see a half-finished or altered release. */
async function publish(dir, src, rel, v) {
  say(`Uploading ${v} as a draft`)
  const files = readdirSync(rel).map((f) => join(rel, f)), at = published(v)
  if (at === 'yes') stop(`${v} is already published`)
  if (at === 'draft') run('gh', ['release', 'upload', `v${v}`, ...files, '--repo', REPO, '--clobber'], src)
  else run('gh', ['release', 'create', `v${v}`, ...files, '--repo', REPO, '--verify-tag', '--draft', '--title', `v${v}`, '--notes-file', join(src, 'notes.md')], src)
  const back = join(dir, 'uploaded'); mkdirSync(back)
  run('gh', ['release', 'download', `v${v}`, '--repo', REPO, '--dir', back], src)
  for (const f of readdirSync(rel)) if (!existsSync(join(back, f)) || !same(join(rel, f), join(back, f))) stop(`${f} did not upload correctly; the draft was not published`)
  say('Publishing'); run('gh', ['release', 'edit', `v${v}`, '--repo', REPO, '--draft=false', '--latest'], src)
  for (let i = 0; i < 12; i++) {
    const r = await fetch(`${SITE}/releases/latest/download/latest.json`, { cache: 'no-store' }).catch(() => null)
    if (r?.ok && Buffer.from(await r.arrayBuffer()).equals(readFileSync(join(rel, 'latest.json')))) return true
    await new Promise((x) => setTimeout(x, 5000))
  }
  return false
}

let dir = '', pushed = ''
try {
  checks()
  const cur = JSON.parse(readFileSync('package.json', 'utf8')).version, v = kind === 'resume' ? cur : nextVersion(cur), tag = `v${v}`, has = !!git('tag', '--list', tag)
  if (kind === 'resume' ? !has : has) stop(kind === 'resume' ? `there is no tag ${tag} to resume` : `${tag} already exists`)
  if (published(v) === 'yes') stop(`${v} is already published`)
  if (kind === 'resume' && git('ls-remote', '--tags', 'origin', tag) === '') stop(`${tag} is not on GitHub`)
  console.log(`${kind === 'resume' ? `Finishing ${v}` : `${cur} → ${v}`}${dry ? ' (dry run)' : ''}. Test windows open behind your work.`)
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'am-release-')))
  const src = join(dir, 'src'), origin = git('remote', 'get-url', 'origin'), who = ['name', 'email'].flatMap((k) => ['-c', `user.${k}=${git('config', `user.${k}`)}`])
  out('git', ['clone', '--quiet', process.cwd(), src]); out('git', ['remote', 'set-url', 'origin', origin], src)
  out('git', ['-c', 'advice.detachedHead=false', 'checkout', '--quiet', ...(kind === 'resume' ? [tag] : ['-B', 'main', git('rev-parse', 'HEAD')])], src)
  if (kind !== 'resume') {
    const p = join(src, 'package.json'); writeFileSync(p, readFileSync(p, 'utf8').replace(`"version": "${cur}"`, `"version": "${v}"`))
    out('git', [...who, 'commit', '--quiet', '-am', `Release ${tag}`], src)
  } else if (JSON.parse(readFileSync(join(src, 'package.json'), 'utf8')).version !== v) stop(`${tag} does not hold version ${v}`)
  const prev = previousApp(dir, v), app = build(src, v)
  testApp(src, app, prev)
  const rel = pack(src, app, v)
  if (dry) { console.log(`\n${v} builds, passes its tests and signs. Dry run: nothing was pushed or published.`) } else {
    if (kind !== 'resume') {
      out('git', [...who, 'tag', '-a', tag, '-m', tag], src)
      say('Pushing the tag'); run('git', ['push', '--quiet', '--atomic', 'origin', 'HEAD:refs/heads/main', tag], src)
      pushed = v; git('fetch', '--quiet', 'origin', 'main', '--tags')
      if (!ok(() => git('merge', '--ff-only', '--quiet', 'origin/main'))) console.log('Your checkout changed meanwhile; run "git pull" yourself.')
    }
    pushed = v
    const seen = await publish(dir, src, rel, v)
    console.log(`\nPublished ${v}: https://github.com/${REPO}/releases/tag/${tag}${seen ? '\nInstalled apps will offer it.' : '\nGitHub has not served the new latest.json yet; check again in a minute.'}`)
    pushed = ''
  }
} catch (e) {
  console.error(`\nrelease: ${e instanceof Stop ? e.message : (e.stderr?.toString().trim() || e.message)}`)
  console.error(pushed ? `v${pushed} is tagged on GitHub but not published. Run "pnpm release resume" to finish it.` : 'Nothing was pushed or published.')
  process.exitCode = 1
} finally { if (dir) rmSync(dir, { recursive: true, force: true }) }
