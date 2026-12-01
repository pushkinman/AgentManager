import { homedir } from 'node:os'
import { join } from 'node:path'
/** AM_HOME isolates tests and parallel instances from the real data. */
export const dataDir = () => process.env.AM_HOME || join(homedir(), 'Library/Application Support/AgentManager')
export const runDir = () => (process.env.AM_HOME ? join(process.env.AM_HOME, 'run') : join(homedir(), '.agentmanager/run'))
/** Second copy of your setup, away from the data folder. */
export const mirrorDir = () => (process.env.AM_HOME ? join(process.env.AM_HOME, 'mirror') : join(homedir(), '.agentmanager/backups'))
export const socketPath = () => process.env.AM_SOCKET_PATH || join(runDir(), 'amd.sock')
export const expandHome = (p: string) => (p === '~' || p.startsWith('~/') ? join(homedir(), p.slice(1)) : p)
