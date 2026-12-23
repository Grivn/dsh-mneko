import assert from 'node:assert/strict'
import test from 'node:test'
import { DshMnekoLlmBridge } from '../lib/index.js'

test('DshMnekoLlmBridge follows DSH default model dynamically, translates tools + replayState, and enforces Bearer token', async () => {
  let activeSelection = { provider: 'anthropic-oauth', model: 'claude-sonnet-4-5' }
  const observedCalls = []

  const mockLlm = {
    listProviders() {
      return [
        { id: 'anthropic-oauth', name: 'Anthropic (OAuth)' },
        { id: 'deepseek-official', name: 'DeepSeek' },
      ]
    },
    async listModels(provider) {
      if (provider === 'anthropic-oauth') return [{ id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' }]
      return [{ id: 'deepseek-chat', name: 'DeepSeek V3' }]
    },
    async prepareCall(config, _signal, configure) {
      const isDeepSeek = config.provider.startsWith('deepseek')
      const modelInfo = {
        provider: config.provider,
        id: config.model,
        name: config.model,
        defaultMaxTokens: 4096,
        reasoning: {
          efforts: isDeepSeek ? [{ id: 'off' }, { id: 'low' }, { id: 'high' }] : [{ id: 'low' }, { id: 'high' }],
          defaultEffort: 'high',
        },
      }
      const { provider, model, ...controls } = config
      const next = configure ? configure(structuredClone(controls), modelInfo) : controls
      const resolvedConfig = {
        provider,
        model,
        ...(next.temperature !== undefined ? { temperature: next.temperature } : {}),
        ...(next.stop !== undefined ? { stop: [...next.stop] } : {}),
        maxTokens: next.maxTokens ?? modelInfo.defaultMaxTokens,
        reasoningEffort: next.reasoningEffort ?? modelInfo.reasoning.defaultEffort,
      }
      return {
        config: resolvedConfig,
        async *stream(options) {
          if (
            options.provider !== resolvedConfig.provider ||
            options.model !== resolvedConfig.model ||
            options.reasoningEffort !== resolvedConfig.reasoningEffort ||
            options.temperature !== resolvedConfig.temperature ||
            options.maxTokens !== resolvedConfig.maxTokens ||
            JSON.stringify(options.stop) !== JSON.stringify(resolvedConfig.stop)
          ) {
            const err = new Error('prepared LLM call config changed before adapter dispatch')
            err.code = 'INVALID_PREPARED_CALL'
            throw err
          }
          observedCalls.push(options)
          const hasToolResult = options.messages.some(m => m.role === 'tool')
          if (options.tools?.length && !hasToolResult) {
            yield { type: 'reasoning-delta', index: 0, text: 'internal reasoning signature' }
            yield { type: 'block-end', index: 0, block: { type: 'reasoning', text: 'internal reasoning signature' } }
            yield {
              type: 'block-end',
              index: 1,
              block: { type: 'tool-call', id: 'call_sql_1', name: 'log_search', arguments: '{"query":"mneko"}' },
            }
            yield { type: 'usage', usage: { inputTokens: 100, cacheReadTokens: 40, outputTokens: 25 } }
            yield { type: 'finish', reason: { kind: 'tool-calls' }, replayState: { response: { sig: 'opaque-sig-1' } } }
            return
          }
          yield { type: 'text-delta', index: 0, text: '{"topic":"Mneko","answer":"ok"}' }
          yield { type: 'block-end', index: 0, block: { type: 'text', text: '{"topic":"Mneko","answer":"ok"}' } }
          yield { type: 'usage', usage: { inputTokens: 80, cacheReadTokens: 20, outputTokens: 15 } }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
    async *stream() {
      throw new Error('should dispatch through prepareCall')
    },
  }

  const bridge = new DshMnekoLlmBridge({
    getLlm: () => mockLlm,
    getDefaultModel: () => ({ currentSelection: () => activeSelection }),
  })

  try {
    const baseUrl = await bridge.ensureStarted()
    assert.ok(baseUrl && baseUrl.startsWith('http://127.0.0.1:'), `unexpected bridge URL ${baseUrl}`)

    // 1. Unauthorized requests must fail with 401
    const unauth = await fetch(`${baseUrl}/models`)
    assert.equal(unauth.status, 401)

    // 2. /v1/models lists dsh-default and provider/model entries
    const modelsRes = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${bridge.authToken}` },
    })
    assert.equal(modelsRes.status, 200)
    const modelsJson = await modelsRes.json()
    assert.equal(modelsJson.data[0].id, 'dsh-default')
    assert.equal(modelsJson.data[0].owned_by, 'anthropic-oauth')

    // 3. Turn 1 with tools -> emits OpenAI tool_calls & selects lightest effort ('low') automatically
    const turn1Res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.authToken}`,
      },
      body: JSON.stringify({
        model: 'dsh-default',
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'Search history.' },
          { role: 'user', content: 'What is Mneko?' },
        ],
        tools: [
          {
            type: 'function',
            function: {
              name: 'log_search',
              description: 'FTS search',
              parameters: { type: 'object', properties: { query: { type: 'string' } } },
            },
          },
        ],
      }),
    })
    assert.equal(turn1Res.status, 200)
    const turn1 = await turn1Res.json()
    assert.equal(turn1.choices[0].finish_reason, 'tool_calls')
    assert.equal(turn1.choices[0].message.tool_calls[0].id, 'call_sql_1')
    assert.equal(turn1.choices[0].message.tool_calls[0].function.name, 'log_search')
    assert.equal(turn1.usage.prompt_tokens, 140)
    assert.equal(turn1.usage.prompt_tokens_details.cached_tokens, 40)
    assert.equal(observedCalls[0].provider, 'anthropic-oauth')
    assert.equal(observedCalls[0].model, 'claude-sonnet-4-5')
    assert.equal(observedCalls[0].reasoningEffort, 'low')
    assert.match(observedCalls[0].system, /valid JSON object/)

    // 4. Turn 2 sends back OpenAI assistant(tool_calls) + tool result -> bridge restores ReasoningBlock + replayState!
    const turn2Res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.authToken}`,
      },
      body: JSON.stringify({
        model: 'dsh-default',
        messages: [
          { role: 'system', content: 'Search history.' },
          { role: 'user', content: 'What is Mneko?' },
          turn1.choices[0].message,
          { role: 'tool', tool_call_id: 'call_sql_1', content: '[{"snippet":"Mneko memory"}]' },
        ],
      }),
    })
    assert.equal(turn2Res.status, 200)
    const turn2 = await turn2Res.json()
    assert.equal(turn2.choices[0].message.content, '{"topic":"Mneko","answer":"ok"}')
    const replayedAssistant = observedCalls[1].messages.find(m => m.role === 'assistant')
    assert.equal(replayedAssistant.content[0].type, 'reasoning')
    assert.deepEqual(replayedAssistant.source.replayState, { response: { sig: 'opaque-sig-1' } })

    // 5. Dynamic DSH default model switch takes effect immediately on next dsh-default call
    activeSelection = { provider: 'deepseek-official', model: 'deepseek-chat' }
    const turn3Res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridge.authToken}`,
      },
      body: JSON.stringify({
        model: 'dsh-default',
        temperature: 0,
        stop: ['</end>'],
        messages: [{ role: 'user', content: 'Ping' }],
      }),
    })
    assert.equal(turn3Res.status, 200)
    assert.equal(observedCalls[2].provider, 'deepseek-official')
    assert.equal(observedCalls[2].model, 'deepseek-chat')
    assert.equal(observedCalls[2].reasoningEffort, 'off')
    assert.equal(observedCalls[2].temperature, 0)
    assert.deepEqual(observedCalls[2].stop, ['</end>'])
  } finally {
    bridge.dispose()
  }
})
