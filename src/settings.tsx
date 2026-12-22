import React, { useEffect, useSyncExternalStore } from 'react'
import { MnekoMark } from './mark.tsx'
import type { MnekoPreferenceKey } from './protocol.ts'
import type { MnekoUiController } from './client.tsx'

export function MnekoSettingsIcon() {
  return <MnekoMark size={16} />
}

export function MnekoSettings({ controller, close }: { controller: MnekoUiController; close?: () => void }) {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const { status, saving, preferenceError } = snap
  const prefs = status?.preferences
  const on = prefs?.enabled ?? true
  const online = Boolean(status?.online)
  const appInstalled = online || Boolean(status?.appInstalled || status?.canAutoStart)
  const currentVer = status?.appVersion || status?.version
  const installing = Boolean(snap.installing || status?.installingRuntime)
  const waiting = Boolean(saving || snap.starting || installing || snap.checkingUpdate)
  const updateInfo = snap.updateInfo

  useEffect(() => { void controller.refresh() }, [controller])

  const row = (key: MnekoPreferenceKey, label: string, detail: string) => (
    <label className="dsh-mneko-option">
      <span><strong>{label}</strong><small>{detail}</small></span>
      <input type="checkbox" role="switch" checked={prefs?.[key] ?? false}
        aria-label={label} data-testid={'dsh-mneko-pref-' + key}
        disabled={!prefs?.writable || waiting} onChange={ev => void controller.change(key, ev.target.checked)} />
    </label>
  )
  const enter = (settings: boolean) => {
    close?.()
    controller.openPage(settings ? 'settings' : 'topics')
  }

  return (
    <section className="dsh-mneko-settings" aria-label="Mneko" data-testid="dsh-mneko-settings">
      <div className="dsh-mneko-preferences">
        <div className="dsh-mneko-option dsh-mneko-connection">
          <span className="dsh-mneko-identity"><MnekoMark size={26} /><strong>Mneko</strong></span>
          <span role="status">{!status ? '正在检测' : !on ? '已关闭' : online ? '已连接' : installing ? '正在安装并启动…' : appInstalled ? '未启动' : '未安装桌面端'}
            {currentVer && <span className="dsh-mneko-version">v{currentVer.replace(/^v/i, '')}</span>}
          </span>
          {on && online && <button type="button" onClick={() => enter(false)}>打开主题</button>}
          {on && appInstalled && updateInfo?.updateAvailable && updateInfo.canAutoInstall && (
            <button type="button" disabled={waiting} onClick={controller.installLocal}>
              {installing ? '更新中…' : `更新至 v${updateInfo.latestVersion}`}
            </button>
          )}
          {on && appInstalled && (
            <button type="button" disabled={waiting} onClick={() => void controller.checkUpdate(false)}>
              {snap.checkingUpdate ? '检查中…' : snap.updateChecked && updateInfo && !updateInfo.updateAvailable ? '已是最新' : '检查更新'}
            </button>
          )}
          {on && !online && status?.canAutoStart && <button type="button" disabled={waiting} onClick={controller.startLocal}>{snap.starting ? '启动中…' : '启动 Mneko'}</button>}
          {on && !online && !status?.canAutoStart && status?.canInstallRuntime && (
            <button type="button" disabled={waiting} onClick={controller.installLocal}>
              {installing ? '正在安装并启动…' : '安装并启动'}
            </button>
          )}
          {on && !online && !status?.canAutoStart && !status?.canInstallRuntime && <button type="button" disabled={waiting} onClick={() => void controller.refresh()}>重新检测</button>}
        </div>
        {prefs && row('enabled', '在 DSH 中使用 Mneko', '关闭后移除面板和对话工具。独立应用和已有数据会保留。')}
      </div>
      {on && prefs && (
        <>
          <h3>会话</h3>
          <div className="dsh-mneko-preferences">
            {row('injectMemory', '为新会话提供主题目录', '每个会话最多一次。关闭后仍可按需查找历史。')}
            {row('autoStart', '自动启动本地服务', '需要时启动 Mneko，已在运行时直接连接。')}
          </div>
        </>
      )}
      {on && online && (
        <div className="dsh-mneko-preferences dsh-mneko-manage">
          <button type="button" className="dsh-mneko-option" onClick={() => enter(true)} data-testid="dsh-mneko-manage">
            <span><strong>连接与设置</strong><small>在 Mneko 中管理对话来源、模型和任务策略。</small></span>
            <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none"><path d="m6 3 5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
      )}
      {status && (!prefs || !prefs.writable) && <p>当前 DSH 配置为只读。</p>}
      {(preferenceError || snap.statusError) && <p role="alert">{preferenceError || snap.statusError}</p>}
    </section>
  )
}
