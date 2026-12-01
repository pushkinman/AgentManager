// Signs a release: node scripts/manifest.mjs DIR VERSION [NOTES_FILE]. Uses Node built-ins only,
// so the step that holds the signing key never runs third-party packages.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [dir, version, notesFile] = process.argv.slice(2)
const pem = process.env.UPDATE_SIGNING_KEY
if (!dir || !/^\d+\.\d+\.\d+$/.test(version ?? '') || !pem) { console.error('usage: UPDATE_SIGNING_KEY=… manifest.mjs DIR VERSION [NOTES_FILE]'); process.exit(1) }
const file = `AgentManager-${version}-arm64.zip`, bytes = readFileSync(join(dir, file))
const payload = Buffer.from(JSON.stringify({
  app: 'AgentManager', version, arch: 'arm64', file, size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'), notes: notesFile ? readFileSync(notesFile, 'utf8').trim() : '', date: new Date().toISOString()
}))
const key = createPrivateKey(pem), sig = sign(null, payload, key)
const shipped = process.env.UPDATE_PUBLIC_KEY ?? /`([^`]+)`/.exec(readFileSync('src/main/updateKey.ts', 'utf8'))?.[1]
// Catch a wrong key here, not on every installed Mac.
if (!shipped || !verify(null, payload, createPublicKey(shipped), sig)) { console.error('The signing key does not match the public key in the app.'); process.exit(1) }
writeFileSync(join(dir, 'latest.json'), JSON.stringify({ payload: payload.toString('base64'), sig: sig.toString('base64') }))
console.log(`Signed ${file}, ${bytes.length} bytes`)
