import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { MNEKO_EMBED_PROTOCOL } from '../lib/index.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const req = createRequire(path.join(ROOT, 'package.json'))
const React = req('react')
const { createRoot } = req('react-dom/client')
const act = React.act ?? req('react-dom/test-utils').act

class FakeNode {
  constructor(nodeType, nodeName, ownerDocument) {
    this.nodeType = nodeType
    this.nodeName = nodeName
    this.ownerDocument = ownerDocument
    this.parentNode = null
    this.childNodes = []
  }
  get firstChild() {
    return this.childNodes[0] ?? null
  }
  get nextSibling() {
    if (!this.parentNode) return null
    const idx = this.parentNode.childNodes.indexOf(this)
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child)
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }
  insertBefore(child, before) {
    if (!before) return this.appendChild(child)
    if (child.parentNode) child.parentNode.removeChild(child)
    const idx = this.childNodes.indexOf(before)
    child.parentNode = this
    if (idx >= 0) this.childNodes.splice(idx, 0, child)
    else this.childNodes.push(child)
    return child
  }
  removeChild(child) {
    const idx = this.childNodes.indexOf(child)
    if (idx >= 0) this.childNodes.splice(idx, 1)
    child.parentNode = null
    return child
  }
}

class FakeElement extends FakeNode {
  constructor(tagName, ownerDocument, namespaceURI = 'http://www.w3.org/1999/xhtml') {
    super(1, tagName.toUpperCase(), ownerDocument)
    this.tagName = tagName.toUpperCase()
    this.namespaceURI = namespaceURI
    this.attributes = new Map()
    this.dataset = {}
    this.style = {
      setProperty(k, v) { this[k] = v },
      removeProperty(k) { delete this[k] },
    }
    this.listeners = new Map()
    this.textContent = ''
    if (this.tagName === 'IFRAME') {
      this.postedMessages = []
      this.contentWindow = {
        postMessage: (message, targetOrigin) => {
          this.postedMessages.push({ message, targetOrigin })
        },
      }
    }
  }
  setAttribute(name, value) {
    const str = String(value)
    this.attributes.set(name, str)
    if (name === 'src') this.src = str
    if (name === 'title') this.title = str
    if (name === 'class') this.className = str
  }
  removeAttribute(name) {
    this.attributes.delete(name)
  }
  hasAttribute(name) {
    return this.attributes.has(name)
  }
  addEventListener(type, fn) {
    const list = this.listeners.get(type) ?? []
    list.push(fn)
    this.listeners.set(type, list)
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type) ?? []
    this.listeners.set(type, list.filter(x => x !== fn))
  }
  findFirst(predicate) {
    if (predicate(this)) return this
    for (const child of this.childNodes) {
      if (child instanceof FakeElement) {
        const found = child.findFirst(predicate)
        if (found) return found
      }
    }
    return null
  }
}

class FakeIFrameElement extends FakeElement {
  constructor(ownerDocument, namespaceURI) {
    super('iframe', ownerDocument, namespaceURI)
    this.contentDocument = null
  }
}

