import type { UpdateInfo } from '@shared/update'
import type { Method, Params, Result } from '@shared/protocol'
declare global {
  interface Window {
    am: {
      call(m: string, p: unknown): Promise<{ ok?: unknown; err?: string }>
      boot(): Promise<any>; viewing(id: string | null): Promise<void>; pickFolder(): Promise<string | null>
      openUrl(u: string): Promise<void>; openFile(p: string, cwd: string): Promise<boolean>; reveal(p: string): Promise<void>
      pasteImage(b: Uint8Array, t: string): Promise<string | null>; sounds(): Promise<string[]>; playSound(n: string): Promise<void>
      testNotification(): Promise<void>; update(): Promise<UpdateInfo>; updateCheck(): Promise<void>; updateAuto(v: boolean): Promise<void>; updateInstall(): Promise<UpdateInfo>; serviceRestart(): Promise<void>; saveDialog(n: string): Promise<string | null>; openDialog(): Promise<string | null>; cliPath(): Promise<string>; stopAll(): Promise<void>
      filePath(f: File): string; onEvent(cb: (event: string, data: any) => void): () => void
    }
  }
}
export async function call<M extends Method>(m: M, p: Params<M>): Promise<Result<M>> {
  const r = await window.am.call(m, p)
  if (r.err !== undefined) throw new Error(r.err)
  return r.ok as Result<M>
}
