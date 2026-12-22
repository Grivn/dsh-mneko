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
  status?: 'idle' | 'running' | string
  followup?(message: DshUserMessageLike): void
  steer?(message: DshUserMessageLike): void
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

export interface DshCommandInvocation {
  agent: DshAgentLike
  rawInput: string
  signal: AbortSignal
}

export type DshCommandResult =
  | { kind: 'success'; text?: string }
  | { kind: 'error'; text: string }

export interface DshCommandDefinition {
  name: string
  description: string
  input?: { hint: string }
  handler(invocation: DshCommandInvocation): DshCommandResult | Promise<DshCommandResult>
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
  commands?: {
    register(definition: DshCommandDefinition): (() => void) | void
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
    route: 'zoom' | 'recall' | 'swarm',
    payload: Record<string, unknown>,
    exec: DshToolExecution,
    overrideTimeoutMs?: number,
  ): Promise<Record<string, unknown>> => {
    const ep = await runtime.ensureOnline()
    if (!ep.online || !ep.apiUrl) {
      if (runtime.worker) throw new Error('Mneko task connection is unavailable.')
      throw new Error('Local Mneko daemon is offline. Launch Mneko and retry.')
    }
    const cwd = agentCwd(exec.agent)
    const sessionId = exec.agent?.id
    const active = route !== 'swarm' && ep.managedReadWrite && exec.agent ? readingTurns.get(exec.agent) : undefined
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
      { caller: 'agent', timeoutMs: overrideTimeoutMs ?? config.timeoutMs, signal: exec.signal },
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

  if (!runtime.worker) {
    register({
      name: 'mneko_swarm',
      description:
        'Orchestrate Mneko native heterogeneous ACP swarms across installed coding agents (claude-agent-acp, codex-acp, dsh-acp, gemini-acp, antigravity-acp, opencode-acp, etc.). Each writer gets an isolated Git worktree, verifier members run automatically on a combined trial-merge checkout once after-dependencies settle, coordination uses a 0-LLM structured Blackboard delta, and merge integrates verified branches atomically without pushing.',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['profiles', 'list', 'status', 'init', 'spawn', 'publish', 'delta', 'wait', 'steer', 'merge', 'close'],
            description: 'Swarm operation to execute.',
          },
          swarmId: { type: 'string', description: 'Target swarm ID (optional for status/delta/wait/merge/close when only one active swarm exists in workspace).' },
          title: { type: 'string', description: 'Concise swarm title (for init or publish).' },
          goal: { type: 'string', description: 'High-level swarm objective (for init).' },
          viewRef: { type: 'string', description: 'Optional Mneko View anchor such as "#2" (for init).' },
          contract: { type: 'string', description: 'Shared interface contract, file ownership boundaries, and acceptance checks (for init).' },
          members: {
            type: 'array',
            description: 'Heterogeneous ACP workers to spawn (for init or spawn).',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'Unique lowercase member handle (e.g. "backend", "frontend", "verifier").' },
                role: { type: 'string', description: 'Member role: "writer" (default), "verifier", or "researcher".' },
                profile: { type: 'string', description: 'ACP profile ID from profiles action (e.g. "claude-agent-acp", "codex-acp", "dsh-acp", "gemini-acp").' },
                targetHost: { type: 'string', description: 'Optional paired cluster host name or deviceId for remote shared/read-only execution.' },
                mode: { type: 'string', enum: ['worktree', 'verify', 'read-only', 'shared'], description: 'Workspace isolation mode (defaults to "worktree" for writers and "verify" for verifiers).' },
                modelId: { type: 'string', description: 'Optional model override for the ACP profile.' },
                after: { type: 'array', items: { type: 'string' }, description: 'Upstream member names that must complete before this member auto-starts.' },
                inspect: { type: 'array', items: { type: 'string' }, description: 'Writer member names whose commits are combined in verify mode (defaults to after).' },
                brief: { type: 'string', description: 'Self-contained assignment brief for this member.' },
              },
              required: ['name', 'brief'],
            },
          },
          name: { type: 'string', description: 'Target member name (for steer, or single-member spawn).' },
          prompt: { type: 'string', description: 'Follow-up delta instructions (for steer) or body text (for publish).' },
          kind: { type: 'string', enum: ['contract', 'claim', 'delivery', 'verdict', 'decision'], description: 'Blackboard entry kind (for publish).' },
          status: { type: 'string', description: 'Optional status filter (for list) or verdict status (for publish).' },
          since: { type: 'number', description: 'Optional blackboard sequence cursor override (for delta or wait).' },
          timeoutMs: { type: 'number', description: 'Event-driven wait timeout in milliseconds (default 30000, max 120000, for wait).' },
          memberNames: { type: 'array', items: { type: 'string' }, description: 'Optional subset of writer member names to merge (for merge).' },
          squash: { type: 'boolean', description: 'Squash commits per writer branch when merging (default false).' },
          force: { type: 'boolean', description: 'Force merge even if a verifier requested changes (default false).' },
          reason: { type: 'string', description: 'Optional closing reason (for close).' },
        },
        required: ['action'],
      },
      output: { schema: JSON_OBJECT_OUTPUT, render: (_args: unknown, value: unknown) => renderToolResult(value) },
      execute: async (args: Record<string, unknown>, exec: DshToolExecution) => {
        if (isSubagent(exec.agent)) {
          throw new Error('mneko_swarm orchestration is reserved for the root coordinator session.')
        }
        const action = String(args.action || '').trim().toLowerCase()
        let timeoutMs = Math.max(config.timeoutMs, 45000)
        if (action === 'wait') {
          const rawWait = typeof args.timeoutMs === 'number' && Number.isFinite(args.timeoutMs) ? args.timeoutMs : 30000
          const clamped = Math.min(Math.max(rawWait, 1000), 120000)
          timeoutMs = clamped + 15000
        }
        return callLocal('swarm', args, exec, timeoutMs)
      },
      presentCall: (args: { action?: string; title?: string; swarmId?: string; name?: string }) => ({
        card: 'generic',
        title: `Mneko Swarm · ${args.action || 'status'}`,
        kind: 'execute',
        rawInput: [args.swarmId, args.name, args.title].filter(Boolean).join(' · ') || args.action || 'swarm',
      }),
      presentResult: () => ({ card: 'generic', title: 'Mneko Swarm updated' }),
    })
  }

  return () => {
    for (const stop of unregisterFns.reverse()) stop()
  }
}