function createFakeDomEnvironment() {
  const winListeners = new Map()
  const docListeners = new Map()

  const fakeDoc = {
    nodeType: 9,
    nodeName: '#document',
    activeElement: null,
    createElement(tag) {
      return String(tag).toLowerCase() === 'iframe'
        ? new FakeIFrameElement(fakeDoc)
        : new FakeElement(tag, fakeDoc)
    },
    createElementNS(ns, tag) {
      return new FakeElement(tag, fakeDoc, ns)
    },
    createTextNode(text) {
      const node = new FakeNode(3, '#text', fakeDoc)
      node.nodeValue = String(text)
      return node
    },
    createComment(text) {
      const node = new FakeNode(8, '#comment', fakeDoc)
      node.nodeValue = String(text)
      return node
    },
    querySelector: () => null,
    addEventListener(type, fn) {
      const list = docListeners.get(type) ?? []
      list.push(fn)
      docListeners.set(type, list)
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) ?? []
      docListeners.set(type, list.filter(x => x !== fn))
    },
  }
  fakeDoc.documentElement = new FakeElement('html', fakeDoc)
  fakeDoc.documentElement.lang = 'zh-CN'
  fakeDoc.head = new FakeElement('head', fakeDoc)
  fakeDoc.body = new FakeElement('body', fakeDoc)
  fakeDoc.documentElement.appendChild(fakeDoc.head)
  fakeDoc.documentElement.appendChild(fakeDoc.body)

  let loadedModule = null
  const fakeWin = {
    innerWidth: 1440,
    document: fakeDoc,
    Node: FakeNode,
    Element: FakeElement,
    HTMLElement: FakeElement,
    HTMLIFrameElement: FakeIFrameElement,
    __ModuleLoader__: {
      load(spec) {
        loadedModule = spec
      },
    },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    addEventListener(type, fn) {
      const list = winListeners.get(type) ?? []
      list.push(fn)
      winListeners.set(type, list)
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type) ?? []
      winListeners.set(type, list.filter(x => x !== fn))
    },
    dispatch(type, event) {
      for (const fn of [...(winListeners.get(type) ?? [])]) fn(event)
    },
  }
  fakeDoc.defaultView = fakeWin

  class FakeMutationObserver {
    observe() {}
    disconnect() {}
  }

  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLIFrameElement: globalThis.HTMLIFrameElement,
    HTMLElement: globalThis.HTMLElement,
    Element: globalThis.Element,
    Node: globalThis.Node,
    MutationObserver: globalThis.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  }
  globalThis.window = fakeWin
  globalThis.document = fakeDoc
  globalThis.HTMLIFrameElement = FakeIFrameElement
  globalThis.HTMLElement = FakeElement
  globalThis.Element = FakeElement
  globalThis.Node = FakeNode
  globalThis.MutationObserver = FakeMutationObserver
  globalThis.IS_REACT_ACT_ENVIRONMENT = true

  return {
    fakeWin,
    fakeDoc,
    getLoadedModule: () => loadedModule,
    restore() {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete globalThis[k]
        else globalThis[k] = v
      }
    },
  }
}

