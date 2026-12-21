import capabilities from './agent-capabilities.json'
import { randomUUID } from 'node:crypto'
import { MNEKO_PLUGIN_ID, type MnekoPluginConfig } from './protocol.ts'
import { callMnekoApi, type MnekoRuntimeManager } from './runtime.ts'

export interface DshUserMessageLike {
  id: string
  role: 'user'
  content: Array<{ type: 'text'; text: string }>
  source: { kind: string; form?: string; plugin?: string }
}

export interface DshPreStepDecision {
  kind: 'enter' | 'reject'
  messages: DshUserMessageLike[]
}

export interface DshPreStepPayload {
  messages: DshUserMessageLike[]
  turn: number
  step: number
  signal: AbortSignal
}

interface DshDerivMessageLike {
  role: string
  content?: readonly { type?: string; text?: string }[]
  source?: DshUserMessageLike['source']
}

export interface DshAgentLike {
  id: string
  session?: {
    deriveMessages?(): readonly DshDerivMessageLike[]
    header?: {
      cwd?: string
      origin?: string
      parentSession?: string
    }
  }
  ctx: {
    on(event: string, listener: (...args: any[]) => any, options?: { prepend?: boolean }): () => void
  }
}

export interface DshToolExecution {
  agent?: DshAgentLike
  signal?: AbortSignal
}

export interface DshHostContextLike {
  on(event: string, listener: (...args: any[]) => any): () => void
  get?(name: string): any
  agents?: {
    roots(): Iterable<DshAgentLike>
  }
  tools?: {
    register(definition: Record<string, unknown>): (() => void) | void
  }
  systemPrompt?: {
    section(definition: { name: string; order: number; text: string | ((ctx: unknown) => string) }): (() => void) | void
  }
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

function isSubagent(agent: DshAgentLike | undefined): boolean {
  const header = agent?.session?.header
  if (!header) return false
  return header.origin === 'subagent' || Boolean(header.parentSession)
}

function agentCwd(agent: DshAgentLike | undefined): string | undefined {
  const cwd = agent?.session?.header?.cwd?.trim()
  return cwd || undefined
}

function isMnekoMessageSource(source: unknown): boolean {
  if (typeof source !== 'object' || source === null) return false
  const { kind, plugin } = source as { kind?: unknown; plugin?: unknown }
  return kind === MNEKO_PLUGIN_ID
    || kind === `plugin:${MNEKO_PLUGIN_ID}`
    || (kind === 'plugin' && plugin === MNEKO_PLUGIN_ID)
}

function createWakeMessage(text: string, form: 'wake-session' | 'wake-delta' = 'wake-session'): DshUserMessageLike {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: {
      kind: MNEKO_PLUGIN_ID,
      form,
    },
  }
}

function hasSuppliedWakeReminder(
  messages: readonly { role?: string; content?: readonly { type?: string; text?: string }[] }[],
): boolean {
  return messages.some(
    msg =>
      msg.role === 'user'
      && Array.isArray(msg.content)
      && msg.content.some(
        part =>
          typeof part?.text === 'string'
          && part.text.includes('<system-reminder>')
          && /You are awake\.\s*<\/system-reminder>/.test(part.text),
      ),
  )
}

function hasWake(messages: readonly DshDerivMessageLike[]): boolean {
  return messages.some(({ role, source }) =>
    role === 'user' && isMnekoMessageSource(source) && source?.form === 'wake-session',
  ) || hasSuppliedWakeReminder(messages)
}

function readingText(text: string, key: unknown, wake = false): string {
  if (!text || typeof key !== 'string' || !Object.hasOwn(capabilities.hints, key)) return text
  const hint = capabilities.hints[key as keyof typeof capabilities.hints]
    .replace('{zoom}', 'mneko_zoom(id)')
    .replace('{recall}', 'mneko_recall(query)')
  const end = 'You are awake.'
  if (wake && text.endsWith(end)) return text.slice(0, -end.length).trimEnd() + '\n' + hint + '\n' + end
  return text + '\n' + hint
}

// A host turn may issue several searches, including parallel calls.
interface ReadingTurn {
  turn: number
  turnId: string
  userQuestion: string
  used: boolean
}
const readingTurns = new WeakMap<DshAgentLike, ReadingTurn>()
interface WakeApiResponse {
  navigation?: string
  inject?: boolean
  text?: string
  mode?: string
  managedReadWrite?: boolean
  deliveredTasks?: unknown[]
}

