import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import {
  DEFAULT_MNEKO_RUNTIME_VERSION,
  defaultMnekoReleaseBaseUrl,
} from './protocol.ts'

const MAX_CHECKSUMS_BYTES = 64 * 1024
const MAX_ARCHIVE_BYTES = 96 * 1024 * 1024
const MAX_TAR_UNCOMPRESSED_BYTES = 256 * 1024 * 1024
const DEFAULT_INSTALL_TIMEOUT_MS = 180_000

export interface MnekoReleaseTarget {
  os: 'darwin' | 'linux' | 'windows'
  arch: 'arm64' | 'amd64'
  version: string
  archiveName: string
}

export function resolveMnekoReleaseTarget(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  version: string = DEFAULT_MNEKO_RUNTIME_VERSION,
): MnekoReleaseTarget | null {
  const mappedOs =
    platform === 'darwin'
      ? 'darwin'
      : platform === 'linux'
        ? 'linux'
        : platform === 'win32'
          ? 'windows'
          : null
  const mappedArch =
    arch === 'arm64'
      ? 'arm64'
      : arch === 'x64'
        ? 'amd64'
        : null
  if (!mappedOs || !mappedArch) return null
  return {
    os: mappedOs,
    arch: mappedArch,
    version,
    archiveName: `mneko-runtime-${version}-${mappedOs}-${mappedArch}.tar.gz`,
  }
}

export function isMnekoRuntimeInstallSupported(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): boolean {
  return resolveMnekoReleaseTarget(platform, arch) !== null
}

function isAllowedLoopbackHttp(raw: string, parsed: URL): boolean {
  if (parsed.protocol !== 'http:') return false
  if (!raw.startsWith('http://127.0.0.1:') && !raw.startsWith('http://localhost:')) return false
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return false
  return Boolean(parsed.port)
}

export function resolveMnekoReleaseBaseUrl(
  env: NodeJS.ProcessEnv = process.env,
  version: string = DEFAULT_MNEKO_RUNTIME_VERSION,
): string {
  const override = env.MNEKO_RELEASE_BASE_URL?.trim()
  const raw = (override || defaultMnekoReleaseBaseUrl(version)).replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('Invalid MNEKO_RELEASE_BASE_URL')
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Invalid MNEKO_RELEASE_BASE_URL: credentials, query, and hash are not allowed')
  }
  if (parsed.protocol !== 'https:' && !isAllowedLoopbackHttp(raw, parsed)) {
    throw new Error(
      'Invalid MNEKO_RELEASE_BASE_URL: HTTPS is required unless using loopback http://127.0.0.1:<port> or http://localhost:<port>',
    )
  }
  return raw
}

function assertAllowedDownloadOrigin(finalUrl: string): void {
  if (!finalUrl) return
  let parsed: URL
  try {
    parsed = new URL(finalUrl)
  } catch {
    throw new Error('Invalid redirect URL during Mneko runtime download')
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials are not allowed in runtime download URL')
  }
  if (parsed.protocol === 'https:') return
  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
    Boolean(parsed.port)
  ) {
    return
  }
  throw new Error('Insecure redirect blocked during Mneko runtime download')
}

async function downloadBoundedBuffer(
  url: string,
  maxBytes: number,
  signal: AbortSignal,
  label: string,
): Promise<Buffer> {
  const res = await fetch(url, { signal, redirect: 'follow' })
  assertAllowedDownloadOrigin(res.url)
  if (!res.ok) {
    throw new Error(`Failed to download ${label} (HTTP ${res.status})`)
  }
  const declaredLen = res.headers.get('content-length')
  if (declaredLen !== null) {
    const parsedLen = Number(declaredLen)
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new Error(`${label} exceeds size limit (${maxBytes} bytes)`)
    }
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.byteLength > maxBytes) {
      throw new Error(`${label} exceeds size limit (${maxBytes} bytes)`)
    }
    return buf
  }
  const reader = res.body.getReader()
  const chunks: Buffer[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new Error(`${label} exceeds size limit (${maxBytes} bytes)`)
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, total)
}

export function parseMnekoChecksums(text: string): Map<string, string> {
  const entries = new Map<string, string>()
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const match = /^([0-9a-fA-F]{64})\s+\*?([^\s/\\]+)$/.exec(line)
    if (!match) continue
    entries.set(match[2], match[1].toLowerCase())
  }
  return entries
}

