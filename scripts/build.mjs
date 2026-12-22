import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const PLUGIN_ID = 'dsh-mneko'
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const WORKSPACE = resolve(ROOT, '..')

function resolveTsdown() {
  const candidates = [
    resolve(ROOT, 'package.json'),
    resolve(WORKSPACE, 'dsh-mnemon/package.json'),
  ]
  for (const pkg of candidates) {
    try {
      const req = createRequire(pkg)
      return pathToFileURL(req.resolve('tsdown')).href
    } catch {}
  }
  throw new Error('dsh-mneko build requires tsdown (install locally or run inside workspace)')
}

const { build } = await import(resolveTsdown())

const base = {
  cwd: ROOT,
  outDir: resolve(ROOT, 'lib'),
  dts: false,
  sourcemap: false,
  target: 'es2022',
  config: false,
  fixedExtension: false,
  outExtensions: () => ({ js: '.js' }),
}

await build({
  ...base,
  name: PLUGIN_ID,
  entry: { index: resolve(ROOT, 'src/index.ts') },
  platform: 'node',
  format: ['esm'],
  clean: true,
  deps: {
    neverBundle: [/^node:/, /^@deepseek-ai\//, /^@mnemon-dev\//],
  },
})

await build({
  ...base,
  name: `${PLUGIN_ID}/client`,
  entry: { client: resolve(ROOT, 'src/client.tsx') },
  platform: 'browser',
  format: 'cjs',
  clean: false,
  deps: {
    neverBundle: [/^react(?:\/.*)?$/, /^react-dom(?:\/.*)?$/, /^@deepseek-ai\//],
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
  },
  plugins: [
    {
      name: 'dsh-mneko-inline-css',
      resolveId(source) {
        if (source === './client.css' || source.endsWith('/client.css')) {
          return '\0dsh-mneko-client-css.mjs'
        }
        return null
      },
      async load(id) {
        if (id !== '\0dsh-mneko-client-css.mjs') return null
        const css = await readFile(resolve(ROOT, 'src/client.css'), 'utf8')
        return `export default ${JSON.stringify(css)};`
      },
    },
  ],
  outputOptions: {
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PLUGIN_ID)}, factory: (require) => {`,
    intro: 'var module = { exports: {} }; var exports = module.exports;',
    footer: 'return module.exports; } });',
  },
})

console.log(`[${PLUGIN_ID}] built lib/index.js and lib/client.js`)
