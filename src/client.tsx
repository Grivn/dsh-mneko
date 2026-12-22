import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { MnekoSettings, MnekoSettingsIcon } from './settings.tsx'
import { MnekoMark } from './mark.tsx'
import { MnekoEmbedFrame, type MnekoEmbedFrameHandle, type MnekoEmbedFrameProps } from './embed-frame.tsx'
export { MnekoEmbedFrame, type MnekoEmbedFrameHandle, type MnekoEmbedFrameProps }
import { MNEKO_PLUGIN_ID, MNEKO_RPC_CHANNEL, type MnekoClientStatus, type MnekoDesktopUpdateInfo, type MnekoPreferenceKey, type MnekoRpcResult } from './protocol.ts'
import clientCss from './client.css'

export const inject = ['slots', 'connection']

export const MNEKO_SIDEBAR_RIGHT_TAB_ID = 'dsh-mneko/panel' as const
export const MNEKO_SIDEBAR_RIGHT_KIND = 'mneko' as const

const STYLE_TAG_ID = `${MNEKO_PLUGIN_ID}/client.css`
const WIDTH_STORAGE_KEY = 'dsh-mneko:panel-width'
const DEFAULT_PANEL_WIDTH = 440
const MIN_PANEL_WIDTH = 360
const MAX_PANEL_WIDTH = 680

export type MnekoNavigationParams = { viewId: string } | { pane: 'settings' | 'topics' }

interface ClientRpcHandle {
  call(channel: string, endpoint: string, payload: unknown, signal?: AbortSignal): Promise<MnekoRpcResult<unknown>>
}

interface SlotRegistryLike {
  inject(name: string, factory: () => (() => void) | void): () => void
  register(options: Record<string, unknown>, component: React.ComponentType<any>): () => void
}

interface ObservableSnapshotLike<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

interface SidebarRightGuideEntryLike {
  readonly id: string
  readonly order: number
  readonly title: () => string
  readonly description?: () => string
  readonly icon?: React.ComponentType<{ size?: number | string; className?: string }>
}

interface SidebarRightTabDefinitionLike {
  readonly id: string
  readonly kind: string
  readonly keepMounted?: boolean
  readonly title: (address: string) => string
  readonly guide?: readonly SidebarRightGuideEntryLike[]
}

interface SidebarRightTabRegistryLike {
  register(definition: SidebarRightTabDefinitionLike): () => void
}

interface SidebarRightTabRecordLike {
  readonly id: string
  readonly kind: string
  readonly title: string
}

interface SidebarRightControllerLike {
  readonly mounted?: ObservableSnapshotLike<string | undefined>
  readonly openTabs?: ObservableSnapshotLike<readonly unknown[]>
  openTab(kind: string, options?: { params?: unknown; replaceTab?: string; paneId?: string; preferNewPane?: boolean; revealIfOpened?: boolean }): void
  active?(): SidebarRightTabRecordLike | undefined
  isExpanded?(): boolean
  toggleExpanded?(): void
  focusedTarget?(element?: Element | null): unknown
  commandTarget?(element?: Element | null): unknown
  toggleFullscreen?(target?: unknown): void
}

interface SidebarRightTabInfoLike {
  readonly sidebar: {
    readonly expanded: boolean
    readonly fullscreen: boolean
  }
  readonly panel: {
    readonly id: string
  }
  readonly tab: SidebarRightTabRecordLike & {
    readonly visible: boolean
    readonly navigation: {
      readonly address: string
      readonly params: unknown
      readonly revision: number
    }
    readonly actions?: {
      bindCommands?(commands: { refresh?: () => void }): () => void
      close?(): void
    }
  }
}

interface LocaleServiceLike {
  readonly language?: string
  readonly current?: ObservableSnapshotLike<string>
  getLocale?(): { readonly active?: string }
  getSnapshot?(): { readonly active?: string } | string
}

