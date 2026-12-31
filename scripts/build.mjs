import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appDist = path.join(root, 'app', 'dist')
const dist = path.join(root, 'dist')

await fs.access(path.join(appDist, 'index.html'))
await fs.rm(dist, { recursive: true, force: true })
await fs.cp(appDist, dist, { recursive: true })
await fs.copyFile(path.join(root, 'NOTICE'), path.join(dist, 'NOTICE.txt'))
console.log(`纯网页应用已生成：${dist}`)
