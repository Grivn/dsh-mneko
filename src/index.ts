import { profilePreferences } from './preferences.ts'
import { topicIndex } from './topics.ts'
import { attachMnekoAgentLifecycle, registerMnekoRoutingGuidance, registerMnekoTools, type DshHostContextLike } from './agent.ts'
import {
  DEFAULT_MNEKO_RELEASE_BASE_URL,
  DEFAULT_MNEKO_RUNTIME_VERSION,
  MNEKO_DESKTOP_RELEASE_URL,
  MNEKO_PLUGIN_ID,
  MNEKO_RPC_CHANNEL,
  resolveMnekoConfig,
  type MnekoPluginConfig,
  type MnekoRpcResult,
} from './protocol.ts'
import { MnekoRuntimeManager, callMnekoApi } from './runtime.ts'
import {
  DshMnekoLlmBridge,
  type DshAgentsServiceLike,
  type DshDefaultModelService,
  type DshHostLlmService,
} from './llm-bridge.ts'

export {
  DEFAULT_MNEKO_CONFIG,
  DEFAULT_MNEKO_RELEASE_BASE_URL,
  DEFAULT_MNEKO_RUNTIME_VERSION,
  MNEKO_DESKTOP_RELEASE_URL,
  MNEKO_EMBED_PROTOCOL,
  MNEKO_PLUGIN_ID,
  MNEKO_RPC_CHANNEL,
  defaultMnekoReleaseBaseUrl,
  resolveMnekoConfig,
} from './protocol.ts'
export type {
  MnekoClientStatus,
  MnekoDiscoveredEndpoint,
  MnekoPluginConfig,
  MnekoRpcResult,
  MnekoRuntimeDiscovery,
} from './protocol.ts'
export {
  extractMnekoRuntimeTarGz,
  installMnekoRuntime,
  isMnekoRuntimeInstallSupported,
  parseMnekoChecksums,
  resolveMnekoReleaseBaseUrl,
  resolveMnekoReleaseTarget,
} from './installer.ts'
export type {
  InstalledMnekoRuntime,
  InstallMnekoRuntimeOptions,
  MnekoReleaseTarget,
} from './installer.ts'
export {
  buildMnekoEmbedUrl,
  callMnekoApi,
  compareMnekoVersions,
  defaultMnekoRuntimeFile,
  discoverLocalMneko,
  findLocalMnekoBinary,
  resolveNpmMnekoSuite,
  resolveNpmPackageBinary,
  standalonePaths,
  hasRunningMneko,
  MnekoRuntimeManager,
} from './runtime.ts'
export type {
  ResolvedNpmBinary,
  ResolvedNpmMnekoSuite,
} from './runtime.ts'
export { DshMnekoLlmBridge } from './llm-bridge.ts'

export const name = MNEKO_PLUGIN_ID
export const inject: string[] = []

interface ConnectionRpcHandle {
  handle(
    channel: string,
    handler: (endpoint: string, payload: unknown, signal: AbortSignal) => Promise<MnekoRpcResult<unknown>>,
    options: { authority: 'loopback' | 'trusted-host' },
  ): () => Promise<void> | void
}

interface CordisHostContext extends DshHostContextLike {
  connection?: { rpc: ConnectionRpcHandle }
  extend?(props: Record<string, unknown>): CordisHostContext
  inject?(deps: string[], callback: (subCtx: CordisHostContext) => void): unknown
  effect?(callback: () => (() => void) | void): () => void
}

const CORDIS_ISOLATE = Symbol.for('cordis.isolate')

function getOptionalService<T>(ctx: { get?(name: string): unknown } | undefined, name: string): T | undefined {
  if (!ctx) return undefined
  if (typeof ctx.get === 'function') {
    const value = ctx.get(name) as T | undefined
    if (value !== undefined) return value
    if (CORDIS_ISOLATE in (ctx as object)) {
      return Object.prototype.hasOwnProperty.call(ctx, name)
        ? ((ctx as Record<string, unknown>)[name] as T | undefined)
        : undefined
    }
  }
  return (ctx as Record<string, unknown>)[name] as T | undefined
}

