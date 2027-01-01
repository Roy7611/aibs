import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const electron = require('electron')
const vite = path.resolve(root, '../shared/workbench/node_modules/vite/bin/vite.js')
const children = new Set()
let stopping = false

function run(command, args, env = process.env) {
  const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' })
  children.add(child)
  child.once('exit', () => children.delete(child))
  return child
}

function stopAll(code = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) child.kill()
  process.exit(code)
}

const server = run(process.execPath, [vite, '--host', '127.0.0.1', '--port', '3000', '--strictPort'])
server.once('exit', (code) => {
  if (!stopping && code) stopAll(code)
})

const deadline = Date.now() + 30000
while (Date.now() < deadline) {
  try {
    const response = await fetch('http://127.0.0.1:3000/')
    if (response.ok) break
  } catch {
    // Vite is still starting.
  }
  await new Promise((resolve) => setTimeout(resolve, 250))
}

const desktopEnv = { ...process.env, AIBS_DEV_SERVER_URL: 'http://127.0.0.1:3000/' }
delete desktopEnv.ELECTRON_RUN_AS_NODE
const desktop = run(electron, ['.'], desktopEnv)
desktop.once('exit', (code) => stopAll(code || 0))
process.on('SIGINT', () => stopAll(0))
process.on('SIGTERM', () => stopAll(0))
