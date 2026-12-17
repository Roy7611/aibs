import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { ExpressPeerServer } from 'peer'
import { createServer as createViteServer } from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)

function readArg(name, fallback) {
  const index = args.indexOf(name)
  if (index === -1) return fallback
  const value = args[index + 1]
  return value && !value.startsWith('--') ? value : true
}

const port = Number(readArg('--port', process.env.PORT || 7100))
const lan = args.includes('--lan')
const hostOption = readArg('--host', '0.0.0.0')
const host = lan ? '0.0.0.0' : typeof hostOption === 'string' ? hostOption : '0.0.0.0'
const production = args.includes('--production')
const app = express()
const server = http.createServer(app)
const peerServer = ExpressPeerServer(server, {
  path: '/peerjs',
  alive_timeout: 60000,
})

function localAddresses() {
  const addresses = []
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push({ name, address: entry.address })
      }
    }
  }
  return addresses.sort((a, b) => {
    const score = (item) => item.address.startsWith('192.168.') ? 0 : item.address.startsWith('10.') ? 1 : 2
    return score(a) - score(b)
  })
}

app.disable('x-powered-by')
app.get('/api/network-info', (_request, response) => {
  response.json({ port, addresses: localAddresses() })
})
app.use(peerServer)

let vite
if (production) {
  app.use(express.static(path.join(root, 'dist')))
  app.get('/', (_request, response) => response.sendFile(path.join(root, 'dist', 'index.html')))
} else {
  vite = await createViteServer({
    root,
    server: {
      middlewareMode: true,
      hmr: false,
    },
    appType: 'spa',
  })
  app.use(vite.middlewares)
}

server.listen(port, host, () => {
  console.log(`\nAI脑暴已启动（${production ? '构建版本' : '开发版本'}）`)
  console.log(`本机：http://localhost:${port}`)
  for (const item of localAddresses()) {
    console.log(`局域网：http://${item.address}:${port}  (${item.name})`)
  }
  console.log('PeerJS 信令：/peerjs；文字讨论通过 WebRTC DataChannel 传输。\n')
})

async function shutdown() {
  await vite?.close()
  server.close(() => process.exit(0))
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
