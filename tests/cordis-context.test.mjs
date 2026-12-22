import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import * as hostPlugin from '../lib/index.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const req = createRequire(path.join(ROOT, 'package.json'))

async function loadBuiltClientPlugin(docLang = 'zh-CN') {
  const clientCode = await fs.readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  const winListeners = new Map()
  let loaded = null

  const fakeDoc = {
    documentElement: { lang: docLang },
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
    assert.ok(loaded, 'expected window.__ModuleLoader__.load to capture dsh-mneko client module')
    const exports = loaded.factory(id => req(id))
    return {
      exports,
      fakeWin,
      fakeDoc,
      restore() {
        if (prevWin === undefined) delete globalThis.window
        else globalThis.window = prevWin
        if (prevDoc === undefined) delete globalThis.document
        else globalThis.document = prevDoc
      },
    }
  } catch (err) {
    if (prevWin === undefined) delete globalThis.window
    else globalThis.window = prevWin
    if (prevDoc === undefined) delete globalThis.document
    else globalThis.document = prevDoc
    throw err
  }
}

function createMockClientServices() {
  const registeredSlots = new Map()
  let slotSeq = 0
  const slots = {
    inject(_name, factory) {
      const stop = factory()
      return typeof stop === 'function' ? stop : () => {}
    },
    register(options, component) {
      const key = ++slotSeq
      registeredSlots.set(key, { options, component })
      return () => {
        registeredSlots.delete(key)
      }
    },
  }
  const connection = {
    rpc: {
      async call(_channel, endpoint) {
        if (endpoint === 'connect' || endpoint === 'discover' || endpoint === 'status') {
          return {
            ok: true,
            value: {
              online: false,
              runtimeFile: '/tmp/nonexistent-mneko-runtime.json',
              canAutoStart: false,
              canInstallRuntime: false,
              installingRuntime: false,
              managed: false,
              showConversationTab: false,
            },
          }
        }
        return { ok: true, value: false }
      },
    },
  }
  return { slots, connection, registeredSlots }
}

test('dsh-mneko/client mounts inside a real @deepseek-ai/cordis Context without optional services (fallback overlay, 0 Proxy errors)', async () => {
  const client = await loadBuiltClientPlugin('en-US')
  const ctx = new Context()
  const cordisErrors = []
  ctx.on('internal/error', err => cordisErrors.push(err))

  try {
    const { slots, connection, registeredSlots } = createMockClientServices()
    ctx.provide('slots', slots)
    ctx.provide('connection', connection)

    const fiber = ctx.plugin(client.exports)
    await fiber

    assert.equal(cordisErrors.length, 0, `unexpected Cordis errors: ${cordisErrors.map(String).join('; ')}`)
    const slotNames = [...registeredSlots.values()].map(entry => entry.options.name)
    assert.equal(slotNames.includes('shell.overlay'), true, 'expected fallback shell.overlay when sidebarRightTabs is absent')
    assert.equal(slotNames.includes('sidebar.right.pane.tab'), false)
    assert.equal(slotNames.includes('sidebar.footer.action'), true)
    assert.equal(slotNames.includes('conversation.session.header.utilities'), true)
    assert.equal(slotNames.includes('settings.section'), true)
    assert.equal(slotNames.includes('settings.section.icon'), true)

    await fiber.dispose()
  } finally {
    await ctx.fiber.dispose()
    client.restore()
  }
})

