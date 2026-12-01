import { contextBridge, ipcRenderer, webUtils } from 'electron'
const inv = (ch: string) => (...a: unknown[]) => ipcRenderer.invoke(ch, ...a)
contextBridge.exposeInMainWorld('am', {
  call: inv('call'), boot: inv('boot'), viewing: inv('viewing'), pickFolder: inv('pickFolder'), openUrl: inv('openUrl'),
  openFile: inv('openFile'), reveal: inv('reveal'), pasteImage: inv('pasteImage'), sounds: inv('sounds'), playSound: inv('playSound'),
  testNotification: inv('testNotification'), cliPath: inv('cliPath'), stopAll: inv('stopAll'), saveDialog: inv('saveDialog'), openDialog: inv('openDialog'),
  update: inv('update'), updateCheck: inv('updateCheck'), updateAuto: inv('updateAuto'), updateInstall: inv('updateInstall'), serviceRestart: inv('serviceRestart'),
  filePath: (f: File) => webUtils.getPathForFile(f),
  onEvent: (cb: (event: string, data: unknown) => void) => {
    const l = (_e: unknown, ev: string, d: unknown) => cb(ev, d)
    ipcRenderer.on('event', l)
    return () => ipcRenderer.off('event', l)
  }
})
