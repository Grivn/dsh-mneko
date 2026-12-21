import { spawn, type ChildProcess } from 'node:child_process'
import { constants as fsConstants } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import type {
  MnekoClientStatus,
  MnekoDiscoveredEndpoint,
  MnekoPluginConfig,
  MnekoRuntimeDiscovery,
} from './protocol.ts'

export function defaultMnekoRuntimeFile(): string {
  const override = process.env.MNEKO_RUNTIME_FILE?.trim()
  if (override) return override
  return path.join(os.homedir(), '.mneko', 'runtime.json')
}

export function buildMnekoEmbedUrl(
  info: Pick<MnekoRuntimeDiscovery, 'url' | 'appUrl' | 'token' | 'userId'>,
  opts: { host?: string; theme?: 'light' | 'dark' } = {},
): string {
  const base = (info.appUrl || `${info.url.replace(/\/+$/, '')}/app/`).replace(/\/?$/, '/')
  const query = new URLSearchParams()
  query.set('host', opts.host || 'dsh')
  if (opts.theme) query.set('theme', opts.theme)
  if (info.userId) query.set('userId', info.userId)

  const hash = new URLSearchParams()
  if (info.token) hash.set('token', info.token)
  const hashStr = hash.toString()
  return `${base}?${query.toString()}${hashStr ? `#${hashStr}` : ''}`
}

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath, fsConstants.X_OK)
    const stat = await fs.stat(filePath)
    return stat.isFile()
  } catch {
    return false
  }
}

async function isDirectory(dirPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(dirPath)
    return stat.isDirectory()
  } catch {
    return false
  }
}

export function standalonePaths(platform: NodeJS.Platform, home: string, env: NodeJS.ProcessEnv) {
  const paths = platform === 'win32' ? path.win32 : path.posix
  const daemon = platform === 'win32' ? 'mnekod.exe' : 'mnekod'
  const installed: string[] = []
  if (platform === 'darwin') {
    for (const apps of ['/Applications', paths.join(home, 'Applications')]) {
      installed.push(paths.join(apps, 'Mneko.app/Contents/MacOS', daemon))
    }
  } else if (platform === 'win32') {
    const local = env.LOCALAPPDATA || paths.join(home, 'AppData', 'Local')
    for (const dir of [local, paths.join(local, 'Programs'), env.ProgramFiles, env['ProgramFiles(x86)']]) {
      if (dir && paths.isAbsolute(dir)) installed.push(paths.join(dir, 'Mneko', daemon))
    }
  } else if (platform === 'linux') {
    for (const dir of [paths.join(home, '.local/bin'), '/usr/bin', '/usr/local/bin', '/opt/mneko', '/opt/Mneko']) {
      installed.push(paths.join(dir, daemon))
    }
  }
  installed.push(paths.join(home, '.mneko', 'bin', daemon))
  return installed
}

// The offline installer only includes this fallback on devices without a
// standalone installation. Always prefer a desktop app installed later.
const bundledPath = fileURLToPath(new URL('./runtime/bin/mnekod' + (process.platform === 'win32' ? '.exe' : ''), import.meta.url))

export async function findLocalMnekoBinary(explicitPath?: string, standaloneOnly = false): Promise<string | null> {
  const candidates = [explicitPath?.trim(), process.env.MNEKO_BIN?.trim(),
    ...standalonePaths(process.platform, os.homedir(), process.env), ...(standaloneOnly ? [] : [bundledPath])]
  for (const candidate of candidates) {
    if (candidate && await isExecutableFile(candidate)) return candidate
  }
  return null
}

export async function hasRunningMneko(file = defaultMnekoRuntimeFile()): Promise<boolean> {
  try {
    const { pid } = JSON.parse(await fs.readFile(file, 'utf8'))
    if (!Number.isSafeInteger(pid) || pid <= 0) return false
    process.kill(pid, 0)
    return true
  } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM' }
}

