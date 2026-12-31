import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist-extension')
const files = [
  'manifest.json',
  'background.js',
  'content.js',
  'sidepanel.html',
  'sidepanel.css',
  'sidepanel.js',
  'aibs-logo.svg',
  'config/selectors.js',
  'lib/adapter.js',
  'NOTICE',
  'README.md',
]

await fs.access(path.join(root, 'extension-app', 'dist', 'index.html'))
await fs.rm(dist, { recursive: true, force: true })
for (const file of files) {
  const target = path.join(dist, file)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.copyFile(path.join(root, file), target)
}
await fs.mkdir(path.join(dist, 'vendor'), { recursive: true })
await fs.cp(path.join(root, 'icons'), path.join(dist, 'icons'), { recursive: true })
await fs.cp(path.join(root, '_locales'), path.join(dist, '_locales'), { recursive: true })
await fs.cp(path.join(root, 'extension-app', 'dist'), path.join(dist, 'workspace'), { recursive: true })
await fs.copyFile(path.join(root, 'node_modules/dompurify/dist/purify.min.js'), path.join(dist, 'vendor/purify.min.js'))
await fs.copyFile(path.join(root, 'node_modules/dompurify/LICENSE'), path.join(dist, 'vendor/dompurify.LICENSE'))
await fs.copyFile(path.join(root, 'node_modules/dompurify/LICENSE-MPL'), path.join(dist, 'vendor/dompurify.LICENSE-MPL'))
const manifest = JSON.parse(await fs.readFile(path.join(dist, 'manifest.json'), 'utf8'))
if (manifest.manifest_version !== 3) throw new Error('Manifest V3 校验失败。')
console.log(`扩展已生成：${dist}`)
