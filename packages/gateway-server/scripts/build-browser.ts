import { fileURLToPath } from 'node:url'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('../', import.meta.url))
const browserModules = {
  react: 'react',
  'react-dom': 'react-dom',
  'react-dom-client': 'react-dom/client',
  'jsx-runtime': 'react/jsx-runtime',
  'jsx-dev-runtime': 'react/jsx-dev-runtime',
}

await build({
  absWorkingDir: root,
  entryPoints: [
    { in: 'src/views/browser.ts', out: 'entry' },
    ...Object.entries(browserModules).map(([out, source]) => ({ in: `runtime:${source}`, out })),
  ],
  outdir: 'dist/browser',
  outExtension: { '.js': '.mjs' },
  target: 'es2023',
  platform: 'browser',
  format: 'esm',
  bundle: true,
  splitting: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'react-module-exports',
      setup(plugin) {
        plugin.onResolve({ filter: /^runtime:/ }, ({ path }) => ({ path: path.slice(8), namespace: 'react-exports' }))
        plugin.onLoad({ filter: /.*/, namespace: 'react-exports' }, async ({ path }) => {
          const exports = Object.keys(await import(path)).filter(name => /^[\w]+$/u.test(name) && name !== 'default')
          const specifier = JSON.stringify(path)
          return {
            contents: `export { default, ${exports.join(', ')} } from ${specifier}`,
            resolveDir: root,
          }
        })
      },
    },
  ],
})

await buildTailwind({ root, input: 'src/views/tailwind.css', output: 'dist/browser/home.css' })