export function attachMnekoAgentLifecycle(
  ctx: DshHostContextLike,
  runtime: MnekoRuntimeManager,
  config: MnekoPluginConfig,
): () => void {
  const disposers = new Map<DshAgentLike, () => void>()
  const installAgent = (agent: DshAgentLike): void => {
    if (!agent?.ctx || disposers.has(agent) || isSubagent(agent)) return
    let session = { awake: false, loading: false, managed: false }
    const stopEnd = agent.ctx.on('session/event', (origin: unknown, event: {type: string; data?: {turn?: number; reason?: {kind?: string}}}) => {
      if (origin !== agent.session || event.type !== 'turn/end') return
      const active = readingTurns.get(agent)
      if (!active || active.turn !== event.data?.turn) return
      readingTurns.delete(agent)
      if (!active.used || runtime.worker) return
      const id = agent.id
      const cwd = agentCwd(agent)
      return runtime.forTurn().then(ep => {
        if (!ep.online || !ep.apiUrl) return
        return callMnekoApi(ep, 'reading-end', {
          windowId: id, sessionId: id, cwd, agentKind: 'dsh',
          turnId: active.turnId, completed: event.data?.reason?.kind === 'completed',
        }, { caller: 'agent', timeoutMs: 4000 })
      }).catch(() => { /* an unconfirmed turn remains read-only */ })
    })
    const stopSessionStart = agent.ctx.on('agent/session-start', () => {
      session = { awake: false, loading: false, managed: false }
      readingTurns.delete(agent)
    })

    const stopPreStep = agent.ctx.on(
      'agent/pre-step',
      async (payload: DshPreStepPayload, next: () => Promise<DshPreStepDecision>): Promise<DshPreStepDecision> => {
        const decision = await next()
        if (decision.kind === 'reject' || payload.signal?.aborted) return decision
        if (payload.step !== 1) return decision
        if (decision.messages.length === 0) return decision
        const trackTurn = () => {
          if (runtime.worker || isSubagent(agent)) return
          const user = decision.messages.filter(m => m.role === 'user' && m.source?.kind === 'user').at(-1)
          if (!user) return
          const userQuestion = user.content.filter(p => p.type === 'text').map(p => p.text).join('\n')
          readingTurns.set(agent, {turn: payload.turn, turnId: user.id || randomUUID(), userQuestion, used: false})
        }
        trackTurn()
        const current = session
        if (current.loading || isSubagent(agent)) return decision
        if (!current.awake && (hasWake(decision.messages) || hasWake(agent.session?.deriveMessages?.() ?? []))) {
          current.awake = true
        }
        if (current.awake) {
          if (runtime.worker || !config.injectMemory) return decision
          current.loading = true
          try {
            const ep = await runtime.forTurn()
            if (!ep.online || !ep.apiUrl || (!current.managed && !ep.managedReadWrite) || payload.signal?.aborted || current !== session) return decision
            current.managed = true
            const cwd = agentCwd(agent)
            const delta = await callMnekoApi<WakeApiResponse>(
              ep,
              'reading-delta',
              {
                windowId: agent.id,
                sessionId: agent.id,
                ...(cwd ? { cwd } : {}),
                agentKind: 'dsh',
              },
              { caller: 'agent', timeoutMs: Math.min(1500, config.timeoutMs), signal: payload.signal },
            )
            if (payload.signal?.aborted || current !== session) return decision
            const text = delta.text?.trim()
            if (!delta.inject || !text) return decision
            return { ...decision, messages: [...decision.messages, createWakeMessage(text, 'wake-delta')] }
          } catch {
            return decision
          } finally {
            current.loading = false
          }
        }
        current.loading = true
        try {
          const ep = await runtime.forTurn()
          if (!ep.online || !ep.apiUrl || payload.signal?.aborted || current !== session) return decision
          if (ep.managedReadWrite) current.managed = true
          const cwd = agentCwd(agent)
          const wake = await callMnekoApi<WakeApiResponse>(
            ep,
            'wake',
            {
              windowId: agent.id,
              sessionId: agent.id,
              ...(cwd ? { cwd } : {}),
              agentKind: 'dsh',
              mode: 'session',
              ...(config.registerTools && !runtime.worker ? { navigation: true } : {}),
            },
            { caller: 'agent', timeoutMs: Math.min(2500, config.timeoutMs), signal: payload.signal },
          )
          if (payload.signal?.aborted || current !== session) return decision
          if (wake.managedReadWrite) current.managed = true
          current.awake = true
          // Older services may mix task receipts into the initial catalog.
          if ((wake.mode && wake.mode !== 'session' && wake.mode !== 'empty') || wake.deliveredTasks?.length) return decision
          const text = wake.text?.trim()
          if (!wake.inject || !text) return decision
          return { ...decision, messages: [...decision.messages, createWakeMessage(readingText(text, wake.navigation, true))] }
        } catch {
          return decision
        } finally {
          current.loading = false
        }
      },
      { prepend: true },
    )

    disposers.set(agent, () => {
      session = { awake: true, loading: false, managed: false }
      readingTurns.delete(agent)
      stopEnd()
      stopPreStep()
      stopSessionStart()
    })
  }

  const stopCreated = ctx.on('agent/created', (payload: { agent?: DshAgentLike }) => {
    if (payload?.agent) installAgent(payload.agent)
  })

  try {
    const agents = getOptionalService<DshHostContextLike['agents']>(ctx, 'agents')
    if (agents && typeof agents.roots === 'function') {
      for (const agent of agents.roots()) installAgent(agent)
    }
  } catch {}

  return () => {
    stopCreated()
    for (const stop of disposers.values()) stop()
    disposers.clear()
  }
}

