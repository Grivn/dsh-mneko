export const MNEKO_PLUGIN_ID = 'dsh-mneko' as const
export const MNEKO_RPC_CHANNEL = '/mneko-rpc' as const
export const MNEKO_EMBED_PROTOCOL = 'mneko:host:v1' as const

export interface MnekoPluginConfig {
  /** Override path to Mneko runtime discovery file (defaults to ~/.mneko/runtime.json). */
  runtimeFile?: string
  /** Override path to compiled local mnekod binary for auto-start fallback. */
  binaryPath?: string
  /** Override path to compiled Mneko UI dist directory when auto-starting mnekod directly. */
  uiDir?: string
  /** Auto-start the locally installed compiled mnekod binary if offline. */
  autoStart: boolean
  /** Inject OptMem progressive [MEM] context on DSH agent pre-step turns. */
  injectMemory: boolean
  /** Register thin local HTTP proxy tools (mneko_zoom, mneko_recall, mneko_invoke, mneko_workers). */
  registerTools: boolean
  /** Add concise OptMem routing guidance into DSH system prompt when Mneko is online. */
  routingGuidance: boolean
  /** Register an additive Mneko view tab inside the conversation view ring. */
  showConversationTab: boolean
  /** Timeout in milliseconds for local mnekod HTTP requests. */
  timeoutMs: number
}

export const DEFAULT_MNEKO_CONFIG: MnekoPluginConfig = {
  autoStart: true,
  injectMemory: true,
  registerTools: true,
  routingGuidance: true,
  showConversationTab: true,
  timeoutMs: 30000,
}

export function resolveMnekoConfig(raw?: Partial<MnekoPluginConfig>): MnekoPluginConfig {
  return {
    ...(raw?.runtimeFile?.trim() ? { runtimeFile: raw.runtimeFile.trim() } : {}),
    ...(raw?.binaryPath?.trim() ? { binaryPath: raw.binaryPath.trim() } : {}),
    ...(raw?.uiDir?.trim() ? { uiDir: raw.uiDir.trim() } : {}),
    autoStart: raw?.autoStart ?? DEFAULT_MNEKO_CONFIG.autoStart,
    injectMemory: raw?.injectMemory ?? DEFAULT_MNEKO_CONFIG.injectMemory,
    registerTools: raw?.registerTools ?? DEFAULT_MNEKO_CONFIG.registerTools,
    routingGuidance: raw?.routingGuidance ?? DEFAULT_MNEKO_CONFIG.routingGuidance,
    showConversationTab: raw?.showConversationTab ?? DEFAULT_MNEKO_CONFIG.showConversationTab,
    timeoutMs: typeof raw?.timeoutMs === 'number' && Number.isFinite(raw.timeoutMs) && raw.timeoutMs >= 500
      ? Math.floor(raw.timeoutMs)
      : DEFAULT_MNEKO_CONFIG.timeoutMs,
  }
}

export interface MnekoRuntimeDiscovery {
  version: string
  embedProtocol?: string
  pid?: number
  url: string
  appUrl?: string
  token?: string
  userId?: string
  startedAt?: string
}

export interface MnekoDiscoveredEndpoint {
  online: boolean
  version?: string
  apiUrl?: string
  embedUrl?: string
  token?: string
  userId?: string
  runtimeFile: string
  managed?: boolean
}

export interface MnekoClientStatus {
  online: boolean
  version?: string
  embedUrl?: string
  userId?: string
  runtimeFile: string
  canAutoStart: boolean
  managed: boolean
  showConversationTab: boolean
  error?: string
}

export interface MnekoRpcSuccess<T = unknown> {
  ok: true
  value: T
}

export interface MnekoRpcFailure {
  ok: false
  error: {
    code: string
    message: string
    details?: Record<string, unknown>
  }
}

export type MnekoRpcResult<T = unknown> = MnekoRpcSuccess<T> | MnekoRpcFailure
