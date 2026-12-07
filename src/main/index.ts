import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerSaveBlocker, screen, shell, systemPreferences, Tray, type MenuItemConstructorOptions } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { DaemonClient } from '../shared/client'
import { emptyState, type Attention, type Runtime, type State, type Tab } from '../shared/model'
import { notificationText, planNotification } from '../shared/notify'
import { dataDir, socketPath } from '../shared/paths'
import type { EventName, Method } from '../shared/protocol'
import { urgency } from '../shared/status'
import { leaves, spaceName, tabName } from '../shared/tabOps'
import { cleanEnv } from '../shared/env'
import { AUTHOR, COPYRIGHT, REPO_URL } from '../shared/about'
import { Updater } from './updater'
import type { UpdateInfo } from '../shared/update'

// AM_PREVIEW runs a separate copy for trying out, with normal windows and alerts.
const TEST = !!process.env.AM_HOME && !process.env.AM_PREVIEW
if (process.env.AM_HOME) app.setPath('userData', join(process.env.AM_HOME, 'app'))
app.setName('AgentManager')
app.setAboutPanelOptions({ applicationName: 'AgentManager', applicationVersion: app.getVersion(), copyright: `${COPYRIGHT}. MIT License.`, credits: `Created by ${AUTHOR}\n${REPO_URL}`, authors: [AUTHOR], website: REPO_URL })
if (!app.requestSingleInstanceLock()) app.exit(0)

const resources = app.isPackaged ? join(process.resourcesPath, 'resources') : resolve(app.getAppPath(), 'resources')
let win: BrowserWindow | null = null
let client: DaemonClient | null = null
let tray: Tray | null = null
let state: State = emptyState()
let runtime: Record<string, Runtime> = {}
let viewing: string | null = null
let quitting = false
let blocker: number | null = null
const live = new Set<Notification>()
const testLog: { title: string; body: string; terminalId: string; click: () => void }[] = []
if (TEST) (globalThis as any).__notifications = testLog

/* ---------- updates ---------- */
let updater: Updater | null = null
const updateInfo = (): UpdateInfo => ({ state: updater?.state ?? { kind: 'idle', checkedAt: null }, version: app.getVersion(), auto: updater?.auto ?? true, service: client?.version ?? null })

/* ---------- daemon ---------- */
async function ensureDaemon(): Promise<DaemonClient> {
  const path = socketPath()
  const tryOnce = () => DaemonClient.connect(path, 'app')
  try { return await tryOnce() } catch (e: any) {
    if (e.code === 'EPROTO') {
      const r = dialog.showMessageBoxSync({
        type: 'warning', buttons: ['Quit', 'Restart service'], defaultId: 0, cancelId: 0,
        message: 'The background service is from a different version.',
        detail: 'Restarting it ends the programs running in your terminals. Claude tabs will resume their conversations.'
      })
      if (r === 0) { app.exit(0); throw e }
      process.kill(e.pid, 'SIGTERM')
      await new Promise((x) => setTimeout(x, 1500))
    }
  }
  mkdirSync(dataDir(), { recursive: true, mode: 0o700 })
  const err = openSync(join(dataDir(), 'daemon-crash.log'), 'a', 0o600)
  const child = spawn(process.execPath, [join(__dirname, 'daemon.js')], {
    detached: true, cwd: homedir(), stdio: ['ignore', 'ignore', err],
    env: {
      ...cleanEnv(process.env), ELECTRON_RUN_AS_NODE: '1', AM_RESOURCES: resources, AM_VERSION: app.getVersion(),
      ...(process.env.AM_HOME ? { AM_HOME: process.env.AM_HOME } : {})
    }
  })
  child.unref()
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 100))
    try { return await tryOnce() } catch { if (existsSync(join(dataDir(), 'startup-error.txt')) && i > 5) break }
  }
  let why = ''
  try { why = readFileSync(join(dataDir(), 'startup-error.txt'), 'utf8') } catch { /* no reason given */ }
  throw new Error(why ? `${why}\n\nNothing was changed. Your data is in ${dataDir()}.` : 'The background service did not start. See daemon-crash.log.')
}
async function connectDaemon() {
  const c = await ensureDaemon()
  client = c
  c.onAny = (event, data) => onEvent(event, data)
  c.onClose = () => {
    client = null
    if (quitting) return
    send('connection', { up: false })
    setTimeout(() => void connectDaemon().catch(fatal), 500)
  }
  const s = await c.call('snapshot', {})
  state = s.state; runtime = s.runtime
  await c.call('appearance', { dark: isDark() })
  send('connection', { up: true, ...s })
  send('update', updateInfo())
  refreshChrome()
  // With nothing running there is nothing to lose, so bring an older service up to date right away.
  if (c.version !== app.getVersion() && !s.state.tabs.length && !restarted) { restarted = true; await c.call('shutdown', {}).catch(() => {}) }
}
const fatal = (e: Error) => { if (!quitting) { dialog.showErrorBox('AgentManager', e.message); app.exit(1) } }
const send = (event: string, data: unknown) => { if (win && !win.isDestroyed()) win.webContents.send('event', event, data) }
const isDark = () => state.settings.theme === 'auto' ? nativeTheme.shouldUseDarkColors : state.settings.theme === 'dark'

