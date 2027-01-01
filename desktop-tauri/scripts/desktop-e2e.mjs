import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(desktopRoot, '..')
const extensionRoot = path.join(repoRoot, 'browser-extension')
const workbenchRoot = path.join(repoRoot, 'shared', 'workbench')
const require = createRequire(path.join(repoRoot, 'package.json'))
const { chromium } = require('@playwright/test')
const runDirectory = path.join(desktopRoot, 'test-results', `desktop-e2e-${Date.now()}`)
const configDirectory = path.join(runDirectory, 'config')
const localAppData = path.join(runDirectory, 'local-app-data')
const extensionDistribution = path.join(extensionRoot, 'dist-extension')
const nativeHost = path.join(desktopRoot, 'native-host', 'target', 'debug', 'aibs-native-host.exe')
const desktopExecutable = path.join(desktopRoot, 'src-tauri', 'target', 'release', 'aibs-desktop.exe')
const cdpEndpoint = 'http://127.0.0.1:9333'
fs.mkdirSync(configDirectory, { recursive: true })
fs.mkdirSync(localAppData, { recursive: true })

const deepseekHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Desktop Mock DeepSeek</title></head><body>
<main id="conversation"></main><textarea placeholder="Message DeepSeek"></textarea>
<div class="ds-button ds-button--primary ds-button--filled ds-button--circle ds-button--disabled" role="button"></div>
<script>
window.__sendCount=0;const input=document.querySelector('textarea');const send=document.querySelector('[role=button]');
input.addEventListener('input',()=>send.classList.toggle('ds-button--disabled',!input.value));
send.addEventListener('click',()=>{if(send.classList.contains('ds-button--disabled'))return;window.__sendCount++;const prompt=input.value;input.value='';
const answer=document.createElement('div');answer.className='ds-markdown';document.querySelector('#conversation').append(answer);send.classList.add('ds-button--disabled');
setTimeout(()=>{answer.innerHTML='<h3>桌面联调</h3><p><strong>D 桌面回答：</strong>'+prompt+'</p>';},400);});
</script></body></html>`
const kimiHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Desktop Mock Kimi</title></head><body>
<main id="conversation"></main><div class="chat-input-editor" role="textbox" contenteditable="true"></div><div class="send-button-container disabled"></div>
<script>
window.__sendCount=0;const input=document.querySelector('.chat-input-editor');const send=document.querySelector('.send-button-container');
input.addEventListener('input',()=>send.classList.toggle('disabled',!input.innerText.trim()));
send.addEventListener('click',()=>{if(send.classList.contains('disabled')||send.classList.contains('stop'))return;window.__sendCount++;const prompt=input.innerText;input.innerText='';
const item=document.createElement('div');item.className='chat-content-item chat-content-item-assistant';const answer=document.createElement('div');answer.className='markdown-container';item.append(answer);document.querySelector('#conversation').append(item);send.classList.add('disabled','stop');
setTimeout(()=>{answer.innerHTML='<h3>桌面联调</h3><p><strong>K 桌面回答：</strong>'+prompt+'</p>';},500);setTimeout(()=>send.classList.remove('stop'),1100);});
</script></body></html>`

