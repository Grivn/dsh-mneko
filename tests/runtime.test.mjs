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

async function startMockMnekod(managedReadWrite = false) {
  const calls = []
  const updates = []
  const deltas = []
  const model = { canSetupDeepSeek: true, llmReady: false }
  const token = 'test-token-123'
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks).toString('utf8')
    const body = raw ? JSON.parse(raw) : {}
    calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, caller: req.headers['x-mneko-caller'], body })

    if (req.method === 'GET' && req.url === '/api/v1/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, version: '0.3.0', managedReadWrite }))
      return
    }
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'unauthorized' }))
      return
    }
    if (req.method === 'POST' && req.url === '/api/v1/state?projection=ui') {
      const graph = { focusThreads: [{ title:'first' }], ambientThreads: [{ title:'second' }], restingThreads: [{ title:'third' }] }
      res.end(JSON.stringify({
        token, rawPrompts:['do not forward'], invokeRuntime:{tasks:['hidden']},
        viewDeck:[
          {id:'a',seq:51,workspace:tmpDir,briefTitle:'Title',customTitle:'My title',briefSubtitle:'Summary',
           livingView:{viewGraph:graph},rawPrompt:'hidden',updatedAt:'2026-10-21T05:00:00Z'},
          {id:'b',seq:3,seqAssigned:false,workspace:path.join(tmpDir,'child'),briefTitle:'Other',
           livingView:{viewGraph:{...graph,allThreads:[{title:'one'},{title:'  '}]}}},
          {id:'c',seq:5,lifecycleTier:'archived',workspace:tmpDir,briefTitle:'Removed'},
        ],
      }))
      return
    }
    if (req.method === 'GET' && req.url === '/api/v1/state') {
      res.end(JSON.stringify(model))
      return
    }
    if (req.method === 'POST' && req.url === '/api/v1/sources') {
      if (body.llmApiKey === 'secret-invalid') {
        res.writeHead(400)
        res.end(JSON.stringify({ error: 'error secret-invalid' }))
        return
      }
      model.llmReady = true
      model.canSetupDeepSeek = false
      res.end(JSON.stringify({snapshot:model}))
      return
    }
    if (req.method === 'POST' && req.url === '/api/v1/wake') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(updates.shift() ?? {
        windowId: body.windowId,
        receiptId: 'rcpt-1',
        inject: true,
        mode: body.mode,
        ...(body.navigation ? { navigation: 'open' } : {}),
        text: '[MEM] Standing habit: keep answers concise.\n#0 Project Plan\nYou are awake.',
      }))
      return
    }
    if (req.method === 'POST' && req.url === '/api/v1/reading-delta' && managedReadWrite) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(deltas.shift() ?? {
        windowId: body.windowId,
        inject: false,
        mode: 'noop',
        text: '',
      }))
      return
    }
    if (req.method === 'POST' && req.url === '/api/v1/reading-end' && managedReadWrite) {
      res.end(JSON.stringify({ ok: true }))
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
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'not found' }))
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  const url = `http://127.0.0.1:${addr.port}`
  const tmpDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-mneko-test-')))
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
    deltas,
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

test('DSH credential is opt-in, host-only, origin-bound and not returned in RPC or errors', async () => {
  const mock = await startMockMnekod()
  const mgr = new MnekoRuntimeManager(resolveMnekoConfig({ runtimeFile: mock.runtimeFile, autoStart: false }))
  let resolved = 0
  const rpc = createMnekoRpcHandler(mgr, () => ({
    describe: async name => ({ configured: name === 'DEEPSEEK_API_KEY' }),
    resolve: async name => {
      assert.equal(name,'DEEPSEEK_API_KEY')
      return {value: ++resolved === 1 ? 'secret-invalid' : 'secret-valid'}
    },
  }))
  try {
    assert.deepEqual(await rpc('model-offer',{}),{ok:true,value:true})
    assert.equal((await rpc('use-deepseek',{})).ok,false)
    assert.equal(resolved,0)
    const error = await rpc('use-deepseek',{confirmed:true})
    assert.equal(error.ok,false)
    assert.doesNotMatch(JSON.stringify(error),/secret-/)
    assert.deepEqual(await rpc('use-deepseek',{confirmed:true,url:'https://invalid.example',name:'OTHER'}),{ok:true,value:true})
    const saves = mock.calls.filter(x=>x.url.endsWith('/sources'))
    assert.equal(saves.length,2)
    assert.deepEqual(saves[1].body,{action:'setup_deepseek',llmApiKey:'secret-valid',userId:'test-user'})
    assert.equal((await rpc('use-deepseek',{confirmed:true})).ok,false)
    assert.equal(resolved,2)
    for (const unsafe of [{apiUrl:'https://example.invalid'},{apiUrl:mock.url,token:''},{apiUrl:mock.url,binding:{}}]) {
      const runtime = {worker:unsafe.binding,discover:async()=>({online:true,token:'token',...unsafe})}
      const refused = createMnekoRpcHandler(runtime,()=>{resolved++;return {}})
      assert.equal((await refused('use-deepseek',{confirmed:true})).ok,false)
      assert.equal(resolved,2)
    }
  } finally {mgr.dispose();await mock.close()}
})