function parseTheme(payload: unknown): 'light' | 'dark' | undefined {
  if (!payload || typeof payload !== 'object') return undefined
  const theme = (payload as { theme?: unknown }).theme
  return theme === 'dark' || theme === 'light' ? theme : undefined
}

interface HostCredentials {
  describe(name: string): Promise<{ configured: boolean }>
  resolve(name: string): Promise<{ value: string } | undefined>
}

// The web client sees a yes/no offer only. Resolve a single fixed credential
// in the DSH host only on confirmation, never for agent tools or worker bindings.
async function hostModelSetup(runtime: MnekoRuntimeManager, getCredentials: () => HostCredentials | undefined, confirm: boolean) {
  if (runtime.worker) return false
  const ep = await runtime.discover()
  if (!ep.online || !ep.token || !ep.apiUrl || !/^http:\/\/127\.0\.0\.1:\d+$/.test(ep.apiUrl)) return false
  const creds = getCredentials()
  if (!creds || !(await creds.describe('DEEPSEEK_API_KEY')).configured) return false
  const current = await callMnekoApi<{canSetupDeepSeek?: boolean; llmReady?: boolean}>(ep, 'state', {}, { method: 'GET' })
  if (current.canSetupDeepSeek !== true || current.llmReady !== false) return false
  if (!confirm) return true
  const key = (await creds.resolve('DEEPSEEK_API_KEY'))?.value?.trim()
  if (!key) return false
  const result = await callMnekoApi<{llmReady?: boolean; snapshot?: {llmReady?: boolean}}>(
    ep, 'sources', { action: 'setup_deepseek', llmApiKey: key }, { timeoutMs: 45000 },
  )
  return (result.snapshot ?? result).llmReady === true
}