test('MnekoEmbedFrame suppresses passive workspace mneko:context while preserving explicit selection and query', async () => {
  const clientCode = await fs.readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  const env = createFakeDomEnvironment()
  const container = env.fakeDoc.createElement('div')
  env.fakeDoc.body.appendChild(container)
  let root = null

  try {
    new Function('window', 'document', clientCode)(env.fakeWin, env.fakeDoc)
    const spec = env.getLoadedModule()
    assert.ok(spec, 'expected lib/client.js to load via __ModuleLoader__')
    const clientExports = spec.factory(id => req(id))
    const { MnekoEmbedFrame } = clientExports
    assert.ok(MnekoEmbedFrame, 'expected MnekoEmbedFrame export')

    const embedUrl = 'http://127.0.0.1:18421/app/?host=dsh&theme=light#token=tok-1'
    root = createRoot(container)

    // 1. Mount with passive workspace only (no selection, no query)
    await act(async () => {
      root.render(
        React.createElement(MnekoEmbedFrame, {
          embedUrl,
          dark: false,
          workspace: '/Users/grivn/workspace-empty',
        }),
      )
    })

    const iframe = container.findFirst(el => el.tagName === 'IFRAME')
    assert.ok(iframe, 'expected iframe element to render')
    assert.equal(iframe.postedMessages.length, 0)

    // Handshake: iframe posts mneko:ready
    await act(async () => {
      env.fakeWin.dispatch('message', {
        source: iframe.contentWindow,
        origin: 'http://127.0.0.1:18421',
        data: { protocol: MNEKO_EMBED_PROTOCOL, type: 'mneko:ready' },
      })
    })

    // Only mneko:theme is sent; passive workspace must NOT send mneko:context
    const contextMessages = () =>
      iframe.postedMessages.filter(entry => entry.message?.type === 'mneko:context')

    assert.equal(
      iframe.postedMessages.some(entry => entry.message?.type === 'mneko:theme'),
      true,
      'expected mneko:theme handshake message',
    )
    assert.deepEqual(contextMessages(), [], 'passive workspace on ready must not emit mneko:context')

    // 2. Passive workspace switches & whitespace-only query must NOT emit mneko:context
    for (const nextProps of [
      { workspace: '/Users/grivn/workspace-two' },
      { workspace: '/Users/grivn/workspace-three', query: '' },
      { workspace: '/Users/grivn/workspace-three', query: '   ' },
      { workspace: undefined, query: ' \t ' },
    ]) {
      await act(async () => {
        root.render(
          React.createElement(MnekoEmbedFrame, {
            embedUrl,
            dark: false,
            ...nextProps,
          }),
        )
      })
    }
    assert.deepEqual(
      contextMessages(),
      [],
      'passive workspace changes or blank queries must never emit mneko:context',
    )

    // 3. Explicit viewId selection emits mneko:context once, and subsequent workspace changes do not replay or emit passive workspace
    const viewSelection = { viewId: 'view-42' }
    await act(async () => {
      root.render(
        React.createElement(MnekoEmbedFrame, {
          embedUrl,
          dark: false,
          workspace: '/Users/grivn/workspace-a',
          selection: viewSelection,
        }),
      )
    })
    assert.equal(contextMessages().length, 1)
    assert.deepEqual(contextMessages()[0], {
      targetOrigin: 'http://127.0.0.1:18421',
      message: {
        protocol: MNEKO_EMBED_PROTOCOL,
        type: 'mneko:context',
        viewId: 'view-42',
      },
    })

    await act(async () => {
      root.render(
        React.createElement(MnekoEmbedFrame, {
          embedUrl,
          dark: false,
          workspace: '/Users/grivn/workspace-b',
          selection: viewSelection,
        }),
      )
    })
    assert.equal(
      contextMessages().length,
      1,
      'changing workspace after a click must neither replay selection nor emit passive workspace context',
    )

    // 4. Explicit pane selection ('settings' / 'topics') emits mneko:context
    await act(async () => {
      root.render(
        React.createElement(MnekoEmbedFrame, {
          embedUrl,
          dark: false,
          workspace: '/Users/grivn/workspace-b',
          selection: { pane: 'settings' },
        }),
      )
    })
    assert.equal(contextMessages().length, 2)
    assert.deepEqual(contextMessages()[1].message, {
      protocol: MNEKO_EMBED_PROTOCOL,
      type: 'mneko:context',
      pane: 'settings',
    })

    await act(async () => {
      root.render(
        React.createElement(MnekoEmbedFrame, {
          embedUrl,
          dark: false,
          workspace: '/Users/grivn/workspace-b',
          selection: { pane: 'topics' },
        }),
      )
    })
    assert.equal(contextMessages().length, 3)
    assert.deepEqual(contextMessages()[2].message, {
      protocol: MNEKO_EMBED_PROTOCOL,
      type: 'mneko:context',
      pane: 'topics',
    })

    // 5. Explicit non-empty query emits trimmed query (with optional workspace when present, and without workspace when absent)
    await act(async () => {
      root.render(
        React.createElement(MnekoEmbedFrame, {
          embedUrl,
          dark: false,
          workspace: '/Users/grivn/workspace-b',
          selection: undefined,
          query: '  finder dialog bug  ',
        }),
      )
    })
    assert.equal(contextMessages().length, 4)
    assert.deepEqual(contextMessages()[3].message, {
      protocol: MNEKO_EMBED_PROTOCOL,
      type: 'mneko:context',
      query: 'finder dialog bug',
      workspace: '/Users/grivn/workspace-b',
    })

    await act(async () => {
      root.render(
        React.createElement(MnekoEmbedFrame, {
          embedUrl,
          dark: false,
          workspace: undefined,
          selection: undefined,
          query: '#12',
        }),
      )
    })
    assert.equal(contextMessages().length, 5)
    assert.deepEqual(contextMessages()[4].message, {
      protocol: MNEKO_EMBED_PROTOCOL,
      type: 'mneko:context',
      query: '#12',
    })
  } finally {
    if (root) {
      try {
        await act(async () => {
          root.unmount()
        })
      } catch {}
    }
    env.restore()
  }
})
