import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  MNEKO_EMBED_PROTOCOL,
  MNEKO_PLUGIN_ID,
  MNEKO_RPC_CHANNEL,
  MnekoRuntimeManager,
  apply,
  buildMnekoEmbedUrl,
  createMnekoRpcHandler,
  discoverLocalMneko,
  resolveMnekoConfig,
} from '../lib/index.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function startMockMnekod() {
  const calls = []
  const updates = []
  const token = 'test-token-123'
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks).toString('utf8')
    const body = raw ? JSON.parse(raw) : {}
    calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, caller: req.headers['x-mneko-caller'], body })

    if (req.method === 'GET' && req.url === '/api/v1/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, version: '0.3.0' }))
      return
    }
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'unauthorized' }))
      return
    }
    if (req.method === 'POST' && req.url === '/api/v1/wake') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(updates.shift() ?? {
        windowId: body.windowId,
        receiptId: 'rcpt-1',
        inject: true,
        mode: body.mode,
        text: '[MEM] Standing habit: keep answers concise.\n#0 Project Plan\nYou are awake.',
      }))
      return
    }
    if (req.method === 'POST' && req.url === '/api/v1/zoom') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ text: `#${body.id} Detailed memory body` }))
      return
    }
    if (req.method === 'POST' && req.url === '/api/v1/recall') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ text: `Recall answer for: ${body.query} (deep=${Boolean(body.deep)})` }))
      return
    }
    if (req.url === '/api/v1/invoke' || req.url.startsWith('/api/v1/workers')) {
      res.writeHead(req.url === '/api/v1/invoke' ? 202 : 200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ text: 'worker receipt', invokeRuntime: { private: true } }))
      return
    }
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  const url = `http://127.0.0.1:${addr.port}`
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-mneko-test-'))
  const runtimeFile = path.join(tmpDir, 'runtime.json')
  await fs.writeFile(
    runtimeFile,
    JSON.stringify({
      version: '0.3.0',
      embedProtocol: MNEKO_EMBED_PROTOCOL,
      pid: process.pid,
      url,
      appUrl: `${url}/app/`,
      token,
      userId: 'test-user',
    }),
  )

  return {
    url,
    token,
    runtimeFile,
    calls,
    updates,
    async close() {
      await new Promise(resolve => server.close(resolve))
      await fs.rm(tmpDir, { recursive: true, force: true })
    },
  }
}

test('buildMnekoEmbedUrl formats host, theme, userId, and hash token', () => {
  const embedUrl = buildMnekoEmbedUrl(
    { url: 'http://127.0.0.1:8091', appUrl: 'http://127.0.0.1:8091/app/', token: 'secret-tok', userId: 'u-1' },
    { host: 'dsh', theme: 'dark' },
  )
  assert.equal(embedUrl, 'http://127.0.0.1:8091/app/?host=dsh&theme=dark&userId=u-1#token=secret-tok')
})

test('discoverLocalMneko and RPC discover endpoint resolve live local daemon', async () => {
  const mock = await startMockMnekod()
  try {
    const ep = await discoverLocalMneko({ runtimeFile: mock.runtimeFile, theme: 'light' })
    assert.equal(ep.online, true)
    assert.equal(ep.version, '0.3.0')
    assert.equal(ep.apiUrl, mock.url)
    assert.equal(ep.embedUrl, `${mock.url}/app/?host=dsh&theme=light&userId=test-user#token=${mock.token}`)

    const mgr = new MnekoRuntimeManager(resolveMnekoConfig({ runtimeFile: mock.runtimeFile, autoStart: false }))
    const rpc = createMnekoRpcHandler(mgr)
    const res = await rpc('discover', { theme: 'dark' })
    assert.equal(res.ok, true)
    assert.equal(res.value.online, true)
    assert.match(res.value.embedUrl, /host=dsh&theme=dark/)
    mgr.dispose()
  } finally {
    await mock.close()
  }
})

