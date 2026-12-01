import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { FEED, fileUrl, newer, openManifest } from '../../src/shared/update'

const { publicKey, privateKey } = generateKeyPairSync('ed25519'), pub = publicKey.export({ type: 'spki', format: 'pem' }) as string
const good = { app: 'AgentManager', version: '0.2.0', arch: 'arm64', file: 'AgentManager-0.2.0-arm64.zip', size: 10, sha256: 'a'.repeat(64), notes: 'n', date: 'd' }
const pack = (m: unknown, key = privateKey) => { const b = Buffer.from(JSON.stringify(m)); return JSON.stringify({ payload: b.toString('base64'), sig: sign(null, b, key).toString('base64') }) }
describe('update manifest', () => {
  it('accepts a correctly signed manifest', () => expect(openManifest(pack(good), pub, 'arm64').version).toBe('0.2.0'))
  it('rejects another key, altered bytes, and garbage', () => {
    expect(() => openManifest(pack(good, generateKeyPairSync('ed25519').privateKey), pub, 'arm64')).toThrow(/signature/)
    const e = JSON.parse(pack(good)); e.payload = Buffer.from(JSON.stringify({ ...good, version: '9.9.9' })).toString('base64')
    expect(() => openManifest(JSON.stringify(e), pub, 'arm64')).toThrow(/signature/)
    for (const t of ['', '{}', 'x'.repeat(300_000), '{"payload":1,"sig":2}']) expect(() => openManifest(t, pub, 'arm64')).toThrow()
  })
  it('rejects signed but wrong content', () => {
    for (const bad of [{ app: 'Other' }, { arch: 'x64' }, { file: '../evil.zip' }, { file: 'AgentManager-0.1.0-arm64.zip' }, { version: '1.0' }, { sha256: 'zz' }, { size: 1e12 }, { size: 0 }])
      expect(() => openManifest(pack({ ...good, ...bad }), pub, 'arm64'), JSON.stringify(bad)).toThrow()
  })
  it('never downgrades or reinstalls', () => {
    expect([newer('0.2.0', '0.1.9'), newer('0.1.0', '0.1.0'), newer('0.1.9', '0.2.0'), newer('0.10.0', '0.9.0'), newer('1.0.0', '0.99.99')]).toEqual([true, false, false, true, true])
  })
  it('derives the download address from the trusted feed', () => expect(fileUrl(FEED, openManifest(pack(good), pub, 'arm64'))).toBe('https://github.com/pushkinman/AgentManager/releases/download/v0.2.0/AgentManager-0.2.0-arm64.zip'))
})
