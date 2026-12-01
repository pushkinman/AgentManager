export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])
/** Copies fields this version does not know about, so opening or changing data never thins it out. */
export function keepUnknown(raw: unknown, out: unknown): void {
  if (!isObj(raw) || !isObj(out)) return
  for (const [k, v] of Object.entries(raw)) {
    if (UNSAFE.has(k)) continue
    const o = Object.hasOwn(out, k) ? out[k] : undefined
    if (!Object.hasOwn(out, k)) out[k] = v
    else if (Array.isArray(v) && Array.isArray(o)) {
      const byId = new Map(v.filter(isObj).map((x) => [x.id, x]))
      for (const x of o) if (isObj(x) && byId.has(x.id)) keepUnknown(byId.get(x.id), x)
    } else keepUnknown(v, o)
  }
}
