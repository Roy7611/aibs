const agentId = process.argv[2]
if (!agentId) throw new Error('Usage: node tests/open-agent.mjs <agentId>')
const targets = await (await fetch('http://127.0.0.1:9223/json/list')).json()
const target = targets.find((item) => item.url.includes('tabbar.html'))
if (!target) throw new Error('Tab bar not found')
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})
socket.send(JSON.stringify({
  id: 1,
  method: 'Runtime.evaluate',
  params: { expression: `document.querySelector(${JSON.stringify(`[data-agent="${agentId}"]`)}).click()` },
}))
await new Promise((resolve) => setTimeout(resolve, 10000))
socket.close()
console.log(`Opened ${agentId}`)