function buildCoordinatorSwarmKickoffPrompt(goal: string, profilesSummary: string): string {
  return [
    `User invoked /mneko-swarm with goal:`,
    goal,
    '',
    'Act directly as the Foreground Coordinator in this conversation using the `mneko_swarm` tool:',
    '1. Decompose the goal into parallel writer scopes with disjoint file ownership where possible, plus a downstream `verifier` (`role: "verifier", mode: "verify", after: [...]`) assigned to a strong review/test ACP profile.',
    '2. Call `mneko_swarm` (`action: "init"`) with a concise `title`, `goal`, shared `contract` (interfaces, file boundaries, acceptance tests), and initial `members` (or follow with `action: "spawn"`).',
    '3. Wait event-driven via `mneko_swarm` (`action: "wait"`, `timeoutMs: 45000`) — never spin in shell sleep loops. Surface any pending tool permissions to the user.',
    '4. If the verifier reports `CHANGES_REQUESTED` or `CONFLICT`, steer the responsible writer via `action: "steer"` and wait again.',
    '5. Once settled and verified (`readyToMerge: true`), run `action: "merge"` (never push to remote unless explicitly asked), run `action: "close"`, and report a concise synthesis.',
    '',
    profilesSummary ? `Current host ACP profiles:\n${profilesSummary}` : '',
  ].filter(Boolean).join('\n')
}