async function findLocalMnekoUiDir(binaryPath: string, explicitUiDir?: string): Promise<string | undefined> {
  const home = os.homedir()
  const binDir = path.dirname(binaryPath)
  const candidates = [
    explicitUiDir?.trim(),
    process.env.MNEKO_UI_DIR?.trim(),
    path.resolve(binDir, '../Resources/ui'),
    path.resolve(binDir, '../Resources/resources/ui'),
    path.join(home, '.mneko', 'ui'),
    '/Applications/Mneko.app/Contents/Resources/ui',
    path.join(home, 'Applications', 'Mneko.app', 'Contents', 'Resources', 'ui'),
  ].filter((item): item is string => Boolean(item))

  for (const dir of candidates) {
    if (await isDirectory(dir)) {
      try {
        await fs.access(path.join(dir, 'index.html'), fsConstants.R_OK)
        return dir
      } catch {}
    }
  }
  return undefined
}

async function probeHealth(apiUrl: string, timeoutMs: number): Promise<{ managedReadWrite?: boolean } | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${apiUrl}/api/v1/health`, { signal: ctrl.signal, redirect: 'error' })
    if (!res.ok) return null
    const state = await res.json().catch(() => null) as { managedReadWrite?: unknown } | null
    return state?.managedReadWrite === true ? { managedReadWrite: true } : {}
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Treat the worker capability as one unit. A partial or expired binding
// cannot fall back to a desktop endpoint or start a new daemon.
export function workerConnection(env = process.env): MnekoDiscoveredEndpoint | undefined {
  if (env.MNEKO_NO_INVOKE !== '1' && !env.MNEKO_WINDOW_ID && !env.MNEKO_WAKE_HANDOFF && !env.MNEKO_ENDPOINT && !env.MNEKO_API_KEY) return
  const offline = { online: false, runtimeFile: '' }
  const apiUrl = env.MNEKO_ENDPOINT?.trim().replace(/\/+$/, '')
  const token = env.MNEKO_API_KEY?.trim()
  const userId = env.MNEKO_USER_ID?.trim()
  const windowId = env.MNEKO_WINDOW_ID?.trim()
  const cwd = env.MNEKO_CWD?.trim()
  if (!apiUrl || !windowId || !cwd || !token || !userId || !URL.canParse(apiUrl)) return offline
  const url = new URL(apiUrl)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || url.search) return offline
  return { online: true, runtimeFile: '', apiUrl, token, userId, binding: { windowId, cwd, suppliedWake: env.MNEKO_WAKE_HANDOFF === '1' } }
}

export async function discoverLocalMneko(opts: {
  runtimeFile?: string
  theme?: 'light' | 'dark'
  timeoutMs?: number
} = {}): Promise<MnekoDiscoveredEndpoint> {
  const bound = workerConnection()
  if (bound) return bound
  const runtimeFile = opts.runtimeFile || defaultMnekoRuntimeFile()
  try {
    const raw = await fs.readFile(runtimeFile, 'utf8')
    const info = JSON.parse(raw) as MnekoRuntimeDiscovery
    if (!info?.url) return { online: false, runtimeFile }

    const apiUrl = info.url.replace(/\/+$/, '')
    const origin = new URL(apiUrl)
    if (!['127.0.0.1', '[::1]', 'localhost'].includes(origin.hostname) || origin.protocol !== 'http:'
      || !origin.port || origin.origin !== apiUrl || (info.appUrl && ![apiUrl + '/app', apiUrl + '/app/'].includes(info.appUrl))) {
      return { online: false, runtimeFile }
    }
    const healthy = await probeHealth(apiUrl, opts.timeoutMs ?? 900)
    if (!healthy) return { online: false, runtimeFile }

    return {
      online: true,
      ...healthy,
      version: info.version,
      apiUrl,
      embedUrl: buildMnekoEmbedUrl(info, { host: 'dsh', theme: opts.theme }),
      token: info.token,
      userId: info.userId,
      runtimeFile,
    }
  } catch {
    return { online: false, runtimeFile }
  }
}

export interface MnekoApiError extends Error {
  status?: number
  body?: unknown
}

export async function callMnekoApi<T = Record<string, unknown>>(
  endpoint: Pick<MnekoDiscoveredEndpoint, 'apiUrl' | 'token' | 'userId' | 'binding'>,
  route: string,
  payload: Record<string, unknown>,
  opts: { caller?: 'agent'; timeoutMs?: number; signal?: AbortSignal; method?: 'GET' | 'POST' } = {},
): Promise<T> {
  if (!endpoint.apiUrl) {
    throw new Error('Local Mneko daemon is offline')
  }
  const cleanRoute = route.replace(/^\/+/, '')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (opts.caller) headers['X-Mneko-Caller'] = opts.caller
  if (endpoint.binding) headers['X-Mneko-No-Invoke'] = '1'
  if (endpoint.token) headers.Authorization = `Bearer ${endpoint.token}`

  const ctrl = new AbortController()
  const timeoutMs = opts.timeoutMs ?? 8000
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  const onAbort = () => ctrl.abort()
  opts.signal?.addEventListener('abort', onAbort, { once: true })

  try {
    const body = { ...payload }
    if (endpoint.userId) body.userId = endpoint.userId
    if (endpoint.binding) {
      const { windowId, cwd } = endpoint.binding
      Object.assign(body, { windowId, cwd, workspace: cwd })
    }
    const res = await fetch(`${endpoint.apiUrl}/api/v1/${cleanRoute}`, {
      method: opts.method ?? 'POST',
      redirect: 'error',
      headers,
      body: opts.method === 'GET' ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    })
    const text = await res.text()
    let parsed: unknown = text
    try {
      parsed = text ? JSON.parse(text) : {}
    } catch {}
    if (!res.ok) {
      const message =
        typeof parsed === 'object' && parsed !== null && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
          ? (parsed as { error: string }).error
          : typeof parsed === 'object' && parsed !== null && 'text' in parsed && typeof (parsed as { text?: unknown }).text === 'string'
            ? (parsed as { text: string }).text
            : `Mneko ${cleanRoute} failed with HTTP ${res.status}`
      const err: MnekoApiError = new Error(message)
      err.status = res.status
      err.body = parsed
      throw err
    }
    return parsed as T
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onAbort)
  }
}

/**
 * Manages discovery and optional local-binary auto-start for the user's
 * installed Mneko sidecar without shipping or exposing any Mneko source code.
 */
export class MnekoRuntimeManager {
  readonly worker = workerConnection()
  private owned?: ChildProcess
  private starting: Promise<MnekoDiscoveredEndpoint> | null = null
  private disposed = false
  private retryAfter = 0

  constructor(private readonly config: MnekoPluginConfig) {}

  runtimeFile(): string {
    return this.config.runtimeFile || defaultMnekoRuntimeFile()
  }

  async discover(theme?: 'light' | 'dark'): Promise<MnekoDiscoveredEndpoint> {
    if (this.worker) return this.worker
    const ep = await discoverLocalMneko({
      runtimeFile: this.runtimeFile(),
      theme,
      timeoutMs: Math.min(1200, this.config.timeoutMs),
    })
    return { ...ep, managed: false }
  }

  async status(theme?: 'light' | 'dark'): Promise<MnekoClientStatus> {
    if (this.worker) return { online: this.worker.online, runtimeFile: '', canAutoStart: false, managed: false, showConversationTab: false }
    const [ep, bin] = await Promise.all([
      this.discover(theme),
      findLocalMnekoBinary(this.config.binaryPath),
    ])
    return {
      online: ep.online,
      ...(ep.version ? { version: ep.version } : {}),
      ...(ep.embedUrl ? { embedUrl: ep.embedUrl } : {}),
      ...(ep.userId ? { userId: ep.userId } : {}),
      runtimeFile: ep.runtimeFile,
      canAutoStart: bin !== null,
      managed: false,
      showConversationTab: this.config.showConversationTab,
    }
  }

  async ensureOnline(opts: { theme?: 'light' | 'dark'; forceStart?: boolean } = {}): Promise<MnekoDiscoveredEndpoint> {
    const existing = await this.discover(opts.theme)
    if (existing.online || this.worker || await hasRunningMneko(this.runtimeFile())) return existing
    if (this.disposed) return existing
    if (!opts.forceStart && !this.config.autoStart) return existing

    if (this.starting) return this.starting
    if (!opts.forceStart && Date.now() < this.retryAfter) return existing
    this.starting = this.spawnAndAwait(opts.theme).then(ep => {
      if (!ep.online) this.retryAfter = Date.now() + 15000
      return ep
    }).finally(() => { this.starting = null })
    return this.starting
  }

  // The user can continue working in DSH while a slow first launch finishes.
  async forTurn(): Promise<MnekoDiscoveredEndpoint> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        this.ensureOnline(),
        new Promise<MnekoDiscoveredEndpoint>(resolve => {
          timer = setTimeout(() => resolve({ online: false, runtimeFile: this.runtimeFile() }), Math.min(this.config.timeoutMs, 1200))
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  private async spawnAndAwait(theme?: 'light' | 'dark'): Promise<MnekoDiscoveredEndpoint> {
    const runtimeFile = this.runtimeFile()
    const bin = await findLocalMnekoBinary(this.config.binaryPath)
    const offline = { online: false, runtimeFile, managed: false }
    if (!bin || this.disposed) return offline

    // A packaged desktop already owns its daemon, tray notifications and wake handling.
    // LaunchServices coalesces opens without activating a foreground window.
    const bundled = process.platform === 'darwin' && !this.config.binaryPath && !process.env.MNEKO_BIN &&
      !this.config.uiDir && !process.env.MNEKO_UI_DIR && !process.env.MNEKO_STATE_FILE &&
      runtimeFile === path.join(os.homedir(), '.mneko', 'runtime.json') && bin.endsWith('/Mneko.app/Contents/MacOS/mnekod')
    const dir = path.dirname(runtimeFile)
    const lock = runtimeFile + '.starting'
    await fs.mkdir(dir, { recursive: true, mode: 0o700 })
    let leader = false
    const deadline = Date.now() + 10000
    try {
      // Different DSH profiles can start together. Only one launches the local service.
      while (Date.now() < deadline && !this.disposed) {
        try {
          await fs.mkdir(lock, { mode: 0o700 })
          leader = true
          break
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
          const info = await fs.stat(lock).catch(() => null)
          if (info && Date.now() - info.mtimeMs > 30000) await fs.rmdir(lock).catch(() => {})
          const existing = await this.discover(theme)
          if (existing.online) return existing
          await new Promise(resolve => setTimeout(resolve, 150))
        }
      }
      if (!leader || this.disposed) return offline
      const existing = await this.discover(theme)
      if (existing.online || this.disposed || await hasRunningMneko(runtimeFile)) return existing
      const owned = bin === bundledPath
      const uiDir = bundled || owned ? undefined : await findLocalMnekoUiDir(bin, this.config.uiDir)
      const args = bundled
        ? ['-g', '-j', path.resolve(bin, '../../..'), '--args', '--background']
        : ['-listen', '127.0.0.1:0', '-auto-token', '-runtime-file', path.resolve(runtimeFile),
            ...(uiDir ? ['-ui-dir', path.resolve(uiDir)] : [])]
      if (this.disposed || (owned && this.owned)) return offline
      const proc = spawn(bundled ? '/usr/bin/open' : path.resolve(bin), args, {
        detached: !owned, stdio: owned ? ['pipe', 'ignore', 'ignore'] : 'ignore', windowsHide: true,
        cwd: path.resolve(dir), env: { ...process.env, MNEKO_EXIT_ON_STDIN_EOF: owned ? '1' : '0' },
      })
      let failed = false
      proc.once('error', () => { failed = true })
      if (owned) {
        this.owned = proc
        proc.stdin?.on('error', () => {})
        proc.once('close', () => { if (this.owned === proc) delete this.owned })
      } else proc.unref()
      while (Date.now() < deadline && !this.disposed) {
        if (failed || proc.signalCode || (proc.exitCode != null && (!bundled || proc.exitCode !== 0))) break
        const ep = await this.discover(theme)
        if (ep.online) return ep
        await new Promise(resolve => setTimeout(resolve, 150))
      }
      return offline
    } finally {
      if (leader) await fs.rmdir(lock).catch(() => {})
    }
  }

  dispose(): void {
    this.disposed = true
    // Graceful EOF stops only the private sidecar spawned by this profile.
    // No PID from a discovery file is ever terminated.
    this.owned?.stdin?.end()
  }
}
