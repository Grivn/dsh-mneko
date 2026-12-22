import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import {
  DEFAULT_MNEKO_RELEASE_BASE_URL,
  DEFAULT_MNEKO_RUNTIME_VERSION,
  MNEKO_DESKTOP_RELEASE_URL,
  MNEKO_EMBED_PROTOCOL,
  MNEKO_PLUGIN_ID,
  MNEKO_RPC_CHANNEL,
  MnekoRuntimeManager,
  apply,
  buildMnekoEmbedUrl,
  compareMnekoVersions,
  createMnekoRpcHandler,
  discoverLocalMneko,
  extractMnekoRuntimeTarGz,
  installMnekoRuntime,
  resolveMnekoConfig,
  resolveMnekoReleaseBaseUrl,
  resolveMnekoReleaseTarget,
  resolveNpmMnekoSuite,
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
    assert.equal(value.canInstallRuntime, false)
    assert.equal(value.installingRuntime, false)
    assert.equal(value.releaseUrl, MNEKO_DESKTOP_RELEASE_URL)
    assert.equal(value.runtimeVersion, DEFAULT_MNEKO_RUNTIME_VERSION)
    assert.deepEqual(value.preferences, { enabled: false, writable: true, injectMemory: true, autoStart: true, showConversationTab: true })
  }
  for (const op of ['start', 'install-runtime', 'topics', 'model-offer', 'use-deepseek']) {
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

function buildTarHeader({ name, mode = 0o755, size = 0, typeflag = '0', linkname = '', prefix = '' }) {
  const block = Buffer.alloc(512, 0)
  block.write(name, 0, Math.min(100, Buffer.byteLength(name)), 'utf8')
  block.write(mode.toString(8).padStart(7, '0') + '\0', 100, 8, 'ascii')
  block.write('0000000\0', 108, 8, 'ascii')
  block.write('0000000\0', 116, 8, 'ascii')
  block.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii')
  block.write('14700000000\0', 136, 12, 'ascii')
  block.fill(0x20, 148, 156)
  block[156] = typeflag === '\0' ? 0 : typeflag.charCodeAt(0)
  if (linkname) block.write(linkname, 157, Math.min(100, Buffer.byteLength(linkname)), 'utf8')
  block.write('ustar\0', 257, 6, 'ascii')
  block.write('00', 263, 2, 'ascii')
  if (prefix) block.write(prefix, 345, Math.min(155, Buffer.byteLength(prefix)), 'utf8')
  let sum = 0
  for (let i = 0; i < 512; i++) sum += block[i]
  block.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii')
  return block
}

function buildPaxPayload(records) {
  const parts = []
  for (const [k, v] of Object.entries(records)) {
    const body = `${k}=${v}\n`
    const bodyBytes = Buffer.byteLength(body, 'utf8')
    let len = String(bodyBytes + 3).length + 1 + bodyBytes
    while (String(len).length + 1 + bodyBytes !== len) {
      len = String(len).length + 1 + bodyBytes
    }
    parts.push(Buffer.from(`${len} ${body}`, 'utf8'))
  }
  return Buffer.concat(parts)
}

function buildTarGz(entries) {
  const chunks = []
  for (const entry of entries) {
    if (entry.pax) {
      const paxBuf = buildPaxPayload(entry.pax)
      chunks.push(buildTarHeader({
        name: 'PaxHeaders.0/entry',
        mode: 0o644,
        size: paxBuf.length,
        typeflag: entry.paxGlobal ? 'g' : 'x',
      }))
      chunks.push(paxBuf)
      const rem = paxBuf.length % 512
      if (rem !== 0) chunks.push(Buffer.alloc(512 - rem, 0))
    }
    const content = entry.content ? Buffer.from(entry.content) : Buffer.alloc(0)
    const isFile = (entry.typeflag ?? '0') === '0' || entry.typeflag === '\0'
    chunks.push(buildTarHeader({
      name: entry.name,
      mode: entry.mode ?? 0o755,
      size: isFile ? content.length : 0,
      typeflag: entry.typeflag ?? '0',
      linkname: entry.linkname ?? '',
      prefix: entry.prefix ?? '',
    }))
    if (isFile && content.length > 0) {
      chunks.push(content)
      const rem = content.length % 512
      if (rem !== 0) chunks.push(Buffer.alloc(512 - rem, 0))
    }
  }
  chunks.push(Buffer.alloc(1024, 0))
  return zlib.gzipSync(Buffer.concat(chunks))
}

test('release metadata, release target matrix, and HTTPS/loopback URL policy', async () => {
  const pkg = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-mneko')
  assert.equal(pkg.version, '1.1.1')
  assert.equal(pkg.license, 'MIT')
  assert.deepEqual(pkg.publishConfig, { access: 'public', tag: 'latest' })
  assert.deepEqual(pkg.repository, { type: 'git', url: 'git+https://github.com/Grivn/dsh-mneko.git' })
  assert.equal(pkg.homepage, 'https://github.com/Grivn/dsh-mneko#readme')
  assert.deepEqual(pkg.bugs, { url: 'https://github.com/Grivn/dsh-mneko/issues' })
  assert.deepEqual(pkg.files, ['lib', 'cordis.patch.yml', 'README.md', 'LICENSE'])
  assert.equal(pkg.dependencies, undefined)
  assert.deepEqual(pkg.peerDependencies, {
    '@deepseek-ai/cordis': '^4.0.1 || >=4.2.0-alpha.1 <5.0.0-0',
    react: '^18.2.0 || ^19.0.0',
    'react-dom': '^18.2.0 || ^19.0.0',
  })
  assert.deepEqual(pkg.peerDependenciesMeta, {
    react: { optional: true },
    'react-dom': { optional: true },
  })
  assert.equal(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar-right'), true)
  assert.equal(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-locale'), true)

  assert.equal(DEFAULT_MNEKO_RUNTIME_VERSION, 'v1.0.0')
  assert.equal(DEFAULT_MNEKO_RELEASE_BASE_URL, 'https://github.com/mnemon-dev/mneko-release/releases/download/v1.0.0')
  assert.equal(MNEKO_DESKTOP_RELEASE_URL, 'https://github.com/mnemon-dev/mneko-release/releases')

  assert.deepEqual(resolveMnekoReleaseTarget('darwin', 'arm64'), {
    os: 'darwin',
    arch: 'arm64',
    version: 'v1.0.0',
    archiveName: 'mneko-runtime-v1.0.0-darwin-arm64.tar.gz',
  })
  assert.equal(resolveMnekoReleaseTarget('darwin', 'x64')?.archiveName, 'mneko-runtime-v1.0.0-darwin-amd64.tar.gz')
  assert.equal(resolveMnekoReleaseTarget('linux', 'arm64')?.archiveName, 'mneko-runtime-v1.0.0-linux-arm64.tar.gz')
  assert.equal(resolveMnekoReleaseTarget('linux', 'x64')?.archiveName, 'mneko-runtime-v1.0.0-linux-amd64.tar.gz')
  assert.equal(resolveMnekoReleaseTarget('win32', 'x64')?.archiveName, 'mneko-runtime-v1.0.0-windows-amd64.tar.gz')
  assert.equal(resolveMnekoReleaseTarget('win32', 'arm64')?.archiveName, 'mneko-runtime-v1.0.0-windows-arm64.tar.gz')
  assert.equal(resolveMnekoReleaseTarget('freebsd', 'x64'), null)
  assert.equal(resolveMnekoReleaseTarget('linux', 'ia32'), null)

  assert.equal(resolveMnekoReleaseBaseUrl({}), DEFAULT_MNEKO_RELEASE_BASE_URL)
  assert.equal(resolveMnekoReleaseBaseUrl({ MNEKO_RELEASE_BASE_URL: 'http://127.0.0.1:18999/rel/' }), 'http://127.0.0.1:18999/rel')
  assert.equal(resolveMnekoReleaseBaseUrl({ MNEKO_RELEASE_BASE_URL: 'http://localhost:18999' }), 'http://localhost:18999')
  assert.equal(resolveMnekoReleaseBaseUrl({ MNEKO_RELEASE_BASE_URL: 'https://releases.example.com/v0.1.0-alpha.1/' }), 'https://releases.example.com/v0.1.0-alpha.1')
  for (const invalid of [
    'http://example.com/releases',
    'http://127.0.0.1/no-port',
    'http://127.0.0.1.evil.com:8080/rel',
    'ftp://127.0.0.1:8080/rel',
    'https://user:pass@example.com/rel',
  ]) {
    assert.throws(() => resolveMnekoReleaseBaseUrl({ MNEKO_RELEASE_BASE_URL: invalid }))
  }
})

test('install-runtime downloads, verifies SHA-256 + PAX tar.gz, stages into isolated MNEKO_RUNTIME_FILE dir, deduplicates, and auto-starts', { skip: process.platform === 'win32' }, async () => {
  const target = resolveMnekoReleaseTarget()
  assert.ok(target, 'expected current platform/arch to be supported')

  const tmpDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-mneko-install-')))
  const runtimeFile = path.join(tmpDir, 'runtime.json')

  const daemonScript = `#!${process.execPath}
const fs = require('node:fs');
const http = require('node:http');
const args = process.argv.slice(2);
const rtIdx = args.indexOf('-runtime-file');
const rtPath = rtIdx >= 0 ? args[rtIdx + 1] : '';
const token = 'installed-tok-777';
const srv = http.createServer((req, res) => {
  if (req.url === '/api/v1/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, version: '0.1.0-alpha.1' }));
    return;
  }
  if (req.url && req.url.startsWith('/app/')) {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>Mneko</title>');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true }));
});
srv.listen(0, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + srv.address().port;
  if (rtPath) {
    fs.writeFileSync(rtPath, JSON.stringify({
      version: '0.1.0-alpha.1',
      embedProtocol: ${JSON.stringify(MNEKO_EMBED_PROTOCOL)},
      pid: process.pid,
      url,
      appUrl: url + '/app/',
      token,
      userId: 'installed-user',
    }));
  }
});
setTimeout(() => process.exit(0), 15000).unref();
`
  const helperScript = `#!${process.execPath}\nprocess.exit(0)\n`
  const archiveGz = buildTarGz([
    { name: 'bin/', typeflag: '5', mode: 0o755, pax: { comment: 'global-pax-header-中文' }, paxGlobal: true },
    { name: 'bin/mneko', typeflag: '2', linkname: 'ignored-link', pax: { path: 'bin/mneko', linkpath: 'mnekod' } },
    { name: 'bin/mnekoctl', typeflag: '2', linkname: './mnekod' },
    { name: 'bin/placeholder-name', typeflag: '0', mode: 0o755, content: daemonScript, pax: { path: 'bin/mnekod' } },
    { name: 'bin/mnemon-index', typeflag: '\0', mode: 0o755, content: helperScript },
    { name: 'bin/mnemon-horizon', typeflag: '0', mode: 0o644, content: helperScript },
  ])
  const sha256 = crypto.createHash('sha256').update(archiveGz).digest('hex')
  const checksumsTxt = `# Mneko release checksums\n${sha256}  ${target.archiveName}\n`

  let checksumHits = 0
  let archiveHits = 0
  const releaseServer = http.createServer((req, res) => {
    if (req.url === '/checksums.txt') {
      checksumHits++
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(checksumsTxt)
      return
    }
    if (req.url === `/${target.archiveName}`) {
      archiveHits++
      res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': String(archiveGz.length) })
      res.end(archiveGz)
      return
    }
    res.writeHead(404)
    res.end('not found')
  })
  await new Promise(resolve => releaseServer.listen(0, '127.0.0.1', resolve))
  const releaseBaseUrl = `http://127.0.0.1:${releaseServer.address().port}`

  const prevRuntimeFile = process.env.MNEKO_RUNTIME_FILE
  const prevReleaseUrl = process.env.MNEKO_RELEASE_BASE_URL
  const prevBin = process.env.MNEKO_BIN
  process.env.MNEKO_RUNTIME_FILE = runtimeFile
  process.env.MNEKO_RELEASE_BASE_URL = releaseBaseUrl
  delete process.env.MNEKO_BIN

  const mgr = new MnekoRuntimeManager(resolveMnekoConfig({ autoStart: false }))
  const rpc = createMnekoRpcHandler(mgr)

  try {
    const initial = await rpc('status', {})
    assert.equal(initial.ok, true)
    assert.equal(initial.value.online, false)
    assert.equal(initial.value.canAutoStart, false)
    assert.equal(initial.value.canInstallRuntime, true)
    assert.equal(initial.value.installingRuntime, false)
    assert.equal(initial.value.releaseUrl, MNEKO_DESKTOP_RELEASE_URL)
    assert.equal(initial.value.runtimeVersion, DEFAULT_MNEKO_RUNTIME_VERSION)

    // Reject missing confirmation
    for (const badPayload of [undefined, null, {}, { confirmed: false }, { confirmed: 'true' }]) {
      const unconfirmed = await rpc('install-runtime', badPayload)
      assert.deepEqual(unconfirmed, {
        ok: false,
        error: {
          code: 'confirmation-required',
          message: '请先确认下载并安装本机 Mneko 运行时。',
        },
      })
    }
    assert.equal(checksumHits, 0)
    assert.equal(archiveHits, 0)

    // Reject worker runtime
    const workerRpc = createMnekoRpcHandler({ worker: { online: true } })
    assert.equal((await workerRpc('install-runtime', { confirmed: true })).ok, false)

    // Concurrent install-runtime calls share one in-flight promise
    const [resA, resB] = await Promise.all([
      rpc('install-runtime', { confirmed: true, theme: 'dark' }),
      rpc('install-runtime', { confirmed: true, theme: 'light' }),
    ])
    assert.equal(checksumHits, 1)
    assert.equal(archiveHits, 1)
    assert.equal(resA.ok, true)
    assert.equal(resB.ok, true)
    assert.equal(resA.value.online, true)
    assert.equal(resA.value.canAutoStart, true)
    assert.equal(resA.value.canInstallRuntime, false)
    assert.equal(resA.value.installingRuntime, false)
    assert.match(resA.value.embedUrl, /host=dsh&theme=dark&userId=installed-user#token=installed-tok-777$/)
    assert.match(resB.value.embedUrl, /host=dsh&theme=light&userId=installed-user#token=installed-tok-777$/)

    // Verify isolated <tmpDir>/bin contents, permissions, symlinks, and zero leftover staging dirs
    const binDir = path.join(tmpDir, 'bin')
    const binEntries = (await fs.readdir(binDir)).sort()
    assert.deepEqual(binEntries, ['mneko', 'mnekoctl', 'mnekod', 'mnemon-horizon', 'mnemon-index'])
    for (const exe of ['mnekod', 'mnemon-index', 'mnemon-horizon']) {
      const st = await fs.lstat(path.join(binDir, exe))
      assert.equal(st.isFile(), true)
      assert.equal((st.mode & 0o111) !== 0, true)
    }
    for (const link of ['mneko', 'mnekoctl']) {
      const st = await fs.lstat(path.join(binDir, link))
      assert.equal(st.isSymbolicLink(), true)
      assert.equal(await fs.readlink(path.join(binDir, link)), 'mnekod')
    }

    // Already-online daemon skips downloading
    const againOnline = await rpc('install-runtime', { confirmed: true })
    assert.equal(againOnline.ok, true)
    assert.equal(againOnline.value.online, true)
    assert.equal(checksumHits, 1)
    assert.equal(archiveHits, 1)

    // Stop daemon and verify already-installed binary in <tmpDir>/bin also skips downloading and restarts
    const info1 = JSON.parse(await fs.readFile(runtimeFile, 'utf8'))
    if (info1.pid > 1) {
      process.kill(info1.pid, 'SIGTERM')
      for (let i = 0; i < 30; i++) {
        if (!(await discoverLocalMneko({ runtimeFile })).online) break
        await new Promise(r => setTimeout(r, 50))
      }
    }
    await fs.rm(runtimeFile, { force: true })
    const restartRes = await rpc('install-runtime', { confirmed: true })
    assert.equal(restartRes.ok, true)
    assert.equal(restartRes.value.online, true)
    assert.equal(checksumHits, 1)
    assert.equal(archiveHits, 1)
  } finally {
    mgr.dispose()
    const info = JSON.parse(await fs.readFile(runtimeFile, 'utf8').catch(() => '{}'))
    if (info.pid > 1) {
      try { process.kill(info.pid, 'SIGTERM') } catch {}
    }
    if (prevRuntimeFile === undefined) delete process.env.MNEKO_RUNTIME_FILE
    else process.env.MNEKO_RUNTIME_FILE = prevRuntimeFile
    if (prevReleaseUrl === undefined) delete process.env.MNEKO_RELEASE_BASE_URL
    else process.env.MNEKO_RELEASE_BASE_URL = prevReleaseUrl
    if (prevBin === undefined) delete process.env.MNEKO_BIN
    else process.env.MNEKO_BIN = prevBin
    await new Promise(resolve => releaseServer.close(resolve))
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

test('installer rejects SHA-256 mismatch, path traversal, escaping symlinks/hardlinks, and creates Windows .exe links', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-mneko-sec-'))
  let server
  try {
    // 1. Checksum mismatch rejected before unpacking
    const validGz = buildTarGz([
      { name: 'bin/mnekod', content: 'bin1' },
      { name: 'bin/mnemon-index', content: 'bin2' },
      { name: 'bin/mnemon-horizon', content: 'bin3' },
    ])
    const winTarget = resolveMnekoReleaseTarget('win32', 'x64')
    const winGz = buildTarGz([
      { name: 'bin/mnekod.exe', content: 'MZ-daemon' },
      { name: 'bin/mnemon-index.exe', content: 'MZ-index' },
      { name: 'bin/mnemon-horizon.exe', content: 'MZ-horizon' },
    ])
    const winSha = crypto.createHash('sha256').update(winGz).digest('hex')
    let serveWrongHash = true

    server = http.createServer((req, res) => {
      if (req.url === '/checksums.txt') {
        const badHash = '0'.repeat(64)
        const target = resolveMnekoReleaseTarget('darwin', 'arm64')
        res.end(
          `${serveWrongHash ? badHash : crypto.createHash('sha256').update(validGz).digest('hex')}  ${target.archiveName}\n` +
          `${winSha}  ${winTarget.archiveName}\n`,
        )
        return
      }
      if (req.url === `/${winTarget.archiveName}`) {
        res.end(winGz)
        return
      }
      res.end(validGz)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const baseUrl = `http://127.0.0.1:${server.address().port}`

    const mismatchDir = path.join(tmpDir, 'mismatch')
    await assert.rejects(
      installMnekoRuntime({
        runtimeFile: path.join(mismatchDir, 'runtime.json'),
        platform: 'darwin',
        arch: 'arm64',
        env: { MNEKO_RELEASE_BASE_URL: baseUrl },
      }),
      /checksum mismatch/i,
    )
    await assert.rejects(fs.stat(path.join(mismatchDir, 'bin')), { code: 'ENOENT' })

    // 2. Windows archive creates mneko.exe & mnekoctl.exe hardlinks/copies automatically
    const winDir = path.join(tmpDir, 'win')
    const installedWin = await installMnekoRuntime({
      runtimeFile: path.join(winDir, 'runtime.json'),
      platform: 'win32',
      arch: 'x64',
      env: { MNEKO_RELEASE_BASE_URL: baseUrl },
    })
    assert.equal(installedWin.binaryPath, path.join(winDir, 'bin', 'mnekod.exe'))
    assert.deepEqual(
      (await fs.readdir(path.join(winDir, 'bin'))).sort(),
      ['mneko.exe', 'mnekoctl.exe', 'mnekod.exe', 'mnemon-horizon.exe', 'mnemon-index.exe'],
    )
    assert.equal(await fs.readFile(path.join(winDir, 'bin', 'mneko.exe'), 'utf8'), 'MZ-daemon')
    assert.equal(await fs.readFile(path.join(winDir, 'bin', 'mnekoctl.exe'), 'utf8'), 'MZ-daemon')

    // 3. Path traversal & link-escape rejections in extractMnekoRuntimeTarGz
    const maliciousArchives = [
      [{ name: '../evil', content: 'bad' }],
      [{ name: 'bin/../evil', content: 'bad' }],
      [{ name: '/etc/passwd', content: 'bad' }],
      [{ name: 'outside/mnekod', content: 'bad' }],
      [{ name: 'bin/sub/mnekod', content: 'bad' }],
      [{ name: 'bin/mnekod', content: 'bad', pax: { path: 'bin/../../outside' } }],
      [{ name: 'bin/mnekod', content: 'ok' }, { name: 'bin/mneko', typeflag: '2', linkname: '../outside' }],
      [{ name: 'bin/mnekod', content: 'ok' }, { name: 'bin/mneko', typeflag: '2', linkname: '/etc/passwd' }],
      [{ name: 'bin/mnekod', content: 'ok' }, { name: 'bin/mneko', typeflag: '2', linkname: 'mnekod', pax: { linkpath: '../escape' } }],
      [{ name: 'bin/mnekod', content: 'ok' }, { name: 'bin/mneko', typeflag: '1', linkname: '../outside' }],
    ]
    for (let i = 0; i < maliciousArchives.length; i++) {
      const stage = path.join(tmpDir, `stage-${i}`)
      await fs.mkdir(stage, { recursive: true })
      await assert.rejects(
        extractMnekoRuntimeTarGz(buildTarGz(maliciousArchives[i]), stage, 'darwin'),
        /forbidden|Archive entry|Unexpected|must stay within bin/i,
      )
    }

    // 4. Missing required executable rejected cleanly with zero leftover .stage-* dir
    serveWrongHash = false
    const incompleteGz = buildTarGz([
      { name: 'bin/mnekod', content: 'bin1' },
      { name: 'bin/mnemon-index', content: 'bin2' },
    ])
    const incSha = crypto.createHash('sha256').update(incompleteGz).digest('hex')
    await new Promise(resolve => server.close(resolve))
    const targetDar = resolveMnekoReleaseTarget('darwin', 'arm64')
    server = http.createServer((req, res) => {
      if (req.url === '/checksums.txt') {
        res.end(`${incSha}  ${targetDar.archiveName}\n`)
        return
      }
      res.end(incompleteGz)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const incDir = path.join(tmpDir, 'incomplete')
    await assert.rejects(
      installMnekoRuntime({
        runtimeFile: path.join(incDir, 'runtime.json'),
        platform: 'darwin',
        arch: 'arm64',
        env: { MNEKO_RELEASE_BASE_URL: `http://127.0.0.1:${server.address().port}` },
      }),
      /missing required executable: mnemon-horizon/i,
    )
    assert.deepEqual(await fs.readdir(path.join(incDir, 'bin')), [])
  } finally {
    if (server) await new Promise(resolve => server.close(resolve)).catch(() => {})
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

test('client bundle integrates DSH Native Right Sidebar, omits conversation.view, and falls back gracefully on older hosts', async () => {
  const clientCode = await fs.readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  const req = createRequire(import.meta.url)

  function loadClientPlugin() {
    let loaded = null
    const winListeners = new Map()
    const fakeDoc = {
      documentElement: { lang: 'zh-CN' },
      head: { appendChild() {} },
      body: {
        dataset: {},
        style: { setProperty() {}, removeProperty() {} },
        hasAttribute: () => false,
      },
      querySelector: () => null,
      createElement: () => ({ dataset: {}, textContent: '' }),
    }
    const fakeWin = {
      innerWidth: 1440,
      __ModuleLoader__: {
        load(spec) {
          loaded = spec
        },
      },
      getComputedStyle: () => ({ getPropertyValue: () => '' }),
      addEventListener(type, fn) {
        const list = winListeners.get(type) || []
        list.push(fn)
        winListeners.set(type, list)
      },
      removeEventListener(type, fn) {
        const list = winListeners.get(type) || []
        winListeners.set(type, list.filter(item => item !== fn))
      },
      dispatch(type, event) {
        for (const fn of winListeners.get(type) || []) fn(event)
      },
    }

    const prevWin = globalThis.window
    const prevDoc = globalThis.document
    globalThis.window = fakeWin
    globalThis.document = fakeDoc
    try {
      new Function('window', 'document', clientCode)(fakeWin, fakeDoc)
      assert.ok(loaded, 'expected __ModuleLoader__.load to capture plugin')
      const exports = loaded.factory(id => req(id))
      return { exports, fakeWin, fakeDoc, restore() {
        if (prevWin === undefined) delete globalThis.window
        else globalThis.window = prevWin
        if (prevDoc === undefined) delete globalThis.document
        else globalThis.document = prevDoc
      } }
    } catch (err) {
      if (prevWin === undefined) delete globalThis.window
      else globalThis.window = prevWin
      if (prevDoc === undefined) delete globalThis.document
      else globalThis.document = prevDoc
      throw err
    }
  }

  // 1. Modern DSH 0.2.1+ host with sidebarRightTabs & sidebarRight
  const modern = loadClientPlugin()
  const cleanups = []
  try {
    const registeredSlots = []
    const registeredTypes = []
    const openTabCalls = []
    let expanded = false
    let activeTab = undefined
    let toggleExpandedCalls = 0
    let toggleFullscreenCalls = 0
    let mountedSession = 'session-1'
    const mountedListeners = new Set()

    const sidebarRight = {
      mounted: {
        getSnapshot: () => mountedSession,
        subscribe(fn) {
          mountedListeners.add(fn)
          return () => mountedListeners.delete(fn)
        },
      },
      openTab(kind, options) {
        if (!mountedSession) throw new Error('no session on screen')
        openTabCalls.push({ kind, options })
        expanded = true
        activeTab = { id: 'tab-1', kind, title: 'Mneko' }
      },
      active: () => activeTab,
      isExpanded: () => expanded,
      toggleExpanded() {
        toggleExpandedCalls++
        expanded = !expanded
      },
      commandTarget: () => ({ sessionId: mountedSession, paneId: 'pane-1', host: 'dock', tabId: 'tab-1' }),
      toggleFullscreen() {
        toggleFullscreenCalls++
      },
    }
    const sidebarRightTabs = {
      register(def) {
        registeredTypes.push(def)
        return () => {}
      },
    }

    const ctx = {
      sidebarRight,
      sidebarRightTabs,
      locale: { language: 'zh-CN' },
      connection: {
        rpc: {
          async call(_ch, endpoint) {
            if (endpoint === 'connect' || endpoint === 'discover' || endpoint === 'status') {
              return {
                ok: true,
                value: {
                  online: false,
                  runtimeFile: '/tmp/runtime.json',
                  canAutoStart: false,
                  canInstallRuntime: true,
                  installingRuntime: false,
                  releaseUrl: MNEKO_DESKTOP_RELEASE_URL,
                  runtimeVersion: DEFAULT_MNEKO_RUNTIME_VERSION,
                  managed: false,
                  showConversationTab: false,
                },
              }
            }
            return { ok: true, value: false }
          },
        },
      },
      slots: {
        inject(_name, factory) {
          const stop = factory()
          return typeof stop === 'function' ? stop : () => {}
        },
        register(options, component) {
          registeredSlots.push({ options, component })
          return () => {}
        },
      },
      on() { return () => {} },
      effect(fn) {
        const stop = fn()
        if (typeof stop === 'function') cleanups.push(stop)
        return () => {}
      },
    }

    modern.exports.apply(ctx)

    // Never registers conversation.view or shell.overlay when native sidebarRightTabs is present
    const slotNames = registeredSlots.map(s => s.options.name)
    assert.equal(slotNames.includes('conversation.view'), false)
    assert.equal(slotNames.includes('shell.overlay'), false)
    assert.equal(slotNames.includes('sidebar.right.pane.tab'), true)
    assert.equal(slotNames.includes('sidebar.right.pane.tab.title'), true)
    assert.equal(slotNames.includes('conversation.session.header.utilities'), true)
    assert.equal(slotNames.includes('sidebar.footer.action'), true)

    const paneTabSlot = registeredSlots.find(s => s.options.name === 'sidebar.right.pane.tab')
    const paneTitleSlot = registeredSlots.find(s => s.options.name === 'sidebar.right.pane.tab.title')
    assert.equal(paneTabSlot.options.key, 'dsh-mneko/panel')
    assert.equal(paneTitleSlot.options.key, 'dsh-mneko/panel')

    // Stage 1 guide card registration
    assert.equal(registeredTypes.length, 1)
    assert.equal(registeredTypes[0].id, 'dsh-mneko/panel')
    assert.equal(registeredTypes[0].kind, 'mneko')
    assert.equal(registeredTypes[0].keepMounted, true)
    assert.equal(registeredTypes[0].title('sidebar://page/mneko'), 'Mneko')
    assert.equal(registeredTypes[0].guide.length, 1)
    assert.equal(registeredTypes[0].guide[0].id, 'mneko')
    assert.equal(registeredTypes[0].guide[0].order, 45)
    assert.equal(registeredTypes[0].guide[0].description(), '浏览对话主题、原文脉络与交办任务')
    ctx.locale.language = 'en-US'
    assert.equal(registeredTypes[0].guide[0].description(), 'Browse conversation topics, source threads, and tasks')

    // Alt+M opens native Right Sidebar tab, second Alt+M collapses cleanly
    let preventedKey = false
    modern.fakeWin.dispatch('keydown', {
      altKey: true,
      metaKey: false,
      ctrlKey: false,
      code: 'KeyM',
      preventDefault() { preventedKey = true },
    })
    assert.equal(preventedKey, true)
    assert.equal(openTabCalls.length, 1)
    assert.deepEqual(openTabCalls[0], { kind: 'mneko', options: undefined })
    assert.equal(expanded, true)

    modern.fakeWin.dispatch('keydown', {
      altKey: true,
      metaKey: false,
      ctrlKey: false,
      code: 'KeyM',
      preventDefault() {},
    })
    assert.equal(toggleExpandedCalls, 1)
    assert.equal(expanded, false)

    // dsh-mneko:open with viewId opens tab with params even if dispatched while on 记忆系统 (mounted === undefined)
    mountedSession = undefined
    let preventedOpen = false
    modern.fakeWin.dispatch('dsh-mneko:open', {
      detail: { viewId: 'view-99' },
      preventDefault() { preventedOpen = true },
    })
    assert.equal(preventedOpen, true)
    assert.equal(openTabCalls.length, 1) // queued until session mounts
    mountedSession = 'session-1'
    for (const fn of mountedListeners) fn()
    assert.equal(openTabCalls.length, 2)
    assert.deepEqual(openTabCalls[1], { kind: 'mneko', options: { params: { viewId: 'view-99' } } })

    // dsh-mneko:open with pane: 'settings' navigates even while already expanded
    modern.fakeWin.dispatch('dsh-mneko:open', {
      detail: { pane: 'settings' },
      preventDefault() {},
    })
    assert.equal(openTabCalls.length, 3)
    assert.deepEqual(openTabCalls[2], { kind: 'mneko', options: { params: { pane: 'settings' } } })
    assert.equal(toggleFullscreenCalls, 0)
  } finally {
    for (const stop of cleanups.reverse()) stop()
    modern.restore()
  }

  // 2. Fallback DSH host without sidebarRightTabs still omits conversation.view and uses shell.overlay
  const legacy = loadClientPlugin()
  const legacyCleanups = []
  try {
    const legacySlots = []
    legacy.exports.apply({
      connection: { rpc: { async call() { return { ok: false, error: { code: 'offline', message: 'offline' } } } } },
      slots: {
        inject(_name, factory) { const stop = factory(); return typeof stop === 'function' ? stop : () => {} },
        register(options, component) { legacySlots.push({ options, component }); return () => {} },
      },
      on() { return () => {} },
      effect(fn) { const stop = fn(); if (typeof stop === 'function') legacyCleanups.push(stop); return () => {} },
    })
    const legacyNames = legacySlots.map(s => s.options.name)
    assert.equal(legacyNames.includes('conversation.view'), false)
    assert.equal(legacyNames.includes('shell.overlay'), true)
  } finally {
    for (const stop of legacyCleanups.reverse()) stop()
    legacy.restore()
  }

  // Ensure showConversationTab toggle was removed from Settings UI bundle
  assert.equal(clientCode.includes('dsh-mneko-pref-showConversationTab'), false)
})

test('npm runtime suite resolves platform binaries, injects MNEMON_INDEX_BIN/MNEMON_HORIZON_BIN, and hot-restarts outdated headless mnekod', { skip: process.platform === 'win32' }, async () => {
  assert.equal(compareMnekoVersions('1.0.0', '0.3.0'), 1)
  assert.equal(compareMnekoVersions('1.0.0', '1.0.0-alpha.2'), 1)
  assert.equal(compareMnekoVersions('1.0.0', '1.0.0'), 0)
  assert.equal(compareMnekoVersions('0.3.0', '1.0.0'), -1)

  const tmpDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-mneko-npm-upgrade-')))
  const runtimeFile = path.join(tmpDir, 'runtime.json')
  const envRecordPath = path.join(tmpDir, 'spawned-env.json')
  const anchorPkgPath = path.join(tmpDir, 'anchor', 'package.json')
  await fs.mkdir(path.dirname(anchorPkgPath), { recursive: true })
  await fs.writeFile(anchorPkgPath, JSON.stringify({ name: 'test-anchor', version: '1.0.0' }))

  const targetId = `${process.platform}-${process.arch}`
  async function stageMockNpmPkg(baseName, version, exeName, scriptContent) {
    const cliDir = path.join(tmpDir, 'anchor', 'node_modules', '@mnemon-dev', baseName)
    const platDir = path.join(cliDir, 'node_modules', '@mnemon-dev', `${baseName}-${targetId}`)
    await fs.mkdir(path.join(platDir, 'bin'), { recursive: true })
    await fs.writeFile(path.join(cliDir, 'package.json'), JSON.stringify({ name: `@mnemon-dev/${baseName}`, version }))
    await fs.writeFile(
      path.join(cliDir, 'targets.json'),
      JSON.stringify([
        {
          id: targetId,
          platform: process.platform,
          arch: process.arch,
          alias: `@mnemon-dev/${baseName}-${targetId}`,
          binary: `bin/${exeName}`,
        },
      ]),
    )
    await fs.writeFile(path.join(platDir, 'package.json'), JSON.stringify({ name: `@mnemon-dev/${baseName}`, version: `${version}-${targetId}` }))
    const binPath = path.join(platDir, 'bin', exeName)
    await fs.writeFile(binPath, scriptContent, { mode: 0o755 })
    return binPath
  }

  const makeDaemonScript = reportedVersion => `#!${process.execPath}
const fs = require('node:fs');
const http = require('node:http');
const args = process.argv.slice(2);
const rtIdx = args.indexOf('-runtime-file');
const rtPath = rtIdx >= 0 ? args[rtIdx + 1] : '';
fs.writeFileSync(${JSON.stringify(envRecordPath)}, JSON.stringify({
  version: ${JSON.stringify(reportedVersion)},
  indexBin: process.env.MNEMON_INDEX_BIN || '',
  horizonBin: process.env.MNEMON_HORIZON_BIN || '',
}));
const srv = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, service: 'mnekod', version: ${JSON.stringify(reportedVersion)} }));
});
srv.listen(0, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + srv.address().port;
  if (rtPath) {
    fs.writeFileSync(rtPath, JSON.stringify({
      version: ${JSON.stringify(reportedVersion)},
      embedProtocol: ${JSON.stringify(MNEKO_EMBED_PROTOCOL)},
      pid: process.pid,
      url,
      appUrl: url + '/app/',
      token: 'tok-' + ${JSON.stringify(reportedVersion)},
      userId: 'npm-user',
    }));
  }
});
process.on('SIGTERM', () => {
  try { if (rtPath) fs.unlinkSync(rtPath); } catch {}
  srv.close(() => process.exit(0));
});
setTimeout(() => process.exit(0), 15000).unref();
`

  const indexBin = await stageMockNpmPkg('mnemon-index', '1.1.0', 'mnemon-index', `#!${process.execPath}\nprocess.exit(0)\n`)
  const horizonBin = await stageMockNpmPkg('mnemon-horizon', '1.1.0', 'mnemon-horizon', `#!${process.execPath}\nprocess.exit(0)\n`)
  const mnekoOldBin = await stageMockNpmPkg('mneko', '0.3.0', 'mnekod', makeDaemonScript('0.3.0'))

  const anchorUrl = new URL(`file://${anchorPkgPath}`).href
  const suite0 = resolveNpmMnekoSuite({ fromUrl: anchorUrl })
  assert.equal(suite0.mneko?.version, '0.3.0')
  assert.equal(suite0.mneko?.binaryPath, mnekoOldBin)
  assert.equal(suite0.index?.version, '1.1.0')
  assert.equal(suite0.index?.binaryPath, indexBin)
  assert.equal(suite0.horizon?.version, '1.1.0')
  assert.equal(suite0.horizon?.binaryPath, horizonBin)

  const mgr = new MnekoRuntimeManager(
    resolveMnekoConfig({ runtimeFile, autoStart: true }),
    { npmFromUrl: anchorUrl },
  )
  try {
    const epOld = await mgr.ensureOnline()
    assert.equal(epOld.online, true)
    assert.equal(epOld.version, '0.3.0')
    const recordedOld = JSON.parse(await fs.readFile(envRecordPath, 'utf8'))
    assert.deepEqual(recordedOld, {
      version: '0.3.0',
      indexBin,
      horizonBin,
    })
    const oldInfo = JSON.parse(await fs.readFile(runtimeFile, 'utf8'))
    assert.ok(oldInfo.pid > 1)

    // Simulate npm upgrade of @mnemon-dev/mneko to 1.0.0 and @mnemon-dev/mnemon-index to 1.2.0
    const indexUpgradedBin = await stageMockNpmPkg('mnemon-index', '1.2.0', 'mnemon-index', `#!${process.execPath}\nprocess.exit(0)\n`)
    await stageMockNpmPkg('mneko', '1.0.0', 'mnekod', makeDaemonScript('1.0.0'))

    const epNew = await mgr.ensureOnline()
    assert.equal(epNew.online, true)
    assert.equal(epNew.version, '1.0.0')
    const newInfo = JSON.parse(await fs.readFile(runtimeFile, 'utf8'))
    assert.notEqual(newInfo.pid, oldInfo.pid)
    const recordedNew = JSON.parse(await fs.readFile(envRecordPath, 'utf8'))
    assert.deepEqual(recordedNew, {
      version: '1.0.0',
      indexBin: indexUpgradedBin,
      horizonBin,
    })

    // Second ensureOnline on already-current 1.0.0 daemon keeps the same PID untouched
    const epSame = await mgr.ensureOnline()
    assert.equal(epSame.online, true)
    const sameInfo = JSON.parse(await fs.readFile(runtimeFile, 'utf8'))
    assert.equal(sameInfo.pid, newInfo.pid)
  } finally {
    mgr.dispose()
    const info = JSON.parse(await fs.readFile(runtimeFile, 'utf8').catch(() => '{}'))
    if (info.pid > 1) {
      try { process.kill(info.pid, 'SIGTERM') } catch {}
    }
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

test('apply auto-starts by default and fails closed (unregisters tools/guidance and marks runtime state disabled) when startup fails', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-mneko-fail-closed-'))
  const missingRuntimeFile = path.join(tmpDir, 'isolated', 'runtime.json')
  try {
    const tools = new Map()
    const sections = new Map()
    const entry = { options: { id: 'mneko', name: 'dsh-mneko' } }
    let rpcHandler
    const disposers = []
    const ctx = {
      fiber: { entry },
      on() { return () => {} },
      effect(fn) {
        const stop = fn()
        if (typeof stop === 'function') disposers.push(stop)
        return () => {}
      },
      get(name) {
        if (name === 'tools') return this.tools
        if (name === 'systemPrompt') return this.systemPrompt
        if (name === 'connection') return this.connection
        return undefined
      },
      tools: {
        register(def) {
          tools.set(def.name, def)
          return () => { tools.delete(def.name) }
        },
      },
      systemPrompt: {
        section(def) {
          sections.set(def.name, def)
          return () => { sections.delete(def.name) }
        },
      },
      connection: {
        rpc: {
          handle(_channel, handler) {
            rpcHandler = handler
            return () => {}
          },
        },
      },
    }

    apply(ctx, { runtimeFile: missingRuntimeFile, autoStart: true })
    assert.ok(rpcHandler, 'RPC handler should be mounted')

    // Calling status awaits boot auto-start; since isolated runtimeFile has no binary, startup fails closed.
    const statusRes = await rpcHandler('status', {})
    assert.equal(statusRes.ok, true)
    assert.equal(statusRes.value.online, false)
    assert.equal(statusRes.value.effectiveEnabled, false)
    assert.equal(statusRes.value.startupFailed, true)
    assert.equal(statusRes.value.error, undefined, 'passive status check when not installed must not emit warning error text')
    assert.equal(tools.size, 0, 'tools must be unregistered when auto-start fails')
    assert.equal(sections.size, 0, 'routing guidance must be unregistered when auto-start fails')
    const stateSym = Symbol.for('dsh-mneko.runtime-state')
    assert.equal(entry[stateSym]?.effectiveEnabled, false)
    assert.equal(entry[stateSym]?.startupFailed, true)

    for (const stop of disposers) stop()
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})

test('cross-platform desktop app detection, update check, and Linux AppImage one-click installer/updater', async () => {
  const {
    selectDesktopInstallerAsset,
    detectInstalledDesktopApp,
    checkDesktopAppRelease,
    installOrUpdateDesktopApp,
  } = await import('../lib/index.js')

  const sampleAssets = [
    { name: 'checksums.txt', browser_download_url: 'https://example.com/checksums.txt' },
    { name: 'Mneko-v1.1.0-darwin-arm64.dmg', browser_download_url: 'https://example.com/Mneko-v1.1.0-darwin-arm64.dmg' },
    { name: 'Mneko-v1.1.0-darwin-amd64.dmg', browser_download_url: 'https://example.com/Mneko-v1.1.0-darwin-amd64.dmg' },
    { name: 'Mneko-v1.1.0-windows-amd64-setup.exe', browser_download_url: 'https://example.com/Mneko-v1.1.0-windows-amd64-setup.exe' },
    { name: 'Mneko-v1.1.0-windows-arm64.msi', browser_download_url: 'https://example.com/Mneko-v1.1.0-windows-arm64.msi' },
    { name: 'Mneko-v1.1.0-linux-amd64.AppImage', browser_download_url: 'https://example.com/Mneko-v1.1.0-linux-amd64.AppImage' },
    { name: 'Mneko-v1.1.0-linux-arm64.AppImage', browser_download_url: 'https://example.com/Mneko-v1.1.0-linux-arm64.AppImage' },
    { name: 'mneko-runtime-v1.1.0-darwin-arm64.tar.gz', browser_download_url: 'https://example.com/runtime.tar.gz' },
  ]

  assert.equal(selectDesktopInstallerAsset(sampleAssets, 'darwin', 'arm64')?.name, 'Mneko-v1.1.0-darwin-arm64.dmg')
  assert.equal(selectDesktopInstallerAsset(sampleAssets, 'darwin', 'x64')?.name, 'Mneko-v1.1.0-darwin-amd64.dmg')
  assert.equal(selectDesktopInstallerAsset(sampleAssets, 'win32', 'x64')?.name, 'Mneko-v1.1.0-windows-amd64-setup.exe')
  assert.equal(selectDesktopInstallerAsset(sampleAssets, 'win32', 'arm64')?.name, 'Mneko-v1.1.0-windows-arm64.msi')
  assert.equal(selectDesktopInstallerAsset(sampleAssets, 'linux', 'x64')?.name, 'Mneko-v1.1.0-linux-amd64.AppImage')
  assert.equal(selectDesktopInstallerAsset(sampleAssets, 'linux', 'arm64')?.name, 'Mneko-v1.1.0-linux-arm64.AppImage')
  // Never selects headless mneko-runtime-*.tar.gz when no desktop installer exists for that OS/arch
  assert.equal(
    selectDesktopInstallerAsset([{ name: 'mneko-runtime-v1.1.0-linux-amd64.tar.gz', browser_download_url: 'https://example.com/rt.tar.gz' }], 'linux', 'x64'),
    null,
  )

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-mneko-desktop-suite-'))
  const fakeAppImagePayload = Buffer.from('#!/bin/sh\necho mneko-desktop-1.2.0\n')
  const crypto = await import('node:crypto')
  const sha = crypto.createHash('sha256').update(fakeAppImagePayload).digest('hex')

  const http = await import('node:http')
  const srv = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${srv.address().port}`
    if (req.url === '/releases/latest') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        tag_name: 'v1.2.0',
        html_url: 'https://github.com/mnemon-dev/mneko-release/releases/tag/v1.2.0',
        assets: [
          { name: 'checksums.txt', browser_download_url: `${base}/checksums.txt` },
          { name: 'Mneko-v1.2.0-linux-amd64.AppImage', browser_download_url: `${base}/Mneko-v1.2.0-linux-amd64.AppImage` },
          { name: 'Mneko-v1.2.0-darwin-arm64.dmg', browser_download_url: `${base}/Mneko-v1.2.0-darwin-arm64.dmg` },
        ],
      }))
      return
    }
    if (req.url === '/checksums.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.end(`${sha}  Mneko-v1.2.0-linux-amd64.AppImage\n`)
      return
    }
    if (req.url === '/Mneko-v1.2.0-linux-amd64.AppImage') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      res.end(fakeAppImagePayload)
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve))
  const apiUrl = `http://127.0.0.1:${srv.address().port}/releases/latest`

  try {
    // 1. Mock macOS Mneko.app v1.0.0 and verify update check finds v1.2.0
    const mockMacApp = path.join(tmpDir, 'Applications', 'Mneko.app')
    await fs.mkdir(path.join(mockMacApp, 'Contents', 'MacOS'), { recursive: true })
    await fs.writeFile(
      path.join(mockMacApp, 'Contents', 'Info.plist'),
      '<?xml version="1.0"?><plist><dict><key>CFBundleShortVersionString</key><string>1.0.0</string></dict></plist>',
    )
    await fs.writeFile(path.join(mockMacApp, 'Contents', 'MacOS', 'mneko-desktop'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })

    const macDetected = await detectInstalledDesktopApp({
      platform: 'darwin',
      arch: 'arm64',
      home: tmpDir,
      env: { MNEKO_DESKTOP_APP_PATH: mockMacApp },
    })
    assert.equal(macDetected.installed, true)
    assert.equal(macDetected.version, '1.0.0')

    const macCheck = await checkDesktopAppRelease({
      platform: 'darwin',
      arch: 'arm64',
      home: tmpDir,
      env: { MNEKO_DESKTOP_APP_PATH: mockMacApp, MNEKO_RELEASE_API_URL: apiUrl },
    })
    assert.equal(macCheck.appInstalled, true)
    assert.equal(macCheck.currentVersion, '1.0.0')
    assert.equal(macCheck.latestVersion, '1.2.0')
    assert.equal(macCheck.updateAvailable, true)
    assert.equal(macCheck.canAutoInstall, true)
    assert.equal(macCheck.assetName, 'Mneko-v1.2.0-darwin-arm64.dmg')

    // 2. Unsupported OS/arch without published desktop installer reports canAutoInstall: false
    const winCheck = await checkDesktopAppRelease({
      platform: 'win32',
      arch: 'x64',
      home: tmpDir,
      env: { LOCALAPPDATA: path.join(tmpDir, 'AppData'), MNEKO_RELEASE_API_URL: apiUrl },
    })
    assert.equal(winCheck.appInstalled, false)
    assert.equal(winCheck.canAutoInstall, false)

    // 3. Linux AppImage end-to-end SHA-256 verified install + desktop entry + up-to-date check
    const linuxHome = path.join(tmpDir, 'linux-home')
    const installedLinux = await installOrUpdateDesktopApp({
      platform: 'linux',
      arch: 'x64',
      home: linuxHome,
      env: { MNEKO_RELEASE_API_URL: apiUrl },
    })
    assert.equal(installedLinux.version, '1.2.0')
    assert.equal(installedLinux.app.installed, true)

    const linuxUpToDate = await checkDesktopAppRelease({
      platform: 'linux',
      arch: 'x64',
      home: linuxHome,
      env: { MNEKO_RELEASE_API_URL: apiUrl },
    })
    assert.equal(linuxUpToDate.appInstalled, true)
    assert.equal(linuxUpToDate.currentVersion, '1.2.0')
    assert.equal(linuxUpToDate.updateAvailable, false)
  } finally {
    await new Promise(resolve => srv.close(resolve))
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
})