export function createMnekoRpcHandler(
  runtime: MnekoRuntimeManager,
  getCredentials: () => HostCredentials | undefined = () => undefined,
  preferences?: ReturnType<typeof profilePreferences>,
  llmBridge?: DshMnekoLlmBridge,
) {
  return async (endpoint: string, payload: unknown): Promise<MnekoRpcResult<unknown>> => {
    const clean = endpoint.replace(/^\/+/, '')
    const theme = parseTheme(payload)
    const prefs = runtime.worker ? undefined : preferences?.read()
    if (clean === 'set-preference') {
      if (!prefs?.writable || !preferences) return { ok: false, error: { code: 'unavailable', message: '此配置暂不支持修改。' } }
      try {
        await preferences.change(payload)
        return { ok: true, value: true }
      } catch {
        return { ok: false, error: { code: 'edit-failed', message: '未能更新设置，请刷新后重试。' } }
      }
    }
    if (prefs && !prefs.enabled) {
      if (clean === 'status' || clean === 'discover' || clean === 'connect') {
        return {
          ok: true,
          value: {
            online: false,
            canAutoStart: false,
            canInstallRuntime: false,
            installingRuntime: false,
            releaseUrl: MNEKO_DESKTOP_RELEASE_URL,
            runtimeVersion: DEFAULT_MNEKO_RUNTIME_VERSION,
            managed: false,
            runtimeFile: '',
            showConversationTab: false,
            preferences: prefs,
          },
        }
      }
      return { ok: false, error: { code: 'disabled', message: '已在 DSH 设置中关闭 Mneko。' } }
    }
    if (clean === 'topics') {
      try {
        return { ok: true, value: await topicIndex(runtime, payload) }
      } catch {
        return { ok: false, error: { code: 'topics-unavailable', message: '无法读取本机主题。' } }
      }
    }
    if (clean === 'model-offer' || clean === 'use-deepseek') {
      const consent = clean === 'use-deepseek'
      if (consent && (payload as { confirmed?: boolean } | null)?.confirmed !== true) {
        return { ok: false, error: { code: 'confirmation-required', message: '请先确认使用 DSH 的 DeepSeek API Key。' } }
      }
      // Do not propagate errors containing credentials or upstream response bodies.
      const ok = await hostModelSetup(runtime, getCredentials, consent).catch(() => false)
      return consent && !ok
        ? { ok: false, error: { code: 'setup-unavailable', message: '未能确认配置结果，请在 Mneko 模型设置里核对。' } }
        : { ok: true, value: ok }
    }
    if (clean === 'install-runtime') {
      if (runtime.worker) {
        return { ok: false, error: { code: 'unavailable', message: '工作进程不支持安装本机 Mneko 运行时。' } }
      }
      if (!payload || typeof payload !== 'object' || (payload as { confirmed?: unknown }).confirmed !== true) {
        return {
          ok: false,
          error: { code: 'confirmation-required', message: '请先确认下载并安装本机 Mneko 运行时。' },
        }
      }
      try {
        const ep = await runtime.installRuntime({ theme })
        const status = await runtime.status(theme)
        const online = ep.online || status.online
        if (online && llmBridge) {
          await llmBridge.syncToMneko(runtime, { force: true, enableHostSource: true })
        }
        return {
          ok: true,
          value: {
            ...status,
            preferences: prefs,
            online,
            canInstallRuntime: online ? false : status.canInstallRuntime,
            ...(status.embedUrl ? { embedUrl: status.embedUrl } : ep.embedUrl ? { embedUrl: ep.embedUrl } : {}),
            ...(!online
              ? { error: '已安装本机 Mneko 运行时，但守护进程未能就绪，请检查 ~/.mneko 配置或重试启动。' }
              : {}),
          },
        }
      } catch (err) {
        return {
          ok: false,
          error: {
            code: 'install-failed',
            message: err instanceof Error ? err.message : String(err),
          },
        }
      }
    }
    try {
      if (clean === 'status' || clean === 'discover' || clean === 'connect') {
        if (clean === 'connect') await runtime.ensureOnline({ theme })
        const status = await runtime.status(theme)
        if (status.online && llmBridge) {
          void llmBridge.syncToMneko(runtime, { enableHostSource: clean === 'connect' })
        }
        return {
          ok: true,
          value: {
            ...status,
            canInstallRuntime: Boolean(status.canInstallRuntime && !runtime.worker),
            preferences: prefs,
          },
        }
      }
      if (clean === 'start') {
        const ep = await runtime.ensureOnline({ theme, forceStart: true })
        const status = await runtime.status(theme)
        const online = ep.online || status.online
        if (online && llmBridge) {
          await llmBridge.syncToMneko(runtime, { force: true, enableHostSource: true })
        }
        return {
          ok: true,
          value: {
            ...status,
            preferences: prefs,
            online,
            canInstallRuntime: online ? false : Boolean(status.canInstallRuntime && !runtime.worker),
            ...(status.embedUrl ? { embedUrl: status.embedUrl } : ep.embedUrl ? { embedUrl: ep.embedUrl } : {}),
            ...(!online
              ? { error: status.canAutoStart ? '本地 Mneko 守护进程未能就绪，请检查 ~/.mneko 配置或直接打开 Mneko 桌面端。' : '未找到本地 Mneko 二进制，请先安装并运行 Mneko。' }
              : {}),
          },
        }
      }
      return {
        ok: false,
        error: { code: 'not-found', message: `unknown mneko rpc endpoint: ${endpoint}` },
      }
    } catch (err) {
      return {
        ok: false,
        error: {
          code: 'internal',
          message: err instanceof Error ? err.message : String(err),
        },
      }
    }
  }
}

