import { execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { constants as fsConstants, existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { parseMnekoChecksums } from './installer.ts'
import {
  DEFAULT_MNEKO_RUNTIME_VERSION,
  MNEKO_DESKTOP_RELEASE_URL,
  type MnekoDesktopUpdateInfo,
} from './protocol.ts'

const execFileAsync = promisify(execFile)
const MAX_RELEASE_JSON_BYTES = 2 * 1024 * 1024
const MAX_CHECKSUMS_BYTES = 64 * 1024
const MAX_DESKTOP_INSTALLER_BYTES = 256 * 1024 * 1024
const DEFAULT_RELEASE_API_URL = 'https://api.github.com/repos/mnemon-dev/mneko-release/releases/latest'

export interface DetectedDesktopApp {
  installed: boolean
  platform: NodeJS.Platform
  arch: string
  appPath?: string
  launchExecutable?: string
  daemonExecutable?: string
  version?: string
}

interface DesktopInstallMetadata {
  version?: string
  tag?: string
  appPath?: string
  installedAt?: string
}

function desktopInstallMetaPath(home = os.homedir()): string {
  return path.join(home, '.mneko', 'desktop-install.json')
}

async function isExecutable(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath, process.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK)
    const stat = await fs.stat(filePath)
    return stat.isFile()
  } catch {
    return false
  }
}

async function isDirectory(dirPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(dirPath)
    return stat.isDirectory()
  } catch {
    return false
  }
}

export function normalizeVersionNumber(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim().replace(/^v/i, '')
  return trimmed || undefined
}

export function compareMnekoSemver(a: string | undefined, b: string | undefined): number | null {
  const parse = (raw: string | undefined) => {
    if (!raw) return null
    const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(raw.trim())
    if (!match) return null
    return {
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
      prerelease: match[4] ? match[4].split('.') : [],
    }
  }
  const left = parse(a)
  const right = parse(b)
  if (!left || !right) return null
  if (left.major !== right.major) return left.major > right.major ? 1 : -1
  if (left.minor !== right.minor) return left.minor > right.minor ? 1 : -1
  if (left.patch !== right.patch) return left.patch > right.patch ? 1 : -1
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0
  if (left.prerelease.length === 0) return 1
  if (right.prerelease.length === 0) return -1
  const len = Math.max(left.prerelease.length, right.prerelease.length)
  for (let i = 0; i < len; i++) {
    const lp = left.prerelease[i]
    const rp = right.prerelease[i]
    if (lp === undefined) return -1
    if (rp === undefined) return 1
    if (lp === rp) continue
    const lNum = /^\d+$/.test(lp)
    const rNum = /^\d+$/.test(rp)
    if (lNum && rNum) return Number(lp) > Number(rp) ? 1 : -1
    if (lNum) return -1
    if (rNum) return 1
    return lp > rp ? 1 : -1
  }
  return 0
}

async function readInstallMetadata(home = os.homedir()): Promise<DesktopInstallMetadata | null> {
  try {
    const raw = await fs.readFile(desktopInstallMetaPath(home), 'utf8')
    const parsed = JSON.parse(raw) as DesktopInstallMetadata
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

async function writeInstallMetadata(meta: DesktopInstallMetadata, home = os.homedir()): Promise<void> {
  const filePath = desktopInstallMetaPath(home)
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 })
  await fs.writeFile(filePath, JSON.stringify(meta, null, 2) + '\n', { mode: 0o600 })
}

async function readMacAppBundleVersion(appBundlePath: string): Promise<string | undefined> {
  const plistPath = path.join(appBundlePath, 'Contents', 'Info.plist')
  try {
    const raw = await fs.readFile(plistPath, 'utf8')
    const match = /<key>\s*CFBundleShortVersionString\s*<\/key>\s*<string>\s*([^<\s]+)\s*<\/string>/i.exec(raw)
    if (match?.[1]) return normalizeVersionNumber(match[1])
  } catch {}
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', plistPath], { timeout: 1500 })
      const ver = normalizeVersionNumber(stdout)
      if (ver) return ver
    } catch {}
  }
  return undefined
}

