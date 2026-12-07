import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { conversationTitle, customTitle } from '../../src/daemon/resume'

const dir = mkdtempSync(join(tmpdir(), 'amr-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const file = (name: string, lines: unknown[], tail = '') => { const f = join(dir, name); writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n' + tail); return f }

describe('conversation names', () => {
  it('takes the latest /rename, ignores a half-written line, and falls back to the first prompt', () => {
    const named = file('a.jsonl', [
      { type: 'user', message: { content: 'Fix the login bug' } },
      { type: 'custom-title', customTitle: 'First', sessionId: 'a' },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'ok "custom-title"' }] } },
      { type: 'custom-title', customTitle: 'Billing  fix', sessionId: 'a' }
    ], '{"type":"custom-title","customTi')
    expect(customTitle(named)).toBe('Billing fix')
    expect(conversationTitle(named)).toBe('Billing fix')
    const plain = file('b.jsonl', [{ type: 'user', isMeta: true, message: { content: 'meta' } }, { type: 'user', message: { content: '<command>x</command>' } }, { type: 'user', message: { content: [{ type: 'text', text: 'Add dark mode' }] } }])
    expect(customTitle(plain)).toBeNull()
    expect(conversationTitle(plain)).toBe('Add dark mode')
    expect(conversationTitle(join(dir, 'missing.jsonl'))).toBeNull()
  })
})
