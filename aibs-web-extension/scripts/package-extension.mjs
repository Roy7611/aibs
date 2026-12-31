import fs from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist-extension')
const release = path.join(root, 'release')
const packageBasename = 'aibs-extension'
const manifest = JSON.parse(await fs.readFile(path.join(dist, 'manifest.json'), 'utf8'))
const zhMessages = JSON.parse(await fs.readFile(path.join(dist, '_locales/zh_CN/messages.json'), 'utf8'))
const enMessages = JSON.parse(await fs.readFile(path.join(dist, '_locales/en/messages.json'), 'utf8'))

if (manifest.name !== '__MSG_extensionName__' || manifest.description !== '__MSG_extensionDescription__') {
  throw new Error('市场发布包必须使用多语言名称与说明。')
}
if (manifest.default_locale !== 'zh_CN') throw new Error('默认语言必须为 zh_CN。')
if (zhMessages.extensionName?.message !== 'AI头脑风暴') throw new Error('中文名称必须为 AI头脑风暴。')
if (enMessages.extensionName?.message !== 'AI Brain Storm') throw new Error('英文名称必须为 AI Brain Storm。')
if (manifest.manifest_version !== 3) throw new Error('市场发布包必须使用 Manifest V3。')

await fs.mkdir(release, { recursive: true })
const archive = path.join(release, `${packageBasename}-${manifest.version}.zip`)
await fs.rm(archive, { force: true })

const isWindows = process.platform === 'win32'
const env = { ...process.env, AIBS_DIST: dist, AIBS_ARCHIVE: archive }
const createCommand = isWindows ? 'powershell.exe' : 'zip'
const createArgs = isWindows
  ? [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory($env:AIBS_DIST, $env:AIBS_ARCHIVE, [System.IO.Compression.CompressionLevel]::Optimal, $false)",
    ]
  : ['-q', '-r', archive, '.']
const packed = spawnSync(createCommand, createArgs, { cwd: isWindows ? root : dist, env, stdio: 'inherit' })
if (packed.error) throw packed.error
if (packed.status !== 0) throw new Error(`ZIP 打包失败，退出码：${packed.status}`)

const archiveFile = await fs.readFile(archive)
if (archiveFile.subarray(0, 4).toString('hex') !== '504b0304') {
  throw new Error('打包结果不是有效的 ZIP 文件。')
}

const listCommand = isWindows ? 'powershell.exe' : 'unzip'
const listArgs = isWindows
  ? [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip = [System.IO.Compression.ZipFile]::OpenRead($env:AIBS_ARCHIVE); try { $zip.Entries | ForEach-Object { $_.FullName } } finally { $zip.Dispose() }",
    ]
  : ['-Z1', archive]
const listed = spawnSync(listCommand, listArgs, { cwd: root, env, encoding: 'utf8' })
if (listed.error) throw listed.error
if (listed.status !== 0) throw new Error('ZIP 内容校验失败。')
const entries = listed.stdout.split(/\r?\n/).map((entry) => entry.trim().replace(/^\.\//, '').replaceAll('\\', '/'))
if (!entries.includes('manifest.json')) throw new Error('ZIP 根目录缺少 manifest.json。')
if (!entries.includes('_locales/zh_CN/messages.json') || !entries.includes('_locales/en/messages.json')) {
  throw new Error('ZIP 缺少中英文语言文件。')
}

const stat = await fs.stat(archive)
console.log(`市场上传包已生成：${archive}`)
console.log(`中文名称：${zhMessages.extensionName.message}；英文名称：${enMessages.extensionName.message}；版本：${manifest.version}`)
console.log(`包大小：${(stat.size / 1024 / 1024).toFixed(2)} MB；ZIP 格式、根目录清单与多语言文件校验通过。`)
