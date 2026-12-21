import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { MnekoSettings, MnekoSettingsIcon } from './settings.tsx'
import { MnekoMark } from './mark.tsx'
import { MnekoEmbedFrame, type MnekoEmbedFrameHandle } from './embed-frame.tsx'
import { MNEKO_PLUGIN_ID, MNEKO_RPC_CHANNEL, type MnekoClientStatus, type MnekoPreferenceKey, type MnekoRpcResult } from './protocol.ts'
import clientCss from './client.css'

export const inject = ['slots', 'connection']

const STYLE_TAG_ID = `${MNEKO_PLUGIN_ID}/client.css`
const WIDTH_STORAGE_KEY = 'dsh-mneko:panel-width'
const DEFAULT_PANEL_WIDTH = 440
const MIN_PANEL_WIDTH = 360
const MAX_PANEL_WIDTH = 680

interface ClientRpcHandle {
  call(channel: string, endpoint: string, payload: unknown, signal?: AbortSignal): Promise<MnekoRpcResult<unknown>>
}

interface SlotRegistryLike {
  inject(name: string, factory: () => (() => void) | void): () => void
  register(options: Record<string, unknown>, component: React.ComponentType<any>): () => void
}

interface DshClientContextLike {
  slots: SlotRegistryLike
  connection: { rpc: ClientRpcHandle }
  on(event: string, listener: (...args: any[]) => void): () => void
  effect(callback: () => (() => void) | void, label?: string): () => void
}

interface SessionSummaryLike {
  id?: string
  cwd?: string
  workspaceId?: string
}

interface SessionListLike {
  current?: string
  byId?: Record<string, SessionSummaryLike | undefined>
}

interface WorkspaceItemLike {
  workspaceId?: string
  id?: string
  path?: string
}

interface WorkspaceListLike {
  items?: readonly WorkspaceItemLike[]
  recentWorkspaceId?: string
}

type SelectorHook<T> = <R>(selector: (state: T) => R) => R

interface MnekoUiSnapshot {
  open: boolean
  fullscreen: boolean
  hasOpened: boolean
  width: number
  selection?: { viewId: string } | { pane: 'settings' | 'topics' }
  saving?: MnekoPreferenceKey
  preferenceError?: string
  status: MnekoClientStatus | null
  starting: boolean
  statusError?: string
}

function clampWidth(px: number): number {
  const maxAllowed = typeof window !== 'undefined' ? Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, window.innerWidth - 160)) : MAX_PANEL_WIDTH
  return Math.max(MIN_PANEL_WIDTH, Math.min(maxAllowed, Math.round(px)))
}

function readStoredWidth(): number {
  try {
    const raw = localStorage.getItem(WIDTH_STORAGE_KEY)
    const parsed = raw ? Number(raw) : NaN
    if (Number.isFinite(parsed) && parsed >= MIN_PANEL_WIDTH) return clampWidth(parsed)
  } catch {}
  return DEFAULT_PANEL_WIDTH
}

function isDarkThemeActive(): boolean {
  if (typeof document === 'undefined') return false
  return document.body.hasAttribute('data-ds-dark-theme')
}

function readDshThemeVars(): Record<string, string> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return {}
  const cs = window.getComputedStyle(document.body)
  const pick = (name: string): string | undefined => {
    const val = cs.getPropertyValue(name).trim()
    return val && val.length <= 64 ? val : undefined
  }
  const map: Record<string, string> = {}
  const assign = (target: string, source: string) => {
    const val = pick(source)
    if (val) map[target] = val
  }
  assign('--background', '--dsw-alias-bg-base')
  assign('--card', '--dsw-alias-bg-base')
  assign('--foreground', '--dsw-alias-label-primary')
  assign('--muted-foreground', '--dsw-alias-label-secondary')
  assign('--border', '--dsw-alias-border-l2')
  assign('--card-border', '--dsw-alias-border-l1')
  assign('--primary', '--dsw-alias-state-business-primary')
  assign('--success', '--dsw-alias-state-success-primary')
  assign('--warning', '--dsw-alias-state-warn-primary')
  return map
}