async function waitFor(callback, timeout = 30000, interval = 200) {
  const started = Date.now()
  let lastError
  while (Date.now() - started < timeout) {
    try {
      const value = await callback()
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await sleep(interval)
  }
  throw lastError || new Error('等待联调条件超时')
}

async function launchEdge(profile) {
  return chromium.launchPersistentContext(profile, {
    channel: process.env.AIBS_BROWSER || 'msedge',
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    viewport: { width: 1100, height: 800 },
    env: {
      ...process.env,
      COMSPEC: process.env.COMSPEC || process.env.ComSpec || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe'),
      AIBS_CONFIG_DIR: configDirectory,
    },
    args: [`--disable-extensions-except=${extensionDistribution}`, `--load-extension=${extensionDistribution}`],
  })
}

async function extensionId(context) {
  const worker = await waitFor(async () => {
    const current = context.serviceWorkers()[0]
    return current || undefined
  }, 20000)
  return new URL(worker.url()).host
}

let edge
let desktopBrowser
let desktopProcess
let frontendProcess
let desktopLog
let frontendLog
try {
  const discoveryProfile = path.join(runDirectory, 'discovery-profile')
  const discovery = await launchEdge(discoveryProfile)
  const id = await extensionId(discovery)
  await discovery.close()
  console.log(`扩展 ID：${id}`)

  const registration = spawnSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(desktopRoot, 'native-host', 'install-windows.ps1'),
    '-ExtensionId', id, '-HostPath', nativeHost,
  ], {
    env: { ...process.env, LOCALAPPDATA: localAppData },
    encoding: 'utf8',
  })
  if (registration.status !== 0) {
    throw new Error(`原生主机注册失败：${registration.stdout}\n${registration.stderr}`)
  }
  console.log(registration.stdout.trim())

  frontendLog = fs.openSync(path.join(runDirectory, 'frontend.log'), 'w')
  frontendProcess = spawn(process.execPath, [
    path.join(workbenchRoot, 'node_modules', 'vite', 'bin', 'vite.js'),
    '--host', '0.0.0.0', '--port', '3000', '--strictPort',
  ], {
    cwd: workbenchRoot,
    stdio: ['ignore', frontendLog, frontendLog],
  })
  await waitFor(async () => {
    if (frontendProcess.exitCode !== null) throw new Error(`前端服务提前退出：${frontendProcess.exitCode}`)
    const response = await fetch('http://127.0.0.1:3000/')
    return response.ok ? true : undefined
  }, 30000)

  desktopLog = fs.openSync(path.join(runDirectory, 'desktop.log'), 'w')
  desktopProcess = spawn(desktopExecutable, [], {
    cwd: desktopRoot,
    env: {
      ...process.env,
      AIBS_CONFIG_DIR: configDirectory,
      WEBVIEW2_USER_DATA_FOLDER: path.join(runDirectory, 'webview2'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9333',
    },
    stdio: ['ignore', desktopLog, desktopLog],
  })
  await waitFor(async () => {
    if (desktopProcess.exitCode !== null) throw new Error(`桌面程序提前退出：${desktopProcess.exitCode}`)
    const response = await fetch(`${cdpEndpoint}/json/version`)
    return response.ok ? true : undefined
  }, 40000)

  edge = await launchEdge(path.join(runDirectory, 'edge-profile'))
  await edge.route(/^https:\/\/chat\.deepseek\.com\//, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: deepseekHtml }))
  await edge.route(/^https:\/\/www\.kimi\.com\//, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: kimiHtml }))
  for (const url of ['https://chat.deepseek.com/', 'https://www.kimi.com/']) {
    const mockPage = await edge.newPage()
    await mockPage.goto(url)
  }
  assert.equal(await edge.pages().find((page) => page.url().startsWith('https://chat.deepseek.com/')).title(), 'Desktop Mock DeepSeek')
  assert.equal(await edge.pages().find((page) => page.url().startsWith('https://www.kimi.com/')).title(), 'Desktop Mock Kimi')
  assert.equal(await extensionId(edge), id, '重开浏览器后扩展 ID 应保持一致')

  desktopBrowser = await chromium.connectOverCDP(cdpEndpoint)
  const desktopPage = await waitFor(async () => {
    const pages = desktopBrowser.contexts().flatMap((context) => context.pages())
    const page = pages.find((candidate) => !candidate.url().startsWith('devtools://'))
    if (!page) return undefined
    const input = page.getByLabel('向所选 AI 席位提问')
    return await input.isVisible() ? page : undefined
  }, 30000)
  await waitFor(async () => {
    const status = await desktopPage.evaluate(() => window.__TAURI__.core.invoke('desktop_status'))
    return status.connected ? true : undefined
  }, 30000)

  const prompt = '验证桌面端到浏览器伴侣插件的原生消息链路。'
  await desktopPage.getByLabel('向所选 AI 席位提问').fill(prompt)
  await desktopPage.getByRole('button', { name: '发送', exact: true }).click()
  await desktopPage.locator('.answer-card[data-agent="deepseek"] .answer-status.done').waitFor({ timeout: 45000 })
  await desktopPage.locator('.answer-card[data-agent="kimi"] .answer-status.done').waitFor({ timeout: 45000 })
  assert.match(await desktopPage.locator('.answer-card[data-agent="deepseek"] .answer-content').innerText(), /D 桌面回答/)
  assert.match(await desktopPage.locator('.answer-card[data-agent="kimi"] .answer-content').innerText(), /K 桌面回答/)

  for (const host of ['chat.deepseek.com', 'www.kimi.com']) {
    const page = await waitFor(async () => edge.pages().find((candidate) => {
      try { return new URL(candidate.url()).hostname === host } catch { return false }
    }), 10000)
    assert.equal(await page.evaluate(() => window.__sendCount), 1, `${host} 不得重复发送`)
  }

  await waitFor(async () => {
    const database = new DatabaseSync(path.join(configDirectory, 'aibs-desktop.sqlite3'), { readOnly: true })
    try {
      const request = database.prepare("SELECT state FROM desktop_requests WHERE request_type = 'AIBS_ASK' ORDER BY created_at DESC LIMIT 1").get()
      const events = database.prepare("SELECT COUNT(*) AS count FROM desktop_events WHERE event_type = 'AIBS_STATE'").get()
      return request?.state === 'done' && Number(events.count) > 0 ? true : undefined
    } finally {
      database.close()
    }
  }, 10000)
  await desktopPage.screenshot({ path: path.join(runDirectory, 'desktop-e2e.png'), fullPage: true })
  console.log(JSON.stringify({ result: 'PASS', extensionId: id, desktopStatus: 'connected', twoAgentsAnswered: true, duplicateSubmissions: 0, sqliteEventsPersisted: true, output: runDirectory }, null, 2))
} catch (error) {
  console.error(`联调输出目录：${runDirectory}`)
  if (edge) {
    for (const page of edge.pages()) {
      console.error(`浏览器页面：${page.url()}`)
      console.error((await page.locator('body').innerText().catch(() => '<无法读取正文>')).slice(0, 1000))
    }
    const worker = edge.serviceWorkers()[0]
    if (worker) {
      const diagnostic = await edge.newPage()
      await diagnostic.goto(`chrome-extension://${new URL(worker.url()).host}/workspace/index.html`)
      const status = await diagnostic.evaluate(() => chrome.storage.local.get('aibs-desktop-status'))
      console.error(`插件宿主诊断：${JSON.stringify(status)}`)
    }
  }
  if (desktopBrowser) {
    for (const page of desktopBrowser.contexts().flatMap((context) => context.pages())) {
      console.error(`桌面页面：${page.url()}`)
      console.error((await page.locator('body').innerText().catch(() => '<无法读取正文>')).slice(0, 2000))
    }
  }
  throw error
} finally {
  if (edge) await edge.close().catch(() => {})
  if (desktopBrowser) await desktopBrowser.close().catch(() => {})
  if (desktopProcess && desktopProcess.exitCode === null) {
    desktopProcess.kill()
    await sleep(1000)
    if (desktopProcess.exitCode === null) {
      spawnSync('taskkill.exe', ['/PID', String(desktopProcess.pid), '/T', '/F'], { stdio: 'ignore' })
    }
  }
  if (frontendProcess && frontendProcess.exitCode === null) {
    spawnSync('taskkill.exe', ['/PID', String(frontendProcess.pid), '/T', '/F'], { stdio: 'ignore' })
  }
  if (desktopLog) fs.closeSync(desktopLog)
  if (frontendLog) fs.closeSync(frontendLog)
}
