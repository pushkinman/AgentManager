// pnpm release patch|minor|major: checks, bumps the version, tags and pushes. GitHub does the rest.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const kind = process.argv[2], dry = process.argv.includes('--dry-run')
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim()
const die = (m) => { console.error(`release: ${m}`); process.exit(1) }
if (!['patch', 'minor', 'major'].includes(kind)) die('say patch, minor or major')
if (git('status', '--porcelain')) die('commit or stash your changes first')
if (git('branch', '--show-current') !== 'main') die('switch to main first')
git('fetch', 'origin', 'main', '--tags')
if (git('rev-list', 'HEAD..origin/main', '--count') !== '0') die('origin/main has commits you do not; pull first')
const src = readFileSync('package.json', 'utf8'), cur = JSON.parse(src).version
const [a, b, c] = cur.split('.').map(Number)
const tagged = git('tag', '--list', `v${cur}`)
// The very first release ships the version already in package.json.
const next = !tagged && !git('tag', '--list', 'v*') ? cur : kind === 'major' ? `${a + 1}.0.0` : kind === 'minor' ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`
if (git('tag', '--list', `v${next}`)) die(`v${next} already exists`)
console.log(`${cur} → ${next}. Running checks…`)
execFileSync('pnpm', ['typecheck'], { stdio: 'inherit' })
execFileSync('pnpm', ['test'], { stdio: 'inherit' })
if (dry) { console.log('Dry run: nothing changed.'); process.exit(0) }
if (next !== cur) {
  writeFileSync('package.json', src.replace(`"version": "${cur}"`, `"version": "${next}"`))
  git('commit', '-am', `Release v${next}`)
}
git('tag', '-a', `v${next}`, '-m', `v${next}`)
git('push', '--atomic', 'origin', 'main', `v${next}`)
console.log(`Pushed v${next}. Follow the build: gh run watch`)
