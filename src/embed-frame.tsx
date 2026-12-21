import React, { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { MnekoMark } from './mark.tsx'
import { MNEKO_EMBED_PROTOCOL } from './protocol.ts'

export interface MnekoEmbedFrameHandle {
  setMode: (mode: 'companion' | 'field') => void
}

export interface MnekoEmbedFrameProps {
  embedUrl: string | null
  dark: boolean
  themeVars?: Record<string, string>
  workspace?: string
  selection?: { viewId: string } | { pane: 'settings' | 'topics' }
  query?: string
  canAutoStart?: boolean
  starting?: boolean
  installing?: boolean
  installActions?: React.ReactNode
  statusError?: string
  onStartLocal?: () => void
  onRetryDiscover?: () => void
  onFullscreenChange?: (fullscreen: boolean) => void
  modelOffer?: React.ReactNode
  className?: string
  style?: React.CSSProperties
}

export const MnekoEmbedFrame = React.forwardRef<MnekoEmbedFrameHandle, MnekoEmbedFrameProps>(
  function MnekoEmbedFrame(
    {
      embedUrl,
      dark,
      themeVars,
      workspace,
      selection,
      query,
      canAutoStart = false,
      starting = false,
      installing = false,
      installActions,
      statusError,
      onStartLocal,
      onRetryDiscover,
      onFullscreenChange,
      modelOffer,
      className,
      style,
    },
    ref,
  ) {
    const iframeRef = useRef<HTMLIFrameElement | null>(null)
    const [ready, setReady] = useState(false)
    const [failed, setFailed] = useState(false)
    const [retry, setRetry] = useState(0)
    const [needsModel, setNeedsModel] = useState(false)

    const targetOrigin = (() => {
      if (!embedUrl) return '*'
      try {
        return new URL(embedUrl).origin
      } catch {
        return '*'
      }
    })()

    const postToFrame = (type: string, payload: Record<string, unknown>) => {
      const win = iframeRef.current?.contentWindow
      if (!win) return
      try {
        win.postMessage({ protocol: MNEKO_EMBED_PROTOCOL, type, ...payload }, targetOrigin)
      } catch {}
    }

    useImperativeHandle(
      ref,
      () => ({
        setMode(mode: 'companion' | 'field') {
          postToFrame('mneko:mode', { mode })
        },
      }),
      [targetOrigin],
    )

    useEffect(() => {
      setReady(false)
      setNeedsModel(false)
      setFailed(false)
    }, [embedUrl, retry])

    // Chromium reports load even for a blocked frame. The bridge handshake
    // distinguishes a usable panel from a daemon that only answers /health.
    useEffect(() => {
      if (!embedUrl || ready) return
      const timer = setTimeout(() => setFailed(true), 6500)
      return () => clearTimeout(timer)
    }, [embedUrl, ready, retry])

    useEffect(() => {
      const onMessage = (ev: MessageEvent) => {
        if (!iframeRef.current?.contentWindow || ev.source !== iframeRef.current.contentWindow) return
        if (targetOrigin !== '*' && ev.origin !== targetOrigin) return
        const data = ev.data
        if (!data || typeof data !== 'object' || data.protocol !== MNEKO_EMBED_PROTOCOL) return
        if (data.type === 'mneko:ready') {
          setReady(true)
        } else if (data.type === 'mneko:model-setup' && typeof data.needed === 'boolean') {
          setNeedsModel(data.needed)
        } else if (data.type === 'mneko:fullscreen' && typeof data.fullscreen === 'boolean') {
          onFullscreenChange?.(data.fullscreen)
        }
      }
      window.addEventListener('message', onMessage)
      return () => window.removeEventListener('message', onMessage)
    }, [targetOrigin, onFullscreenChange])

    useEffect(() => {
      if (!ready) return
      postToFrame('mneko:theme', { dark, ...(themeVars ? { vars: themeVars } : {}) })
    }, [ready, dark, themeVars])

    // A click selects the topic once. Subsequent workspace changes must not
    // replay the last click, keep the previous project in view, or passively
    // pop open Mneko's floating search dialog without an explicit query.
    const sentSelection = useRef<MnekoEmbedFrameProps['selection']>(undefined)
    useEffect(() => {
      if (!ready) {
        sentSelection.current = undefined
        return
      }
      if (!selection) {
        sentSelection.current = undefined
      } else if (sentSelection.current !== selection) {
        sentSelection.current = selection
        postToFrame('mneko:context', selection)
        return
      }
      const trimmedQuery = query?.trim()
      if (!trimmedQuery) return
      postToFrame('mneko:context', {
        query: trimmedQuery,
        ...(workspace ? { workspace } : {}),
      })
    }, [ready, workspace, query, selection])

    if (embedUrl && failed && !ready) {
      return <div className="dsh-mneko-offline" role="alert" data-testid="dsh-mneko-frame-error">
        <div className="dsh-mneko-offline-title">无法打开 Mneko</div>
        <div className="dsh-mneko-offline-desc">请确认已更新并启动 Mneko 桌面版。</div>
        <button type="button" className="dsh-mneko-btn-ghost" onClick={() => {
          setRetry(n => n + 1)
          onRetryDiscover?.()
        }}>重新连接</button>
      </div>
    }
    if (!embedUrl) {
      const busy = starting || installing
      return (
        <div className={`dsh-mneko-offline ${className || ''}`} style={style} data-testid="dsh-mneko-offline">
          <div className="dsh-mneko-offline-orb" aria-hidden="true">
            <MnekoMark size={56} />
          </div>
          <div className="dsh-mneko-offline-title">连接本地 Mneko</div>
          <div className="dsh-mneko-offline-desc">
            {installActions
              ? '尚未检测到本地 Mneko，可一键校验安装并启动本机服务，或下载独立桌面端。'
              : '启动 Mneko 桌面端或本地服务后，即可在此查看各台设备上的进展和原始对话。'}
          </div>
          {statusError ? <div className="dsh-mneko-offline-err">{statusError}</div> : null}
          <div className="dsh-mneko-offline-actions">
            {canAutoStart && onStartLocal ? (
              <button
                type="button"
                className="dsh-mneko-btn-primary"
                disabled={busy}
                onClick={onStartLocal}
              >
                {starting ? '正在启动本地 Mneko…' : '启动本地 Mneko'}
              </button>
            ) : installActions}
            {onRetryDiscover ? (
              <button
                type="button"
                className="dsh-mneko-btn-ghost"
                disabled={busy}
                onClick={onRetryDiscover}
              >
                重新检测
              </button>
            ) : null}
          </div>
        </div>
      )
    }

    return <>
      {needsModel && modelOffer}
      <iframe
        ref={iframeRef}
        src={embedUrl}
        title="Mneko"
        allow="clipboard-read; clipboard-write"
        className={`dsh-mneko-iframe ${className || ''}`}
        style={style}
        data-testid="dsh-mneko-iframe"
      />
    </>
  },
)
