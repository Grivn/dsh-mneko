import crypto from 'node:crypto'
import http from 'node:http'
import type { Socket } from 'node:net'
import type { MnekoDiscoveredEndpoint } from './protocol.ts'
import { MnekoRuntimeManager, callMnekoApi } from './runtime.ts'

export interface DshLlmProviderInfo {
  id: string
  name: string
}

export interface DshLlmModelInfo {
  id: string
  name: string
  description?: string
}

export interface DshLlmModelReasoningInfo {
  efforts: ReadonlyArray<{ id: string; name?: string }>
  defaultEffort?: string
}

export interface DshLlmResolvedModelInfo extends DshLlmModelInfo {
  provider: string
  defaultMaxTokens?: number
  reasoning?: DshLlmModelReasoningInfo
}

export interface DshLlmContentBlock {
  type: string
  text?: string
  id?: string
  name?: string
  arguments?: string
}

export interface DshLlmRequestMessage {
  id: string
  role: 'user' | 'assistant' | 'tool'
  content: readonly DshLlmContentBlock[]
  toolCallId?: string
  source:
    | { kind: 'user' }
    | { kind: 'model'; provider: string; model: string; replayState?: unknown }
    | { kind: 'tool'; callId: string }
}

export interface DshLlmToolSchema {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface DshLlmGenerateOptions {
  provider: string
  model: string
  reasoningEffort?: string
  messages: DshLlmRequestMessage[]
  system?: string
  tools?: DshLlmToolSchema[]
  temperature?: number
  maxTokens?: number
  stop?: readonly string[]
  signal?: AbortSignal
}

export interface DshLlmTokenUsage {
  inputTokens: number
  outputTokens: number
  totalTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
}

export interface DshLlmStreamChunk {
  type: 'block-start' | 'text-delta' | 'reasoning-delta' | 'tool-call-delta' | 'block-end' | 'usage' | 'finish'
  index?: number
  blockType?: string
  text?: string
  id?: string
  name?: string
  argumentsDelta?: string
  block?: DshLlmContentBlock
  usage?: DshLlmTokenUsage
  reason?: {
    kind: string
    failure?: { message?: string; code?: string; status?: number }
  }
  replayState?: unknown
}

export interface DshPreparedLlmCall {
  readonly config: {
    provider: string
    model: string
    maxTokens?: number
    reasoningEffort?: string
    temperature?: number
    stop?: readonly string[]
  }
  stream(options: DshLlmGenerateOptions): AsyncIterable<DshLlmStreamChunk>
}

export interface DshHostLlmControls {
  maxTokens?: number
  reasoningEffort?: string
  temperature?: number
  stop?: string[]
}

export interface DshHostLlmService {
  listProviders(): DshLlmProviderInfo[]
  listModels(provider: string): Promise<readonly DshLlmModelInfo[]>
  prepareCall?(
    config: { provider: string; model: string } & DshHostLlmControls,
    signal?: AbortSignal,
    configure?: (
      controls: DshHostLlmControls,
      modelInfo: DshLlmResolvedModelInfo,
    ) => DshHostLlmControls,
  ): Promise<DshPreparedLlmCall>
  stream(options: DshLlmGenerateOptions): AsyncIterable<DshLlmStreamChunk>
}

export interface DshDefaultModelService {
  currentSelection?(): { provider?: string; model?: string } | undefined
}

export interface DshAgentsServiceLike {
  roots?(): Iterable<{
    session?: {
      header?: { provider?: string; model?: string }
    }
  }>
}

export interface ActiveDshModelRoute {
  provider: string
  providerName: string
  model: string
}

interface OpenAIMessageInput {
  role?: string
  content?: unknown
  tool_call_id?: string
  tool_calls?: Array<{
    id?: string
    type?: string
    function?: { name?: string; arguments?: string }
  }>
}

interface OpenAIChatRequest {
  model?: string
  messages?: OpenAIMessageInput[]
  tools?: Array<{
    type?: string
    function?: {
      name?: string
      description?: string
      parameters?: Record<string, unknown>
    }
  }>
  temperature?: number
  max_tokens?: number
  max_completion_tokens?: number
  stop?: string | string[]
  stream?: boolean
  response_format?: { type?: string }
  reasoning_effort?: string
  thinking?: { type?: string }
}

interface ReplayCacheEntry {
  provider: string
  model: string
  content: DshLlmContentBlock[]
  replayState?: unknown
}

const MAX_BODY_BYTES = 8 * 1024 * 1024
const REPLAY_CACHE_CAP = 64
const LIGHT_EFFORT_ORDER = ['off', 'none', 'minimal', 'low']
const NON_THINKING_EFFORTS = new Set(['off', 'none'])

function extractTextContent(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw)) {
    const parts: string[] = []
    for (const part of raw) {
      if (typeof part === 'string') parts.push(part)
      else if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
        parts.push((part as { text: string }).text)
      }
    }
    return parts.join('\n')
  }
  return ''
}

