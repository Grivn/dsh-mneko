// Settings are owned by the current DSH profile entry. Let the Host serialize,
// validate, reconcile and, on failure, roll back the edit. Never accept a path,
// profile, plugin id or an arbitrary config object from the renderer.
import { MNEKO_PLUGIN_ID, resolveMnekoConfig, type MnekoPluginConfig, type MnekoPreferences } from './protocol.ts'

interface PluginEntry {
  options: { id: string; name?: string }
}
interface ProfileEditor {
  entries(): PluginEntry[]
  edit(entry: PluginEntry, change: (raw: Record<string, unknown>) => Record<string, unknown>): Promise<void>
}
interface PreferenceContext {
  fiber?: { entry?: PluginEntry }
  get?(name: string): unknown
}

export function profilePreferences(ctx: PreferenceContext, config: MnekoPluginConfig) {
  const entry = ctx.fiber?.entry
  function currentEditor() {
    if (!entry || entry.options?.name !== MNEKO_PLUGIN_ID) return
    const service = (typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined) as ProfileEditor | undefined
    if (typeof service?.edit === 'function' && typeof service.entries === 'function' && service.entries().includes(entry)) return service
  }
  return {
    read(): MnekoPreferences {
      const { enabled, autoStart, injectMemory, showConversationTab } = config
      return { enabled, autoStart, injectMemory, showConversationTab, writable: Boolean(currentEditor()) }
    },
    async change(request: unknown): Promise<void> {
      if (!request || typeof request !== 'object') throw new Error('Invalid preference')
      const { key, value } = request as { key?: unknown; value?: unknown }
      if ((key !== 'enabled' && key !== 'autoStart' && key !== 'injectMemory' && key !== 'showConversationTab') || typeof value !== 'boolean') {
        throw new Error('Invalid preference')
      }
      const editor = currentEditor()
      if (!editor || !entry) throw new Error('No profile editor')
      await editor.edit(entry, raw => {
        if (resolveMnekoConfig(raw)[key] !== config[key]) throw new Error('Stale preference')
        return { ...raw, [key]: value }
      })
    },
  }
}