function useDshTheme(): { dark: boolean; vars: Record<string, string> } {
  const [state, setState] = useState(() => ({
    dark: isDarkThemeActive(),
    vars: readDshThemeVars(),
  }))

  useEffect(() => {
    if (typeof document === 'undefined') return
    const sync = () => {
      const dark = isDarkThemeActive()
      const vars = readDshThemeVars()
      setState(prev => {
        if (prev.dark === dark && JSON.stringify(prev.vars) === JSON.stringify(vars)) return prev
        return { dark, vars }
      })
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-ds-dark-theme', 'class', 'style'],
    })
    return () => observer.disconnect()
  }, [])

  return state
}

function resolveActiveWorkspace(
  sessions: SessionListLike | undefined,
  workspaces: WorkspaceListLike | undefined,
  explicitSessionId?: string,
): string | undefined {
  const sid = explicitSessionId || sessions?.current
  const session = sid ? sessions?.byId?.[sid] : undefined
  if (session?.cwd && session.cwd.trim()) return session.cwd.trim()
  const wsId = session?.workspaceId || workspaces?.recentWorkspaceId
  if (wsId && Array.isArray(workspaces?.items)) {
    const found = workspaces.items.find(item => (item?.workspaceId ?? item?.id) === wsId)
    if (found?.path && found.path.trim()) return found.path.trim()
  }
  return undefined
}

export class MnekoUiController {
  private state: MnekoUiSnapshot = {
    open: false,
    fullscreen: false,
    hasOpened: false,
    width: readStoredWidth(),
    status: null,
    starting: false,
  }
  private readonly listeners = new Set<() => void>()
  private refreshInFlight: Promise<void> | null = null
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private disposed = false

  constructor(private readonly rpc: ClientRpcHandle) {}

  useHostModel = async (confirm: boolean): Promise<boolean> => {
    const reply = await this.rpc.call(MNEKO_RPC_CHANNEL, confirm ? 'use-deepseek' : 'model-offer', confirm ? { confirmed: true } : {})
    return reply.ok && reply.value === true
  }

