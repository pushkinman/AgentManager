import type { ReactNode } from 'react'
/** One 16px line set, 1.4 stroke, so every control shares a weight. */
const P: Record<string, ReactNode> = {
  search: <><circle cx="7" cy="7" r="4.3" /><path d="m10.4 10.4 3.1 3.1" /></>,
  plus: <path d="M8 3v10M3 8h10" />,
  close: <path d="m4.2 4.2 7.6 7.6M11.8 4.2l-7.6 7.6" />,
  chevron: <path d="m6 3.8 4.2 4.2L6 12.2" />,
  down: <path d="M3.8 6 8 10.2 12.2 6" />,
  sidebar: <><rect x="2" y="2.8" width="12" height="10.4" rx="2.4" /><path d="M6.2 2.8v10.4" /></>,
  splitRight: <><rect x="2" y="2.8" width="12" height="10.4" rx="2.4" /><path d="M8 2.8v10.4" /></>,
  splitDown: <><rect x="2" y="2.8" width="12" height="10.4" rx="2.4" /><path d="M2 8h12" /></>,
  diff: <><path d="M8 2.6v6M5 5.6h6M5 12.8h6" /></>,
  more: <><circle cx="3.5" cy="8" r=".9" fill="currentColor" /><circle cx="8" cy="8" r=".9" fill="currentColor" /><circle cx="12.5" cy="8" r=".9" fill="currentColor" /></>,
  inbox: <><path d="M2.2 9.2 4 3.6h8l1.8 5.6v2.6a1.4 1.4 0 0 1-1.4 1.4H3.6a1.4 1.4 0 0 1-1.4-1.4z" /><path d="M2.2 9.2h3.3l.9 1.6h3.2l.9-1.6h3.3" /></>,
  gear: <><path d="M6.66 3.65L6.93 1.74L9.07 1.74L9.34 3.65L10.12 3.98L11.67 2.81L13.19 4.33L12.02 5.88L12.35 6.66L14.26 6.93L14.26 9.07L12.35 9.34L12.02 10.12L13.19 11.67L11.67 13.19L10.12 12.02L9.34 12.35L9.07 14.26L6.93 14.26L6.66 12.35L5.88 12.02L4.33 13.19L2.81 11.67L3.98 10.12L3.65 9.34L1.74 9.07L1.74 6.93L3.65 6.66L3.98 5.88L2.81 4.33L4.33 2.81L5.88 3.98z" strokeWidth="1.3" /><circle cx="8" cy="8" r="1.9" /></>,
  filter: <path d="M2.4 4h11.2M4.6 8h6.8M6.8 12h2.4" />,
  view: <><path d="M6 3.6h7.6M6 8h7.6M6 12.4h7.6" /><path d="M2.4 3.6h.6M2.4 8h.6M2.4 12.4h.6" /></>,
  folder: <path d="M2 4.8a1.4 1.4 0 0 1 1.4-1.4h2.5l1.5 1.7h5.2A1.4 1.4 0 0 1 14 6.5v5a1.4 1.4 0 0 1-1.4 1.4H3.4A1.4 1.4 0 0 1 2 11.5z" />,
  branch: <><circle cx="4.6" cy="3.8" r="1.5" /><circle cx="4.6" cy="12.2" r="1.5" /><circle cx="11.4" cy="5.2" r="1.5" /><path d="M4.6 5.3v5.4M11.4 6.7c0 2.6-6.8 1.4-6.8 4" /></>,
  pin: <path d="M5.4 2.4h5.2l-.8 3.8 1.8 2H4.4l1.8-2zM8 8.4v5.2" />,
  mute: <><path d="M4.2 11.2V7.4A3.8 3.8 0 0 1 10.6 4.8M11.8 8.6v2.6M3 11.2h8.4M6.6 13.4h2.8M2.6 2.6l10.8 10.8" /></>,
  bell: <path d="M4.2 11.2V7.2a3.8 3.8 0 0 1 7.6 0v4M2.8 11.2h10.4M6.6 13.6h2.8" />,
  tag: <><path d="M2.6 7.4V3.6a1 1 0 0 1 1-1h3.8l6 6-4.8 4.8z" /><circle cx="5.4" cy="5.4" r=".8" fill="currentColor" /></>,
  queue: <path d="M2.6 4h8M2.6 8h5M2.6 12h5M12 7.4v5.2M9.4 10h5.2" />,
  send: <path d="M8 13V3.4M4 7.2l4-4 4 4" />,
  terminal: <path d="m3.4 4.4 3.4 3.4-3.4 3.4M8.6 11.8h4" />,
  spark: <path d="M8 2.2 9.5 6.5 13.8 8 9.5 9.5 8 13.8 6.5 9.5 2.2 8l4.3-1.5z" />,
  clock: <><circle cx="8" cy="8" r="5.6" /><path d="M8 4.8V8l2.2 1.4" /></>,
  fork: <><circle cx="4.4" cy="3.8" r="1.5" /><circle cx="11.6" cy="3.8" r="1.5" /><circle cx="8" cy="12.2" r="1.5" /><path d="M4.4 5.3c0 2.8 3.6 2 3.6 5.4M11.6 5.3c0 2.8-3.6 2-3.6 5.4" /></>,
  note: <><rect x="3" y="2.6" width="10" height="10.8" rx="2" /><path d="M5.6 6h4.8M5.6 9h3" /></>,
  zoom: <path d="M9.4 2.6h4v4M6.6 13.4h-4v-4M13.2 2.8 9.4 6.6M2.8 13.2l3.8-3.8" />,
  copy: <><rect x="5.5" y="5.5" width="8" height="8" rx="1.8" /><path d="M10.5 5.5V4.3a1.8 1.8 0 0 0-1.8-1.8H4.3a1.8 1.8 0 0 0-1.8 1.8v4.4a1.8 1.8 0 0 0 1.8 1.8h1.2" /></>,
  check: <path d="m3.2 8.4 3.2 3.2 6.4-7" />,
  away: <><path d="M2.6 8.6v3a1.4 1.4 0 0 0 1.4 1.4h8a1.4 1.4 0 0 0 1.4-1.4v-3" /><path d="M8 2.8v6.6M5.2 6.8 8 9.6l2.8-2.8" /></>,
  group: <><rect x="2.4" y="2.4" width="6.6" height="6.6" rx="1.8" /><path d="M11.4 7h.8a1.4 1.4 0 0 1 1.4 1.4v3.8a1.4 1.4 0 0 1-1.4 1.4H8.4A1.4 1.4 0 0 1 7 12.2v-.8" /></>,
  broadcast: <><circle cx="8" cy="8" r="1.4" /><path d="M5 11a4.2 4.2 0 0 1 0-6M11 5a4.2 4.2 0 0 1 0 6M3 13a7 7 0 0 1 0-10M13 3a7 7 0 0 1 0 10" /></>,
  edit: <path d="m3 13 .6-2.8 7-7 2.2 2.2-7 7z" />,
  palette: <><path d="M8 2.2a5.8 5.8 0 1 0 0 11.6c1.2 0 1.5-.8 1.1-1.6-.5-1.1.2-2 1.4-2h1.2c1.3 0 2.1-.9 2.1-2.4C13.8 4.6 11.2 2.2 8 2.2z" /><circle cx="5.4" cy="7" r=".7" fill="currentColor" /><circle cx="8.4" cy="5" r=".7" fill="currentColor" /></>,
  keyboard: <><rect x="1.8" y="4" width="12.4" height="8" rx="1.8" /><path d="M4.4 6.8h.1M7 6.8h.1M9.6 6.8h.1M11.8 6.8h.1M5.4 9.4h5.2" /></>,
  server: <><rect x="2.4" y="2.8" width="11.2" height="4.4" rx="1.4" /><rect x="2.4" y="8.8" width="11.2" height="4.4" rx="1.4" /><path d="M5 5h.1M5 11h.1" /></>,
  trash: <path d="M3 4.4h10M6.4 4.4V2.8h3.2v1.6M4.4 4.4l.6 8.8h6l.6-8.8" />,
  unread: <circle cx="8" cy="8" r="3.4" fill="currentColor" />,
  read: <circle cx="8" cy="8" r="3.4" />,
  home: <><path d="M2.6 7.4 8 2.8l5.4 4.6" /><path d="M3.8 6.6v5.8a1 1 0 0 0 1 1h2.1V10h2.2v3.4h2.1a1 1 0 0 0 1-1V6.6" /></>,
  bolt: <path d="M8.8 1.8 3.6 9h4l-.8 5.2L12.4 7h-4z" />,
  archive: <><rect x="2" y="2.8" width="12" height="3.6" rx="1.1" /><path d="M3.2 6.4v5.4a1.4 1.4 0 0 0 1.4 1.4h6.8a1.4 1.4 0 0 0 1.4-1.4V6.4M6.4 9.2h3.2" /></>,
  restore: <path d="M3.4 6.4h6.2a3.2 3.2 0 0 1 0 6.4H6.2M5.8 4 3.4 6.4l2.4 2.4" />,
  info: <><circle cx="8" cy="8" r="5.8" /><path d="M8 7.2v4M8 4.8h.01" /></>
}
export function Icon({ n, size = 16 }: { n: string; size?: number }) {
  return <svg className="ic" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>
}
export function IconButton({ n, label, hint, on, badge, onClick, ...rest }: { n: string; label: string; hint?: string; on?: boolean; badge?: number; onClick: (e: React.MouseEvent) => void } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>) {
  return <button {...rest} className={`ib ${on ? 'on' : ''} ${rest.className ?? ''}`} aria-label={label} aria-pressed={on} data-tip={hint ? `${label}  ${hint}` : label} onClick={onClick}><Icon n={n} />{!!badge && <span className="dot">{badge}</span>}</button>
}
export const Kbd = ({ k }: { k: string }) => k ? <kbd>{k}</kbd> : null
