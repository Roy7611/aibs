import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(root, '..')
const runtimeRoot = path.join(repoRoot, 'shared', 'runtime')
const workbenchDist = path.join(repoRoot, 'shared', 'workbench', 'dist')
const dist = path.join(root, 'dist-extension')
const files = [
  [path.join(root, 'manifest.json'), 'manifest.json'],
  [path.join(runtimeRoot, 'background.js'), 'background.js'],
  [path.join(runtimeRoot, 'content.js'), 'content.js'],
  [path.join(root, 'sidepanel.html'), 'sidepanel.html'],
  [path.join(root, 'sidepanel.css'), 'sidepanel.css'],
  [path.join(root, 'sidepanel.js'), 'sidepanel.js'],
  [path.join(root, 'aibs-logo.svg'), 'aibs-logo.svg'],
  [path.join(runtimeRoot, 'config/selectors.js'), 'config/selectors.js'],
  [path.join(runtimeRoot, 'lib/adapter.js'), 'lib/adapter.js'],
  [path.join(repoRoot, 'NOTICE'), 'NOTICE'],
  [path.join(repoRoot, 'README.md'), 'README.md'],
]

await fs.access(path.join(workbenchDist, 'index.html'))
await fs.rm(dist, { recursive: true, force: true })
for (const [source, file] of files) {
  const target = path.join(dist, file)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.copyFile(source, target)
}
await fs.mkdir(path.join(dist, 'vendor'), { recursive: true })
await fs.cp(path.join(root, 'icons'), path.join(dist, 'icons'), { recursive: true })
await fs.cp(path.join(root, '_locales'), path.join(dist, '_locales'), { recursive: true })
await fs.cp(workbenchDist, path.join(dist, 'workspace'), { recursive: true })
await fs.copyFile(path.join(repoRoot, 'node_modules/dompurify/dist/purify.min.js'), path.join(dist, 'vendor/purify.min.js'))
await fs.copyFile(path.join(repoRoot, 'node_modules/dompurify/LICENSE'), path.join(dist, 'vendor/dompurify.LICENSE'))
await fs.copyFile(path.join(repoRoot, 'node_modules/dompurify/LICENSE-MPL'), path.join(dist, 'vendor/dompurify.LICENSE-MPL'))
const manifest = JSON.parse(await fs.readFile(path.join(dist, 'manifest.json'), 'utf8'))
if (manifest.manifest_version !== 3) throw new Error('Manifest V3 校验失败。')
console.log(`扩展已生成：${dist}`)