interface DshClientContextLike {
  slots: SlotRegistryLike
  connection: { rpc: ClientRpcHandle }
  sidebarRight?: SidebarRightControllerLike
  sidebarRightTabs?: SidebarRightTabRegistryLike
  locale?: LocaleServiceLike
  get?(name: string): unknown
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
  selection?: MnekoNavigationParams
  saving?: MnekoPreferenceKey
  preferenceError?: string
  status: MnekoClientStatus | null
  starting: boolean
  installing: boolean
  checkingUpdate: boolean
  updateChecked: boolean
  updateInfo?: MnekoDesktopUpdateInfo
  statusError?: string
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

function isZhLocale(ctx?: DshClientContextLike): boolean {
  const locale = getOptionalService<LocaleServiceLike>(ctx, 'locale')
  const snap = locale?.getLocale?.() ?? locale?.getSnapshot?.()
  const snapLang = typeof snap === 'string' ? snap : snap?.active
  const ctxLang = snapLang ?? locale?.current?.getSnapshot?.() ?? locale?.language
  if (typeof ctxLang === 'string' && ctxLang.trim()) {
    return ctxLang.trim().toLowerCase().startsWith('zh')
  }
  if (typeof document !== 'undefined') {
    const docLang = document.documentElement?.lang?.trim()
    if (docLang) return docLang.toLowerCase().startsWith('zh')
  }
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string' && navigator.language.trim()) {
    return navigator.language.trim().toLowerCase().startsWith('zh')
  }
  return true
}

function MnekoGuideIcon({ size = 24, className }: { size?: number | string; className?: string }) {
  const numeric = typeof size === 'number' ? size : Number(size)
  const px = Number.isFinite(numeric) && numeric > 0 ? numeric : 24
  return <MnekoMark size={px} className={className} />
}