test('root pre-step and concurrent profiles share one service that survives plugin disposal', {skip:process.platform==='win32'}, async () => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'dsh mneko companion '))
  const binaryPath=path.join(dir,'mnekod')
  const runtimeFile=path.join(dir,'runtime.json')
  const counter=path.join(dir,'launched')
  const testServer = `
    const fs=require('node:fs'),http=require('node:http')
    const args=process.argv.slice(2)
    if(args.includes('-exit-on-stdin-eof'))process.exit(2)
    fs.appendFileSync('launched','x')
    const s=http.createServer((req,res)=>{
      res.end(JSON.stringify(req.url.endsWith('/wake')?{inject:true,text:'ready',mode:'session'}:{ok:true}))
    })
    s.listen(0,'127.0.0.1',()=>fs.writeFileSync(args[args.indexOf('-runtime-file')+1],JSON.stringify({url:'http://127.0.0.1:'+s.address().port,pid:process.pid})))
    setTimeout(()=>process.exit(0),10000).unref()
  `
  await fs.writeFile(binaryPath,'#!'+process.execPath+'\n'+testServer,{mode:0o700})
  const cfg=resolveMnekoConfig({runtimeFile,binaryPath})
  const peer=new MnekoRuntimeManager(cfg)
  const hooks=new Map(),cleanups=[]
  const agent={id:'fresh',session:{header:{cwd:dir}},ctx:{on(event,fn){hooks.set(event,fn);return ()=>hooks.delete(event)}}}
  const ctx={get(){},on(){return ()=>{}},effect(fn){cleanups.push(fn())},agents:{roots:()=>[agent]}}
  try {
    const optOut=new MnekoRuntimeManager({...cfg,autoStart:false})
    assert.equal((await optOut.forTurn()).online,false)
    assert.equal((await optOut.status()).canAutoStart,true)
    await assert.rejects(fs.stat(counter),{code:'ENOENT'})
    optOut.dispose()
    apply(ctx,cfg)
    const messages=[{id:'one',role:'user',source:{kind:'user'},content:[{type:'text',text:'hello'}]}]
    const [turn,other]=await Promise.all([
      hooks.get('agent/pre-step')({step:1,turn:1,messages},async()=>({kind:'enter',messages})),
      peer.ensureOnline(),
    ])
    assert.equal(turn.messages[1].source.form,'wake-session')
    assert.equal(other.online,true)
    assert.equal(await fs.readFile(counter,'utf8'),'x')
    for(const cleanup of cleanups.splice(0).reverse())cleanup?.()
    assert.equal((await peer.discover()).online,true)
    assert.equal((await peer.ensureOnline()).apiUrl,other.apiUrl)
  } finally {
    for(const cleanup of cleanups.reverse())cleanup?.()
    peer.dispose()
    const info=JSON.parse(await fs.readFile(runtimeFile,'utf8').catch(()=>'{}'))
    if(info.pid>1)try{process.kill(info.pid,'SIGTERM')}catch{}
    await fs.rm(dir,{recursive:true,force:true})
  }
})

