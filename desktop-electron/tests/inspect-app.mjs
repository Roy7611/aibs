import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const targets = await (await fetch('http://127.0.0.1:9223/json/list')).json()
for (const target of targets.filter((item) => item.type === 'page')) {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let nextId = 0
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (!message.id) return
    const handler = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) handler?.reject(new Error(message.error.message))
    else handler?.resolve(message.result)
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const inspection = await send('Runtime.evaluate', {
    expression: `({ title: document.title, text: document.body.innerText.slice(0, 500), electronBridge: Boolean(window.aibsElectron), width: innerWidth, height: innerHeight })`,
    returnByValue: true,
  })
  console.log(JSON.stringify(inspection.result.value, null, 2))
  const screenshot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 })
  const name = target.url.includes('tabbar.html')
    ? 'toolbar-cdp.jpg'
    : target.url.includes('app/dist')
      ? 'workspace-cdp.jpg'
      : `agent-${new URL(target.url).hostname.replace(/[^a-z0-9.-]/gi, '-')}-cdp.jpg`
  fs.writeFileSync(path.join(root, 'test-results', name), Buffer.from(screenshot.data, 'base64'))
  socket.close()
}