function parseNavigationParams(raw: unknown): MnekoNavigationParams | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const detail = raw as { viewId?: unknown; pane?: unknown }
  if (typeof detail.viewId === 'string') {
    const trimmed = detail.viewId.trim()
    if (trimmed && trimmed.length <= 512) return { viewId: trimmed }
  }
  if (detail.pane === 'settings' || detail.pane === 'topics') {
    return { pane: detail.pane }
  }
  return undefined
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
    installing: false,
    checkingUpdate: false,
    updateChecked: false,
  }
  private readonly listeners = new Set<() => void>()
  private refreshInFlight: Promise<void> | null = null
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private sidebarRight: SidebarRightControllerLike | null = null
  private pendingMountUnsub: (() => void) | null = null
  private disposed = false

  constructor(private readonly rpc: ClientRpcHandle) {}

  attachSidebarRight(sidebarRight: SidebarRightControllerLike | null): () => void {
    this.sidebarRight = sidebarRight
    const syncOpenState = () => {
      if (!this.sidebarRight) return
      const isOpen = Boolean(this.sidebarRight.isExpanded?.() && this.sidebarRight.active?.()?.kind === MNEKO_SIDEBAR_RIGHT_KIND)
      if (this.state.open !== isOpen) {
        this.update({ open: isOpen })
      }
    }
    const unsubMounted = sidebarRight?.mounted?.subscribe?.(syncOpenState)
    const unsubTabs = sidebarRight?.openTabs?.subscribe?.(syncOpenState)
    syncOpenState()
    return () => {
      unsubMounted?.()
      unsubTabs?.()
      this.clearPendingMountOpen()
      if (this.sidebarRight === sidebarRight) {
        this.sidebarRight = null
      }
    }
  }

  hasNativeSidebar(): boolean {
    return this.sidebarRight !== null
  }

  isPanelOpen(): boolean {
    if (this.sidebarRight) {
      return Boolean(this.sidebarRight.isExpanded?.() && this.sidebarRight.active?.()?.kind === MNEKO_SIDEBAR_RIGHT_KIND)
    }
    return this.state.open
  }

  private clearPendingMountOpen(): void {
    if (this.pendingMountUnsub) {
      const fn = this.pendingMountUnsub
      this.pendingMountUnsub = null
      fn()
    }
  }

  private openNativeTab(params?: MnekoNavigationParams): void {
    const sr = this.sidebarRight
    if (!sr) return
    this.clearPendingMountOpen()

    const commitOpen = () => {
      try {
        sr.openTab(MNEKO_SIDEBAR_RIGHT_KIND, params ? { params } : undefined)
        this.update({ open: true, hasOpened: true, selection: params })
      } catch {}
    }

    if (!sr.mounted || sr.mounted.getSnapshot() !== undefined) {
      commitOpen()
      return
    }

    this.update({ selection: params })
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsub = sr.mounted.subscribe(() => {
      if (sr.mounted?.getSnapshot() === undefined) return
      this.clearPendingMountOpen()
      commitOpen()
    })
    timer = setTimeout(() => {
      this.clearPendingMountOpen()
    }, 3000)
    this.pendingMountUnsub = () => {
      if (timer) clearTimeout(timer)
      unsub()
    }
  }

  navigateOrToggle = (params?: MnekoNavigationParams): void => {
    if (this.state.status?.preferences?.enabled === false) return
    if (this.sidebarRight) {
      const sr = this.sidebarRight
      const hasSessionMounted = !sr.mounted || sr.mounted.getSnapshot() !== undefined
      if (!params && hasSessionMounted && sr.isExpanded?.() && sr.active?.()?.kind === MNEKO_SIDEBAR_RIGHT_KIND) {
        this.clearPendingMountOpen()
        sr.toggleExpanded?.()
        this.update({ open: false, fullscreen: false })
        return
      }
      this.openNativeTab(params)
      void this.refresh(true)
      return
    }
    if (!params && this.state.open) {
      this.close()
      return
    }
    this.update({
      open: true,
      hasOpened: true,
      ...(params && 'pane' in params ? { fullscreen: false } : {}),
      selection: params,
    })
    void this.refresh(true)
  }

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
    this.navigateOrToggle()
  }

  open = (viewId?: string): void => {
    if (this.state.status?.preferences?.enabled === false) return
    const params: MnekoNavigationParams | undefined = viewId ? { viewId } : undefined
    if (this.sidebarRight) {
      this.openNativeTab(params)
      void this.refresh(true)
      return
    }
    this.update({ open: true, hasOpened: true, selection: params })
    void this.refresh(true)
  }

  openPage = (pane: 'settings' | 'topics'): void => {
    if (this.state.status?.preferences?.enabled === false) return
    if (this.sidebarRight) {
      this.openNativeTab({ pane })
      void this.refresh(true)
      return
    }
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
    this.clearPendingMountOpen()
    if (this.sidebarRight && this.sidebarRight.isExpanded?.() && this.sidebarRight.active?.()?.kind === MNEKO_SIDEBAR_RIGHT_KIND) {
      this.sidebarRight.toggleExpanded?.()
    }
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
          this.update({
            status,
            ...(status.online ? { statusError: undefined } : {}),
            ...(disabled ? { open: false, hasOpened: false, fullscreen: false, selection: undefined } : {}),
          })
          if (!status.online && status.appInstalled === false && !this.state.updateInfo && !this.state.checkingUpdate) {
            void this.checkUpdate(true)
          }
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
    if (this.disposed || this.state.starting || this.state.installing) return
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

  checkUpdate = async (silent = false): Promise<void> => {
    if (this.disposed || this.state.checkingUpdate || this.state.installing) return
    this.update({ checkingUpdate: true, ...(!silent ? { statusError: undefined } : {}) })
    try {
      const res = await this.rpc.call(MNEKO_RPC_CHANNEL, 'check-app-update', {})
      if (this.disposed) return
      if (res.ok && res.value && typeof res.value === 'object') {
        this.update({
          checkingUpdate: false,
          updateChecked: !silent ? true : this.state.updateChecked,
          updateInfo: res.value as MnekoDesktopUpdateInfo,
        })
      } else {
        this.update({
          checkingUpdate: false,
          ...(!silent ? { statusError: !res.ok ? (res.error?.message || '检查更新失败') : '检查更新失败' } : {}),
        })
      }
    } catch (err) {
      if (!this.disposed) {
        this.update({
          checkingUpdate: false,
          ...(!silent ? { statusError: err instanceof Error ? err.message : String(err) } : {}),
        })
      }
    }
  }

  installLocal = async (): Promise<void> => {
    if (this.disposed || this.state.installing || this.state.starting || this.state.status?.installingRuntime) return
    this.update({ installing: true, statusError: undefined })
    try {
      const theme = isDarkThemeActive() ? 'dark' : 'light'
      const res = await this.rpc.call(MNEKO_RPC_CHANNEL, 'install-app', { confirmed: true, theme })
      if (this.disposed) return
      if (res.ok && res.value && typeof res.value === 'object') {
        const status = res.value as MnekoClientStatus
        const ver = status.appVersion || status.version
        this.update({
          status,
          installing: false,
          ...(status.online ? {
            statusError: undefined,
            updateChecked: true,
            ...(this.state.updateInfo ? {
              updateInfo: {
                ...this.state.updateInfo,
                appInstalled: true,
                ...(ver ? { currentVersion: ver } : {}),
                updateAvailable: false,
              },
            } : {}),
          } : {
            statusError: status.error || '未能安装并启动 Mneko 桌面端。',
          }),
        })
      } else {
        this.update({
          installing: false,
          statusError: !res.ok ? (res.error?.message || '安装 Mneko 桌面端失败') : '安装 Mneko 桌面端失败',
        })
      }
    } catch (err) {
      if (!this.disposed) {
        this.update({
          installing: false,
          statusError: err instanceof Error ? err.message : String(err),
        })
      }
    }
  }

  startBackgroundProbe(): () => void {
    void this.refresh(true)
    this.pollTimer = setInterval(() => {
      if (this.disposed || this.state.installing || this.state.starting) return
      if (!this.state.status?.online && this.state.status?.preferences?.enabled !== false) {
        void this.refresh()
      }
    }, 15000)
    return () => {
      this.disposed = true
      this.clearPendingMountOpen()
      if (this.pollTimer) {
        clearInterval(this.pollTimer)
        this.pollTimer = null
      }
    }
  }
}

