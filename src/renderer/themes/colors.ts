import type { ITheme } from '@xterm/xterm'
export const SWATCH: Record<string, string> = {
  slate: '#8b95a1', red: '#e5646a', orange: '#e58a4f', amber: '#d9ad3c', green: '#5fb36a',
  teal: '#3fb0a5', blue: '#5a9bea', indigo: '#7b83ee', violet: '#a978e0', pink: '#df74ac'
}
export const hex = (c: string | null | undefined) => (c ? SWATCH[c] ?? (/^#[0-9a-f]{6}$/i.test(c) ? c : SWATCH.slate!) : 'transparent')
export const DARK: ITheme = {
  background: '#141517', foreground: '#e3e4e8', cursor: '#e3e4e8', cursorAccent: '#141517', selectionBackground: '#3a4152',
  black: '#2a2f34', red: '#e5757a', green: '#7cc48a', yellow: '#dcb866', blue: '#78aee8', magenta: '#b894e0', cyan: '#67bdb8', white: '#c9ced3',
  brightBlack: '#727b84', brightRed: '#f19499', brightGreen: '#9bd8a6', brightYellow: '#ecd08d', brightBlue: '#9cc6f2', brightMagenta: '#ceb2ee', brightCyan: '#8fd5d0', brightWhite: '#f2f4f5'
}
export const LIGHT: ITheme = {
  background: '#ffffff', foreground: '#222327', cursor: '#222327', cursorAccent: '#ffffff', selectionBackground: '#cfdcf5',
  black: '#23282b', red: '#b4343b', green: '#2c7a3f', yellow: '#8a6410', blue: '#2161a8', magenta: '#7a44a8', cyan: '#17716c', white: '#6b747b',
  brightBlack: '#5c656c', brightRed: '#c9474e', brightGreen: '#378f4d', brightYellow: '#9f7517', brightBlue: '#2f74c2', brightMagenta: '#8d55bd', brightCyan: '#1f857f', brightWhite: '#3a4146'
}