function onEvent(event: EventName, data: any) {
  if (event === 'state') { state = data; syncTheme(); refreshChrome() }
  else if (event === 'runtime') { runtime[data.id] = data; refreshChrome() }
  else if (event === 'gone') { delete runtime[data.id]; refreshChrome() }
  else if (event === 'attention') notify(data)
  else if (event === 'focus') { showWindow(); send('goto', { tabId: data.tabId }) }
  send(event, data)
}
let restarted = false
let themeWas = ''
function syncTheme() {
  if (themeWas === state.settings.theme) return
  themeWas = state.settings.theme
  nativeTheme.themeSource = state.settings.theme === 'auto' ? 'system' : state.settings.theme
  void client?.call('appearance', { dark: isDark() })
}

/* ---------- attention ---------- */
const tabOf = (tid: string): Tab | null => state.tabs.find((t) => leaves(t.root).some((l) => l.terminalId === tid)) ?? null
const nameOf = (t: Tab) => tabName(t, state, (id) => runtime[id]?.title ?? '')
const looking = () => (win && win.isVisible() && win.isFocused() && !win.isMinimized() ? viewing : null)
const reportViewing = () => void client?.call('viewing', { id: looking() }).catch(() => {})

function notify(a: Attention) {
  const tab = tabOf(a.terminalId)
  if (!tab) return
  const plan = planNotification(a, { settings: state.settings, tab, now: new Date(a.at), viewing: looking() })
  const sp = state.spaces.find((s) => s.id === tab.spaceId)
  const t = notificationText(a, nameOf(tab), sp ? spaceName(sp) : '', state.settings.hideContent)
  if (plan.toast) send('toast', { ...t, trigger: a.trigger, tabId: tab.id, terminalId: a.terminalId })
  if (plan.sound) playSound(plan.sound)
  if (plan.system) systemNotification(t, a.terminalId)
}
function playSound(name: string) {
  if (TEST || !/^[A-Za-z0-9 ]+$/.test(name)) return
  execFile('/usr/bin/afplay', [`/System/Library/Sounds/${name}.aiff`], () => {})
}
function systemNotification(t: { title: string; subtitle: string; body: string }, terminalId: string) {
  const click = () => { showWindow(); send('goto', { terminalId }) }
  if (TEST) { testLog.push({ title: t.title, body: t.body, terminalId, click }); return }
  const fallback = () => execFile('/usr/bin/osascript', ['-e', 'on run a', '-e', 'display notification (item 3 of a) with title (item 1 of a) subtitle (item 2 of a)', '-e', 'end run', t.title, t.subtitle, t.body], () => {})
  if (!Notification.isSupported()) return void fallback()
  const n = new Notification({ ...t, silent: true })
  // Held until closed: a collected notification loses its click handler.
  live.add(n)
  n.on('click', click)
  n.on('close', () => live.delete(n))
  // macOS refuses notifications from some unsigned builds.
  n.on('failed', () => { live.delete(n); fallback() })
  n.show()
}
function waiting() {
  return Object.values(runtime).filter((r) => (r.status === 'blocked' || r.status === 'error' || r.status === 'done') && tabOf(r.id))
    .sort((a, b) => urgency(a.status) - urgency(b.status) || a.since - b.since)
}
let chromeTimer: NodeJS.Timeout | null = null
function refreshChrome() {
  if (chromeTimer) return
  chromeTimer = setTimeout(() => {
    chromeTimer = null
    const w = waiting(), seen = new Set(w.map((r) => tabOf(r.id)?.id))
    // Tabs you marked unread count too, once each.
    const unread = state.tabs.filter((t) => t.unread && !seen.has(t.id)), n = w.length + unread.length
    app.dock?.setBadge(n ? String(n) : '')
    if (tray) {
      tray.setTitle(n ? ` ${n}` : '')
      tray.setContextMenu(Menu.buildFromTemplate([
        ...(n ? [...w.slice(0, 12).map((r): MenuItemConstructorOptions => ({
          label: `${{ blocked: '▲', error: '✕', done: '✓' }[r.status as string] ?? ''} ${nameOf(tabOf(r.id)!)}`.replace(/&/g, '&&'),
          click: () => { showWindow(); send('goto', { terminalId: r.id }) }
        })), ...unread.slice(0, Math.max(0, 12 - w.length)).map((t): MenuItemConstructorOptions => ({
          label: `● ${nameOf(t)}`.replace(/&/g, '&&'),
          click: () => { showWindow(); send('goto', { tabId: t.id }) }
        }))] : [{ label: 'Nothing needs you', enabled: false }]),
        { type: 'separator' }, { label: 'Open AgentManager', click: showWindow }, { label: 'Quit (agents keep running)', click: () => app.quit() }
      ]))
    }
    const busy = state.settings.keepAwake && Object.values(runtime).some((r) => r.status === 'working')
    if (busy && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension')
    if (!busy && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null }
  }, 120)
}

/* ---------- window ---------- */
function showWindow() {
  if (!win) createWindow()
  if (win!.isMinimized()) win!.restore()
  win!.show(); win!.focus()
}
const safeUrl = (u: string) => { try { return ['http:', 'https:'].includes(new URL(u).protocol) } catch { return false } }
const placeFile = () => join(dataDir(), 'window.json')
function windowPlace(): Partial<Electron.Rectangle> {
  try {
    const r = JSON.parse(readFileSync(placeFile(), 'utf8')) as Electron.Rectangle
    // Only if it would still be on a screen.
    const d = screen.getDisplayMatching(r).workArea
    const seen = Math.min(r.x + r.width, d.x + d.width) - Math.max(r.x, d.x) > 200 && r.y >= d.y - 20 && r.y < d.y + d.height - 100
    return seen && [r.x, r.y, r.width, r.height].every(Number.isFinite) ? r : {}
  } catch { return {} }
}
function savePlace() { if (win && !win.isDestroyed() && !win.isMinimized() && !win.isFullScreen()) try { writeFileSync(placeFile(), JSON.stringify(win.getBounds())) } catch { /* cosmetic */ } }
function createWindow() {
  const place = windowPlace()
  win = new BrowserWindow({
    width: 1400, height: 880, ...place, minWidth: 820, minHeight: 480, titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 19 },
    vibrancy: 'sidebar', backgroundColor: '#00000000', show: false,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false }
  })
  // Test instances open behind whatever the person is doing.
  win.once('ready-to-show', () => (TEST ? win?.showInactive() : win?.show()))
  win.webContents.setWindowOpenHandler(({ url }) => { if (safeUrl(url)) void shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_w, p, cb) => cb(p === 'clipboard-sanitized-write'))
  for (const e of ['focus', 'blur', 'show', 'hide', 'minimize', 'restore'] as const) win.on(e as 'focus', () => { reportViewing(); send('window', { focused: !!win?.isFocused() }) })
  for (const e of ['resized', 'moved'] as const) win.on(e as 'resized', savePlace)
  win.on('close', savePlace)
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win?.hide() } })
  win.on('closed', () => { win = null })
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