export function registerMnekoCommands(
  ctx: DshHostContextLike,
  runtime: MnekoRuntimeManager,
  config: MnekoPluginConfig,
): () => void {
  if (runtime.worker) return () => {}
  const commands = getOptionalService<DshHostContextLike['commands']>(ctx, 'commands')
  if (!commands || typeof commands.register !== 'function') return () => {}

  const dispose = commands.register({
    name: 'mneko-swarm',
    description: '启动或管理 Mneko 原生跨异构 ACP 编队（Claude / Codex / DSH / Gemini 等多智能体协同）',
    input: {
      hint: '[status | profiles | merge [swarmId] | close [swarmId] | <编队目标>]',
    },
    handler: async (invocation: DshCommandInvocation): Promise<DshCommandResult> => {
      const ep = await runtime.ensureOnline()
      if (!ep.online || !ep.apiUrl) {
        return {
          kind: 'error',
          text: '本机 Mneko 守护进程未就绪。请先在右侧栏 Mneko 面板安装或启动运行时后重试。',
        }
      }
      const cwd = agentCwd(invocation.agent)
      const sessionId = invocation.agent?.id
      const basePayload = {
        ...(sessionId ? { windowId: sessionId, sessionId } : {}),
        ...(cwd ? { cwd } : {}),
        agentKind: 'dsh',
      }
      const raw = (invocation.rawInput || '').trim()
      const spaceIdx = raw.search(/\s/u)
      const verb = (spaceIdx < 0 ? raw : raw.slice(0, spaceIdx)).toLowerCase()
      const rest = spaceIdx < 0 ? '' : raw.slice(spaceIdx).trim()

      try {
        if (raw === '' || verb === 'status' || verb === 'list') {
          if (verb === 'status' && rest) {
            const st = await callMnekoApi<{ text?: string }>(
              ep,
              'swarm',
              { ...basePayload, action: 'status', swarmId: rest },
              { caller: 'agent', timeoutMs: Math.max(config.timeoutMs, 15000), signal: invocation.signal },
            )
            return { kind: 'success', text: st.text || 'Swarm status loaded.' }
          }
          const [prof, list] = await Promise.all([
            callMnekoApi<{ text?: string }>(
              ep,
              'swarm',
              { ...basePayload, action: 'profiles' },
              { caller: 'agent', timeoutMs: Math.max(config.timeoutMs, 15000), signal: invocation.signal },
            ),
            callMnekoApi<{ text?: string }>(
              ep,
              'swarm',
              { ...basePayload, action: 'list' },
              { caller: 'agent', timeoutMs: Math.max(config.timeoutMs, 15000), signal: invocation.signal },
            ),
          ])
          return {
            kind: 'success',
            text: [
              prof.text?.trim(),
              '',
              list.text?.trim(),
              '',
              '用法：/mneko-swarm <编队任务目标> | /mneko-swarm profiles | /mneko-swarm status [swarmId] | /mneko-swarm merge [swarmId] | /mneko-swarm close [swarmId]',
            ].filter(Boolean).join('\n'),
          }
        }

        if (verb === 'profiles' && !rest) {
          const prof = await callMnekoApi<{ text?: string }>(
            ep,
            'swarm',
            { ...basePayload, action: 'profiles' },
            { caller: 'agent', timeoutMs: Math.max(config.timeoutMs, 15000), signal: invocation.signal },
          )
          return { kind: 'success', text: prof.text || 'No ACP profiles found.' }
        }

        if (verb === 'merge' && (!rest || /^swarm-[a-z0-9_-]+$/i.test(rest))) {
          const merged = await callMnekoApi<{ ok?: boolean; text?: string; error?: string }>(
            ep,
            'swarm',
            { ...basePayload, action: 'merge', ...(rest ? { swarmId: rest } : {}) },
            { caller: 'agent', timeoutMs: 45000, signal: invocation.signal },
          )
          if (merged.ok === false) {
            return { kind: 'error', text: merged.error || merged.text || '合并冲突，工作区已回滚。' }
          }
          return { kind: 'success', text: merged.text || '已完成编队分支合并。' }
        }

        if (verb === 'close' && (!rest || /^swarm-[a-z0-9_-]+$/i.test(rest))) {
          const closed = await callMnekoApi<{ text?: string }>(
            ep,
            'swarm',
            { ...basePayload, action: 'close', ...(rest ? { swarmId: rest } : {}) },
            { caller: 'agent', timeoutMs: 30000, signal: invocation.signal },
          )
          return { kind: 'success', text: closed.text || '已结束编队。' }
        }

        const prof = await callMnekoApi<{ text?: string }>(
          ep,
          'swarm',
          { ...basePayload, action: 'profiles' },
          { caller: 'agent', timeoutMs: Math.min(config.timeoutMs, 8000), signal: invocation.signal },
        ).catch(() => ({ text: '' }))

        const kickoffMessage: DshUserMessageLike = {
          id: randomUUID(),
          role: 'user',
          source: { kind: 'user' },
          content: [{ type: 'text', text: buildCoordinatorSwarmKickoffPrompt(raw, prof.text || '') }],
        }
        if (invocation.agent.status === 'running' && typeof invocation.agent.steer === 'function') {
          invocation.agent.steer(kickoffMessage)
        } else if (typeof invocation.agent.followup === 'function') {
          invocation.agent.followup(kickoffMessage)
        } else {
          return {
            kind: 'error',
            text: '当前宿主会话不支持自动派发协调回合，请直接在对话中要求助手调用 mneko_swarm 工具。',
          }
        }
        return {
          kind: 'success',
          text: `已启动 /mneko-swarm 异构 ACP 编队：${raw}`,
        }
      } catch (err) {
        return {
          kind: 'error',
          text: err instanceof Error ? err.message : String(err),
        }
      }
    },
  })

  return typeof dispose === 'function' ? dispose : () => {}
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