function renderInstallActions(
  status: MnekoClientStatus | null,
  updateInfo: MnekoDesktopUpdateInfo | undefined,
  installing: boolean,
  starting: boolean,
  onInstall: () => void,
): React.ReactNode {
  if (!status || status.online || status.canAutoStart || !status.canInstallRuntime) return null
  const busy = installing || starting || status.installingRuntime
  if (updateInfo && !updateInfo.canAutoInstall) {
    const href = updateInfo.releaseUrl || status.releaseUrl
    return href ? (
      <a
        className="dsh-mneko-btn-primary dsh-mneko-link-btn"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="dsh-mneko-release-link"
      >
        前往下载桌面端
      </a>
    ) : null
  }
  return (
    <button
      type="button"
      className="dsh-mneko-btn-primary"
      disabled={busy}
      onClick={onInstall}
      data-testid="dsh-mneko-install-btn"
    >
      {busy ? '正在安装并启动…' : '安装并启动'}
    </button>
  )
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
  const isOpen = controller.isPanelOpen()
  const label = online ? 'Mneko（已连接）' : 'Mneko'

  return (
    <button
      type="button"
      className={`dsh-mneko-footer-btn ${wide ? '' : 'is-rail'} ${isOpen ? 'is-open' : ''}`}
      onClick={controller.toggle}
      title={`${label} (⌥M)`}
      aria-label={label}
      aria-pressed={isOpen}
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
  const isOpen = controller.isPanelOpen()

  return (
    <button
      type="button"
      className={`dsh-mneko-header-btn ${isOpen ? 'is-open' : ''}`}
      onClick={controller.toggle}
      title="打开或收起 Mneko (⌥M)"
      aria-label={online ? 'Mneko（已连接）' : 'Mneko'}
      aria-pressed={isOpen}
      data-testid="dsh-mneko-header-btn"
    >
      <MnekoMark size={17} />
      {online ? <span className="dsh-mneko-header-dot" /> : null}
    </button>
  )
}

function MnekoRightSidebarTabTitle({
  useTabInfo,
}: {
  controller?: MnekoUiController
  useTabInfo?: () => SidebarRightTabInfoLike
}) {
  const info = useTabInfo?.()
  return (
    <span className="dsh-mneko-tab-title" data-testid="dsh-mneko-tab-title">
      <MnekoMark size={14} />
      <span>{info?.tab?.title || 'Mneko'}</span>
    </span>
  )
}

function MnekoRightSidebarTab({
  controller,
  sidebarRight,
  useTabInfo,
  sessionId,
  useSessions,
  useWorkspaces,
}: {
  controller: MnekoUiController
  sidebarRight?: SidebarRightControllerLike
  useTabInfo?: () => SidebarRightTabInfoLike
  sessionId?: string
  useSessions?: SelectorHook<SessionListLike>
  useWorkspaces?: SelectorHook<WorkspaceListLike>
}) {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const theme = useDshTheme()
  const info = useTabInfo?.()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<MnekoEmbedFrameHandle | null>(null)

  const sessions = useSessions ? useSessions(s => s) : undefined
  const workspaces = useWorkspaces ? useWorkspaces(w => w) : undefined
  const workspace = useMemo(
    () => resolveActiveWorkspace(sessions, workspaces, sessionId),
    [sessions, workspaces, sessionId],
  )

  const navRevision = info?.tab?.navigation?.revision ?? 0
  const navParams = info?.tab?.navigation?.params
  const selection = useMemo(() => {
    const parsed = parseNavigationParams(navParams)
    return parsed ?? snap.selection
  }, [navRevision, navParams, snap.selection])

  useEffect(() => {
    return info?.tab?.actions?.bindCommands?.({
      refresh: () => { void controller.refresh(true) },
    })
  }, [info?.tab?.actions, controller])

  useEffect(() => {
    if (info?.tab?.visible !== false) {
      void controller.refresh(true)
    }
  }, [controller, info?.tab?.visible])

  const sidebarFullscreen = info?.sidebar?.fullscreen
  useEffect(() => {
    if (typeof sidebarFullscreen !== 'boolean') return
    frameRef.current?.setMode(sidebarFullscreen ? 'field' : 'companion')
  }, [sidebarFullscreen])

  const onFullscreenChange = useCallback((wantFullscreen: boolean) => {
    if (!sidebarRight?.toggleFullscreen) return
    if (typeof sidebarFullscreen === 'boolean' && sidebarFullscreen === wantFullscreen) return
    const target =
      sidebarRight.focusedTarget?.(containerRef.current) ??
      sidebarRight.commandTarget?.(containerRef.current) ??
      sidebarRight.commandTarget?.(null)
    if (target !== undefined) {
      sidebarRight.toggleFullscreen(target)
    } else if (!sidebarRight.commandTarget) {
      sidebarRight.toggleFullscreen()
    }
  }, [sidebarRight, sidebarFullscreen])

  const embedUrl = snap.status?.online ? (snap.status.embedUrl ?? null) : null
  const installing = Boolean(snap.installing || snap.status?.installingRuntime)
  const installActions = renderInstallActions(snap.status, snap.updateInfo, installing, snap.starting, controller.installLocal)

  return (
    <div ref={containerRef} className="dsh-mneko-rightbar-body" data-testid="dsh-mneko-rightbar-tab">
      <MnekoEmbedFrame
        ref={frameRef}
        embedUrl={embedUrl}
        dark={theme.dark}
        themeVars={theme.vars}
        selection={selection}
        workspace={workspace}
        canAutoStart={Boolean(snap.status?.canAutoStart)}
        starting={snap.starting}
        installing={installing}
        installActions={installActions}
        statusError={snap.statusError}
        onStartLocal={controller.startLocal}
        onRetryDiscover={() => void controller.refresh(true)}
        onFullscreenChange={onFullscreenChange}
      />
    </div>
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
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [snap.open, snap.fullscreen, exitFullscreen, snap.status?.preferences?.enabled])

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
  const installing = Boolean(snap.installing || snap.status?.installingRuntime)
  const installActions = renderInstallActions(snap.status, snap.updateInfo, installing, snap.starting, controller.installLocal)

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
            embedUrl={embedUrl}
            dark={theme.dark}
            themeVars={theme.vars}
            selection={snap.selection}
            workspace={activeWorkspace}
            canAutoStart={Boolean(snap.status?.canAutoStart)}
            starting={snap.starting}
            installing={installing}
            installActions={installActions}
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
    if (typeof window === 'undefined') return
    const onOpen = (event: Event) => {
      if (controller.getSnapshot().status?.preferences?.enabled === false) return
      const detail = (event as CustomEvent).detail
      const rawViewId = detail?.viewId
      const rawPane = detail?.pane
      if (rawViewId != null && (typeof rawViewId !== 'string' || !rawViewId.trim() || rawViewId.length > 512)) return
      if (rawPane != null && rawPane !== 'settings' && rawPane !== 'topics') return
      const params = parseNavigationParams(detail)
      controller.navigateOrToggle(params)
      event.preventDefault()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (controller.getSnapshot().status?.preferences?.enabled === false) return
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyM') {
        e.preventDefault()
        controller.toggle()
      }
    }
    window.addEventListener('dsh-mneko:open', onOpen)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('dsh-mneko:open', onOpen)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, 'dsh-mneko: open topic & shortcut')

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

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'mneko', order: 30, label: () => 'Mneko', inject: () => ({ controller }),
  }, MnekoSettings))
  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon', id: 'mneko',
  }, MnekoSettingsIcon))

  // Prefer DSH 0.2.1+ Native Right Sidebar (`@deepseek-ai/dsh-client-ui-sidebar-right`).
  // Fall back to `shell.overlay` only on older DSH hosts without `sidebarRightTabs`.
  ctx.effect(() => {
    let cleanupSurface: (() => void) | undefined
    let activeMode: 'native' | 'overlay' | 'disabled' | null = null

    const resolveServices = () => {
      const sidebarRightTabs = getOptionalService<SidebarRightTabRegistryLike>(ctx, 'sidebarRightTabs')
      const sidebarRight = getOptionalService<SidebarRightControllerLike>(ctx, 'sidebarRight')
      return sidebarRightTabs && sidebarRight ? { sidebarRightTabs, sidebarRight } : null
    }

    const reconcileSurface = () => {
      const enabled = controller.getSnapshot().status?.preferences?.enabled !== false
      if (!enabled) {
        if (activeMode !== 'disabled') {
          cleanupSurface?.()
          cleanupSurface = undefined
          activeMode = 'disabled'
        }
        return
      }
      const native = resolveServices()
      if (native) {
        if (activeMode === 'native') return
        cleanupSurface?.()
        const { sidebarRightTabs, sidebarRight } = native
        const detachController = controller.attachSidebarRight(sidebarRight)
        const disposeType = sidebarRightTabs.register({
          id: MNEKO_SIDEBAR_RIGHT_TAB_ID,
          kind: MNEKO_SIDEBAR_RIGHT_KIND,
          keepMounted: true,
          title: () => 'Mneko',
          guide: [
            {
              id: MNEKO_SIDEBAR_RIGHT_KIND,
              order: 45,
              title: () => 'Mneko',
              description: () => (isZhLocale(ctx) ? '浏览对话主题、原文脉络与交办任务' : 'Browse conversation topics, source threads, and tasks'),
              icon: MnekoGuideIcon,
            },
          ],
        })
        const disposeTabBody = ctx.slots.inject('sidebar.right.pane.tab', () =>
          ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab',
              key: MNEKO_SIDEBAR_RIGHT_TAB_ID,
              inject: () => ({ controller, sidebarRight }),
            },
            MnekoRightSidebarTab,
          ),
        )
        const disposeTabTitle = ctx.slots.inject('sidebar.right.pane.tab.title', () =>
          ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab.title',
              key: MNEKO_SIDEBAR_RIGHT_TAB_ID,
              inject: () => ({ controller }),
            },
            MnekoRightSidebarTabTitle,
          ),
        )
        activeMode = 'native'
        cleanupSurface = () => {
          disposeTabTitle()
          disposeTabBody()
          disposeType()
          detachController()
        }
      } else {
        if (activeMode === 'overlay') return
        cleanupSurface?.()
        const disposeOverlay = ctx.slots.inject('shell.overlay', () =>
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
        activeMode = 'overlay'
        cleanupSurface = () => {
          disposeOverlay()
        }
      }
    }

    reconcileSurface()
    const unsubStatus = controller.subscribe(reconcileSurface)
    const unsubService = ctx.on('internal/service', (serviceName: unknown) => {
      if (serviceName === 'sidebarRight' || serviceName === 'sidebarRightTabs') {
        activeMode = null
        reconcileSurface()
      }
    })

    return () => {
      unsubService()
      unsubStatus()
      cleanupSurface?.()
      cleanupSurface = undefined
    }
  }, 'dsh-mneko: right sidebar integration')
}
