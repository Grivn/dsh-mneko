import { attachMnekoAgentLifecycle, registerMnekoRoutingGuidance, registerMnekoTools, type DshHostContextLike } from './agent.ts'
import {
  MNEKO_PLUGIN_ID,
  MNEKO_RPC_CHANNEL,
  resolveMnekoConfig,
  type MnekoPluginConfig,
  type MnekoRpcResult,
} from './protocol.ts'
import { MnekoRuntimeManager } from './runtime.ts'

export {
  MNEKO_EMBED_PROTOCOL,
  MNEKO_PLUGIN_ID,
  MNEKO_RPC_CHANNEL,
  DEFAULT_MNEKO_CONFIG,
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
  buildMnekoEmbedUrl,
  callMnekoApi,
  defaultMnekoRuntimeFile,
  discoverLocalMneko,
  findLocalMnekoBinary,
  MnekoRuntimeManager,
} from './runtime.ts'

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

function parseTheme(payload: unknown): 'light' | 'dark' | undefined {
  if (!payload || typeof payload !== 'object') return undefined
  const theme = (payload as { theme?: unknown }).theme
  return theme === 'dark' || theme === 'light' ? theme : undefined
}

export function createMnekoRpcHandler(runtime: MnekoRuntimeManager) {
  return async (endpoint: string, payload: unknown): Promise<MnekoRpcResult<unknown>> => {
    const clean = endpoint.replace(/^\/+/, '')
    const theme = parseTheme(payload)
    try {
      if (clean === 'status' || clean === 'discover') {
        const status = await runtime.status(theme)
        return { ok: true, value: status }
      }
      if (clean === 'start') {
        const ep = await runtime.ensureOnline({ theme, forceStart: true })
        const status = await runtime.status(theme)
        return {
          ok: true,
          value: {
            ...status,
            online: ep.online || status.online,
            ...(ep.embedUrl ? { embedUrl: ep.embedUrl } : {}),
            ...(!ep.online && !status.online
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

  const cleanup = () => {
    runtime.dispose()
  }
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => cleanup)
  } else {
    ctx.on('dispose', cleanup)
  }

  const mountRpc = (targetCtx: CordisHostContext) => {
    const webServer = targetCtx.get?.('webServer')
    const scopedCtx = webServer !== undefined && typeof targetCtx.extend === 'function'
      ? targetCtx.extend({ webServer })
      : targetCtx
    const conn = scopedCtx.connection ?? scopedCtx.get?.('connection')
    if (!conn?.rpc || typeof conn.rpc.handle !== 'function') return
    const disposeRpc = conn.rpc.handle(MNEKO_RPC_CHANNEL, createMnekoRpcHandler(runtime), {
      authority: 'loopback',
    })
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

  if (config.injectMemory) {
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