function isZeroBlock(block: Buffer): boolean {
  for (let i = 0; i < block.length; i++) {
    if (block[i] !== 0) return false
  }
  return true
}

function readNullTerminatedUtf8(buf: Buffer): string {
  const zeroIdx = buf.indexOf(0)
  const slice = zeroIdx >= 0 ? buf.subarray(0, zeroIdx) : buf
  return slice.toString('utf8')
}

function parseTarOctalOrBase256(field: Buffer, label: string): number {
  if (field.length > 0 && (field[0] & 0x80) !== 0) {
    let value = field[0] & 0x7f
    for (let i = 1; i < field.length; i++) {
      value = value * 256 + field[i]
      if (!Number.isSafeInteger(value)) {
        throw new Error(`Tar ${label} exceeds safe integer range`)
      }
    }
    return value
  }
  const raw = readNullTerminatedUtf8(field).trim()
  if (!raw) return 0
  if (!/^[0-7]+$/.test(raw)) {
    throw new Error(`Invalid octal tar ${label}: ${raw}`)
  }
  return Number.parseInt(raw, 8)
}

function verifyTarHeaderChecksum(header: Buffer): void {
  const rawChk = readNullTerminatedUtf8(header.subarray(148, 156)).trim()
  if (!rawChk || !/^[0-7]+$/.test(rawChk)) {
    throw new Error('Invalid tar header checksum')
  }
  const expected = Number.parseInt(rawChk, 8)
  let unsignedSum = 0
  let signedSum = 0
  for (let i = 0; i < 512; i++) {
    const b = i >= 148 && i < 156 ? 0x20 : header[i]
    unsignedSum += b
    signedSum += b > 127 ? b - 256 : b
  }
  if (expected !== unsignedSum && expected !== signedSum) {
    throw new Error('Tar header checksum verification failed')
  }
}

function parsePaxRecords(buf: Buffer): Record<string, string> {
  const out: Record<string, string> = {}
  let pos = 0
  while (pos < buf.length) {
    if (buf[pos] === 0) break
    const spaceIdx = buf.indexOf(0x20, pos)
    if (spaceIdx <= pos) {
      throw new Error('Invalid PAX extended header record')
    }
    const lenStr = buf.subarray(pos, spaceIdx).toString('ascii')
    if (!/^\d+$/.test(lenStr)) {
      throw new Error('Invalid PAX record length')
    }
    const recordLen = Number.parseInt(lenStr, 10)
    if (recordLen <= spaceIdx - pos + 1 || pos + recordLen > buf.length) {
      throw new Error('Out-of-bounds PAX record length')
    }
    const recordEnd = pos + recordLen
    const bodyEnd = buf[recordEnd - 1] === 0x0a ? recordEnd - 1 : recordEnd
    const kv = buf.subarray(spaceIdx + 1, bodyEnd).toString('utf8')
    const eqIdx = kv.indexOf('=')
    if (eqIdx <= 0) {
      throw new Error('Invalid PAX key=value record')
    }
    out[kv.slice(0, eqIdx)] = kv.slice(eqIdx + 1)
    pos = recordEnd
  }
  return out
}

function validateSafeArchiveEntryPath(rawPath: string): string[] {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new Error(`Unsafe archive entry path: ${rawPath}`)
  }
  if (rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) {
    throw new Error(`Absolute path forbidden in runtime archive: ${rawPath}`)
  }
  const rawSegments = rawPath.split('/')
  if (rawSegments.some(seg => seg === '..')) {
    throw new Error(`Path traversal forbidden in runtime archive: ${rawPath}`)
  }
  const normalized = rawSegments.filter(seg => seg !== '' && seg !== '.')
  return normalized
}

