import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'availability-helper')
const dist = path.join(root, 'dist-helper')

await fs.rm(dist, { recursive: true, force: true })
await fs.cp(source, dist, { recursive: true })
await fs.cp(path.join(root, 'config'), path.join(dist, 'config'), { recursive: true })
await fs.cp(path.join(root, 'lib', 'adapter.js'), path.join(dist, 'lib', 'adapter.js'))
await fs.cp(path.join(root, 'icons'), path.join(dist, 'icons'), { recursive: true })
const manifest = JSON.parse(await fs.readFile(path.join(dist, 'manifest.json'), 'utf8'))
if (manifest.manifest_version !== 3) throw new Error('检测助手 Manifest V3 校验失败。')
console.log(`可选检测助手已生成：${dist}`)
