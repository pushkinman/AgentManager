import { connect, type Socket } from 'node:net'
import { lineReader, PROTOCOL, type EventName, type Events, type Method, type Params, type Result } from './protocol'

/** Socket client used by the app's main process, the CLI and tests. */
export class DaemonClient {
  private n = 0
  private waiting = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>()
  private subs = new Map<string, Set<(d: any) => void>>()
  onAny: ((event: EventName, data: unknown) => void) | null = null
  onClose: (() => void) | null = null
  version = ''
  private constructor(private sock: Socket) {
    sock.setEncoding('utf8')
    const read = lineReader((line) => {
      const m = JSON.parse(line)
      if (m.event) {
        this.onAny?.(m.event, m.data)
        for (const f of this.subs.get(m.event) ?? []) f(m.data)
        return
      }
      const w = this.waiting.get(m.id)
      this.waiting.delete(m.id)
      if (!w) return
      if ('error' in m) w.rej(new Error(m.error)); else w.res(m.result)
    })
    sock.on('data', (d) => read(String(d)))
    sock.on('error', () => {})
    sock.on('close', () => {
      for (const w of this.waiting.values()) w.rej(new Error('Connection closed'))
      this.waiting.clear()
      this.onClose?.()
    })
  }
  static connect(path: string, role: 'app' | 'cli'): Promise<DaemonClient> {
    return new Promise((res, rej) => {
      const s = connect(path)
      s.once('error', rej)
      s.once('connect', () => {
        s.off('error', rej)
        const c = new DaemonClient(s)
        c.call('hello', { protocol: PROTOCOL, role }).then((h) => {
          c.version = h.version
          if (h.protocol !== PROTOCOL) { c.close(); rej(Object.assign(new Error(`Background service speaks protocol ${h.protocol}, this app needs ${PROTOCOL}`), { code: 'EPROTO', pid: h.pid })) } else res(c)
        }, rej)
      })
    })
  }
  call<M extends Method>(method: M, params: Params<M>): Promise<Result<M>> {
    return new Promise((res, rej) => {
      if (this.sock.destroyed) return rej(new Error('Not connected'))
      const id = ++this.n
      this.waiting.set(id, { res, rej })
      this.sock.write(JSON.stringify({ id, method, params }) + '\n')
    })
  }
  on<E extends EventName>(e: E, f: (d: Events[E]) => void) {
    let s = this.subs.get(e)
    if (!s) this.subs.set(e, (s = new Set()))
    s.add(f)
    return () => { s!.delete(f) }
  }
  close() { this.onClose = null; this.sock.destroy() }
}