/* ---------- ipc ---------- */
const trusted = (e: Electron.IpcMainInvokeEvent) => !!win && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame
const handle = (ch: string, f: (...a: any[]) => unknown) => ipcMain.handle(ch, (e, ...a) => { if (!trusted(e)) throw new Error('denied'); return f(...a) })
const PRIVATE = new Set<string>(['hello', 'viewing', 'appearance', 'shutdown'])
handle('call', async (method: Method, params: any) => {
  if (PRIVATE.has(method)) throw new Error('denied')
  if (!client) throw new Error('Background service is restarting')
  // Plain result objects keep daemon error text readable in the renderer.
  try { return { ok: await client.call(method, params) } } catch (e: any) { return { err: e.message } }
})
handle('boot', async () => (client ? { up: true, ...(await client.call('snapshot', {})), accent: accent(), test: TEST } : { up: false }))
const accent = () => { try { return `#${systemPreferences.getAccentColor().slice(0, 6)}` } catch { return null } }
handle('viewing', (id: string | null) => { viewing = id; reportViewing() })
handle('pickFolder', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], defaultPath: homedir() })
  return r.canceled ? null : r.filePaths[0]
})
handle('saveDialog', async (name: string) => { const r = await dialog.showSaveDialog(win!, { defaultPath: join(homedir(), 'Documents', name.replace(/[^\w.-]/g, '')), filters: [{ name: 'AgentManager export', extensions: ['agentmanager'] }] }); return r.canceled ? null : r.filePath })
handle('openDialog', async () => { const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'AgentManager export', extensions: ['agentmanager'] }] }); return r.canceled ? null : r.filePaths[0] })
handle('openUrl', (u: string) => { if (safeUrl(u)) void shell.openExternal(u) })
handle('openFile', (p: string, cwd: string) => {
  const full = p.startsWith('~/') ? join(homedir(), p.slice(2)) : isAbsolute(p) ? p : resolve(cwd, p)
  if (!existsSync(full)) return false
  if (statSync(full).isDirectory()) shell.showItemInFolder(full)
  // `open -t` opens in a text editor and never executes the file.
  else execFile('/usr/bin/open', ['-t', full], () => {})
  return true
})
handle('reveal', (p: string) => { if (existsSync(p)) shell.showItemInFolder(p) })
handle('pasteImage', (bytes: Uint8Array, type: string) => {
  const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' } as Record<string, string>)[type]
  if (!ext || !(bytes instanceof Uint8Array) || bytes.length > 30_000_000) return null
  const dir = join(dataDir(), 'pastes')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const f = join(dir, `paste-${Date.now()}.${ext}`)
  writeFileSync(f, bytes, { mode: 0o600 })
  return f
})
handle('sounds', () => { try { return readdirSync('/System/Library/Sounds').filter((f) => f.endsWith('.aiff')).map((f) => f.slice(0, -5)) } catch { return [] } })
handle('playSound', (n: string) => playSound(String(n)))
handle('testNotification', () => systemNotification({ title: 'AgentManager', subtitle: 'Test', body: 'Notifications are working.' }, ''))
handle('cliPath', () => `ELECTRON_RUN_AS_NODE=1 '${process.execPath}' '${join(__dirname, 'am.js')}'`)
handle('update', () => updateInfo())
handle('updateCheck', () => updater?.check())
handle('updateAuto', (v: boolean) => updater?.setAuto(!!v))
handle('updateInstall', async () => { await updater?.install(() => app.quit()); return updateInfo() })
handle('serviceRestart', async () => {
  const busy = Object.values(runtime).filter((r) => r.status === 'working' || r.status === 'blocked').length
  const r = TEST ? { response: 1 } : await dialog.showMessageBox(win!, { type: 'warning', buttons: ['Not now', 'Restart service'], defaultId: 0, cancelId: 0, message: 'Restart the background service?', detail: `${busy ? `${busy} agent${busy === 1 ? ' is' : 's are'} busy and will be interrupted. ` : ''}Programs in terminal tabs end. Claude tabs reopen and resume their conversations.` })
  if (r.response === 1) await client?.call('shutdown', {}).catch(() => {})
})
handle('stopAll', async () => {
  const r = await dialog.showMessageBox(win!, { type: 'warning', buttons: ['Cancel', 'Stop everything and quit'], defaultId: 0, cancelId: 0, message: 'Stop all terminals and quit?', detail: 'Every running program ends. Your layout is kept and Claude tabs resume next time.' })
  if (r.response === 1) { quitting = true; await client?.call('shutdown', {}).catch(() => {}); app.quit() }
})

