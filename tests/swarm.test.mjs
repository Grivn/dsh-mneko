import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import * as hostPlugin from '../lib/index.js'

async function startSwarmMockMnekod() {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-mneko-swarm-test-'))
  const runtimeFile = path.join(dir, 'runtime.json')
  const token = 'swarm-test-token'
  const calls = []

  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const raw = Buffer.concat(chunks).toString('utf8')
    const body = raw ? JSON.parse(raw) : {}
    calls.push({ url: req.url, method: req.method, headers: req.headers, body })

    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/api/v1/health' || req.url === '/health') {
      res.end(JSON.stringify({ ok: true, service: 'mnekod', version: '0.1.0-alpha.4' }))
      return
    }
    if (req.url === '/api/v1/swarm') {
      if (body.action === 'profiles') {
        res.end(JSON.stringify({
          ok: true,
          defaultProfile: 'codex-acp',
          text: 'Mneko Heterogeneous ACP Profiles:\n  - codex-acp\n  - claude-agent-acp\n  - dsh-acp',
        }))
        return
      }
      if (body.action === 'list') {
        res.end(JSON.stringify({
          ok: true,
          swarms: [],
          text: 'swarm-demo [active] "Demo Swarm" members=3 rev=4 settled=false readyToMerge=false',
        }))
        return
      }
      if (body.action === 'merge') {
        res.end(JSON.stringify({
          ok: true,
          text: 'Merged [backend, frontend] into main (abc -> def, 4 file(s)).',
        }))
        return
      }
      if (body.action === 'close') {
        res.end(JSON.stringify({
          ok: true,
          text: 'Closed swarm swarm-demo.',
        }))
        return
      }
      res.end(JSON.stringify({
        ok: true,
        swarmId: body.swarmId || 'swarm-demo',
        text: `Swarm action=${body.action} ok`,
      }))
      return
    }
    res.end(JSON.stringify({ ok: true, text: 'ok' }))
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const url = `http://127.0.0.1:${port}`
  await writeFile(runtimeFile, JSON.stringify({ url, token, userId: 'test-user' }), 'utf8')

  return {
    url,
    token,
    runtimeFile,
    calls,
    async close() {
      await new Promise(resolve => server.close(resolve))
      await rm(dir, { recursive: true, force: true })
    },
  }
}

test('/mneko-swarm slash command and mneko_swarm tool orchestrate inside real @deepseek-ai/cordis Context', async () => {
  const mock = await startSwarmMockMnekod()
  const ctx = new Context()
  const cordisErrors = []
  ctx.on('internal/error', err => cordisErrors.push(err))

  try {
    const tools = new Map()
    const commands = new Map()
    ctx.provide('tools', {
      register(def) {
        tools.set(def.name, def)
        return () => tools.delete(def.name)
      },
    })
    ctx.provide('commands', {
      register(def) {
        commands.set(def.name, def)
        return () => commands.delete(def.name)
      },
    })

    const fiber = ctx.plugin(hostPlugin, { runtimeFile: mock.runtimeFile, autoStart: false })
    await fiber
    await new Promise(resolve => setImmediate(resolve))

    assert.equal(cordisErrors.length, 0)
    const swarmCmd = commands.get('mneko-swarm')
    const swarmTool = tools.get('mneko_swarm')
    assert.ok(swarmCmd, 'expected /mneko-swarm command registered')
    assert.ok(swarmTool, 'expected mneko_swarm tool registered')

    const followups = []
    const steers = []
    const idleAgent = {
      id: 'dsh-root-1',
      status: 'idle',
      session: { header: { cwd: '/tmp/swarm-repo' } },
      followup(msg) { followups.push(msg) },
      steer(msg) { steers.push(msg) },
      ctx: { on() { return () => {} } },
    }

    // 1. Empty /mneko-swarm shows profiles + active swarms
    const statusOut = await swarmCmd.handler({
      agent: idleAgent,
      rawInput: '',
      signal: new AbortController().signal,
    })
    assert.equal(statusOut.kind, 'success')
    assert.match(statusOut.text, /codex-acp/)
    assert.match(statusOut.text, /swarm-demo/)

    // 2. /mneko-swarm <goal> dispatches followup turn with live ACP profiles embedded
    const kickoffOut = await swarmCmd.handler({
      agent: idleAgent,
      rawInput: '用 Codex 实现后端 API，Claude 做联合校验',
      signal: new AbortController().signal,
    })
    assert.equal(kickoffOut.kind, 'success')
    assert.equal(followups.length, 1)
    assert.equal(followups[0].role, 'user')
    assert.equal(followups[0].source.kind, 'user')
    assert.match(followups[0].content[0].text, /用 Codex 实现后端 API，Claude 做联合校验/)
    assert.match(followups[0].content[0].text, /claude-agent-acp/)

    // 3. Running agent receives steer instead of followup
    const runningAgent = { ...idleAgent, status: 'running' }
    await swarmCmd.handler({
      agent: runningAgent,
      rawInput: '补充前端测试',
      signal: new AbortController().signal,
    })
    assert.equal(steers.length, 1)
    assert.match(steers[0].content[0].text, /补充前端测试/)

    // 4. /mneko-swarm merge & close work directly
    const mergeOut = await swarmCmd.handler({
      agent: idleAgent,
      rawInput: 'merge swarm-demo',
      signal: new AbortController().signal,
    })
    assert.equal(mergeOut.kind, 'success')
    assert.match(mergeOut.text, /Merged \[backend, frontend\]/)

    // 5. mneko_swarm tool executes for root session and blocks subagent recursion
    const toolRes = await swarmTool.execute(
      {
        action: 'init',
        title: 'Auth Swarm',
        members: [
          { name: 'backend', profile: 'codex-acp', brief: 'Implement JWT verify' },
          { name: 'verifier', role: 'verifier', profile: 'claude-agent-acp', after: ['backend'], brief: 'Verify JWT' },
        ],
      },
      { agent: idleAgent, signal: new AbortController().signal },
    )
    assert.equal(toolRes.ok, true)
    assert.equal(toolRes.swarmId, 'swarm-demo')

    const subAgent = {
      id: 'dsh-child-1',
      session: { header: { cwd: '/tmp/swarm-repo', origin: 'subagent', parentSession: 'dsh-root-1' } },
      ctx: { on() { return () => {} } },
    }
    await assert.rejects(
      () => swarmTool.execute({ action: 'init', title: 'Forbidden' }, { agent: subAgent, signal: new AbortController().signal }),
      /reserved for the root coordinator session/,
    )

    await fiber.dispose()
  } finally {
    await ctx.fiber.dispose()
    await mock.close()
  }
})
