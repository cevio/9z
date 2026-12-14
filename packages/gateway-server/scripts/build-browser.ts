import { fileURLToPath } from 'node:url'
import { buildTailwind } from '@9z/ui-shared/build-tailwind'
import { build, type BuildOptions } from 'esbuild'

const root = fileURLToPath(new URL('../', import.meta.url))
const browserModules = [
  { source: 'react', out: 'react', runtime: 'React' },
  { source: 'react-dom', out: 'react-dom', runtime: 'ReactDOM' },
  { source: 'react-dom/client', out: 'react-dom-client', runtime: 'ReactDOMClient' },
  { source: 'react/jsx-runtime', out: 'jsx-runtime' },
  { source: 'react/jsx-dev-runtime', out: 'jsx-dev-runtime' },
]
const shared = new Map(browserModules.filter(module => module.runtime).map(module => [module.source, module.runtime]))
const options = {
  absWorkingDir: root,
  target: 'es2023',
  platform: 'browser',
  format: 'esm',
  bundle: true,
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
} satisfies BuildOptions

// The host and independently built pages must use the same React instances.
await build({
  ...options,
  stdin: {
    resolveDir: root,
    contents: Array.from(shared, ([source, name]) => `export { default as ${name} } from '${source}'`).join('\n'),
  },
  outfile: 'dist/browser/runtime.js',
})

await build({
  ...options,
  entryPoints: [
    { in: 'src/views/browser.ts', out: 'entry' },
    ...browserModules.map(({ source, out }) => ({ in: source, out })),
  ],
  outdir: 'dist/browser',
  plugins: [
    {
      name: 'react-module-exports',
      setup(plugin) {
        plugin.onResolve({ filter: /^react/ }, ({ path, kind }) => {
          if (kind === 'entry-point' || shared.has(path)) return { path, namespace: 'react-exports' }
        })
        plugin.onResolve({ filter: /^\.\/runtime\.js$/, namespace: 'react-exports' }, ({ path }) => ({
          path,
          external: true,
        }))
        plugin.onLoad({ filter: /.*/, namespace: 'react-exports' }, async ({ path }) => {
          const names = Object.keys(await import(path)).filter(name => /^[\w]+$/u.test(name) && name !== 'default')
          const runtime = shared.get(path)
          const contents = runtime
            ? `import { ${runtime} } from './runtime.js'
               export default ${runtime}
               export const { ${names.join(', ')} } = ${runtime}`
            : `export { default, ${names.join(', ')} } from '${path}'`
          return { contents, resolveDir: root }
        })
      },
    },
  ],
})

await buildTailwind({ root, input: 'src/views/tailwind.css', output: 'dist/browser/home.css' })
