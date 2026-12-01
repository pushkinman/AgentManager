import type { Fill } from './index'
export const SYMBOLS: { id: string; name: string; kind: string; text: string }[]
export function symbolById(id: string): { id: string; name: string; kind: string; text: string }
export function drawSymbol(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, size: number, fill: Fill): void