test('apply wires RPC channel, agent pre-step OptMem wake injection, and thin proxy tools', async () => {
  const mock = await startMockMnekod()
  try {
    const rpcChannels = new Map()
    const registeredTools = new Map()
    const promptSections = []
    const rootListeners = new Map()

    const mockCtx = {
      on(event, fn) {
        const list = rootListeners.get(event) || []
        list.push(fn)
        rootListeners.set(event, list)
        return () => {}
      },
      effect(fn) {
        fn()
        return () => {}
      },
      get() { return undefined },
      inject(deps, cb) {
        cb(mockCtx)
      },
      connection: {
        rpc: {
          handle(channel, handler, options) {
            rpcChannels.set(channel, { handler, options })
            return () => {}
          },
        },
      },
      agents: { roots: () => [] },
      tools: {
        register(def) {
          registeredTools.set(def.name, def)
          return () => registeredTools.delete(def.name)
        },
      },
      systemPrompt: {
        section(sec) {
          promptSections.push(sec)
          return () => {}
        },
      },
    }

    apply(mockCtx, { runtimeFile: mock.runtimeFile, autoStart: false })

    // Verify RPC channel registered with loopback authority
    const rpcEntry = rpcChannels.get(MNEKO_RPC_CHANNEL)
    assert.ok(rpcEntry, 'expected /mneko-rpc handler')
    assert.equal(rpcEntry.options.authority, 'loopback')

    // Verify thin tools + routing prompt section registered
    assert.deepEqual([...registeredTools.keys()].sort(), ['mneko_invoke', 'mneko_recall', 'mneko_workers', 'mneko_zoom'])
    assert.equal(promptSections.length, 1)
    assert.equal(promptSections[0].name, 'mneko:routing')
    assert.doesNotMatch(promptSections[0].text, /mneko_(note|remember|forget)/)

    // Simulate a root DSH agent turn and verify wake injection + deduplication
    const agentEvents = new Map()
    const fakeAgent = {
      id: 'session-abc',
      session: { header: { cwd: '/tmp/project-x' } },
      ctx: {
        on(event, fn) {
          agentEvents.set(event, fn)
          return () => {}
        },
      },
    }
    for (const fn of rootListeners.get('agent/created') || []) fn({ agent: fakeAgent })
    const preStep = agentEvents.get('agent/pre-step')
    assert.equal(typeof preStep, 'function')

    const baseMessages = [{ id: 'm1', role: 'user', content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } }]
    const first = await preStep(
      { messages: baseMessages, turn: 1, step: 1, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: baseMessages }),
    )
    assert.equal(first.messages.length, 2)
    assert.equal(first.messages[1].source.kind, MNEKO_PLUGIN_ID)
    assert.match(first.messages[1].content[0].text, /You are awake\./)

    // Second turn with identical wake output should deduplicate cleanly
    const second = await preStep(
      { messages: baseMessages, turn: 2, step: 1, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: baseMessages }),
    )
    assert.equal(second.messages.length, 1)

    const update = '! #12 2026-12-12 集合: 16:30 (was: 14:00)'
    mock.updates.push(
      { inject: true, mode: 'correction', text: update, receiptId: 'change-1' },
      { inject: false, mode: 'noop', text: '' },
    )
    const question = [{ ...baseMessages[0], id: 'm3', content: [{ type: 'text', text: '几点去？' }] }]
    const enter = turn => preStep(
      { messages: question, turn, step: 1, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: question }),
    )
    const changed = await enter(3)
    assert.equal(changed.messages.length, 2)
    assert.equal(changed.messages[0].source.form, 'wake-turn')
    assert.equal(changed.messages[0].content[0].text, `<mneko-update>\n` + update + `\n</mneko-update>`)
    assert.equal(changed.messages[1], question[0])
    assert.equal((await enter(4)).messages, question)
    assert.equal(mock.calls.at(-1).body.lastReceiptId, 'change-1')
    assert.match(promptSections[0].text, /<mneko-update>/)

    fakeAgent.session.deriveMessages = () => [...first.messages, ...changed.messages]
    agentEvents.get('agent/session-start')()
    mock.updates.push({ inject: false, mode: 'noop' })
    assert.equal((await enter(5)).messages, question)
    assert.equal(mock.calls.at(-1).body.mode, 'turn')
    assert.equal(mock.calls.at(-1).body.lastReceiptId, 'change-1')
    fakeAgent.session.deriveMessages = () => question
    agentEvents.get('agent/session-start')()
    assert.equal((await enter(6)).messages[1].source.form, 'wake-session')
    assert.equal(mock.calls.at(-1).body.mode, 'session')
    assert.equal(mock.calls.at(-1).body.lastReceiptId, undefined)

    // Verify proxy tool forwards to local mnekod
    const zoom = registeredTools.get('mneko_zoom')
    const keys = ['0', '1', '0-1', '1.s1', '1.t1.s1']
    const opened = await Promise.all(keys.map(id => zoom.execute({ id }, { agent: fakeAgent })))
    assert.deepEqual(opened.map(res => res.text), keys.map(id => `#${id} Detailed memory body`))
    assert.deepEqual(mock.calls.filter(call => call.url === '/api/v1/zoom').map(call => call.body.id).sort(), [...keys].sort())
    const recall = registeredTools.get('mneko_recall')
    for (const viewId of ['0', '73', '#73', ' #73 ', 'view-real', undefined]) {
      await recall.execute({ query: 'third subtitle', deep: true, viewId }, { agent: fakeAgent })
      const { url, body } = mock.calls.at(-1)
      assert.equal(url, '/api/v1/recall')
      assert.equal(body.target, viewId === 'view-real' ? undefined : viewId?.trim())
      assert.equal(body.viewId, viewId === 'view-real' ? viewId : undefined)
      assert.equal(body.deep, true)
      assert.equal('scope' in body, false)
    }
    for (const scope of ['current', 'all', '/tmp/project-y']) {
      await recall.execute({ query: 'where was the draft?', scope }, { agent: fakeAgent })
      const { body } = mock.calls.at(-1)
      assert.equal(body.scope, scope)
      assert.equal(body.cwd, '/tmp/project-x')
    }
    const invoke = registeredTools.get('mneko_invoke')
    assert.deepEqual(Object.keys(invoke.parameters.properties).sort(), ['targetHost', 'task', 'viewRef'])
    await invoke.execute({ task: 'Check draft', viewRef: '#0', targetHost: 'desk', wait: true, profile: 'untrusted' }, { agent: fakeAgent })
    const call = mock.calls.at(-1)
    assert.equal(call.url, '/api/v1/invoke')
    assert.equal(call.body.windowId, fakeAgent.id)
    assert.equal(call.body.cwd, '/tmp/project-x')
    assert.equal(call.body.task, 'Check draft')
    assert.equal(call.body.profile, undefined)
    assert.equal('wait' in call.body, false)
    assert.equal(call.caller, 'agent')
    assert.equal(call.body.viewRef, '#0')
    assert.equal(call.body.targetHost, 'desk')
    await assert.rejects(invoke.execute({ task: 'Again' }, { agent: { session: { header: { origin: 'subagent' } } } }), /root DSH/)
    const status = await registeredTools.get('mneko_workers').execute({}, { agent: fakeAgent })
    assert.deepEqual(status, { text: 'worker receipt' })
    assert.equal(mock.calls.at(-1).method, 'GET')
    const scoped = '/api/v1/workers?cwd=' + encodeURIComponent(fakeAgent.session.header.cwd)
    assert.equal(mock.calls.at(-1).url, scoped)
    const workers = registeredTools.get('mneko_workers')
    await workers.execute({ taskId: 'task-1', topic: 'wrong' }, { agent: fakeAgent })
    assert.equal(mock.calls.at(-1).url, scoped + '&taskId=task-1')
    await workers.execute({ topic: '夜航&灯' }, { agent: fakeAgent })
    assert.ok(mock.calls.filter(call => !call.url.endsWith('/health')).every(call => call.caller === 'agent'))
    assert.equal(mock.calls.at(-1).url, scoped + '&topic=' + encodeURIComponent('夜航&灯'))
    await assert.rejects(workers.execute({}, { agent: { session: { header: { parentSession: 'parent' } } } }), /root DSH/)
    const old = process.env.MNEKO_NO_INVOKE
    try {
      process.env.MNEKO_NO_INVOKE = '1'
      registeredTools.clear()
      apply(mockCtx, { runtimeFile: mock.runtimeFile, autoStart: false })
      assert.deepEqual([...registeredTools.keys()].sort(), ['mneko_recall', 'mneko_zoom'])
      assert.doesNotMatch(promptSections.at(-1).text, /mneko_invoke/)
    } finally {
      if (old === undefined) delete process.env.MNEKO_NO_INVOKE
      else process.env.MNEKO_NO_INVOKE = old
    }
  } finally {
    await mock.close()
  }
})

test('built plugin bundle exposes zero Mneko server/UI source code', async () => {
  const [hostJs, clientJs] = await Promise.all([
    fs.readFile(path.join(ROOT, 'lib/index.js'), 'utf8'),
    fs.readFile(path.join(ROOT, 'lib/client.js'), 'utf8'),
  ])
  // Ensure client bundle uses DSH __ModuleLoader__ contract
  assert.match(clientJs, /^window\.__ModuleLoader__\.load\(\{\s*id:\s*"dsh-mneko"/)
  // Ensure zero Mneko internal UI or Go server symbols leaked into plugin bundles
  for (const forbidden of ['HorizonContinuousView', 'handleOptMemWake', 'PerchCapsule', 'hz-v12-root']) {
    assert.equal(hostJs.includes(forbidden), false, `unexpected Mneko internal symbol ${forbidden} in lib/index.js`)
    assert.equal(clientJs.includes(forbidden), false, `unexpected Mneko internal symbol ${forbidden} in lib/client.js`)
  }
})