test('dsh-mneko/client mounts inside a real @deepseek-ai/cordis Context with sidebarRightTabs, sidebarRight, and locale via ctx.provide (0 Proxy errors)', async () => {
  const client = await loadBuiltClientPlugin('en-US')
  const ctx = new Context()
  const cordisErrors = []
  ctx.on('internal/error', err => cordisErrors.push(err))

  try {
    const { slots, connection, registeredSlots } = createMockClientServices()
    const registeredTypes = new Map()
    const openTabCalls = []
    let activeLocale = 'zh'

    const sidebarRightTabs = {
      register(def) {
        registeredTypes.set(def.id, def)
        return () => {
          registeredTypes.delete(def.id)
        }
      },
    }
    const sidebarRight = {
      openTab(kind, options) {
        openTabCalls.push({ kind, options })
      },
      active: () => undefined,
      isExpanded: () => false,
      toggleExpanded() {},
    }
    const locale = {
      getLocale: () => ({ active: activeLocale, revision: 1 }),
      getSnapshot: () => ({ active: activeLocale, revision: 1 }),
    }

    ctx.provide('slots', slots)
    ctx.provide('connection', connection)
    ctx.provide('sidebarRightTabs', sidebarRightTabs)
    ctx.provide('sidebarRight', sidebarRight)
    ctx.provide('locale', locale)

    const fiber = ctx.plugin(client.exports)
    await fiber

    assert.equal(cordisErrors.length, 0, `unexpected Cordis errors: ${cordisErrors.map(String).join('; ')}`)
    const slotNames = [...registeredSlots.values()].map(entry => entry.options.name)
    assert.equal(slotNames.includes('shell.overlay'), false, 'must not mount shell.overlay when native Right Sidebar is provided')
    assert.equal(slotNames.includes('sidebar.right.pane.tab'), true)
    assert.equal(slotNames.includes('sidebar.right.pane.tab.title'), true)

    const tabDef = registeredTypes.get('dsh-mneko/panel')
    assert.ok(tabDef, 'expected dsh-mneko/panel tab definition to register')
    assert.equal(tabDef.title('sidebar://page/mneko'), 'Mneko')
    assert.equal(tabDef.guide.length, 1)
    assert.equal(tabDef.guide[0].title(), 'Mneko')
    assert.equal(tabDef.guide[0].description(), '浏览对话主题、原文脉络与交办任务')

    activeLocale = 'en'
    assert.equal(tabDef.guide[0].description(), 'Browse conversation topics, source threads, and tasks')

    // Dynamic service teardown & re-provide transitions cleanly without Proxy errors
    const fiber2Ctx = new Context()
    fiber2Ctx.on('internal/error', err => cordisErrors.push(err))
    try {
      const dynamic = createMockClientServices()
      fiber2Ctx.provide('slots', dynamic.slots)
      fiber2Ctx.provide('connection', dynamic.connection)
      const dynamicFiber = fiber2Ctx.plugin(client.exports)
      await dynamicFiber
      assert.equal([...dynamic.registeredSlots.values()].some(e => e.options.name === 'shell.overlay'), true)

      const disposeTabs = fiber2Ctx.provide('sidebarRightTabs', sidebarRightTabs)
      const disposeRight = fiber2Ctx.provide('sidebarRight', sidebarRight)
      assert.equal([...dynamic.registeredSlots.values()].some(e => e.options.name === 'shell.overlay'), false)
      assert.equal([...dynamic.registeredSlots.values()].some(e => e.options.name === 'sidebar.right.pane.tab'), true)

      await disposeRight()
      await disposeTabs()
      assert.equal([...dynamic.registeredSlots.values()].some(e => e.options.name === 'shell.overlay'), true)
      await dynamicFiber.dispose()
    } finally {
      await fiber2Ctx.fiber.dispose()
    }

    assert.equal(cordisErrors.length, 0)
    await fiber.dispose()
  } finally {
    await ctx.fiber.dispose()
    client.restore()
  }
})

test('dsh-mneko host plugin mounts inside a real @deepseek-ai/cordis Context both with and without optional host services', async () => {
  const cordisErrors = []

  // 1. Minimal Context with zero services provided
  const bareCtx = new Context()
  bareCtx.on('internal/error', err => cordisErrors.push(err))
  try {
    const bareFiber = bareCtx.plugin(hostPlugin, { autoStart: false, runtimeFile: '/tmp/nonexistent-mneko-runtime.json' })
    await bareFiber
    assert.equal(cordisErrors.length, 0)
    await bareFiber.dispose()
  } finally {
    await bareCtx.fiber.dispose()
  }

  // 2. Full Host Context with connection, webServer, agents, tools, systemPrompt, credentials provided via ctx.provide
  const fullCtx = new Context()
  fullCtx.on('internal/error', err => cordisErrors.push(err))
  try {
    const rpcChannels = new Map()
    const registeredTools = []
    const registeredCommands = new Map()
    const promptSections = []
    let agentHookInstalled = false

    fullCtx.provide('webServer', {})
    fullCtx.provide('connection', {
      rpc: {
        handle(channel, handler) {
          rpcChannels.set(channel, handler)
          return () => rpcChannels.delete(channel)
        },
      },
    })
    fullCtx.provide('credentials', {
      async describe() { return { configured: false } },
      async resolve() { return undefined },
    })
    fullCtx.provide('agents', {
      roots: () => [
        {
          id: 'root-agent-1',
          session: { header: { cwd: '/tmp' } },
          ctx: {
            on(event) {
              if (event === 'agent/pre-step') agentHookInstalled = true
              return () => {}
            },
          },
        },
      ],
    })
    fullCtx.provide('tools', {
      register(def) {
        registeredTools.push(def.name)
        return () => {}
      },
    })
    fullCtx.provide('commands', {
      register(def) {
        registeredCommands.set(def.name, def)
        return () => registeredCommands.delete(def.name)
      },
    })
    fullCtx.provide('systemPrompt', {
      section(def) {
        promptSections.push(def.name)
        return () => {}
      },
    })

    const fullFiber = fullCtx.plugin(hostPlugin, { autoStart: false, runtimeFile: '/tmp/nonexistent-mneko-runtime.json' })
    await fullFiber
    // Wait a microtask for sub-fibers created by ctx.inject(...) to settle
    await new Promise(resolve => setImmediate(resolve))

    assert.equal(cordisErrors.length, 0, `unexpected Cordis errors: ${cordisErrors.map(String).join('; ')}`)
    assert.equal(rpcChannels.has(hostPlugin.MNEKO_RPC_CHANNEL), true)
    assert.deepEqual(registeredTools.sort(), ['mneko_recall', 'mneko_swarm', 'mneko_zoom'])
    assert.deepEqual([...registeredCommands.keys()], ['mneko-swarm'])
    assert.deepEqual(promptSections, ['mneko:routing'])
    assert.equal(agentHookInstalled, true)

    const rpcHandler = rpcChannels.get(hostPlugin.MNEKO_RPC_CHANNEL)
    const statusRes = await rpcHandler('status', { theme: 'dark' })
    assert.equal(statusRes.ok, true)
    assert.equal(statusRes.value.online, false)

    await fullFiber.dispose()
  } finally {
    await fullCtx.fiber.dispose()
  }
})
