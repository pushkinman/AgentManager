export type Fill = string | CanvasGradient
export interface DrawColor { value?: string; gradient?: [string, string] }
export interface DrawOptions { bitmap?: CanvasImageSource | null; letter?: string; color?: DrawColor | null; style: string; symbol: string; emoji?: string }
