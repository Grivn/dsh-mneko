import { realpath } from 'node:fs/promises'
import { normalize, isAbsolute } from 'node:path'
import { callMnekoApi, type MnekoRuntimeManager } from './runtime.ts'

interface Thread { title?: string }
interface View {
  id: string
  seq?: number
  seqAssigned?: boolean
  customTitle?: string
  briefTitle?: string
  briefSubtitle?: string
  workspace?: string
  domainHint?: string
  updatedAt?: string
  lifecycleTier?: string
  livingView?: { viewGraph?: { allThreads?: Thread[]; focusThreads?: Thread[]; ambientThreads?: Thread[]; restingThreads?: Thread[] } }
}

function threadCount(view: View) {
  const graph = view.livingView?.viewGraph
  const threads = graph?.allThreads?.length ? graph.allThreads
    : [...(graph?.focusThreads ?? []), ...(graph?.ambientThreads ?? []), ...(graph?.restingThreads ?? [])]
  return threads.filter(th => th.title?.trim()).length
}

// A topic index for the local workbench only. Keep raw prompts, evidence,
// machine paths, provider settings and task bodies out of the response.
export async function topicIndex(runtime: MnekoRuntimeManager, payload: unknown) {
  const scope = (payload as { workspace?: unknown } | null)?.workspace
  if (scope != null && (typeof scope !== 'string' || !isAbsolute(scope))) throw new Error('Invalid workspace')
  if (runtime.worker) throw new Error('Unavailable in workers')
  const ep = await runtime.ensureOnline()
  if (!ep.online || !ep.token || !ep.apiUrl) return { online: false, topics: [] }
  const { viewDeck } = await callMnekoApi<{ viewDeck?: View[] }>(ep, 'state?projection=ui', {}, { timeoutMs: 5000 })
  const key = (path: string) => normalize(path).replace(/[\\/]$/, '')
  // DSH workspaces can be opened through a symlink. Keep paths on the server.
  const roots = scope ? new Set([key(scope), key(await realpath(scope).catch(() => scope))]) : undefined
  const topics = (viewDeck ?? [])
    .filter(v => v.id && v.lifecycleTier !== 'archived' && (!roots || (v.workspace && roots.has(key(v.workspace)))))
    .map(v => ({
      id: v.id,
      seq: v.seqAssigned !== false && Number.isInteger(v.seq) ? v.seq : undefined,
      title: (v.customTitle?.trim() || v.briefTitle || '').slice(0, 160),
      summary: v.briefSubtitle?.trim().slice(0, 220),
      domain: v.domainHint?.slice(0, 48),
      updatedAt: v.updatedAt,
      threads: threadCount(v),
    }))
    .sort((a, b) => (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0))
  return { online: true, topics, total: topics.length }
}
