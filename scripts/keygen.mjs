// Creates the release signing key once. The private half stays outside the repository.
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
const dir = join(homedir(), '.agentmanager-release'), file = join(dir, 'update-key.pem')
if (existsSync(file)) { console.error(`Already exists: ${file}. Replacing it would stop installed apps from updating.`); process.exit(1) }
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
mkdirSync(dir, { recursive: true, mode: 0o700 })
writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
const ts = 'src/main/updateKey.ts', pem = publicKey.export({ type: 'spki', format: 'pem' }).trim()
writeFileSync(ts, readFileSync(ts, 'utf8').replace(/`[^`]*`/, '`' + pem + '`'))
console.log(`Private key: ${file} (keep a backup; never commit it)\nPublic key written to ${ts}`)
