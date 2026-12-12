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
  query?: string
  canAutoStart?: boolean
  starting?: boolean
  statusError?: string
  onStartLocal?: () => void
  onRetryDiscover?: () => void
  onFullscreenChange?: (fullscreen: boolean) => void
  onUnseenCountChange?: (count: number) => void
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
      query,
      canAutoStart = false,
      starting = false,
      statusError,
      onStartLocal,
      onRetryDiscover,
      onFullscreenChange,
      onUnseenCountChange,
      className,
      style,
    },
    ref,
  ) {
    const iframeRef = useRef<HTMLIFrameElement | null>(null)
    const [ready, setReady] = useState(false)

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
    }, [embedUrl])

    useEffect(() => {
      const onMessage = (ev: MessageEvent) => {
        if (iframeRef.current?.contentWindow && ev.source !== iframeRef.current.contentWindow) return
        if (targetOrigin !== '*' && ev.origin !== targetOrigin) return
        const data = ev.data
        if (!data || typeof data !== 'object' || data.protocol !== MNEKO_EMBED_PROTOCOL) return
        if (data.type === 'mneko:ready') {
          setReady(true)
        } else if (data.type === 'mneko:fullscreen' && typeof data.fullscreen === 'boolean') {
          onFullscreenChange?.(data.fullscreen)
        } else if (data.type === 'mneko:unseen' && typeof data.count === 'number') {
          onUnseenCountChange?.(data.count)
        }
      }
      window.addEventListener('message', onMessage)
      return () => window.removeEventListener('message', onMessage)
    }, [targetOrigin, onFullscreenChange, onUnseenCountChange])

    useEffect(() => {
      if (!ready) return
      postToFrame('mneko:theme', { dark, ...(themeVars ? { vars: themeVars } : {}) })
    }, [ready, dark, themeVars])

    useEffect(() => {
      if (!ready || (!workspace && !query)) return
      postToFrame('mneko:context', {
        ...(workspace ? { workspace } : {}),
        ...(query ? { query } : {}),
      })
    }, [ready, workspace, query])

    if (!embedUrl) {
      return (
        <div className={`dsh-mneko-offline ${className || ''}`} style={style} data-testid="dsh-mneko-offline">
          <div className="dsh-mneko-offline-orb" aria-hidden="true">
            <MnekoMark size={56} />
          </div>
          <div className="dsh-mneko-offline-title">连接本地 Mneko</div>
          <div className="dsh-mneko-offline-desc">
            启动 Mneko 桌面端或本地服务后，即可在此查看各台设备上的进展和原始对话。
          </div>
          {statusError ? <div className="dsh-mneko-offline-err">{statusError}</div> : null}
          <div className="dsh-mneko-offline-actions">
            {canAutoStart && onStartLocal ? (
              <button
                type="button"
                className="dsh-mneko-btn-primary"
                disabled={starting}
                onClick={onStartLocal}
              >
                {starting ? '正在启动本地 Mneko…' : '启动本地 Mneko'}
              </button>
            ) : null}
            {onRetryDiscover ? (
              <button
                type="button"
                className="dsh-mneko-btn-ghost"
                disabled={starting}
                onClick={onRetryDiscover}
              >
                重新检测
              </button>
            ) : null}
          </div>
        </div>
      )
    }

    return (
      <iframe
        ref={iframeRef}
        src={embedUrl}
        title="Mneko"
        allow="clipboard-read; clipboard-write"
        className={`dsh-mneko-iframe ${className || ''}`}
        style={style}
        data-testid="dsh-mneko-iframe"
      />
    )
  },
)