function buildMenu() {
  const cmd = (label: string, id: string): MenuItemConstructorOptions => ({ label, click: () => { showWindow(); send('command', { id }) } })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'AgentManager', submenu: [{ role: 'about' }, { type: 'separator' }, cmd('Settings…', 'settings'), { label: 'Check for Updates…', click: () => { showWindow(); send('command', { id: 'updates' }) } }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { label: 'Quit (agents keep running)', accelerator: 'Cmd+Q', click: () => app.quit() }] },
    { label: 'File', submenu: [cmd('Home', 'home'), { type: 'separator' }, cmd('New tab', 'tab.new'), cmd('New tab running Claude', 'tab.claude'), cmd('Reopen closed tab', 'tab.reopen'), cmd('Archive…', 'archive'), cmd('Start Claude with a prompt…', 'compose'), cmd('Open folder as space…', 'space.new'), { type: 'separator' }, cmd('Close pane', 'pane.close')] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'togglefullscreen' }, { label: 'Hide window', accelerator: 'Cmd+Shift+W', click: () => win?.hide() }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as MenuItemConstructorOptions])] }
  ]))
}

app.on('second-instance', showWindow)
app.on('activate', showWindow)
app.on('before-quit', () => {
  quitting = true
  savePlace()
  client?.close()
  // Everything is already saved by the service, so a page that is slow to close must not hold up quitting.
  setTimeout(() => { if (win && !win.isDestroyed()) win.destroy() }, 1500)
  setTimeout(() => app.exit(0), 3000)
})
app.on('window-all-closed', () => {})
nativeTheme.on('updated', () => { void client?.call('appearance', { dark: isDark() }).catch(() => {}); send('dark', isDark()) })
if (TEST) app.setActivationPolicy?.('accessory')
void app.whenReady().then(async () => {
  buildMenu()
  if (!TEST) {
    const icon = nativeImage.createFromPath(join(resources, 'trayTemplate.png'))
    tray = new Tray(icon)
    tray.setToolTip('AgentManager')
  }
  updater = new Updater(dataDir(), resources, () => send('update', updateInfo()))
  await connectDaemon()
  syncTheme()
  createWindow()
  const updated = updater.start()
  if (updated) win?.webContents.once('did-finish-load', () => setTimeout(() => send('toast', { title: `Updated to ${updated.version}`, body: updated.notes.split('\n')[0] ?? '', trigger: 'info' }), 800))
}).catch(fatal)
