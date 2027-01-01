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
const runDirectory = path.join(desktopRoot, 'test-results', `desktop-real-e2e-${Date.now()}`)
const configDirectory = path.join(runDirectory, 'config')
const localAppData = path.join(runDirectory, 'local-app-data')
const edgeProfile = path.join(desktopRoot, 'test-results', 'desktop-real-edge-profile')
const loginControl = path.join(desktopRoot, 'test-results', 'desktop-real-login-control.txt')
const extensionDistribution = path.join(extensionRoot, 'dist-extension')
const nativeHost = path.join(desktopRoot, 'native-host', 'target', 'debug', 'aibs-native-host.exe')
const desktopExecutable = path.join(desktopRoot, 'src-tauri', 'target', 'release', 'aibs-desktop.exe')
const cdpEndpoint = 'http://127.0.0.1:9333'
const verifyDebate = process.env.AIBS_REAL_DEBATE === '1'
const prompt = verifyDebate
  ? '研发调度原型时，应先优化任务分配还是路径规划？请独立选择其一，给出一条理由和一项验证指标，控制在120字内。'
  : '请用不超过120字回答：验证桌面端到浏览器插件的真实问答链路时，最重要的三项检查是什么？'
const debatePrompt = '请针对另一方上一轮的选择和理由进行回应：指出一个你不同意的点和一条依据；若对方改变了你的判断，请明确说明。不要重复自己的原答案，控制在220字内。'
fs.mkdirSync(configDirectory, { recursive: true })
fs.mkdirSync(localAppData, { recursive: true })
fs.mkdirSync(edgeProfile, { recursive: true })
fs.writeFileSync(loginControl, 'waiting', 'utf8')

async function waitFor(callback, timeout = 30000, interval = 200) {
  const started = Date.now()
  let lastError
  while (Date.now() - started < timeout) {
    try {
      const value = await callback()
      if (value) return value
    } catch (error) {
      lastError = error
      if (error.message === '用户取消联调') throw error
    }
    await sleep(interval)
  }
  throw lastError || new Error('等待真实联调条件超时')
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
    args: [
      `--disable-extensions-except=${extensionDistribution}`,
      `--load-extension=${extensionDistribution}`,
      ...(profile === edgeProfile ? ['--remote-debugging-port=9444'] : []),
    ],
  })
}

async function extensionId(context) {
  const worker = await waitFor(async () => context.serviceWorkers()[0] || undefined, 20000)
  return new URL(worker.url()).host
}