function validateSafeBinLinkTarget(rawLink: string, kind: 'symlink' | 'hardlink'): string {
  if (!rawLink || rawLink.includes('\0') || rawLink.includes('\\')) {
    throw new Error(`Unsafe ${kind} target in runtime archive: ${rawLink}`)
  }
  if (rawLink.startsWith('/') || /^[a-zA-Z]:/.test(rawLink)) {
    throw new Error(`Absolute ${kind} target forbidden in runtime archive: ${rawLink}`)
  }
  const rawSegments = rawLink.split('/')
  if (rawSegments.some(seg => seg === '..')) {
    throw new Error(`Escaping ${kind} target forbidden in runtime archive: ${rawLink}`)
  }
  const parts = rawSegments.filter(seg => seg !== '' && seg !== '.')
  if (kind === 'symlink') {
    if (parts.length !== 1) {
      throw new Error(`Symlink target must stay within bin/: ${rawLink}`)
    }
    return parts[0]
  }
  if (parts.length === 2 && parts[0] === 'bin') {
    return parts[1]
  }
  if (parts.length === 1) {
    return parts[0]
  }
  throw new Error(`Hardlink target must stay within bin/: ${rawLink}`)
}

export async function extractMnekoRuntimeTarGz(
  archiveGz: Buffer,
  stageDir: string,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const tarBuf = zlib.gunzipSync(archiveGz, { maxOutputLength: MAX_TAR_UNCOMPRESSED_BYTES })
  if (tarBuf.length === 0 || tarBuf.length % 512 !== 0) {
    // Allow non-512-padded trailing EOF only if all complete headers were parsed,
    // but valid POSIX ustar streams always consist of 512-byte blocks.
    if (tarBuf.length < 512) {
      throw new Error('Invalid or empty tar archive')
    }
  }

  const resolvedStageDir = path.resolve(stageDir)
  let globalPax: Record<string, string> = {}
  let pendingPax: Record<string, string> = {}
  let gnuLongName: string | undefined
  let gnuLongLink: string | undefined

  const deferredHardlinks: Array<{ destPath: string; targetFileName: string }> = []
  const createdSymlinks: Array<{ destPath: string; targetFileName: string }> = []

  let offset = 0
  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512)
    if (isZeroBlock(header)) break

    verifyTarHeaderChecksum(header)

    const typeByte = header[156]
    const typeFlag = typeByte === 0 ? '\0' : String.fromCharCode(typeByte)
    const headerSize = parseTarOctalOrBase256(header.subarray(124, 136), 'size')
    const paxSizeRaw =
      typeFlag !== 'x' && typeFlag !== 'g' && typeFlag !== 'L' && typeFlag !== 'K'
        ? (pendingPax.size || globalPax.size)
        : undefined
    const size =
      paxSizeRaw !== undefined && paxSizeRaw !== ''
        ? Number.parseInt(paxSizeRaw, 10)
        : headerSize
    if (!Number.isSafeInteger(size) || size < 0 || offset + 512 + size > tarBuf.length) {
      throw new Error('Truncated or invalid tar entry size')
    }

    const payload = tarBuf.subarray(offset + 512, offset + 512 + size)
    offset += 512 + Math.ceil(size / 512) * 512

    if (typeFlag === 'x') {
      pendingPax = { ...pendingPax, ...parsePaxRecords(payload) }
      continue
    }
    if (typeFlag === 'g') {
      globalPax = { ...globalPax, ...parsePaxRecords(payload) }
      continue
    }
    if (typeFlag === 'L') {
      gnuLongName = readNullTerminatedUtf8(payload)
      continue
    }
    if (typeFlag === 'K') {
      gnuLongLink = readNullTerminatedUtf8(payload)
      continue
    }

    const pax: Record<string, string> = { ...globalPax, ...pendingPax }
    pendingPax = {}
    const longName = gnuLongName
    const longLink = gnuLongLink
    gnuLongName = undefined
    gnuLongLink = undefined

    const ustarName = readNullTerminatedUtf8(header.subarray(0, 100))
    const ustarPrefix = readNullTerminatedUtf8(header.subarray(345, 500))
    const combinedUstarPath = ustarPrefix ? `${ustarPrefix}/${ustarName}` : ustarName
    const rawPath = (pax.path !== undefined && pax.path !== '' ? pax.path : undefined) ?? longName ?? combinedUstarPath
    const rawLink =
      (pax.linkpath !== undefined && pax.linkpath !== '' ? pax.linkpath : undefined) ??
      longLink ??
      readNullTerminatedUtf8(header.subarray(157, 257))
    const mode = parseTarOctalOrBase256(header.subarray(100, 108), 'mode') || 0o644

    const segments = validateSafeArchiveEntryPath(rawPath)
    if (segments.length === 0) {
      if (typeFlag === '5') continue
      throw new Error(`Unexpected root non-directory tar entry: ${rawPath}`)
    }
    if (segments[0] !== 'bin') {
      throw new Error(`Archive entry must reside under bin/: ${rawPath}`)
    }
    if (segments.length === 1) {
      if (typeFlag === '5') continue
      throw new Error(`Expected bin/ to be a directory entry: ${rawPath}`)
    }
    if (segments.length !== 2) {
      throw new Error(`Unexpected nested subdirectory in runtime archive: ${rawPath}`)
    }

    const fileName = segments[1]
    if ((typeFlag === '0' || typeFlag === '\0') && fileName.startsWith('._')) {
      continue
    }

    const destPath = path.join(resolvedStageDir, fileName)
    if (path.dirname(destPath) !== resolvedStageDir || path.basename(destPath) !== fileName) {
      throw new Error(`Resolved destination escaped staging directory: ${rawPath}`)
    }

    if (typeFlag === '0' || typeFlag === '\0') {
      await fs.rm(destPath, { force: true })
      await fs.writeFile(destPath, payload, { mode: mode & 0o111 ? 0o755 : 0o644 })
    } else if (typeFlag === '2') {
      const targetFileName = validateSafeBinLinkTarget(rawLink, 'symlink')
      await fs.rm(destPath, { force: true })
      if (platform === 'win32') {
        deferredHardlinks.push({ destPath, targetFileName })
      } else {
        await fs.symlink(targetFileName, destPath)
        createdSymlinks.push({ destPath, targetFileName })
      }
    } else if (typeFlag === '1') {
      const targetFileName = validateSafeBinLinkTarget(rawLink, 'hardlink')
      deferredHardlinks.push({ destPath, targetFileName })
    } else {
      throw new Error(`Unsupported tar entry type '${typeFlag}' for ${rawPath}`)
    }
  }

  for (const { destPath, targetFileName } of deferredHardlinks) {
    const srcPath = path.join(resolvedStageDir, targetFileName)
    const srcStat = await fs.lstat(srcPath).catch(() => null)
    if (!srcStat || !srcStat.isFile()) {
      throw new Error(`Archive link target missing or not a regular file: ${targetFileName}`)
    }
    await fs.rm(destPath, { force: true })
    await fs.link(srcPath, destPath).catch(() => fs.copyFile(srcPath, destPath))
  }

  for (const { destPath, targetFileName } of createdSymlinks) {
    const targetPath = path.join(resolvedStageDir, targetFileName)
    const targetStat = await fs.lstat(targetPath).catch(() => null)
    if (!targetStat || !targetStat.isFile()) {
      throw new Error(`Symlink ${path.basename(destPath)} points to missing regular file ${targetFileName}`)
    }
  }
}

