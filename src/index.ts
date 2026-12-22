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
  MnekoDesktopUpdateInfo,
  MnekoDiscoveredEndpoint,
  MnekoPluginConfig,
  MnekoRpcResult,
  MnekoRuntimeDiscovery,
} from './protocol.ts'
export {
  checkDesktopAppRelease,
  compareMnekoSemver,
  desktopAppCandidates,
  detectInstalledDesktopApp,
  installOrUpdateDesktopApp,
  launchInstalledDesktopApp,
  normalizeVersionNumber,
  selectDesktopInstallerAsset,
  stopRunningDesktopApp,
} from './desktop-app.ts'
export type {
  CheckedDesktopRelease,
  DetectedDesktopApp,
  GitHubReleaseAsset,
} from './desktop-app.ts'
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
export const MNEKO_RUNTIME_STATE_SYMBOL = Symbol.for('dsh-mneko.runtime-state')

export interface MnekoLoaderRuntimeState {
  effectiveEnabled: boolean
  startupFailed: boolean
  error?: string
}

interface MnekoLifecycleController {
  readonly state: MnekoLoaderRuntimeState
  awaitBoot(): Promise<void>
  activate(): void
  deactivate(reason?: string): void
}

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
  controller?: MnekoLifecycleController,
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
            effectiveEnabled: false,
            startupFailed: false,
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
    if (clean === 'check-app-update') {
      if (runtime.worker) {
        return { ok: false, error: { code: 'unavailable', message: '工作进程不支持检查桌面端更新。' } }
      }
      try {
        const info = await runtime.checkAppUpdate()
        return {
          ok: true,
          value: {
            appInstalled: info.appInstalled,
            ...(info.appPath ? { appPath: info.appPath } : {}),
            ...(info.currentVersion ? { currentVersion: info.currentVersion } : {}),
            latestVersion: info.latestVersion,
            latestTag: info.latestTag,
            updateAvailable: info.updateAvailable,
            canAutoInstall: info.canAutoInstall,
            ...(info.assetName ? { assetName: info.assetName } : {}),
            ...(info.downloadUrl ? { downloadUrl: info.downloadUrl } : {}),
            releaseUrl: info.releaseUrl,
            platform: info.platform,
            arch: info.arch,
          },
        }
      } catch (err) {
        return {
          ok: false,
          error: {
            code: 'update-check-failed',
            message: err instanceof Error ? err.message : String(err),
          },
        }
      }
    }
    if (clean === 'install-app' || clean === 'install-runtime') {
      const label = clean === 'install-app' ? '桌面端' : '运行时'
      if (runtime.worker) {
        return { ok: false, error: { code: 'unavailable', message: `工作进程不支持安装本机 Mneko ${label}。` } }
      }
      if (!payload || typeof payload !== 'object' || (payload as { confirmed?: unknown }).confirmed !== true) {
        return {
          ok: false,
          error: { code: 'confirmation-required', message: `请先确认下载并安装本机 Mneko ${label}。` },
        }
      }
      try {
        const ep = clean === 'install-app'
          ? await runtime.installDesktopApp({ theme })
          : await runtime.installRuntime({ theme })
        const status = await runtime.status(theme)
        const online = ep.online || status.online
        const failMsg = clean === 'install-app'
          ? '已安装本机 Mneko 桌面端，但应用未能就绪，请尝试手动打开 Mneko。'
          : '已安装本机 Mneko 运行时，但守护进程未能就绪，请检查 ~/.mneko 配置或重试启动。'
        if (online) {
          controller?.activate()
          if (llmBridge) await llmBridge.syncToMneko(runtime, { force: true, enableHostSource: true })
        } else {
          controller?.deactivate(failMsg)
        }
        return {
          ok: true,
          value: {
            ...status,
            preferences: prefs,
            online,
            effectiveEnabled: online,
            startupFailed: !online,
            canInstallRuntime: online ? false : status.canInstallRuntime,
            ...(status.embedUrl ? { embedUrl: status.embedUrl } : ep.embedUrl ? { embedUrl: ep.embedUrl } : {}),
            ...(!online ? { error: failMsg } : {}),
          },
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        controller?.deactivate(msg)
        return {
          ok: false,
          error: {
            code: 'install-failed',
            message: msg,
          },
        }
      }
    }
    if (clean === 'topics') {
      try {
        if (controller) await controller.awaitBoot()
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
    try {
      if (clean === 'status' || clean === 'discover' || clean === 'connect') {
        if (clean === 'connect') {
          const ep = await runtime.ensureOnline({ theme })
          if (ep.online) controller?.activate()
          else controller?.deactivate('本地 Mneko 服务自动启动失败，已按关闭处理。')
        } else if (controller) {
          await controller.awaitBoot()
        }
        const status = await runtime.status(theme)
        if (status.online) {
          controller?.activate()
          if (llmBridge) void llmBridge.syncToMneko(runtime, { enableHostSource: clean === 'connect' })
        }
        const effectiveEnabled = status.online ? true : (controller ? controller.state.effectiveEnabled : false)
        const startupFailed = status.online ? false : Boolean(controller?.state.startupFailed)
        return {
          ok: true,
          value: {
            ...status,
            effectiveEnabled,
            startupFailed,
            ...(startupFailed && controller?.state.error ? { error: controller.state.error } : {}),
            canInstallRuntime: Boolean(status.canInstallRuntime && !runtime.worker),
            preferences: prefs,
          },
        }
      }
      if (clean === 'start') {
        const ep = await runtime.ensureOnline({ theme, forceStart: true })
        const status = await runtime.status(theme)
        const online = ep.online || status.online
        const failureMessage = status.canAutoStart
          ? '本地 Mneko 守护进程未能就绪，请检查 ~/.mneko 配置或直接打开 Mneko 桌面端。'
          : '未找到本地 Mneko 二进制，请先安装并运行 Mneko。'
        if (online) {
          controller?.activate()
          if (llmBridge) await llmBridge.syncToMneko(runtime, { force: true, enableHostSource: true })
        } else {
          controller?.deactivate(failureMessage)
        }
        return {
          ok: true,
          value: {
            ...status,
            preferences: prefs,
            online,
            effectiveEnabled: online,
            startupFailed: !online,
            canInstallRuntime: online ? false : Boolean(status.canInstallRuntime && !runtime.worker),
            ...(status.embedUrl ? { embedUrl: status.embedUrl } : ep.embedUrl ? { embedUrl: ep.embedUrl } : {}),
            ...(!online ? { error: failureMessage } : {}),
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
  const ctx = rawCtx as CordisHostContext & {
    fiber?: Record<PropertyKey, unknown> & { entry?: Record<PropertyKey, unknown> }
  }
  const config = resolveMnekoConfig(rawConfig)
  const runtime = new MnekoRuntimeManager(config)
  const preferences = profilePreferences(ctx as never, config)
  const llmBridge = runtime.worker
    ? undefined
    : new DshMnekoLlmBridge({
        getLlm: () => getOptionalService<DshHostLlmService>(ctx, 'llm'),
        getDefaultModel: () => getOptionalService<DshDefaultModelService>(ctx, 'agentDefaultModel'),
        getAgents: () => getOptionalService<DshAgentsServiceLike>(ctx, 'agents'),
      })

  const runtimeState: MnekoLoaderRuntimeState = {
    effectiveEnabled: Boolean(config.enabled && runtime.worker?.online !== false),
    startupFailed: false,
  }
  if (ctx.fiber && typeof ctx.fiber === 'object') {
    ctx.fiber[MNEKO_RUNTIME_STATE_SYMBOL] = runtimeState
    if (ctx.fiber.entry && typeof ctx.fiber.entry === 'object') {
      ctx.fiber.entry[MNEKO_RUNTIME_STATE_SYMBOL] = runtimeState
    }
  }

  let pluginDisposed = false
  let capabilitiesMounted = false
  const capabilityDisposers: Array<() => void> = []

  const disposeCapabilities = () => {
    capabilitiesMounted = false
    while (capabilityDisposers.length > 0) {
      const stop = capabilityDisposers.pop()
      try { stop?.() } catch {}
    }
  }

  const mountCapabilities = () => {
    if (pluginDisposed || capabilitiesMounted || !config.enabled) return
    capabilitiesMounted = true
    runtimeState.effectiveEnabled = true
    runtimeState.startupFailed = false
    delete runtimeState.error

    if (config.injectMemory && !runtime.worker?.binding?.suppliedWake && runtime.worker?.online !== false) {
      const mountLifecycle = (targetCtx: CordisHostContext) => {
        if (!capabilitiesMounted || pluginDisposed) return
        const disposeLifecycle = attachMnekoAgentLifecycle(targetCtx, runtime, config)
        capabilityDisposers.push(disposeLifecycle)
      }
      if (typeof ctx.inject === 'function') {
        const stopInject = ctx.inject(['agents'], subCtx => {
          mountLifecycle(subCtx)
        })
        if (typeof stopInject === 'function') capabilityDisposers.push(stopInject as () => void)
      } else {
        mountLifecycle(ctx)
      }
    }

    if (config.registerTools) {
      const mountTools = (targetCtx: CordisHostContext) => {
        if (!capabilitiesMounted || pluginDisposed) return
        const disposeTools = registerMnekoTools(targetCtx, runtime, config)
        capabilityDisposers.push(disposeTools)
      }
      if (typeof ctx.inject === 'function') {
        const stopInject = ctx.inject(['tools'], subCtx => {
          mountTools(subCtx)
        })
        if (typeof stopInject === 'function') capabilityDisposers.push(stopInject as () => void)
      } else {
        mountTools(ctx)
      }
    }

    if (config.routingGuidance) {
      const mountGuidance = (targetCtx: CordisHostContext) => {
        if (!capabilitiesMounted || pluginDisposed) return
        const disposeGuidance = registerMnekoRoutingGuidance(targetCtx, config)
        capabilityDisposers.push(disposeGuidance)
      }
      if (typeof ctx.inject === 'function') {
        const stopInject = ctx.inject(['systemPrompt'], subCtx => {
          mountGuidance(subCtx)
        })
        if (typeof stopInject === 'function') capabilityDisposers.push(stopInject as () => void)
      } else {
        mountGuidance(ctx)
      }
    }
  }

  let bootPromise: Promise<void> = Promise.resolve()
  const controller: MnekoLifecycleController = {
    state: runtimeState,
    awaitBoot: () => bootPromise,
    activate: () => {
      mountCapabilities()
    },
    deactivate: (reason?: string) => {
      runtimeState.effectiveEnabled = false
      runtimeState.startupFailed = true
      if (reason) runtimeState.error = reason
      disposeCapabilities()
    },
  }

  const cleanup = () => {
    pluginDisposed = true
    runtimeState.effectiveEnabled = false
    disposeCapabilities()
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
      createMnekoRpcHandler(
        runtime,
        () => getOptionalService<HostCredentials>(targetCtx, 'credentials'),
        preferences,
        llmBridge,
        controller,
      ),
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

  mountCapabilities()

  if (!runtime.worker && config.autoStart) {
    bootPromise = runtime.ensureOnline()
      .then(ep => {
        if (pluginDisposed) return
        if (ep.online) {
          controller.activate()
          if (llmBridge && preferences.read().enabled !== false) {
            void llmBridge.syncToMneko(runtime, { enableHostSource: true })
          }
        } else {
          controller.deactivate('本地 Mneko 服务自动启动失败，已按关闭处理。')
        }
      })
      .catch(err => {
        if (pluginDisposed) return
        controller.deactivate(
          err instanceof Error && err.message ? err.message : '本地 Mneko 服务自动启动失败，已按关闭处理。',
        )
      })
  }

  if (llmBridge) {
    const syncBridgeIfEnabled = (force = false) => {
      if (preferences.read().enabled === false || !runtimeState.effectiveEnabled) return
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
        void bootPromise.then(() => {
          if (!pluginDisposed && runtimeState.effectiveEnabled) syncBridgeIfEnabled(false)
        })
      })
    } else {
      void bootPromise.then(() => {
        if (!pluginDisposed && runtimeState.effectiveEnabled) syncBridgeIfEnabled(false)
      })
    }
  }
}