const JSON_OBJECT_OUTPUT = { type: 'object', additionalProperties: true } as const

function renderToolResult(value: unknown, zoom = false): Array<{ type: 'text'; text: string }> {
  if (typeof value === 'string') return [{ type: 'text', text: value }]
  if (value && typeof value === 'object' && 'text' in value && typeof (value as { text?: unknown }).text === 'string') {
    const { text, navigation } = value as { text: string; navigation?: unknown }
    return [{ type: 'text', text: zoom ? readingText(text, navigation) : text }]
  }
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

// Keep old persisted calls executable. New calls let the daemon route from the current window.
function recallTarget(viewId?: string) {
  const ref = viewId?.trim()
  if (!ref) return {}
  return /^#?\d+$/.test(ref) ? { target: ref } : { viewId: ref }
}

export function registerMnekoTools(
  ctx: DshHostContextLike,
  runtime: MnekoRuntimeManager,
  config: MnekoPluginConfig,
): () => void {
  const tools = getOptionalService<DshHostContextLike['tools']>(ctx, 'tools')
  if (!tools || typeof tools.register !== 'function') return () => {}

  const unregisterFns: Array<() => void> = []
  const register = (def: Record<string, unknown>) => {
    const dispose = tools.register(def)
    if (typeof dispose === 'function') unregisterFns.push(dispose)
  }

  const callLocal = async (
    route: 'zoom' | 'recall',
    payload: Record<string, unknown>,
    exec: DshToolExecution,
  ): Promise<Record<string, unknown>> => {
    const ep = await runtime.ensureOnline()
    if (!ep.online || !ep.apiUrl) {
      if (runtime.worker) throw new Error('Mneko task connection is unavailable.')
      throw new Error('Local Mneko daemon is offline. Launch Mneko and retry.')
    }
    const cwd = agentCwd(exec.agent)
    const sessionId = exec.agent?.id
    const active = ep.managedReadWrite && exec.agent ? readingTurns.get(exec.agent) : undefined
    if (active) active.used = true
    return callMnekoApi<Record<string, unknown>>(
      ep,
      route,
      {
        ...(sessionId ? { windowId: sessionId, sessionId } : {}),
        ...(cwd ? { cwd } : {}),
        agentKind: 'dsh',
        ...(active ? { turnId: active.turnId, userQuestion: active.userQuestion } : {}),
        ...payload,
      },
      { caller: 'agent', timeoutMs: config.timeoutMs, signal: exec.signal },
    )
  }

  register({
    name: 'mneko_zoom',
    description: capabilities.zoom,
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', minLength: 1, description: capabilities.id },
      },
      required: ['id'],
    },
    output: { schema: JSON_OBJECT_OUTPUT, render: (_args: unknown, value: unknown) => renderToolResult(value, true) },
    execute: (args: { id: string }, exec: DshToolExecution) =>
      callLocal('zoom', { id: args.id, textOnly: true, ...(!runtime.worker ? { navigation: true } : {}) }, exec),
    presentCall: (args: { id: string }) => ({ card: 'generic', title: 'Open Mneko topic', kind: 'search', rawInput: args.id }),
    presentResult: () => ({ card: 'generic', title: 'Mneko view loaded' }),
  })

  register({
    name: 'mneko_recall',
    description: capabilities.recall,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, description: 'The full question in natural language, including its subject.' },
        scope: { type: 'string', description: 'all (default), current or absolute path.' },
        view: { type: 'string', description: 'Optional listed View ID (for example "3" or "#3") when filling a gap in that View.' },
      },
      required: ['query'],
    },
    output: { schema: JSON_OBJECT_OUTPUT, render: (_args: unknown, value: unknown) => renderToolResult(value) },
    execute: (args: { query: string; deep?: boolean; view?: string; viewId?: string; scope?: string }, exec: DshToolExecution) =>
      callLocal(
        'recall',
        {
          query: args.query,
          ...(args.scope ? { scope: args.scope } : {}),
          ...(args.deep === undefined ? {} : { deep: args.deep }),
          ...recallTarget(args.view ?? args.viewId),
        },
        exec,
      ),
    presentCall: (args: { query: string }) => ({ card: 'generic', title: 'Recall from Mneko', kind: 'search', rawInput: args.query }),
    presentResult: () => ({ card: 'generic', title: 'Mneko recall complete' }),
  })

  return () => {
    for (const stop of unregisterFns.reverse()) stop()
  }
}

export function registerMnekoRoutingGuidance(
  ctx: DshHostContextLike,
  config: MnekoPluginConfig,
): () => void {
  if (!config.routingGuidance) return () => {}
  const sp = getOptionalService<DshHostContextLike['systemPrompt']>(ctx, 'systemPrompt')
  if (!sp || typeof sp.section !== 'function') return () => {}

  const dispose = sp.section({
    name: 'mneko:routing',
    order: 150,
    text: [
      '## Mneko',
      capabilities.history,
      'Never inspect internal stores, credentials or session files.',
    ].join('\n'),
  })

  return typeof dispose === 'function' ? dispose : () => {}
}
