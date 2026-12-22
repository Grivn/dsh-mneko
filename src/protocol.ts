export const MNEKO_PLUGIN_ID = 'dsh-mneko' as const
export const MNEKO_RPC_CHANNEL = '/mneko-rpc' as const
export const MNEKO_EMBED_PROTOCOL = 'mneko:host:v1' as const

export const DEFAULT_MNEKO_RUNTIME_VERSION = 'v1.0.0' as const

export function defaultMnekoReleaseBaseUrl(
  version: string = DEFAULT_MNEKO_RUNTIME_VERSION,
): string {
  return `https://github.com/mnemon-dev/mneko-release/releases/download/${version}`
}

export const DEFAULT_MNEKO_RELEASE_BASE_URL =
  'https://github.com/mnemon-dev/mneko-release/releases/download/v1.0.0' as const
export const MNEKO_DESKTOP_RELEASE_URL =
  'https://github.com/mnemon-dev/mneko-release/releases' as const

export interface MnekoPluginConfig {
  /** Connect this DSH profile. Disabling leaves the separate desktop app running. */
  enabled: boolean
  /** Override path to Mneko runtime discovery file (defaults to ~/.mneko/runtime.json). */
  runtimeFile?: string
  /** Override path to compiled local mnekod binary for auto-start fallback. */
  binaryPath?: string
  /** Override path to compiled Mneko UI dist directory when auto-starting mnekod directly. */
  uiDir?: string
  /** Auto-start the locally installed compiled mnekod binary if offline. */
  autoStart: boolean
  /** Supply the View catalog once per root session. */
  injectMemory: boolean
  /** Register thin local HTTP proxy tools (mneko_zoom, mneko_recall). */
  registerTools: boolean
  /** Include the history trust boundary in the DSH system prompt. */
  routingGuidance: boolean
  /** Retained for backward-compatible profile config parsing (ignored by UI). */
  showConversationTab: boolean
  /** Timeout in milliseconds for local mnekod HTTP requests. */
  timeoutMs: number
}

export const DEFAULT_MNEKO_CONFIG: MnekoPluginConfig = {
  enabled: true,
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
    enabled: raw?.enabled ?? DEFAULT_MNEKO_CONFIG.enabled,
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
  managedReadWrite?: boolean
  binding?: { windowId: string; cwd: string; suppliedWake: boolean }
  online: boolean
  version?: string
  apiUrl?: string
  embedUrl?: string
  token?: string
  userId?: string
  runtimeFile: string
  managed?: boolean
}

export type MnekoPreferenceKey = 'enabled' | 'autoStart' | 'injectMemory' | 'showConversationTab'
export type MnekoPreferences = Pick<MnekoPluginConfig, MnekoPreferenceKey> & { writable: boolean }

export interface MnekoDesktopUpdateInfo {
  appInstalled: boolean
  appPath?: string
  currentVersion?: string
  latestVersion: string
  latestTag: string
  updateAvailable: boolean
  canAutoInstall: boolean
  assetName?: string
  downloadUrl?: string
  releaseUrl: string
  platform: string
  arch: string
}

export interface MnekoClientStatus {
  preferences?: MnekoPreferences
  online: boolean
  effectiveEnabled?: boolean
  startupFailed?: boolean
  appInstalled?: boolean
  appVersion?: string
  appPath?: string
  platform?: string
  arch?: string
  version?: string
  embedUrl?: string
  userId?: string
  runtimeFile: string
  canAutoStart: boolean
  canInstallRuntime: boolean
  installingRuntime: boolean
  releaseUrl: string
  runtimeVersion: string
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