async function diagnoseTab(controlPage, pattern) {
  return controlPage.evaluate(async (urlPattern) => {
    const tabs = await chrome.tabs.query({ url: urlPattern })
    const tab = tabs.at(-1)
    if (!tab?.id) return { ok: false, error: '未找到真实网页标签页' }
    try {
      return { tabId: tab.id, ...await chrome.tabs.sendMessage(tab.id, { type: 'AIBS_DIAGNOSE' }) }
    } catch (error) {
      return { tabId: tab.id, ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }, pattern)
}

async function waitAnswer(round, agentId) {
  const card = round.locator(`.answer-card[data-agent="${agentId}"]`)
  await card.locator('.answer-status.done, .answer-error').first().waitFor({ timeout: 300000 })
  const error = card.locator('.answer-error')
  if (await error.count()) throw new Error(`${agentId} 真实回答失败：${await error.innerText()}`)
}

let id = process.env.AIBS_EXTENSION_ID || 'ebabghjlcaeojkpljdcpnkjkegifgjhe'
let edge
let desktopBrowser
let desktopPage
let desktopProcess
let frontendProcess
let desktopLog
let frontendLog
try {
  console.log(`扩展 ID：${id}`)

  const registration = spawnSync('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(desktopRoot, 'native-host', 'install-windows.ps1'),
    '-ExtensionId', id, '-HostPath', nativeHost,
  ], {
    env: { ...process.env, LOCALAPPDATA: localAppData },
    encoding: 'utf8',
  })
  if (registration.status !== 0) throw new Error(`原生主机注册失败：${registration.stdout}\n${registration.stderr}`)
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

  edge = await launchEdge(edgeProfile)
  assert.equal(await extensionId(edge), id, '真实浏览器中的扩展 ID 应与注册 ID 一致')
  const deepseekPage = await edge.newPage()
  const kimiPage = await edge.newPage()
  await deepseekPage.goto('https://chat.deepseek.com/', { waitUntil: 'domcontentloaded' })
  await kimiPage.goto('https://www.kimi.com/', { waitUntil: 'domcontentloaded' })
  const controlPage = await edge.newPage()
  await controlPage.goto(`chrome-extension://${id}/workspace/index.html`)
  await controlPage.evaluate(() => chrome.runtime.sendMessage({ type: 'AIBS_NEW', topicId: 'default' }))

  console.log(`联调输出目录：${runDirectory}`)
  if (process.env.AIBS_LOGIN_CONFIRMED === '1') {
    console.log('用户已确认两个真实站点完成登录。')
  } else {
    console.log('请在独立 Edge 窗口中完成 DeepSeek 与 Kimi 登录，然后由用户确认开始。')
    await waitFor(() => {
      const decision = fs.readFileSync(loginControl, 'utf8').trim()
      if (decision === 'cancel') throw new Error('用户取消联调')
      return decision === 'ready' ? true : undefined
    }, 900000, 1000)
  }

  let lastDiagnosisLog = 0
  const diagnosis = await waitFor(async () => {
    const results = await Promise.all([
      diagnoseTab(controlPage, 'https://chat.deepseek.com/*').catch((error) => ({ agentId: 'deepseek', ok: false, error: error.message })),
      diagnoseTab(controlPage, 'https://www.kimi.com/*').catch((error) => ({ agentId: 'kimi', ok: false, error: error.message })),
    ])
    if (Date.now() - lastDiagnosisLog > 30000) {
      console.log(`网页就绪检查：${JSON.stringify(results)}`)
      lastDiagnosisLog = Date.now()
    }
    return results.every((result) => result.ok) ? results : undefined
  }, 300000, 3000)
  console.log(`真实网页已就绪：${JSON.stringify(diagnosis)}`)

  desktopBrowser = await chromium.connectOverCDP(cdpEndpoint)
  desktopPage = await waitFor(async () => {
    const pages = desktopBrowser.contexts().flatMap((context) => context.pages())
    const page = pages.find((candidate) => !candidate.url().startsWith('devtools://'))
    if (!page) return undefined
    return await page.getByLabel('向所选 AI 席位提问').isVisible() ? page : undefined
  }, 30000)
  await waitFor(async () => {
    const status = await desktopPage.evaluate(() => window.__TAURI__.core.invoke('desktop_status'))
    return status.connected ? true : undefined
  }, 30000)

  await desktopPage.getByLabel('向所选 AI 席位提问').fill(prompt)
  await desktopPage.getByRole('button', { name: '发送', exact: true }).click()
  const thinkRound = desktopPage.locator('.discussion-round').first()
  await waitAnswer(thinkRound, 'deepseek')
  await waitAnswer(thinkRound, 'kimi')
  const answers = {
    deepseek: await thinkRound.locator('.answer-card[data-agent="deepseek"] .answer-content').innerText(),
    kimi: await thinkRound.locator('.answer-card[data-agent="kimi"] .answer-content').innerText(),
  }
  assert.ok(answers.deepseek.trim().length >= 20, 'DeepSeek 应返回真实回答')
  assert.ok(answers.kimi.trim().length >= 20, 'Kimi 应返回真实回答')
  assert.equal(await desktopPage.locator('.answer-error').count(), 0, '桌面端不应显示回答错误')

  let debate = null
  if (verifyDebate) {
    console.log('独立问答已完成，开始自由辩论与首席纪要验证。')
    await desktopPage.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
    await desktopPage.getByText('首席纪要 · D', { exact: true }).waitFor()
    console.log('桌面端已切换到自由辩论模式。')
    await desktopPage.getByLabel('向所选 AI 席位提问').fill(debatePrompt)
    await desktopPage.getByRole('button', { name: '发送', exact: true }).click()
    console.log('自由辩论问题已提交，等待首席纪要与双席位回答。')
    const debateRound = desktopPage.locator('.discussion-round').nth(1)
    await waitAnswer(debateRound, 'deepseek')
    await waitAnswer(debateRound, 'kimi')
    await debateRound.locator('.moderation-summary').waitFor({ timeout: 300000 })
    const moderation = await debateRound.locator('.moderation-content').innerText()
    debate = {
      answers: {
        deepseek: await debateRound.locator('.answer-card[data-agent="deepseek"] .answer-content').innerText(),
        kimi: await debateRound.locator('.answer-card[data-agent="kimi"] .answer-content').innerText(),
      },
      moderation,
    }
    assert.ok(debate.answers.deepseek.trim().length >= 20, 'DeepSeek 应返回真实辩论回应')
    assert.ok(debate.answers.kimi.trim().length >= 20, 'Kimi 应返回真实辩论回应')
    for (const heading of ['研究目标与当前问题', '用户确认与裁决', '各方关键立场与依据', '共识与核心分歧', '下一步与所需证据']) {
      assert.ok(moderation.includes(heading), `首席纪要缺少“${heading}”`)
    }
    assert.ok(!moderation.includes('本轮没有新增信息'), '首席纪要不得与本轮新增回答矛盾')
    assert.equal(await desktopPage.locator('.discussion-round').count(), 2)
    assert.equal(await desktopPage.locator('.answer-error').count(), 0, '辩论阶段不应显示回答错误')
  }

  const persisted = await waitFor(async () => {
    const database = new DatabaseSync(path.join(configDirectory, 'aibs-desktop.sqlite3'), { readOnly: true })
    try {
      const requests = database.prepare("SELECT state, result FROM desktop_requests WHERE request_type = 'AIBS_ASK'").all()
      const syntheses = database.prepare("SELECT state FROM desktop_requests WHERE request_type = 'AIBS_SYNTHESIZE'").all()
      const events = database.prepare("SELECT COUNT(*) AS count FROM desktop_events WHERE event_type = 'AIBS_STATE'").get()
      const expectedAsks = verifyDebate ? 2 : 1
      const asksDone = requests.length === expectedAsks && requests.every((request) => request.state === 'done')
      const synthesesDone = !verifyDebate || (syntheses.length >= 2 && syntheses.every((request) => request.state === 'done'))
      return asksDone && synthesesDone && Number(events.count) > 0
        ? {
            askRequests: requests.length,
            askStates: requests.map((request) => request.state),
            synthesisRequests: syntheses.length,
            synthesisStates: syntheses.map((request) => request.state),
            stateEvents: Number(events.count),
          }
        : undefined
    } finally {
      database.close()
    }
  }, 10000)
  await desktopPage.screenshot({ path: path.join(runDirectory, verifyDebate ? 'desktop-real-debate.png' : 'desktop-real-e2e.png'), fullPage: true })
  const result = { result: 'PASS', prompt, answers, debate, persisted, output: runDirectory }
  fs.writeFileSync(path.join(runDirectory, 'result.json'), JSON.stringify(result, null, 2), 'utf8')
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(`真实联调失败，输出目录：${runDirectory}`)
  console.error(error)
  if (desktopPage) {
    await desktopPage.screenshot({ path: path.join(runDirectory, 'desktop-real-failure.png'), fullPage: true }).catch(() => {})
    console.error(`桌面状态：${(await desktopPage.locator('body').innerText().catch(() => '<无法读取桌面正文>')).slice(-3000)}`)
  }
  if (edge && id) {
    const diagnosticPage = edge.pages().find((page) => page.url().startsWith(`chrome-extension://${id}/`))
    if (diagnosticPage) {
      for (const pattern of ['https://chat.deepseek.com/*', 'https://www.kimi.com/*']) {
        const diagnosis = await diagnoseTab(diagnosticPage, pattern).catch((diagnoseError) => ({ ok: false, error: diagnoseError.message }))
        console.error(`网页诊断：${pattern} ${JSON.stringify(diagnosis)}`)
      }
    }
  }
  throw error
} finally {
  if (edge) await edge.close().catch(() => {})
  if (desktopBrowser) await desktopBrowser.close().catch(() => {})
  if (desktopProcess && desktopProcess.exitCode === null) {
    desktopProcess.kill()
    await sleep(1000)
    if (desktopProcess.exitCode === null) spawnSync('taskkill.exe', ['/PID', String(desktopProcess.pid), '/T', '/F'], { stdio: 'ignore' })
  }
  if (frontendProcess && frontendProcess.exitCode === null) spawnSync('taskkill.exe', ['/PID', String(frontendProcess.pid), '/T', '/F'], { stdio: 'ignore' })
  if (desktopLog) fs.closeSync(desktopLog)
  if (frontendLog) fs.closeSync(frontendLog)
}