function safeBearerMatch(authHeader: string | undefined, expectedToken: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false
  const got = Buffer.from(authHeader.slice('Bearer '.length).trim(), 'utf8')
  const want = Buffer.from(expectedToken, 'utf8')
  return got.length === want.length && crypto.timingSafeEqual(got, want)
}

async function listModelsBounded(llm: DshHostLlmService, providerId: string, timeoutMs = 2500): Promise<readonly DshLlmModelInfo[]> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      llm.listModels(providerId),
      new Promise<readonly DshLlmModelInfo[]>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
      }),
    ])
  } catch {
    return []
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

export class DshMnekoLlmBridge {
  private readonly getLlm: () => DshHostLlmService | undefined
  private readonly getDefaultModel: () => DshDefaultModelService | undefined
  private readonly getAgents: () => DshAgentsServiceLike | undefined
  private readonly token = crypto.randomBytes(32).toString('hex')
  private readonly replayCache = new Map<string, ReplayCacheEntry>()
  private readonly sockets = new Set<Socket>()
  private server: http.Server | null = null
  private baseUrl: string | null = null
  private listenPromise: Promise<string | null> | null = null
  private lastSyncedSignature = ''
  private syncInFlight: Promise<boolean> | null = null
  private disposed = false

  constructor(deps: {
    getLlm: () => DshHostLlmService | undefined
    getDefaultModel?: () => DshDefaultModelService | undefined
    getAgents?: () => DshAgentsServiceLike | undefined
  }) {
    this.getLlm = deps.getLlm
    this.getDefaultModel = deps.getDefaultModel ?? (() => undefined)
    this.getAgents = deps.getAgents ?? (() => undefined)
  }

  get authToken(): string {
    return this.token
  }

  get endpointBaseUrl(): string | null {
    return this.baseUrl
  }

  invalidateSyncCache(): void {
    this.lastSyncedSignature = ''
  }

  async resolveActiveModel(): Promise<ActiveDshModelRoute | null> {
    const llm = this.getLlm()
    if (!llm || typeof llm.listProviders !== 'function' || typeof llm.stream !== 'function') return null
    let providers: DshLlmProviderInfo[] = []
    try {
      providers = llm.listProviders()
    } catch {
      return null
    }
    if (!Array.isArray(providers) || providers.length === 0) return null
    const byId = new Map(providers.map(p => [p.id, p]))

    try {
      const sel = this.getDefaultModel()?.currentSelection?.()
      const p = sel?.provider?.trim()
      const m = sel?.model?.trim()
      if (p && m && byId.has(p)) {
        return { provider: p, providerName: byId.get(p)!.name || p, model: m }
      }
    } catch {}

    try {
      const roots = this.getAgents()?.roots?.()
      if (roots) {
        for (const ag of roots) {
          const p = ag?.session?.header?.provider?.trim()
          const m = ag?.session?.header?.model?.trim()
          if (p && m && byId.has(p)) {
            return { provider: p, providerName: byId.get(p)!.name || p, model: m }
          }
        }
      }
    } catch {}

    for (const p of providers) {
      const models = await listModelsBounded(llm, p.id)
      const first = models[0]?.id?.trim()
      if (first) {
        return { provider: p.id, providerName: p.name || p.id, model: first }
      }
    }
    return null
  }

  private async resolveRequestedRoute(requestedModel: string | undefined): Promise<ActiveDshModelRoute | null> {
    const active = await this.resolveActiveModel()
    const llm = this.getLlm()
    if (!llm) return null
    const clean = requestedModel?.trim() || ''
    if (!clean || clean === 'dsh-default' || clean === 'auto') {
      return active
    }
    let providers: DshLlmProviderInfo[] = []
    try {
      providers = llm.listProviders()
    } catch {
      return active
    }
    const byId = new Map(providers.map(p => [p.id, p]))
    const slash = clean.indexOf('/')
    if (slash > 0) {
      const prefix = clean.slice(0, slash)
      const rest = clean.slice(slash + 1).trim()
      if (rest && byId.has(prefix)) {
        return { provider: prefix, providerName: byId.get(prefix)!.name || prefix, model: rest }
      }
    }
    if (active && active.model === clean) return active
    for (const p of providers) {
      const models = await listModelsBounded(llm, p.id)
      if (models.some(m => m.id === clean)) {
        return { provider: p.id, providerName: p.name || p.id, model: clean }
      }
    }
    return active
  }

  async ensureStarted(): Promise<string | null> {
    if (this.disposed) return null
    if (this.baseUrl) return this.baseUrl
    if (this.listenPromise) return this.listenPromise

    this.listenPromise = new Promise<string | null>(resolve => {
      const srv = http.createServer((req, res) => {
        void this.handleHttp(req, res)
      })
      srv.on('connection', socket => {
        this.sockets.add(socket)
        socket.unref()
        socket.on('close', () => this.sockets.delete(socket))
      })
      srv.once('error', () => {
        this.listenPromise = null
        resolve(null)
      })
      srv.listen(0, '127.0.0.1', () => {
        if (this.disposed) {
          srv.close()
          resolve(null)
          return
        }
        srv.unref()
        const addr = srv.address()
        if (!addr || typeof addr === 'string') {
          srv.close()
          this.listenPromise = null
          resolve(null)
          return
        }
        this.server = srv
        this.baseUrl = `http://127.0.0.1:${addr.port}/v1`
        resolve(this.baseUrl)
      })
    })
    return this.listenPromise
  }

  async syncToMneko(
    runtime: Pick<MnekoRuntimeManager, 'worker' | 'discover'>,
    opts: { force?: boolean; enableHostSource?: boolean; endpoint?: MnekoDiscoveredEndpoint } = {},
  ): Promise<boolean> {
    if (this.disposed || runtime.worker) return false
    if (this.syncInFlight && !opts.force) return this.syncInFlight
    const run = async (): Promise<boolean> => {
      const active = await this.resolveActiveModel()
      if (!active) return false
      const ep = opts.endpoint ?? (await runtime.discover())
      if (!ep.online || !ep.token || !ep.apiUrl || !/^http:\/\/127\.0\.0\.1:\d+$/.test(ep.apiUrl)) {
        return false
      }
      const bridgeUrl = await this.ensureStarted()
      if (!bridgeUrl) return false
      const label = `${active.providerName} / ${active.model}`
      const sig = `${ep.apiUrl}|${ep.token}|${bridgeUrl}|${label}|${Boolean(opts.enableHostSource)}`
      if (!opts.force && sig === this.lastSyncedSignature) return true
      try {
        await callMnekoApi(
          ep,
          'sources',
          {
            action: 'sync_host_provider',
            hostKind: 'dsh',
            llmBaseUrl: bridgeUrl,
            llmApiKey: this.token,
            llmModel: 'dsh-default',
            hostProviderLabel: label,
            ...(opts.enableHostSource ? { enableHostSource: true } : {}),
          },
          { timeoutMs: 8000 },
        )
        this.lastSyncedSignature = sig
        return true
      } catch {
        return false
      }
    }
    const p = run().finally(() => {
      if (this.syncInFlight === p) this.syncInFlight = null
    })
    this.syncInFlight = p
    return p
  }

  dispose(): void {
    this.disposed = true
    this.lastSyncedSignature = ''
    this.replayCache.clear()
    for (const sock of this.sockets) {
      try { sock.destroy() } catch {}
    }
    this.sockets.clear()
    if (this.server) {
      try { this.server.close() } catch {}
      this.server = null
    }
    this.baseUrl = null
    this.listenPromise = null
  }

  private rememberReplay(firstCallId: string, entry: ReplayCacheEntry): void {
    if (!firstCallId) return
    if (this.replayCache.has(firstCallId)) this.replayCache.delete(firstCallId)
    this.replayCache.set(firstCallId, entry)
    while (this.replayCache.size > REPLAY_CACHE_CAP) {
      const oldest = this.replayCache.keys().next().value
      if (oldest === undefined) break
      this.replayCache.delete(oldest)
    }
  }

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!safeBearerMatch(req.headers.authorization, this.token)) {
      this.sendOpenAIError(res, 401, 'Unauthorized DSH loopback bridge request', 'invalid_api_key')
      return
    }
    const pathname = (req.url || '/').split('?')[0] || '/'
    if (req.method === 'GET' && (pathname === '/v1/models' || pathname === '/models')) {
      await this.handleListModels(res)
      return
    }
    if (req.method === 'POST' && (pathname === '/v1/chat/completions' || pathname === '/chat/completions')) {
      await this.handleChatCompletions(req, res)
      return
    }
    this.sendOpenAIError(res, 404, `Unknown bridge route: ${req.method} ${pathname}`, 'not_found')
  }

  private async handleListModels(res: http.ServerResponse): Promise<void> {
    const llm = this.getLlm()
    const active = await this.resolveActiveModel()
    const data: Array<{ id: string; object: 'model'; owned_by: string }> = []
    if (active) {
      data.push({ id: 'dsh-default', object: 'model', owned_by: active.provider })
    }
    if (llm && typeof llm.listProviders === 'function') {
      let providers: DshLlmProviderInfo[] = []
      try { providers = llm.listProviders() } catch {}
      for (const p of providers) {
        const models = await listModelsBounded(llm, p.id)
        for (const m of models) {
          data.push({ id: `${p.id}/${m.id}`, object: 'model', owned_by: p.id })
        }
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ object: 'list', data }))
  }

  private async handleChatCompletions(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const ac = new AbortController()
    req.on('aborted', () => ac.abort())
    res.on('close', () => {
      if (!res.writableEnded) ac.abort()
    })

    let bodyRaw: Buffer
    try {
      const chunks: Buffer[] = []
      let total = 0
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        total += buf.length
        if (total > MAX_BODY_BYTES) {
          this.sendOpenAIError(res, 413, 'Request body exceeds 8 MiB limit', 'invalid_request_error')
          return
        }
        chunks.push(buf)
      }
      bodyRaw = Buffer.concat(chunks)
    } catch {
      this.sendOpenAIError(res, 400, 'Failed to read request body', 'invalid_request_error')
      return
    }

    let payload: OpenAIChatRequest
    try {
      payload = JSON.parse(bodyRaw.toString('utf8')) as OpenAIChatRequest
    } catch {
      this.sendOpenAIError(res, 400, 'Invalid JSON request body', 'invalid_request_error')
      return
    }

    const llm = this.getLlm()
    const route = await this.resolveRequestedRoute(payload.model)
    if (!llm || !route) {
      this.sendOpenAIError(res, 503, 'DSH currently has no configured model provider', 'service_unavailable')
      return
    }

    const systemParts: string[] = []
    const messages: DshLlmRequestMessage[] = []
    const rawMessages = Array.isArray(payload.messages) ? payload.messages : []

    for (let i = 0; i < rawMessages.length; i++) {
      const m = rawMessages[i]
      if (!m || typeof m !== 'object') continue
      const role = (m.role || '').trim().toLowerCase()
      const text = extractTextContent(m.content)
      if (role === 'system' || role === 'developer') {
        if (text.trim()) systemParts.push(text.trim())
        continue
      }
      if (role === 'user') {
        messages.push({
          id: `mneko-u-${i}`,
          role: 'user',
          content: [{ type: 'text', text }],
          source: { kind: 'user' },
        })
        continue
      }
      if (role === 'assistant') {
        const calls = Array.isArray(m.tool_calls) ? m.tool_calls : []
        const firstCallId = calls[0]?.id?.trim() || ''
        const cached = firstCallId ? this.replayCache.get(firstCallId) : undefined
        if (cached && cached.provider === route.provider) {
          messages.push({
            id: `mneko-a-${i}`,
            role: 'assistant',
            content: cached.content,
            source: {
              kind: 'model',
              provider: cached.provider,
              model: cached.model,
              ...(cached.replayState !== undefined ? { replayState: cached.replayState } : {}),
            },
          })
          continue
        }
        const blocks: DshLlmContentBlock[] = []
        if (text) blocks.push({ type: 'text', text })
        for (let c = 0; c < calls.length; c++) {
          const tc = calls[c]
          const callId = tc?.id?.trim() || `call_${i}_${c}`
          const fnName = tc?.function?.name?.trim()
          if (!fnName) continue
          blocks.push({
            type: 'tool-call',
            id: callId,
            name: fnName,
            arguments: typeof tc?.function?.arguments === 'string' ? tc.function.arguments : '{}',
          })
        }
        if (blocks.length === 0) blocks.push({ type: 'text', text: '' })
        messages.push({
          id: `mneko-a-${i}`,
          role: 'assistant',
          content: blocks,
          source: { kind: 'model', provider: route.provider, model: route.model },
        })
        continue
      }
      if (role === 'tool') {
        const callId = (m.tool_call_id || '').trim()
        if (!callId) continue
        messages.push({
          id: `mneko-t-${i}`,
          role: 'tool',
          toolCallId: callId,
          content: [{ type: 'text', text }],
          source: { kind: 'tool', callId },
        })
      }
    }

    if (payload.response_format?.type === 'json_object') {
      const combined = systemParts.join('\n')
      if (!/\bjson\b/i.test(combined)) {
        systemParts.push('Respond strictly with a valid JSON object.')
      }
    }
    if (messages.length === 0) {
      messages.push({
        id: 'mneko-u-0',
        role: 'user',
        content: [{ type: 'text', text: systemParts.pop() || '' }],
        source: { kind: 'user' },
      })
    }

    const system = systemParts.length > 0 ? systemParts.join('\n\n') : undefined
    const tools: DshLlmToolSchema[] = []
    if (Array.isArray(payload.tools)) {
      for (const tool of payload.tools) {
        const fn = tool?.function
        const name = fn?.name?.trim()
        if (!name) continue
        tools.push({
          name,
          description: fn?.description || '',
          parameters: fn?.parameters && typeof fn.parameters === 'object'
            ? fn.parameters
            : { type: 'object', properties: {} },
        })
      }
    }

    const maxTokens = typeof payload.max_completion_tokens === 'number' && payload.max_completion_tokens > 0
      ? Math.floor(payload.max_completion_tokens)
      : typeof payload.max_tokens === 'number' && payload.max_tokens > 0
        ? Math.floor(payload.max_tokens)
        : undefined
    const stop = typeof payload.stop === 'string'
      ? [payload.stop]
      : Array.isArray(payload.stop)
        ? payload.stop.filter((s): s is string => typeof s === 'string' && s.length > 0)
        : undefined
    const requestedEffort = typeof payload.reasoning_effort === 'string' ? payload.reasoning_effort.trim() : ''
    const wantsThinking = Boolean(requestedEffort && requestedEffort !== 'none') || payload.thinking?.type === 'enabled'

    try {
      let streamIter: AsyncIterable<DshLlmStreamChunk>
      if (typeof llm.prepareCall === 'function') {
        const prepared = await llm.prepareCall(
          {
            provider: route.provider,
            model: route.model,
            ...(maxTokens !== undefined ? { maxTokens } : {}),
            ...(typeof payload.temperature === 'number' ? { temperature: payload.temperature } : {}),
            ...(stop && stop.length > 0 ? { stop } : {}),
          },
          ac.signal,
          (controls, modelInfo) => {
            const efforts = modelInfo.reasoning?.efforts ?? []
            if (efforts.length === 0) return controls
            let pickedEffort: string | undefined
            if (wantsThinking && requestedEffort && efforts.some(e => e.id === requestedEffort)) {
              pickedEffort = requestedEffort
            } else if (!wantsThinking) {
              for (const pref of LIGHT_EFFORT_ORDER) {
                if (efforts.some(e => e.id === pref)) {
                  pickedEffort = pref
                  break
                }
              }
            }
            const effectiveEffort = pickedEffort ?? modelInfo.reasoning?.defaultEffort
            const next: DshHostLlmControls = {
              ...controls,
              ...(pickedEffort !== undefined ? { reasoningEffort: pickedEffort } : {}),
            }
            if (effectiveEffort && !NON_THINKING_EFFORTS.has(effectiveEffort) && next.temperature !== undefined && next.temperature !== 1) {
              delete next.temperature
            }
            return next
          },
        )
        const preparedStop = prepared.config.stop ? [...prepared.config.stop] : undefined
        streamIter = prepared.stream({
          ...prepared.config,
          ...(preparedStop ? { stop: preparedStop } : {}),
          messages,
          ...(system !== undefined ? { system } : {}),
          ...(tools.length > 0 ? { tools } : {}),
          signal: ac.signal,
        })
      } else {
        streamIter = llm.stream({
          provider: route.provider,
          model: route.model,
          messages,
          ...(system !== undefined ? { system } : {}),
          ...(tools.length > 0 ? { tools } : {}),
          ...(maxTokens !== undefined ? { maxTokens } : {}),
          ...(typeof payload.temperature === 'number' ? { temperature: payload.temperature } : {}),
          ...(stop && stop.length > 0 ? { stop } : {}),
          signal: ac.signal,
        })
      }

      const completionId = `chatcmpl-${crypto.randomBytes(12).toString('hex')}`
      const created = Math.floor(Date.now() / 1000)

      if (payload.stream === true) {
        await this.pipeStreamingResponse(res, streamIter, completionId, created, route)
        return
      }

      const textByBlock = new Map<number, string>()
      const toolDrafts = new Map<number, { id: string; name: string; args: string }>()
      const orderedBlocks: DshLlmContentBlock[] = []
      const toolCalls: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> = []
      let usage: DshLlmTokenUsage | undefined
      let finishReason = 'stop'
      let finishFailure: { message?: string; code?: string; status?: number } | undefined
      let replayState: unknown

      for await (const chunk of streamIter) {
        const idx = chunk.index ?? 0
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
          textByBlock.set(idx, (textByBlock.get(idx) ?? '') + chunk.text)
        } else if (chunk.type === 'tool-call-delta') {
          const cur = toolDrafts.get(idx) ?? { id: chunk.id || `call_${idx}`, name: chunk.name || '', args: '' }
          if (chunk.id) cur.id = chunk.id
          if (chunk.name) cur.name = chunk.name
          if (typeof chunk.argumentsDelta === 'string') cur.args += chunk.argumentsDelta
          toolDrafts.set(idx, cur)
        } else if (chunk.type === 'block-end' && chunk.block) {
          orderedBlocks.push(chunk.block)
          if (chunk.block.type === 'text' && typeof chunk.block.text === 'string') {
            textByBlock.set(idx, chunk.block.text)
          } else if (chunk.block.type === 'tool-call' && chunk.block.name) {
            toolDrafts.delete(idx)
            toolCalls.push({
              id: chunk.block.id || `call_${idx}`,
              type: 'function',
              function: {
                name: chunk.block.name,
                arguments: typeof chunk.block.arguments === 'string' ? chunk.block.arguments : '{}',
              },
            })
          }
        } else if (chunk.type === 'usage' && chunk.usage) {
          usage = chunk.usage
        } else if (chunk.type === 'finish') {
          replayState = chunk.replayState
          const kind = chunk.reason?.kind || 'stop'
          if (kind === 'error' || kind === 'aborted') {
            finishFailure = chunk.reason?.failure ?? { message: `DSH LLM stream ended with ${kind}`, code: kind }
          } else if (kind === 'tool-calls') {
            finishReason = 'tool_calls'
          } else if (kind === 'max-tokens') {
            finishReason = 'length'
          } else {
            finishReason = 'stop'
          }
        }
      }

      if (finishFailure) {
        const status = typeof finishFailure.status === 'number' && finishFailure.status >= 400 && finishFailure.status < 600
          ? finishFailure.status
          : 502
        this.sendOpenAIError(res, status, finishFailure.message || 'Upstream DSH provider request failed', finishFailure.code || 'upstream_error')
        return
      }

      for (const [, draft] of toolDrafts) {
        if (draft.name) {
          const block: DshLlmContentBlock = { type: 'tool-call', id: draft.id, name: draft.name, arguments: draft.args || '{}' }
          orderedBlocks.push(block)
          toolCalls.push({
            id: draft.id,
            type: 'function',
            function: { name: draft.name, arguments: draft.args || '{}' },
          })
        }
      }

      const content = [...textByBlock.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, t]) => t)
        .join('')

      if (toolCalls.length > 0) {
        if (finishReason === 'stop') finishReason = 'tool_calls'
        const blocksForReplay = orderedBlocks.length > 0
          ? orderedBlocks
          : [
              ...(content ? [{ type: 'text', text: content }] : []),
              ...toolCalls.map(tc => ({
                type: 'tool-call',
                id: tc.id,
                name: tc.function.name,
                arguments: tc.function.arguments,
              })),
            ]
        this.rememberReplay(toolCalls[0]!.id, {
          provider: route.provider,
          model: route.model,
          content: blocksForReplay,
          ...(replayState !== undefined ? { replayState } : {}),
        })
      }

      const cachedTokens = Math.max(0, usage?.cacheReadTokens ?? 0)
      const cacheWriteTokens = Math.max(0, usage?.cacheWriteTokens ?? 0)
      const promptTokens = Math.max(0, (usage?.inputTokens ?? 0) + cachedTokens + cacheWriteTokens)
      const completionTokens = Math.max(0, usage?.outputTokens ?? 0)
      const totalTokens = Math.max(0, usage?.totalTokens ?? (promptTokens + completionTokens))

      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        id: completionId,
        object: 'chat.completion',
        created,
        model: `${route.provider}/${route.model}`,
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content,
              ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
            },
            finish_reason: finishReason,
          },
        ],
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: totalTokens,
          prompt_tokens_details: { cached_tokens: cachedTokens },
        },
      }))
    } catch (err) {
      const status = typeof (err as { failure?: { status?: unknown } })?.failure?.status === 'number'
        ? ((err as { failure: { status: number } }).failure.status)
        : 502
      const msg = err instanceof Error ? err.message : 'DSH LLM dispatch failed'
      this.sendOpenAIError(res, status >= 400 && status < 600 ? status : 502, msg, 'bridge_dispatch_error')
    }
  }

  private async pipeStreamingResponse(
    res: http.ServerResponse,
    streamIter: AsyncIterable<DshLlmStreamChunk>,
    completionId: string,
    created: number,
    route: ActiveDshModelRoute,
  ): Promise<void> {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    })
    const modelName = `${route.provider}/${route.model}`
    let sentRole = false
    const writeChunk = (delta: Record<string, unknown>, finishReason: string | null = null) => {
      res.write(`data: ${JSON.stringify({
        id: completionId,
        object: 'chat.completion.chunk',
        created,
        model: modelName,
        choices: [{ index: 0, delta, finish_reason: finishReason }],
      })}\n\n`)
    }
    for await (const chunk of streamIter) {
      if (chunk.type === 'text-delta' && chunk.text) {
        writeChunk(sentRole ? { content: chunk.text } : { role: 'assistant', content: chunk.text })
        sentRole = true
      } else if (chunk.type === 'finish') {
        const kind = chunk.reason?.kind || 'stop'
        writeChunk({}, kind === 'tool-calls' ? 'tool_calls' : kind === 'max-tokens' ? 'length' : 'stop')
      }
    }
    res.write('data: [DONE]\n\n')
    res.end()
  }

  private sendOpenAIError(res: http.ServerResponse, status: number, message: string, code: string): void {
    if (res.headersSent) {
      res.end()
      return
    }
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({
      error: {
        message,
        type: 'dsh_bridge_error',
        code,
      },
    }))
  }
}