test('apply wires RPC channel, agent pre-step wake injection, and thin proxy tools', async () => {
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
    assert.deepEqual([...registeredTools.keys()].sort(), ['mneko_recall', 'mneko_zoom'])
    assert.equal(promptSections.length, 1)
    assert.equal(promptSections[0].name, 'mneko:routing')
    assert.doesNotMatch(promptSections[0].text, /mneko_(note|remember|forget|workers|invoke)|delegate|permit/i)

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
    assert.match(first.messages[1].content[0].text, /\[mneko_zoom\(id\) · open a listed ID\]\nYou are awake\.$/)
    assert.doesNotMatch(first.messages[1].content[0].text, /recall/)

    const enter = turn => preStep(
      { messages: baseMessages, turn, step: 1, signal: new AbortController().signal },
      async () => ({ kind: 'enter', messages: baseMessages }),
    )
    const wakeCount = () => mock.calls.filter(c => c.url.endsWith('/wake')).length
    assert.equal((await enter(2)).messages, baseMessages)
    fakeAgent.session.deriveMessages = () => first.messages
    agentEvents.get('agent/session-start')()
    assert.equal((await enter(3)).messages, baseMessages)
    assert.equal(wakeCount(), 1)
    fakeAgent.session.deriveMessages = () => baseMessages
    for (const legacy of [
      { mode:'task', text:'task receipt' },
      { mode:'session', deliveredTasks:['wrk:1'], text:'receipt and catalog' },
    ]) {
      agentEvents.get('agent/session-start')()
      mock.updates.push({ ...legacy, inject:true })
      assert.equal((await enter(1)).messages, baseMessages)
      assert.equal((await enter(2)).messages, baseMessages)
    }
    agentEvents.get('agent/session-start')()
    assert.equal((await enter(1)).messages[1].source.form, 'wake-session')
    assert.equal(wakeCount(), 4)
    assert.equal(mock.calls.at(-1).body.mode, 'session')
    assert.equal(mock.calls.at(-1).body.lastReceiptId, undefined)

    agentEvents.get('agent/session-start')()
    mock.updates.push({ mode:'empty', inject:true, navigation:'history', text:'No Views yet.\nYou are awake.' })
    const empty = await enter(1)
    assert.match(empty.messages[1].content[0].text, /mneko_recall\(query\).*\nYou are awake\.$/)
    assert.equal((await enter(2)).messages, baseMessages)
    agentEvents.get('agent/session-start')()
    mock.updates.push({ mode:'empty', inject:false, navigation:'history', text:'No Views yet.' })
    assert.equal((await enter(1)).messages, baseMessages)

    // Verify proxy tool forwards to local mnekod
    const zoom = registeredTools.get('mneko_zoom')
    const contract = JSON.parse(await fs.readFile(new URL('../src/agent-capabilities.json', import.meta.url), 'utf8'))
    assert.ok(promptSections[0].text.includes(contract.history))
    assert.doesNotMatch(promptSections[0].text, /before searching|start with|ask if|use .* first|mneko_(zoom|recall)/i)
    assert.equal(zoom.description, contract.zoom)
    const display = (navigation) => zoom.output.render({}, {text:'verbatim', navigation})[0].text
    assert.equal(display(undefined),'verbatim')
    assert.equal(display('__proto__'),'verbatim')
    assert.match(display('open'), /^verbatim\n\[mneko_zoom/)
    assert.doesNotMatch(display('page'),/recall/)
    assert.match(display('page'),/page ID/)
    assert.equal(display('detail'), 'verbatim\n[mneko_zoom(id) · details]')
    for (const key of ['open', 'detail', 'page']) assert.doesNotMatch(display(key), /recall/)
    assert.equal(display('history'), 'verbatim\n[mneko_recall(query) · search conversation history]')
    assert.equal(zoom.parameters.properties.id.description, contract.id)
    assert.match(contract.id, /exact ID.*page suffix/i)
    const keys = ['0', '1', '0-1', '@', '@work', '1.t2-16', '1.t33', '1.t2.e1-8', '1.s1', '1.t1.s1', '1.t1.s1.p2']
    const opened = await Promise.all(keys.map(id => zoom.execute({ id }, { agent: fakeAgent })))
    assert.ok(mock.calls.filter(call => call.url === '/api/v1/zoom').every(call => call.body.textOnly === true && call.body.navigation === true))
    assert.deepEqual(opened.map(res => res.text), keys.map(id => `#${id} Detailed memory body`))
    assert.deepEqual(mock.calls.filter(call => call.url === '/api/v1/zoom').map(call => call.body.id).sort(), [...keys].sort())
    const recall = registeredTools.get('mneko_recall')
    assert.deepEqual(Object.keys(recall.parameters.properties).sort(), ['query', 'scope', 'view'])
    assert.deepEqual(recall.parameters.required, ['query'])
    assert.equal(recall.description, contract.recall)
    assert.equal(recall.output.render({}, {text:'result', navigation:'history'})[0].text,'result')
    assert.doesNotMatch(recall.description, /Views|multiple steps|supporting evidence/)
    assert.match(recall.description, /authorized conversation history/)
    assert.doesNotMatch(recall.description, /after using|before searching|rephras|parallel/i)
    const questions = ['When was the test approved?', 'When was the test run?']
    const before = mock.calls.length
    await Promise.all(questions.map(question => recall.execute({ query: question, scope: 'current' }, { agent: fakeAgent })))
    const requests = mock.calls.slice(before).filter(c => c.url === '/api/v1/recall').map(c => c.body)
    assert.deepEqual(requests.map(r => r.query).sort(), [...questions].sort())
    assert.ok(requests.every(r => r.scope === 'current' && r.windowId === fakeAgent.id && !('deep' in r) && !('target' in r) && !('attention' in r)))
    for (const view of ['0', '73', '#73', ' #73 ', 'view-real', undefined]) {
      await recall.execute({ query: 'third subtitle', deep: true, view }, { agent: fakeAgent })
      const { url, body } = mock.calls.at(-1)
      assert.equal(url, '/api/v1/recall')
      assert.equal(body.target, view === 'view-real' ? undefined : view?.trim())
      assert.equal(body.viewId, view === 'view-real' ? view : undefined)
      assert.equal(body.deep, true)
      assert.equal('scope' in body, false)
      assert.equal('attention' in body, false)
    }
    for (const scope of ['current', 'all', '/tmp/project-y']) {
      await recall.execute({ query: 'where was the draft?', scope }, { agent: fakeAgent })
      const { body } = mock.calls.at(-1)
      assert.equal(body.scope, scope)
      assert.equal(body.cwd, '/tmp/project-x')
    }
    assert.equal(mock.calls.some(c => /\/(invoke|workers|permit|tasks)\b/.test(c.url)), false)
    const old = process.env.MNEKO_NO_INVOKE
    try {
      process.env.MNEKO_NO_INVOKE = '1'
      registeredTools.clear()
      apply(mockCtx, { runtimeFile: mock.runtimeFile, autoStart: false })
      assert.deepEqual([...registeredTools.keys()].sort(), ['mneko_recall', 'mneko_zoom'])
      assert.doesNotMatch(promptSections.at(-1).text, /mneko_invoke/)
      apply(mockCtx, { runtimeFile: mock.runtimeFile, registerTools: false, autoStart: false })
      assert.doesNotMatch(promptSections.at(-1).text, /mneko_(zoom|invoke|workers|recall)/)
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
  for (const forbidden of ['HorizonContinuousView', 'PerchCapsule', 'hz-v12-root']) {
    assert.equal(hostJs.includes(forbidden), false, `unexpected Mneko internal symbol ${forbidden} in lib/index.js`)
    assert.equal(clientJs.includes(forbidden), false, `unexpected Mneko internal symbol ${forbidden} in lib/client.js`)
  }
})

test('task connections never inherit desktop metadata or duplicate the supplied wake', async () => {
  const desktop = await startMockMnekod()
  const task = await startMockMnekod()
  const vars = { MNEKO_ENDPOINT: task.url, MNEKO_WINDOW_ID: 'worker:w1', MNEKO_CWD: '/task', MNEKO_API_KEY: task.token, MNEKO_USER_ID: 'task-user', MNEKO_NO_INVOKE: '1' }
  const old = { ...process.env }
  function plugin() {
    const hooks = new Map()
    const agent = { id: 'dsh-root', session: { header: { cwd: '/other' } }, ctx: { on: (k, f) => hooks.set(k, f) } }
    const tools = new Map()
    apply({ on() {}, effect(fn) { fn() }, get() {}, agents: { roots: () => [agent] }, tools: { register: def => tools.set(def.name, def) } }, { runtimeFile: desktop.runtimeFile, autoStart: true })
    const enterWith = async (turn, messages) =>
      hooks.get('agent/pre-step')?.({ step: 1, turn, messages, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages }))
    const enter = async turn => enterWith(turn, [{ role: 'user', content: [] }])
    return { tools, enter, enterWith, agent }
  }
  try {
    Object.assign(process.env, vars)
    for (let i = 0; i < 3; i++) {
      const { tools, enter, agent } = plugin()
      assert.deepEqual([...tools.keys()].sort(), ['mneko_recall','mneko_zoom'])
      for (const turn of [1,2,3,4]) await enter(turn)
      await tools.get('mneko_zoom').execute({ id: '#3' }, { agent })
      await tools.get('mneko_recall').execute({ query: '约定', deep: true }, { agent })
    }
    assert.deepEqual(task.calls.filter(x => x.url.endsWith('wake')).map(x => x.body.mode), Array(3).fill('session'))
    for (const { body, auth } of task.calls) {
      assert.equal(body.windowId, vars.MNEKO_WINDOW_ID)
      assert.equal(body.userId, vars.MNEKO_USER_ID)
      assert.equal(body.cwd, '/task')
      assert.equal(body.workspace, body.cwd)
      assert.equal(auth, 'Bearer ' + task.token)
    }
    process.env.MNEKO_WAKE_HANDOFF = '1'
    const supplied = plugin()
    await supplied.enter(1)
    await supplied.enter(2)
    assert.equal(task.calls.length, 9)
    await supplied.tools.get('mneko_zoom').execute({ id: '#3' }, supplied)
    assert.equal(task.calls.length, 10)
    for (const k of ['MNEKO_API_KEY','MNEKO_ENDPOINT','MNEKO_CWD','MNEKO_WINDOW_ID','MNEKO_USER_ID']) {
      delete process.env[k]
      const worker = plugin()
      await worker.enter(1)
      await assert.rejects(worker.tools.get('mneko_zoom').execute({ id: '#3' }, worker), /task connection/)
      process.env[k] = vars[k]
    }
    delete process.env.MNEKO_WAKE_HANDOFF
    const handedOffPrompt = plugin()
    const reminderMsg = [{
      role: 'user',
      content: [{ type: 'text', text: '<system-reminder>\n#3 Topic summary\nYou are awake.\n</system-reminder>\n\nDraft summary' }],
    }]
    const prevTaskCalls = task.calls.length
    const firstHandedOff = await handedOffPrompt.enterWith?.(1, reminderMsg)
    assert.equal(firstHandedOff === undefined || firstHandedOff.messages.length === 1, true)
    assert.equal(task.calls.length, prevTaskCalls)
    process.env.MNEKO_API_KEY = 'expired'
    const revoked = plugin()
    await assert.rejects(revoked.tools.get('mneko_recall').execute({ query: '约定' }, revoked))
    assert.equal(desktop.calls.length, 0)
  } finally {
    for (const k of [...Object.keys(vars), 'MNEKO_WAKE_HANDOFF']) {
      if (old[k] === undefined) delete process.env[k]
      else process.env[k] = old[k]
    }
    await task.close()
    await desktop.close()
  }
})

test('topic browser uses the full thread count, matches directory aliases, and returns only the display fields', async () => {
  const mock = await startMockMnekod()
  const mgr = new MnekoRuntimeManager(resolveMnekoConfig({ runtimeFile: mock.runtimeFile, autoStart: false }))
  try {
    const rpc = createMnekoRpcHandler(mgr)
    const root = path.dirname(mock.runtimeFile)
    const alias = path.join(root,'alias')
    await fs.symlink(root,alias,'dir')
    const r = await rpc('topics', {workspace: alias})
    assert.deepEqual(JSON.parse(JSON.stringify(r)), {ok:true, value:{online:true,total:1,topics:[
      {id:'a',seq:51,title:'My title',summary:'Summary',threads:3,updatedAt:'2026-10-21T05:00:00Z'},
    ]}})
    const all = await rpc('topics',{})
    assert.equal(all.value.total,2)
    assert.equal(all.value.topics[1].threads,1)
    assert.equal(all.value.topics[1].seq,undefined)
    assert.equal((await rpc('topics',{workspace:'../'})).ok,false)
    assert.equal((await createMnekoRpcHandler({ worker: { online:true } })('topics',{})).ok,false)
    assert.equal(mock.calls.filter(c=>c.url==='/api/v1/state?projection=ui').length,2)
  } finally {
    mgr.dispose()
    await mock.close()
  }
})

test('rejects foreign and mixed origins before probing or building a panel', async () => {
  const mock = await startMockMnekod()
  try {
    for (const [url,appUrl] of [
      ['https://example.invalid:3400','https://example.invalid:3400/app/'],
      [mock.url,'http://127.0.0.1:1/app/'],
      [mock.url,mock.url+'/app/?foreign=1'],
      [mock.url+'/other',mock.url+'/other/app/'],
    ]) {
      await fs.writeFile(mock.runtimeFile,JSON.stringify({url,appUrl,token:mock.token}))
      const endpoint = await discoverLocalMneko({runtimeFile:mock.runtimeFile})
      assert.equal(endpoint.online,false)
      assert.equal(endpoint.token,undefined)
      assert.equal(endpoint.embedUrl,undefined)
    }
    assert.deepEqual(mock.calls,[])
  } finally {await mock.close()}
})

function settingsHost(raw, name = MNEKO_PLUGIN_ID) {
  const entry = { options: { id: 'custom-entry', name } }
  const sibling = { options: { id: 'other', name: 'dsh-mnemon' } }
  const result = { raw, edits: 0, entries: [sibling, entry], tools: [], sections: [], deps: [] }
  const editor = {
    entries: () => result.entries,
    async edit(target, transform) {
      assert.equal(target, entry)
      result.raw = transform(result.raw)
      result.edits++
    },
  }
  const ctx = {
    fiber: { entry },
    get: key => key === 'configEditor' ? editor : undefined,
    inject(deps, cb) { result.deps.push(...deps); cb(ctx) },
    effect(fn) { fn() },
    on() { return () => {} },
    tools: { register(def) { result.tools.push(def) } },
    systemPrompt: { section(sec) { result.sections.push(sec) } },
    connection: { rpc: { handle(channel, handler, opts) {
      assert.equal(channel, MNEKO_RPC_CHANNEL)
      assert.equal(opts.authority, 'loopback')
      result.rpc = handler
    } } },
  }
  apply(ctx, raw)
  return result
}

test('disabled profile keeps only settings, with no panel, network, tools, guidance or agent hooks', async () => {
  const host = settingsHost({ enabled: false })
  assert.deepEqual(host.deps, ['connection', 'webServer'])
  assert.deepEqual(host.tools, [])
  assert.deepEqual(host.sections, [])
  for (const op of ['discover', 'status', 'connect']) {
    const { value } = await host.rpc(op, {})
    assert.equal(value.online, false)
    assert.equal(value.showConversationTab, false)
    assert.equal(value.canAutoStart, false)
    assert.deepEqual(value.preferences, { enabled: false, writable: true, injectMemory: true, autoStart: true, showConversationTab: true })
  }
  for (const op of ['start', 'topics', 'model-offer', 'use-deepseek']) {
    assert.equal((await host.rpc(op, { confirmed: true })).error.code, 'disabled')
  }
  assert.equal((await host.rpc('set-preference', { key: 'enabled', value: true })).ok, true)
  assert.equal(host.raw.enabled, true)
})

test('settings edit only a known boolean on the mounted plugin and preserve unrelated values', async () => {
  const saved = { autoStart: false, injectMemory: false, timeoutMs: 1610, extra: { opt: 7 } }
  const host = settingsHost(saved)
  assert.equal(host.deps.includes('agents'), false)
  assert.equal(host.tools.length, 2)
  assert.doesNotMatch(host.sections[0].text, /Wake/i)
  assert.doesNotMatch(host.tools.find(t => t.name === 'mneko_zoom').description, /Wake/i)
  const change = (key, value) => host.rpc('set-preference', { key, value, binaryPath: '/ignored', id: 'other' })
  for (const key of ['binaryPath', 'runtimeFile', 'timeoutMs', 'registerTools', '__proto__', 'constructor']) {
    assert.equal((await change(key, true)).ok, false)
  }
  assert.equal((await change('autoStart', 'true')).ok, false)
  assert.equal(host.edits, 0)
  assert.equal((await change('showConversationTab', false)).ok, true)
  assert.deepEqual(host.raw, { ...saved, showConversationTab: false })
  assert.equal((await change('showConversationTab', true)).ok, false, 'stale handler')
  host.entries = host.entries.slice(0, 1)
  assert.equal((await change('enabled', false)).error.code, 'unavailable')
  assert.equal(host.edits, 1)
  const wrong = settingsHost({ enabled: false }, 'dsh-mnemon')
  assert.equal((await wrong.rpc('set-preference', { key: 'enabled', value: true })).error.code, 'unavailable')
  assert.equal(wrong.edits, 0)
})

test('managed readings close once per user turn, even after resume, and cancel without writing', async () => {
  const host = await startMockMnekod(true)
  const hooks = new Map()
  const tools = new Map()
  const agent = {
    id: 'resumed-session',
    session: { header: {cwd: '/tmp/workspace'} },
    ctx: { on(name, fn) { hooks.set(name, fn); return () => hooks.delete(name) } },
  }
  try {
    apply({ on() {}, effect(fn) { fn() }, get() {}, agents: { roots: () => [agent] },
      tools: {register(def) {tools.set(def.name,def)}} }, { runtimeFile: host.runtimeFile, autoStart: false })
    let saved
    for (const turn of [1,2]) {
      const messages = [{ id: 'm'+turn, role: 'user', content:[{type:'text',text:'question '+turn}], source:{kind:'user'} }]
      const got = await hooks.get('agent/pre-step')({step:1,turn,messages,signal:new AbortController().signal},async()=>({kind:'enter',messages}))
      if (turn === 1) {
        saved = got.messages
        agent.session.deriveMessages = () => saved
      }
      await tools.get('mneko_recall').execute({query:'subquery'}, {agent})
      await tools.get('mneko_zoom').execute({id:'1.t1.s1'}, {agent})
      const event = {type:'turn/end',data:{turn,reason:{kind:turn===1?'completed':'cancelled'}}}
      const done = hooks.get('session/event')
      await done({},event)
      await done(agent.session,event)
      await done(agent.session,event)
      hooks.get('agent/session-start')()
    }
    const calls = route => host.calls.filter(c => c.url.endsWith('/'+route)).map(c=>c.body)
    assert.equal(calls('wake').length,1)
    for (const route of ['recall','zoom']) {
      assert.deepEqual(calls(route).map(x=>[x.turnId,x.userQuestion]),[['m1','question 1'],['m2','question 2']])
    }
    assert.deepEqual(calls('reading-end').map(x=>[x.turnId,x.completed]),[['m1',true],['m2',false]])
  } finally { await host.close() }
})

test('already-awake managed sessions stay silent when unchanged and inject one-line delta hint on external memory updates', async () => {
  const host = await startMockMnekod(true)
  const hooks = new Map()
  const agent = {
    id: 'delta-session',
    session: { header: { cwd: '/tmp/workspace' } },
    ctx: { on(name, fn) { hooks.set(name, fn); return () => hooks.delete(name) } },
  }
  try {
    apply({ on() {}, effect(fn) { fn() }, get() {}, agents: { roots: () => [agent] }, tools: { register() {} } }, { runtimeFile: host.runtimeFile, autoStart: false })
    const enter = turn => {
      const messages = [{ id: 'u' + turn, role: 'user', content: [{ type: 'text', text: 'q' + turn }], source: { kind: 'user' } }]
      return hooks.get('agent/pre-step')({ step: 1, turn, messages, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages }))
    }
    const t1 = await enter(1)
    assert.equal(t1.messages.length, 2)
    assert.equal(t1.messages[1].source.form, 'wake-session')

    const t2 = await enter(2)
    assert.equal(t2.messages.length, 1)

    host.deltas.push({
      windowId: 'delta-session',
      inject: true,
      mode: 'delta',
      text: '[Mneko] New conversation history arrived outside this session; re-check with mneko_recall or mneko_zoom before relying on earlier details.',
    })
    const t3 = await enter(3)
    assert.equal(t3.messages.length, 2)
    assert.equal(t3.messages[1].source.form, 'wake-delta')
    assert.match(t3.messages[1].content[0].text, /^\[Mneko\] New conversation history arrived outside this session/)

    const t4 = await enter(4)
    assert.equal(t4.messages.length, 1)
    assert.equal(host.calls.filter(c => c.url.endsWith('/wake')).length, 1)
    assert.equal(host.calls.filter(c => c.url.endsWith('/reading-delta')).length, 3)
  } finally {
    await host.close()
  }
})