async function moveStagedFileAtomically(
  srcPath: string,
  destPath: string,
  platform: NodeJS.Platform,
): Promise<void> {
  try {
    await fs.rename(srcPath, destPath)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (platform === 'win32' && (code === 'EEXIST' || code === 'EPERM')) {
      await fs.rm(destPath, { force: true })
      await fs.rename(srcPath, destPath)
      return
    }
    throw err
  }
}

export interface InstallMnekoRuntimeOptions {
  runtimeFile?: string
  platform?: NodeJS.Platform
  arch?: string
  version?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
}

export interface InstalledMnekoRuntime {
  binDir: string
  binaryPath: string
  archiveName: string
  sha256: string
  runtimeVersion: string
}

function resolveDefaultRuntimeFile(env: NodeJS.ProcessEnv): string {
  const override = env.MNEKO_RUNTIME_FILE?.trim()
  if (override) return override
  return path.join(os.homedir(), '.mneko', 'runtime.json')
}

export async function installMnekoRuntime(
  opts: InstallMnekoRuntimeOptions = {},
): Promise<InstalledMnekoRuntime> {
  const platform = opts.platform ?? process.platform
  const arch = opts.arch ?? process.arch
  const version = opts.version?.trim() || DEFAULT_MNEKO_RUNTIME_VERSION
  const env = opts.env ?? process.env
  const timeoutMs = opts.timeoutMs ?? DEFAULT_INSTALL_TIMEOUT_MS

  const target = resolveMnekoReleaseTarget(platform, arch, version)
  if (!target) {
    throw new Error(`Unsupported platform or architecture for Mneko runtime install: ${platform}/${arch}`)
  }

  const baseUrl = resolveMnekoReleaseBaseUrl(env, version)
  const runtimeFile = opts.runtimeFile?.trim() || resolveDefaultRuntimeFile(env)
  const runtimeDir = path.dirname(path.resolve(runtimeFile))
  const binDir = path.join(runtimeDir, 'bin')

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(new Error('Mneko runtime download timed out')), timeoutMs)
  let checksumsText: string
  let archiveGz: Buffer
  try {
    const checksumsBuf = await downloadBoundedBuffer(
      `${baseUrl}/checksums.txt`,
      MAX_CHECKSUMS_BYTES,
      ctrl.signal,
      'checksums.txt',
    )
    checksumsText = checksumsBuf.toString('utf8')
    const checksums = parseMnekoChecksums(checksumsText)
    const expectedHash = checksums.get(target.archiveName)
    if (!expectedHash) {
      throw new Error(`Missing SHA-256 checksum for ${target.archiveName} in checksums.txt`)
    }

    archiveGz = await downloadBoundedBuffer(
      `${baseUrl}/${target.archiveName}`,
      MAX_ARCHIVE_BYTES,
      ctrl.signal,
      target.archiveName,
    )

    const actualHash = crypto.createHash('sha256').update(archiveGz).digest('hex').toLowerCase()
    const match =
      actualHash.length === expectedHash.length &&
      crypto.timingSafeEqual(Buffer.from(actualHash, 'utf8'), Buffer.from(expectedHash, 'utf8'))
    if (!match) {
      throw new Error(
        `SHA-256 checksum mismatch for ${target.archiveName} (expected ${expectedHash}, got ${actualHash})`,
      )
    }

    await fs.mkdir(binDir, { recursive: true, mode: 0o755 })
    const stageDir = path.join(binDir, `.stage-${crypto.randomUUID()}`)
    await fs.mkdir(stageDir, { mode: 0o700 })

    const isWin = platform === 'win32'
    const ext = isWin ? '.exe' : ''
    const daemonName = `mnekod${ext}`
    const requiredBins = [`mnekod${ext}`, `mnemon-index${ext}`, `mnemon-horizon${ext}`]
    const cliLinks = [`mneko${ext}`, `mnekoctl${ext}`]

    try {
      await extractMnekoRuntimeTarGz(archiveGz, stageDir, platform)

      for (const reqBin of requiredBins) {
        const stagedBin = path.join(stageDir, reqBin)
        const st = await fs.lstat(stagedBin).catch(() => null)
        if (!st || !st.isFile() || st.size === 0) {
          throw new Error(`Runtime archive missing required executable: ${reqBin}`)
        }
        await fs.chmod(stagedBin, 0o755)
      }

      const stagedDaemon = path.join(stageDir, daemonName)
      for (const cliName of cliLinks) {
        const stagedCli = path.join(stageDir, cliName)
        const st = await fs.lstat(stagedCli).catch(() => null)
        if (!st) {
          if (isWin) {
            await fs.link(stagedDaemon, stagedCli).catch(() => fs.copyFile(stagedDaemon, stagedCli))
            await fs.chmod(stagedCli, 0o755)
          } else {
            await fs.symlink(daemonName, stagedCli)
          }
        } else if (st.isSymbolicLink()) {
          const linkTarget = await fs.readlink(stagedCli)
          if (linkTarget !== daemonName && linkTarget !== `./${daemonName}`) {
            throw new Error(`Unexpected symlink target for ${cliName}: ${linkTarget}`)
          }
        } else if (st.isFile()) {
          await fs.chmod(stagedCli, 0o755)
        } else {
          throw new Error(`Invalid entry type for ${cliName}`)
        }
      }

      const stagedEntries = await fs.readdir(stageDir)
      const companionEntries = stagedEntries.filter(name => name !== daemonName)
      for (const entryName of companionEntries) {
        await moveStagedFileAtomically(
          path.join(stageDir, entryName),
          path.join(binDir, entryName),
          platform,
        )
      }
      await moveStagedFileAtomically(
        stagedDaemon,
        path.join(binDir, daemonName),
        platform,
      )
    } finally {
      await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {})
    }

    return {
      binDir,
      binaryPath: path.join(binDir, daemonName),
      archiveName: target.archiveName,
      sha256: actualHash,
      runtimeVersion: version,
    }
  } finally {
    clearTimeout(timer)
  }
}
