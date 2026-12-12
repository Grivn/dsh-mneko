import { spawn, type ChildProcess } from 'node:child_process'
import { constants as fsConstants } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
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

export async function findLocalMnekoBinary(explicitPath?: string): Promise<string | null> {
  const home = os.homedir()
  const ext = process.platform === 'win32' ? '.exe' : ''
  const candidates = [
    explicitPath?.trim(),
    process.env.MNEKO_BIN?.trim(),
    path.join(home, '.mneko', 'bin', `mnekod${ext}`),
    ...(process.platform === 'darwin'
      ? [
          '/Applications/Mneko.app/Contents/MacOS/mnekod',
          path.join(home, 'Applications', 'Mneko.app', 'Contents', 'MacOS', 'mnekod'),
        ]
      : []),
  ].filter((item): item is string => Boolean(item))

  for (const candidate of candidates) {
    if (await isExecutableFile(candidate)) return candidate
  }
  return null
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

async function probeHealth(apiUrl: string, timeoutMs: number): Promise<boolean> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${apiUrl}/api/v1/health`, { signal: ctrl.signal })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function discoverLocalMneko(opts: {
  runtimeFile?: string
  theme?: 'light' | 'dark'
  timeoutMs?: number
} = {}): Promise<MnekoDiscoveredEndpoint> {
  const runtimeFile = opts.runtimeFile || defaultMnekoRuntimeFile()
  try {
    const raw = await fs.readFile(runtimeFile, 'utf8')
    const info = JSON.parse(raw) as MnekoRuntimeDiscovery
    if (!info?.url) return { online: false, runtimeFile }

    const apiUrl = info.url.replace(/\/+$/, '')
    const healthy = await probeHealth(apiUrl, opts.timeoutMs ?? 900)
    if (!healthy) return { online: false, runtimeFile }

    return {
      online: true,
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
  endpoint: Pick<MnekoDiscoveredEndpoint, 'apiUrl' | 'token' | 'userId'>,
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
  if (endpoint.token) headers.Authorization = `Bearer ${endpoint.token}`

  const ctrl = new AbortController()
  const timeoutMs = opts.timeoutMs ?? 8000
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  const onAbort = () => ctrl.abort()
  opts.signal?.addEventListener('abort', onAbort, { once: true })

  try {
    const body = endpoint.userId && payload.userId === undefined
      ? { ...payload, userId: endpoint.userId }
      : payload
    const res = await fetch(`${endpoint.apiUrl}/api/v1/${cleanRoute}`, {
      method: opts.method ?? 'POST',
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
  private child: ChildProcess | null = null
  private starting: Promise<MnekoDiscoveredEndpoint> | null = null
  private disposed = false

  constructor(private readonly config: MnekoPluginConfig) {}

  runtimeFile(): string {
    return this.config.runtimeFile || defaultMnekoRuntimeFile()
  }

  async discover(theme?: 'light' | 'dark'): Promise<MnekoDiscoveredEndpoint> {
    const ep = await discoverLocalMneko({
      runtimeFile: this.runtimeFile(),
      theme,
      timeoutMs: Math.min(1200, this.config.timeoutMs),
    })
    return { ...ep, managed: this.child !== null }
  }

  async status(theme?: 'light' | 'dark'): Promise<MnekoClientStatus> {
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
      managed: this.child !== null,
      showConversationTab: this.config.showConversationTab,
    }
  }

  async ensureOnline(opts: { theme?: 'light' | 'dark'; forceStart?: boolean } = {}): Promise<MnekoDiscoveredEndpoint> {
    const existing = await this.discover(opts.theme)
    if (existing.online) return existing
    if (this.disposed) return existing
    if (!opts.forceStart && !this.config.autoStart) return existing

    if (this.starting) return this.starting
    this.starting = this.spawnAndAwait(opts.theme).finally(() => {
      this.starting = null
    })
    return this.starting
  }

  private async spawnAndAwait(theme?: 'light' | 'dark'): Promise<MnekoDiscoveredEndpoint> {
    const runtimeFile = this.runtimeFile()
    const bin = await findLocalMnekoBinary(this.config.binaryPath)
    if (!bin) return { online: false, runtimeFile, managed: false }

    const uiDir = await findLocalMnekoUiDir(bin, this.config.uiDir)
    const args = [
      '-listen', '127.0.0.1:0',
      '-auto-token',
      '-exit-on-stdin-eof',
      '-runtime-file', runtimeFile,
      ...(uiDir ? ['-ui-dir', uiDir] : []),
    ]

    const proc = spawn(bin, args, {
      stdio: ['pipe', 'ignore', 'ignore'],
      env: { ...process.env },
      windowsHide: true,
    })
    this.child = proc
    proc.once('exit', () => {
      if (this.child === proc) this.child = null
    })
    proc.once('error', () => {
      if (this.child === proc) this.child = null
    })

    const deadline = Date.now() + 7000
    while (Date.now() < deadline && !this.disposed) {
      if (proc.exitCode !== null) break
      const ep = await this.discover(theme)
      if (ep.online) return { ...ep, managed: true }
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    return { online: false, runtimeFile, managed: this.child !== null }
  }

  dispose(): void {
    this.disposed = true
    const proc = this.child
    this.child = null
    if (!proc) return
    try { proc.stdin?.end() } catch {}
    try { proc.kill('SIGTERM') } catch {}
  }
}