export function desktopAppCandidates(
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const override = env.MNEKO_DESKTOP_APP_PATH?.trim()
  if (override) return [override]

  if (platform === 'darwin') {
    return [
      '/Applications/Mneko.app',
      path.posix.join(home, 'Applications', 'Mneko.app'),
    ]
  }

  if (platform === 'win32') {
    const p = path.win32
    const local = env.LOCALAPPDATA || p.join(home, 'AppData', 'Local')
    const roots = [
      p.join(local, 'Mneko'),
      p.join(local, 'Programs', 'Mneko'),
      env.ProgramFiles ? p.join(env.ProgramFiles, 'Mneko') : '',
      env['ProgramFiles(x86)'] ? p.join(env['ProgramFiles(x86)'], 'Mneko') : '',
    ].filter(Boolean)
    const out: string[] = []
    for (const dir of roots) {
      out.push(p.join(dir, 'Mneko.exe'), p.join(dir, 'mneko-desktop.exe'))
    }
    return out
  }

  if (platform === 'linux') {
    const p = path.posix
    return [
      p.join(home, '.local/share/Mneko/Mneko.AppImage'),
      p.join(home, '.local/bin/Mneko.AppImage'),
      '/opt/Mneko/Mneko.AppImage',
      '/opt/Mneko/mneko-desktop',
      '/usr/local/bin/mneko-desktop',
      '/usr/bin/mneko-desktop',
    ]
  }

  return []
}

export async function detectInstalledDesktopApp(opts: {
  platform?: NodeJS.Platform
  arch?: string
  home?: string
  env?: NodeJS.ProcessEnv
} = {}): Promise<DetectedDesktopApp> {
  const platform = opts.platform ?? process.platform
  const arch = opts.arch ?? process.arch
  const home = opts.home ?? os.homedir()
  const env = opts.env ?? process.env

  if (env.MNEKO_DISABLE_DESKTOP_DISCOVERY === '1') {
    return { installed: false, platform, arch }
  }

  const candidates = desktopAppCandidates(platform, home, env)
  const meta = await readInstallMetadata(home)

  if (platform === 'darwin') {
    for (const appPath of candidates) {
      if (!(await isDirectory(appPath))) continue
      const macosDir = path.join(appPath, 'Contents', 'MacOS')
      const desktopExe = path.join(macosDir, 'mneko-desktop')
      const altDesktopExe = path.join(macosDir, 'Mneko')
      const daemonExe = path.join(macosDir, 'mnekod')
      const hasDesktop = await isExecutable(desktopExe)
      const hasAlt = !hasDesktop && await isExecutable(altDesktopExe)
      const hasDaemon = await isExecutable(daemonExe)
      if (!hasDesktop && !hasAlt && !hasDaemon) continue
      const plistVersion = env.MNEKO_DESKTOP_APP_VERSION?.trim() || await readMacAppBundleVersion(appPath)
      const version = normalizeVersionNumber(
        plistVersion || (meta?.appPath === appPath ? meta.version : undefined),
      )
      return {
        installed: true,
        platform,
        arch,
        appPath,
        launchExecutable: hasDesktop ? desktopExe : hasAlt ? altDesktopExe : daemonExe,
        daemonExecutable: hasDaemon ? daemonExe : undefined,
        ...(version ? { version } : {}),
      }
    }
    return { installed: false, platform, arch }
  }

  for (const exePath of candidates) {
    if (!(await isExecutable(exePath))) continue
    const dir = path.dirname(exePath)
    const daemonName = platform === 'win32' ? 'mnekod.exe' : 'mnekod'
    const sidecarCandidate = path.join(dir, daemonName)
    const hasSidecar = await isExecutable(sidecarCandidate)
    let version = normalizeVersionNumber(env.MNEKO_DESKTOP_APP_VERSION?.trim())
    if (!version) {
      try {
        const localVer = JSON.parse(await fs.readFile(path.join(dir, 'version.json'), 'utf8')) as { version?: string }
        version = normalizeVersionNumber(localVer?.version)
      } catch {}
    }
    if (!version && meta?.appPath && path.resolve(meta.appPath) === path.resolve(exePath)) {
      version = normalizeVersionNumber(meta.version)
    }
    return {
      installed: true,
      platform,
      arch,
      appPath: exePath,
      launchExecutable: exePath,
      ...(hasSidecar ? { daemonExecutable: sidecarCandidate } : {}),
      ...(version ? { version } : {}),
    }
  }

  return { installed: false, platform, arch }
}

export interface GitHubReleaseAsset {
  name: string
  browser_download_url: string
  size?: number
  digest?: string
}

interface GitHubReleaseResponse {
  tag_name?: string
  html_url?: string
  assets?: GitHubReleaseAsset[]
}