  getSnapshot = (): MnekoUiSnapshot => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private update(patch: Partial<MnekoUiSnapshot>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  toggle = (): void => {
    if (this.state.open) {
      this.close()
    } else {
      this.open()
    }
  }

  open = (viewId?: string): void => {
    if (this.state.status?.preferences?.enabled === false) return
    this.update({ open: true, hasOpened: true, selection: viewId ? { viewId } : undefined })
    void this.refresh(true)
  }

  openPage = (pane: 'settings' | 'topics'): void => {
    if (this.state.status?.preferences?.enabled === false) return
    this.update({ open: true, hasOpened: true, fullscreen: false, selection: { pane } })
    void this.refresh(true)
  }

  change = async (key: MnekoPreferenceKey, value: boolean): Promise<void> => {
    const current = this.state.status?.preferences
    if (this.disposed || !current?.writable || this.state.saving || current[key] === value) return
    this.update({ saving: key, preferenceError: undefined })
    try {
      // Profile reconciliation may replace the RPC handler. Confirm the new
      // value from the active Host even if the retiring handler disconnected.
      await this.rpc.call(MNEKO_RPC_CHANNEL, 'set-preference', { key, value }).catch(() => undefined)
      if (this.disposed) return
      await this.refreshInFlight
      await this.refresh()
      if (this.state.status?.preferences?.[key] !== value) {
        this.update({ preferenceError: '设置未生效，请重新检测后再试。' })
      }
    } finally {
      if (!this.disposed) this.update({ saving: undefined })
    }
  }

  close = (): void => {
    this.update({ open: false, fullscreen: false })
  }

  setFullscreen = (fullscreen: boolean): void => {
    this.update({ fullscreen, ...(fullscreen ? { open: true, hasOpened: true } : {}) })
  }

  setWidth = (px: number): void => {
    const clamped = clampWidth(px)
    if (clamped === this.state.width) return
    this.update({ width: clamped })
    try {
      localStorage.setItem(WIDTH_STORAGE_KEY, String(clamped))
    } catch {}
  }

  refresh = async (connect = false): Promise<void> => {
    if (this.disposed) return
    if (this.refreshInFlight) return this.refreshInFlight
    const task = (async () => {
      try {
        const theme = isDarkThemeActive() ? 'dark' : 'light'
        const res = await this.rpc.call(MNEKO_RPC_CHANNEL, connect ? 'connect' : 'discover', { theme })
        if (this.disposed) return
        if (res.ok && res.value && typeof res.value === 'object') {
          const status = res.value as MnekoClientStatus
          const disabled = status.preferences?.enabled === false
          this.update({ status, statusError: status.error,
            ...(disabled ? { open: false, hasOpened: false, fullscreen: false, selection: undefined } : {}),
          })
        } else if (!res.ok) {
          this.update({ statusError: res.error?.message || '无法连接 DSH Mneko 宿主通道' })
        }
      } catch (err) {
        if (!this.disposed) {
          this.update({ statusError: err instanceof Error ? err.message : String(err) })
        }
      }
    })().finally(() => {
      this.refreshInFlight = null
    })
    this.refreshInFlight = task
    return task
  }

  startLocal = async (): Promise<void> => {
    if (this.disposed || this.state.starting) return
    this.update({ starting: true, statusError: undefined })
    try {
      const theme = isDarkThemeActive() ? 'dark' : 'light'
      const res = await this.rpc.call(MNEKO_RPC_CHANNEL, 'start', { theme })
      if (this.disposed) return
      if (res.ok && res.value && typeof res.value === 'object') {
        const status = res.value as MnekoClientStatus
        this.update({
          status,
          starting: false,
          statusError: status.online ? undefined : (status.error || '未能启动本地 Mneko 服务，请确认已安装 Mneko。'),
        })
      } else {
        this.update({
          starting: false,
          statusError: !res.ok ? (res.error?.message || '启动本地 Mneko 失败') : '启动本地 Mneko 失败',
        })
      }
    } catch (err) {
      if (!this.disposed) {
        this.update({
          starting: false,
          statusError: err instanceof Error ? err.message : String(err),
        })
      }
    }
  }

  startBackgroundProbe(): () => void {
    void this.refresh(true)
    this.pollTimer = setInterval(() => {
      if (this.disposed) return
      if (!this.state.status?.online && this.state.status?.preferences?.enabled !== false) {
        void this.refresh()
      }
    }, 15000)
    return () => {
      this.disposed = true
      if (this.pollTimer) {
        clearInterval(this.pollTimer)
        this.pollTimer = null
      }
    }
  }
}

function HostModelOffer({ controller }: { controller: MnekoUiController }) {
  const [state, setState] = useState<'hidden' | 'offer' | 'saving' | 'failed'>('hidden')
  useEffect(() => {
    let live = true
    void controller.useHostModel(false).then(offer => {
      if (live && offer) setState('offer')
    }).catch(() => {})
    return () => { live = false }
  }, [controller])
  if (state === 'hidden') return null
  const save = async () => {
    setState('saving')
    const ok = await controller.useHostModel(true).catch(() => false)
    setState(ok ? 'hidden' : 'failed')
  }
  return <div className="dsh-mneko-model-offer" data-testid="dsh-mneko-model-offer">
    <strong>用 DSH 的 DeepSeek API Key 整理主题</strong>
    <div>确认后将密钥复制到本机 Mneko。整理已授权的对话会使用 DeepSeek 额度，可在模型设置中移除。</div>
    {state === 'failed' && <div role="alert">未能确认结果，请在模型设置里核对。</div>}
    <div className="dsh-mneko-offline-actions">
      <button type="button" className="dsh-mneko-btn-primary" disabled={state === 'saving'} onClick={() => void save()}>
        {state === 'saving' ? '正在配置…' : '确认使用'}
      </button>
      <button type="button" className="dsh-mneko-btn-ghost" disabled={state === 'saving'} onClick={() => setState('hidden')}>暂不使用</button>
    </div>
  </div>
}

function MnekoSidebarFooterAction({
  wide,
  controller,
}: {
  wide: boolean
  controller: MnekoUiController
}) {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  if (snap.status?.preferences?.enabled === false) return null
  const online = Boolean(snap.status?.online)
  const label = online ? 'Mneko（已连接）' : 'Mneko'

  return (
    <button
      type="button"
      className={`dsh-mneko-footer-btn ${wide ? '' : 'is-rail'} ${snap.open ? 'is-open' : ''}`}
      onClick={controller.toggle}
      title={`${label} (⌥M)`}
      aria-label={label}
      aria-pressed={snap.open}
      data-testid="dsh-mneko-sidebar-btn"
    >
      <span className="dsh-mneko-footer-icon">
        <MnekoMark size={18} />
        {!wide && online && <span className="dsh-mneko-rail-dot" />}
      </span>
      {wide ? (
        <>
          <span className="dsh-mneko-footer-label">Mneko</span>
          <span className={`dsh-mneko-status-dot ${online ? 'is-online' : ''}`} />
        </>
      ) : null}
    </button>
  )
}

function MnekoHeaderUtility({ controller }: { controller: MnekoUiController }) {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  if (snap.status?.preferences?.enabled === false) return null
  const online = Boolean(snap.status?.online)

  return (
    <button
      type="button"
      className={`dsh-mneko-header-pill ${snap.open ? 'is-open' : ''}`}
      onClick={controller.toggle}
      title="打开或收起 Mneko (⌥M)"
      aria-label={online ? 'Mneko（已连接）' : 'Mneko'}
      aria-pressed={snap.open}
      data-testid="dsh-mneko-header-btn"
    >
      <span className={`dsh-mneko-status-dot ${online ? 'is-online' : ''}`} />
      <MnekoMark size={19} />
    </button>
  )
}

function MnekoOverlaySurface({
  controller,
  useSessions,
  useWorkspaces,
}: {
  controller: MnekoUiController
  useSessions?: SelectorHook<SessionListLike>
  useWorkspaces?: SelectorHook<WorkspaceListLike>
}) {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const theme = useDshTheme()
  const frameRef = useRef<MnekoEmbedFrameHandle | null>(null)
  const [dragging, setDragging] = useState(false)

  const sessions = useSessions ? useSessions(s => s) : undefined
  const workspaces = useWorkspaces ? useWorkspaces(w => w) : undefined
  const activeWorkspace = useMemo(
    () => resolveActiveWorkspace(sessions, workspaces),
    [sessions, workspaces],
  )

  const exitFullscreen = useCallback(() => {
    frameRef.current?.setMode('companion')
    controller.setFullscreen(false)
  }, [controller])

  useEffect(() => {
    if (typeof document === 'undefined') return
    const docked = snap.open && !snap.fullscreen
    if (docked) {
      document.body.dataset.dshMnekoDocked = 'true'
      document.body.style.setProperty('--dsh-mneko-dock-width', `${snap.width}px`)
      if (dragging) {
        document.body.dataset.dshMnekoDragging = 'true'
      } else {
        delete document.body.dataset.dshMnekoDragging
      }
    } else {
      delete document.body.dataset.dshMnekoDocked
      delete document.body.dataset.dshMnekoDragging
      document.body.style.removeProperty('--dsh-mneko-dock-width')
    }
    return () => {
      delete document.body.dataset.dshMnekoDocked
      delete document.body.dataset.dshMnekoDragging
      document.body.style.removeProperty('--dsh-mneko-dock-width')
    }
  }, [snap.open, snap.fullscreen, snap.width, dragging])

  useEffect(() => {
    if (snap.status?.preferences?.enabled === false) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && snap.open && snap.fullscreen) {
        e.preventDefault()
        exitFullscreen()
        return
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyM') {
        e.preventDefault()
        controller.toggle()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [snap.open, snap.fullscreen, exitFullscreen, controller, snap.status?.preferences?.enabled])

  const onResizeStart = useCallback((ev: React.PointerEvent<HTMLDivElement>) => {
    if (snap.fullscreen) return
    ev.preventDefault()
    const target = ev.currentTarget
    target.setPointerCapture(ev.pointerId)
    setDragging(true)

    const onMove = (moveEv: PointerEvent) => {
      controller.setWidth(window.innerWidth - moveEv.clientX)
    }
    const onEnd = () => {
      setDragging(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }, [snap.fullscreen, controller])

  if ((!snap.open && !snap.hasOpened) || snap.status?.preferences?.enabled === false) return null

  const embedUrl = snap.status?.online ? (snap.status.embedUrl ?? null) : null

  return (
    <>
      {snap.open && snap.fullscreen ? (
        <div
          className="dsh-mneko-overlay-backdrop"
          onClick={exitFullscreen}
          data-testid="dsh-mneko-fullscreen-backdrop"
        />
      ) : null}

      {snap.open && !snap.fullscreen ? (
        <button
          type="button"
          className="dsh-mneko-edge-close"
          style={{ right: `min(${snap.width + 8}px, 100vw - 34px)` }}
          onClick={controller.close}
          title="关闭 Mneko 面板"
          aria-label="关闭 Mneko 面板"
          data-testid="dsh-mneko-close-btn"
        >
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
          </svg>
        </button>
      ) : null}

      <aside
        className={[
          'dsh-mneko-drawer',
          snap.open ? '' : 'is-hidden',
          snap.fullscreen ? 'is-fullscreen' : '',
          dragging ? 'is-dragging' : '',
        ].filter(Boolean).join(' ')}
        style={snap.fullscreen ? undefined : { width: `${snap.width}px` }}
        aria-label="Mneko"
        data-testid="dsh-mneko-drawer"
        data-fullscreen={snap.fullscreen ? 'true' : 'false'}
      >
        {!snap.fullscreen ? (
          <div
            className="dsh-mneko-resize-handle"
            onPointerDown={onResizeStart}
            title="拖拽调整宽度"
          />
        ) : null}
        <div className="dsh-mneko-iframe-wrap">
          {dragging ? <div className="dsh-mneko-drag-shield" /> : null}
          <MnekoEmbedFrame
            ref={frameRef}
            modelOffer={<HostModelOffer controller={controller} />}
            embedUrl={embedUrl}
            dark={theme.dark}
            themeVars={theme.vars}
            selection={snap.selection}
            workspace={activeWorkspace}
            canAutoStart={Boolean(snap.status?.canAutoStart)}
            starting={snap.starting}
            statusError={snap.statusError}
            onStartLocal={controller.startLocal}
            onRetryDiscover={() => void controller.refresh(true)}
            onFullscreenChange={controller.setFullscreen}
          />
        </div>
      </aside>
    </>
  )
}

function MnekoConversationTab({
  controller,
  sessionId,
  useSessions,
  useWorkspaces,
}: {
  controller: MnekoUiController
  sessionId?: string
  useSessions?: SelectorHook<SessionListLike>
  useWorkspaces?: SelectorHook<WorkspaceListLike>
}) {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const theme = useDshTheme()
  const sessions = useSessions ? useSessions(s => s) : undefined
  const workspaces = useWorkspaces ? useWorkspaces(w => w) : undefined
  const workspace = useMemo(
    () => resolveActiveWorkspace(sessions, workspaces, sessionId),
    [sessions, workspaces, sessionId],
  )
  const embedUrl = snap.status?.online ? (snap.status.embedUrl ?? null) : null

  useEffect(() => { void controller.refresh(true) }, [controller])

  return (
    <div className="dsh-mneko-tab-view" data-testid="dsh-mneko-conv-tab">
      <MnekoEmbedFrame
        modelOffer={<HostModelOffer controller={controller} />}
        embedUrl={embedUrl}
        dark={theme.dark}
        themeVars={theme.vars}
        workspace={workspace}
        canAutoStart={Boolean(snap.status?.canAutoStart)}
        starting={snap.starting}
        statusError={snap.statusError}
        onStartLocal={controller.startLocal}
        onRetryDiscover={() => void controller.refresh(true)}
      />
    </div>
  )
}

function mountClientStyle(): () => void {
  if (typeof document === 'undefined') return () => {}
  let tag = document.querySelector<HTMLStyleElement>(`style[data-plugin-css=${JSON.stringify(STYLE_TAG_ID)}]`)
  const created = !tag
  if (!tag) {
    tag = document.createElement('style')
    tag.dataset.plugin = MNEKO_PLUGIN_ID
    tag.dataset.pluginCss = STYLE_TAG_ID
    document.head.appendChild(tag)
  }
  tag.textContent = clientCss
  return () => {
    if (created && tag?.parentNode) tag.parentNode.removeChild(tag)
  }
}

export function apply(ctx: DshClientContextLike): void {
  ctx.effect(mountClientStyle, 'dsh-mneko: client styles')

  const controller = new MnekoUiController(ctx.connection.rpc)
  ctx.effect(() => controller.startBackgroundProbe(), 'dsh-mneko: runtime discovery')
  ctx.effect(() => {
    const onOpen = (event: Event) => {
      if (controller.getSnapshot().status?.preferences?.enabled === false) return
      const id = (event as CustomEvent).detail?.viewId
      if (id != null && (typeof id !== 'string' || !id || id.length > 512)) return
      controller.open(id)
      event.preventDefault()
    }
    window.addEventListener('dsh-mneko:open', onOpen)
    return () => window.removeEventListener('dsh-mneko:open', onOpen)
  }, 'dsh-mneko: open topic from Mnemon')
  ctx.on('connection/reset', () => {
    void controller.refresh()
  })

  ctx.slots.inject('sidebar.footer.action', () =>
    ctx.slots.register(
      {
        name: 'sidebar.footer.action',
        id: 'mneko',
        order: 20,
        inject: () => ({ controller }),
      },
      MnekoSidebarFooterAction,
    ),
  )

  ctx.slots.inject('conversation.session.header.utilities', () =>
    ctx.slots.register(
      {
        name: 'conversation.session.header.utilities',
        id: 'mneko',
        order: 20,
        inject: () => ({ controller }),
      },
      MnekoHeaderUtility,
    ),
  )

  ctx.slots.inject('shell.overlay', () =>
    ctx.slots.register(
      {
        name: 'shell.overlay',
        id: 'mneko',
        order: 35,
        inject: () => ({ controller }),
      },
      MnekoOverlaySurface,
    ),
  )

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'mneko', order: 30, label: () => 'Mneko', inject: () => ({ controller }),
  }, MnekoSettings))
  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon', id: 'mneko',
  }, MnekoSettingsIcon))

  // Removing the slot also removes its tab label. Returning null from the
  // component alone would leave a blank, selectable tab in the view switcher.
  ctx.slots.inject('conversation.view', () => {
    let remove: (() => void) | undefined
    const sync = () => {
      const status = controller.getSnapshot().status
      if (status?.showConversationTab && status.preferences?.enabled !== false) {
        remove ??= ctx.slots.register({
          name: 'conversation.view', id: 'mneko', order: 30, label: () => 'Mneko', inject: () => ({ controller }),
        }, MnekoConversationTab)
      } else if (remove) {
        remove()
        remove = undefined
      }
    }
    const off = controller.subscribe(sync)
    sync()
    return () => { off(); remove?.() }
  })
}