export function apply(rawCtx: unknown, rawConfig: Partial<MnekoPluginConfig> = {}): void {
  const ctx = rawCtx as CordisHostContext
  const config = resolveMnekoConfig(rawConfig)
  const runtime = new MnekoRuntimeManager(config)
  const preferences = profilePreferences(ctx, config)
  const llmBridge = runtime.worker
    ? undefined
    : new DshMnekoLlmBridge({
        getLlm: () => getOptionalService<DshHostLlmService>(ctx, 'llm'),
        getDefaultModel: () => getOptionalService<DshDefaultModelService>(ctx, 'agentDefaultModel'),
        getAgents: () => getOptionalService<DshAgentsServiceLike>(ctx, 'agents'),
      })

  const cleanup = () => {
    llmBridge?.dispose()
    runtime.dispose()
  }
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => cleanup)
  } else {
    ctx.on('dispose', cleanup)
  }

  const mountRpc = (targetCtx: CordisHostContext) => {
    if (runtime.worker) return
    const webServer = getOptionalService(targetCtx, 'webServer')
    const scopedCtx = webServer !== undefined && typeof targetCtx.extend === 'function'
      ? targetCtx.extend({ webServer })
      : targetCtx
    const conn = getOptionalService<{ rpc?: ConnectionRpcHandle }>(scopedCtx, 'connection')
    if (!conn?.rpc || typeof conn.rpc.handle !== 'function') return
    const disposeRpc = conn.rpc.handle(
      MNEKO_RPC_CHANNEL,
      createMnekoRpcHandler(runtime, () => getOptionalService<HostCredentials>(targetCtx, 'credentials'), preferences, llmBridge),
      { authority: 'loopback' },
    )
    if (typeof targetCtx.effect === 'function') {
      targetCtx.effect(() => () => { void disposeRpc?.() })
    } else {
      targetCtx.on('dispose', () => { void disposeRpc?.() })
    }
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection', 'webServer'], subCtx => {
      mountRpc(subCtx)
    })
  } else {
    mountRpc(ctx)
  }

  // Retain only the settings RPC when disabled. No agent hooks, tools or guidance.
  if (!config.enabled) return

  if (llmBridge) {
    const syncBridgeIfEnabled = (force = false) => {
      if (preferences.read().enabled === false) return
      llmBridge.invalidateSyncCache()
      void llmBridge.syncToMneko(runtime, { force, enableHostSource: true })
    }
    const disposeAdapterListener = typeof ctx.on === 'function'
      ? ctx.on('llm/adapters-updated', () => syncBridgeIfEnabled(true))
      : undefined
    if (disposeAdapterListener) {
      if (typeof ctx.effect === 'function') ctx.effect(() => disposeAdapterListener)
      else ctx.on('dispose', disposeAdapterListener)
    }
    if (typeof ctx.inject === 'function') {
      ctx.inject(['llm'], () => {
        syncBridgeIfEnabled(false)
      })
    } else {
      syncBridgeIfEnabled(false)
    }
  }

  if (config.injectMemory && !runtime.worker?.binding?.suppliedWake && runtime.worker?.online !== false) {
    const mountLifecycle = (targetCtx: CordisHostContext) => {
      const disposeLifecycle = attachMnekoAgentLifecycle(targetCtx, runtime, config)
      if (typeof targetCtx.effect === 'function') {
        targetCtx.effect(() => disposeLifecycle)
      } else {
        targetCtx.on('dispose', disposeLifecycle)
      }
    }
    if (typeof ctx.inject === 'function') {
      ctx.inject(['agents'], subCtx => {
        mountLifecycle(subCtx)
      })
    } else {
      mountLifecycle(ctx)
    }
  }

  if (config.registerTools) {
    const mountTools = (targetCtx: CordisHostContext) => {
      const disposeTools = registerMnekoTools(targetCtx, runtime, config)
      if (typeof targetCtx.effect === 'function') {
        targetCtx.effect(() => disposeTools)
      } else {
        targetCtx.on('dispose', disposeTools)
      }
    }
    if (typeof ctx.inject === 'function') {
      ctx.inject(['tools'], subCtx => {
        mountTools(subCtx)
      })
    } else {
      mountTools(ctx)
    }
  }

  if (config.routingGuidance) {
    const mountGuidance = (targetCtx: CordisHostContext) => {
      const disposeGuidance = registerMnekoRoutingGuidance(targetCtx, config)
      if (typeof targetCtx.effect === 'function') {
        targetCtx.effect(() => disposeGuidance)
      } else {
        targetCtx.on('dispose', disposeGuidance)
      }
    }
    if (typeof ctx.inject === 'function') {
      ctx.inject(['systemPrompt'], subCtx => {
        mountGuidance(subCtx)
      })
    } else {
      mountGuidance(ctx)
    }
  }
}