function assertAllowedDownloadUrl(rawUrl: string): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`Invalid Mneko release URL: ${rawUrl}`)
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials are not allowed in Mneko release URLs')
  }
  if (parsed.protocol === 'https:') return parsed
  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
    Boolean(parsed.port)
  ) {
    return parsed
  }
  throw new Error('HTTPS is required for Mneko desktop release downloads')
}

async function fetchBoundedBuffer(
  url: string,
  maxBytes: number,
  timeoutMs: number,
  headers: Record<string, string> = {},
): Promise<Buffer> {
  assertAllowedDownloadUrl(url)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'dsh-mneko',
        ...headers,
      },
    })
    if (res.url) assertAllowedDownloadUrl(res.url)
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} while downloading ${url}`)
    }
    const reader = res.body?.getReader()
    if (!reader) {
      const ab = await res.arrayBuffer()
      if (ab.byteLength > maxBytes) throw new Error(`Download exceeded ${maxBytes} bytes`)
      return Buffer.from(ab)
    }
    const chunks: Buffer[] = []
    let total = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new Error(`Download exceeded ${maxBytes} bytes`)
        }
        chunks.push(Buffer.from(value))
      }
    }
    return Buffer.concat(chunks, total)
  } finally {
    clearTimeout(timer)
  }
}

export function selectDesktopInstallerAsset(
  assets: readonly GitHubReleaseAsset[],
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): GitHubReleaseAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null

  if (platform === 'darwin') {
    const dmgAssets = assets.filter(a => typeof a?.name === 'string' && /\.dmg$/i.test(a.name) && /^mneko[-_]/i.test(a.name))
    if (arch === 'arm64') {
      return (
        dmgAssets.find(a => /(?:darwin[-_]arm64|aarch64|apple[-_]silicon)/i.test(a.name)) ||
        dmgAssets.find(a => /universal/i.test(a.name)) ||
        null
      )
    }
    if (arch === 'x64') {
      return (
        dmgAssets.find(a => /(?:darwin[-_](?:amd64|x64)|x86_64)/i.test(a.name)) ||
        dmgAssets.find(a => /universal/i.test(a.name)) ||
        null
      )
    }
    return null
  }

  if (platform === 'win32') {
    const winAssets = assets.filter(
      a => typeof a?.name === 'string' && /\.(?:exe|msi)$/i.test(a.name) && /^mneko[-_]/i.test(a.name),
    )
    const archPattern = arch === 'arm64'
      ? /(?:windows[-_]arm64|win32[-_]arm64|[_-]arm64(?:[_.-]|$)|aarch64)/i
      : arch === 'x64'
        ? /(?:windows[-_](?:amd64|x64)|win32[-_]x64|[_-](?:x64|amd64|x86_64)(?:[_.-]|$))/i
        : null
    if (!archPattern) return null
    const matching = winAssets.filter(a => archPattern.test(a.name))
    // Prefer NSIS -setup.exe for clean per-user silent installs without UAC elevation prompts, then .msi
    return matching.find(a => /\.exe$/i.test(a.name)) || matching.find(a => /\.msi$/i.test(a.name)) || null
  }

  if (platform === 'linux') {
    const appImages = assets.filter(
      a => typeof a?.name === 'string' && /\.AppImage$/i.test(a.name) && /^mneko[-_]/i.test(a.name),
    )
    const archPattern = arch === 'arm64'
      ? /(?:linux[-_]arm64|[_-](?:arm64|aarch64)(?:[_.-]|$))/i
      : arch === 'x64'
        ? /(?:linux[-_](?:amd64|x64)|[_-](?:amd64|x64|x86_64)(?:[_.-]|$))/i
        : null
    if (!archPattern) return null
    return appImages.find(a => archPattern.test(a.name)) || null
  }

  return null
}

export interface CheckedDesktopRelease extends MnekoDesktopUpdateInfo {
  selectedAsset?: GitHubReleaseAsset
  checksumsAsset?: GitHubReleaseAsset
}

export async function checkDesktopAppRelease(opts: {
  platform?: NodeJS.Platform
  arch?: string
  home?: string
  env?: NodeJS.ProcessEnv
  runningVersion?: string
  timeoutMs?: number
} = {}): Promise<CheckedDesktopRelease> {
  const platform = opts.platform ?? process.platform
  const arch = opts.arch ?? process.arch
  const env = opts.env ?? process.env
  const installed = await detectInstalledDesktopApp({ platform, arch, home: opts.home, env })
  const currentVersion = normalizeVersionNumber(opts.runningVersion || installed.version)

  const apiUrl = env.MNEKO_RELEASE_API_URL?.trim() || DEFAULT_RELEASE_API_URL
  const rawBuf = await fetchBoundedBuffer(apiUrl, MAX_RELEASE_JSON_BYTES, opts.timeoutMs ?? 15_000, {
    Accept: 'application/vnd.github+json',
  })
  const release = JSON.parse(rawBuf.toString('utf8')) as GitHubReleaseResponse
  const latestTag = (release.tag_name?.trim() || DEFAULT_MNEKO_RUNTIME_VERSION)
  const latestVersion = normalizeVersionNumber(latestTag) || normalizeVersionNumber(DEFAULT_MNEKO_RUNTIME_VERSION) || '1.0.0'
  const releaseUrl = release.html_url?.trim() && release.html_url.startsWith('https://')
    ? release.html_url.trim()
    : MNEKO_DESKTOP_RELEASE_URL
  const assets = Array.isArray(release.assets) ? release.assets : []
  const selectedAsset = selectDesktopInstallerAsset(assets, platform, arch) ?? undefined
  const checksumsAsset = assets.find(a => a?.name === 'checksums.txt')

  const cmp = currentVersion ? compareMnekoSemver(latestVersion, currentVersion) : null
  const updateAvailable = installed.installed
    ? (currentVersion ? cmp === 1 : true)
    : false

  return {
    appInstalled: installed.installed,
    ...(installed.appPath ? { appPath: installed.appPath } : {}),
    ...(currentVersion ? { currentVersion } : {}),
    latestVersion,
    latestTag: latestTag.startsWith('v') ? latestTag : `v${latestVersion}`,
    updateAvailable,
    canAutoInstall: Boolean(selectedAsset),
    ...(selectedAsset ? { assetName: selectedAsset.name, downloadUrl: selectedAsset.browser_download_url } : {}),
    releaseUrl,
    platform,
    arch,
    ...(selectedAsset ? { selectedAsset } : {}),
    ...(checksumsAsset ? { checksumsAsset } : {}),
  }
}

async function resolveExpectedSha256(
  asset: GitHubReleaseAsset,
  checksumsAsset: GitHubReleaseAsset | undefined,
  timeoutMs: number,
): Promise<string> {
  if (checksumsAsset?.browser_download_url) {
    const raw = await fetchBoundedBuffer(checksumsAsset.browser_download_url, MAX_CHECKSUMS_BYTES, Math.min(timeoutMs, 20_000))
    const map = parseMnekoChecksums(raw.toString('utf8'))
    const fromFile = map.get(asset.name)
    if (fromFile) return fromFile.toLowerCase()
  }
  if (typeof asset.digest === 'string' && /^sha256:[0-9a-f]{64}$/i.test(asset.digest.trim())) {
    return asset.digest.trim().slice('sha256:'.length).toLowerCase()
  }
  throw new Error(`Missing SHA-256 checksum for desktop installer ${asset.name}`)
}

export async function launchInstalledDesktopApp(
  app: DetectedDesktopApp,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (!app.installed || !app.appPath) {
    throw new Error('Mneko desktop app is not installed')
  }
  if (app.platform === 'darwin' && app.appPath.endsWith('.app')) {
    const proc = spawn('/usr/bin/open', ['-g', '-j', app.appPath, '--args', '--background'], {
      detached: true,
      stdio: 'ignore',
      env,
    })
    proc.unref()
    return
  }
  const exe = app.launchExecutable || app.appPath
  const childEnv: NodeJS.ProcessEnv = {
    ...env,
    ...(app.platform === 'linux' && exe.endsWith('.AppImage') ? { APPIMAGE_EXTRACT_AND_RUN: '1' } : {}),
  }
  const proc = spawn(exe, ['--background'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: childEnv,
  })
  proc.unref()
}

export async function stopRunningDesktopApp(opts: {
  runtimeFile?: string
  platform?: NodeJS.Platform
} = {}): Promise<void> {
  const platform = opts.platform ?? process.platform
  if (platform === 'darwin') {
    await execFileAsync('/usr/bin/osascript', ['-e', 'tell application "Mneko" to quit'], { timeout: 3000 }).catch(() => {})
  }
  if (opts.runtimeFile) {
    try {
      const info = JSON.parse(await fs.readFile(opts.runtimeFile, 'utf8')) as { pid?: number }
      if (typeof info.pid === 'number' && Number.isSafeInteger(info.pid) && info.pid > 1 && info.pid !== process.pid) {
        try { process.kill(info.pid, 'SIGTERM') } catch {}
      }
    } catch {}
  }
  if (platform === 'darwin') {
    await execFileAsync('/usr/bin/pkill', ['-TERM', '-f', 'Mneko\\.app/Contents/MacOS/'], { timeout: 2000 }).catch(() => {})
  } else if (platform === 'linux') {
    await execFileAsync('pkill', ['-TERM', '-x', 'mneko-desktop'], { timeout: 2000 }).catch(() => {})
  } else if (platform === 'win32') {
    await execFileAsync('taskkill', ['/IM', 'mneko-desktop.exe', '/T'], { timeout: 3000 }).catch(() => {})
    await execFileAsync('taskkill', ['/IM', 'Mneko.exe', '/T'], { timeout: 3000 }).catch(() => {})
  }

  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    let alive = false
    if (opts.runtimeFile) {
      try {
        const info = JSON.parse(await fs.readFile(opts.runtimeFile, 'utf8')) as { pid?: number }
        if (typeof info.pid === 'number' && info.pid > 1) {
          process.kill(info.pid, 0)
          alive = true
        }
      } catch {}
    }
    if (!alive) break
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  if (opts.runtimeFile) {
    await fs.rm(opts.runtimeFile, { force: true }).catch(() => {})
  }
}

async function resolveMacApplicationsTarget(existingAppPath?: string, home = os.homedir(), env = process.env): Promise<string> {
  const override = env.MNEKO_DESKTOP_INSTALL_DIR?.trim()
  if (override) {
    await fs.mkdir(override, { recursive: true })
    return path.join(override, 'Mneko.app')
  }
  if (existingAppPath && existingAppPath.endsWith('.app')) {
    const parent = path.dirname(existingAppPath)
    try {
      await fs.access(parent, fsConstants.W_OK)
      return existingAppPath
    } catch {}
  }
  try {
    await fs.access('/Applications', fsConstants.W_OK)
    return '/Applications/Mneko.app'
  } catch {
    const userApps = path.join(home, 'Applications')
    await fs.mkdir(userApps, { recursive: true })
    return path.join(userApps, 'Mneko.app')
  }
}

export async function installOrUpdateDesktopApp(opts: {
  runtimeFile?: string
  platform?: NodeJS.Platform
  arch?: string
  home?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
} = {}): Promise<{ app: DetectedDesktopApp; version: string; tag: string }> {
  const platform = opts.platform ?? process.platform
  const arch = opts.arch ?? process.arch
  const home = opts.home ?? os.homedir()
  const env = opts.env ?? process.env
  const timeoutMs = opts.timeoutMs ?? 180_000

  const release = await checkDesktopAppRelease({ platform, arch, home, env, timeoutMs: Math.min(timeoutMs, 20_000) })
  if (!release.selectedAsset) {
    throw new Error(`当前系统（${platform}/${arch}）暂未发布 Mneko 桌面端自动安装包，请前往 GitHub Release 下载。`)
  }

  const asset = release.selectedAsset
  const expectedSha256 = await resolveExpectedSha256(asset, release.checksumsAsset, timeoutMs)
  const payload = await fetchBoundedBuffer(asset.browser_download_url, MAX_DESKTOP_INSTALLER_BYTES, timeoutMs)
  const actualSha256 = crypto.createHash('sha256').update(payload).digest('hex').toLowerCase()
  if (actualSha256 !== expectedSha256) {
    throw new Error(`Mneko 桌面端安装包 SHA-256 校验失败（expected ${expectedSha256}, got ${actualSha256}）`)
  }

  const stageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-mneko-desktop-'))
  try {
    const installerPath = path.join(stageDir, asset.name)
    await fs.writeFile(installerPath, payload, { mode: 0o755 })

    const existing = await detectInstalledDesktopApp({ platform, arch, home, env })
    await stopRunningDesktopApp({ runtimeFile: opts.runtimeFile, platform })

    let installedPath: string | undefined

    if (platform === 'darwin') {
      const mountDir = path.join(stageDir, 'mnt')
      await fs.mkdir(mountDir, { recursive: true })
      await execFileAsync('/usr/bin/hdiutil', [
        'attach',
        '-nobrowse',
        '-readonly',
        '-mountpoint',
        mountDir,
        installerPath,
      ], { timeout: 60_000 })
      try {
        const entries = await fs.readdir(mountDir)
        const appEntry = entries.find(name => name.endsWith('.app'))
        if (!appEntry) {
          throw new Error('DMG 镜像中未找到 Mneko.app')
        }
        const sourceApp = path.join(mountDir, appEntry)
        const targetApp = await resolveMacApplicationsTarget(existing.appPath, home, env)
        const stagingApp = path.join(path.dirname(targetApp), `.Mneko.app.staging-${process.pid}-${Date.now()}`)
        await fs.rm(stagingApp, { recursive: true, force: true }).catch(() => {})
        try {
          await execFileAsync('/usr/bin/ditto', [sourceApp, stagingApp], { timeout: 60_000 })
          await execFileAsync('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', stagingApp], { timeout: 10_000 }).catch(() => {})
          await fs.rm(targetApp, { recursive: true, force: true })
          await fs.rename(stagingApp, targetApp)
          installedPath = targetApp
        } finally {
          await fs.rm(stagingApp, { recursive: true, force: true }).catch(() => {})
        }
      } finally {
        await execFileAsync('/usr/bin/hdiutil', ['detach', mountDir, '-force'], { timeout: 20_000 }).catch(() => {})
      }
    } else if (platform === 'win32') {
      if (/\.msi$/i.test(installerPath)) {
        await execFileAsync('msiexec.exe', ['/i', installerPath, '/qn', '/norestart'], { timeout: 120_000 })
      } else {
        await execFileAsync(installerPath, ['/S', '/CURRENTUSER'], { timeout: 120_000 }).catch(async () => {
          await execFileAsync(installerPath, ['/S'], { timeout: 120_000 })
        })
      }
    } else if (platform === 'linux') {
      const installDir = env.MNEKO_DESKTOP_INSTALL_DIR?.trim() || path.posix.join(home, '.local/share/Mneko')
      const binDir = path.posix.join(home, '.local/bin')
      const appsDir = path.posix.join(home, '.local/share/applications')
      await fs.mkdir(installDir, { recursive: true })
      await fs.mkdir(binDir, { recursive: true })
      await fs.mkdir(appsDir, { recursive: true })
      const targetAppImage = path.posix.join(installDir, 'Mneko.AppImage')
      const stagingAppImage = `${targetAppImage}.staging-${process.pid}`
      await fs.copyFile(installerPath, stagingAppImage)
      await fs.chmod(stagingAppImage, 0o755)
      await fs.rename(stagingAppImage, targetAppImage)
      await fs.writeFile(
        path.posix.join(installDir, 'version.json'),
        JSON.stringify({ version: release.latestVersion, tag: release.latestTag }, null, 2) + '\n',
      )
      const binLink = path.posix.join(binDir, 'Mneko.AppImage')
      await fs.rm(binLink, { force: true }).catch(() => {})
      await fs.symlink(targetAppImage, binLink).catch(() => {})
      const desktopEntry = [
        '[Desktop Entry]',
        'Type=Application',
        'Name=Mneko',
        `Exec="${targetAppImage}" %U`,
        'Categories=Development;Utility;',
        'Terminal=false',
        '',
      ].join('\n')
      await fs.writeFile(path.posix.join(appsDir, 'dev.mnemon.mneko.desktop'), desktopEntry)
      installedPath = targetAppImage
    } else {
      throw new Error(`Unsupported desktop platform: ${platform}`)
    }

    const detected = await detectInstalledDesktopApp({
      platform,
      arch,
      home,
      env: installedPath ? { ...env, MNEKO_DESKTOP_APP_PATH: installedPath } : env,
    })
    const finalApp = detected.installed
      ? detected
      : await detectInstalledDesktopApp({ platform, arch, home, env })
    if (!finalApp.installed || !finalApp.appPath) {
      throw new Error('Mneko 桌面端安装完成，但未在标准安装目录检测到应用文件。')
    }

    await writeInstallMetadata(
      {
        version: release.latestVersion,
        tag: release.latestTag,
        appPath: finalApp.appPath,
        installedAt: new Date().toISOString(),
      },
      home,
    )

    return {
      app: { ...finalApp, version: finalApp.version || release.latestVersion },
      version: release.latestVersion,
      tag: release.latestTag,
    }
  } finally {
    await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {})
  }
}
