import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'speech-input-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })
await fs.mkdir(output, { recursive: true })

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 960 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []

try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.addInitScript(() => {
    class MockSpeechRecognition {
      constructor() {
        window.__speechInstance = this
        this.lang = ''
        this.continuous = false
        this.interimResults = false
      }
      start() { this.onstart?.() }
      stop() { this.onend?.() }
      emit(results) { this.onresult?.({ results }) }
      fail(error) {
        this.onerror?.({ error })
        this.onend?.()
      }
    }
    window.SpeechRecognition = MockSpeechRecognition
    window.webkitSpeechRecognition = MockSpeechRecognition
  })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  const composer = page.getByLabel('向所选 AI 席位提问')
  await composer.fill('原有草稿')
  await page.getByTitle('语音输入', { exact: true }).click()
  await page.locator('.composer.listening').waitFor()
  const settings = await page.evaluate(() => ({
    lang: window.__speechInstance.lang,
    continuous: window.__speechInstance.continuous,
    interimResults: window.__speechInstance.interimResults,
  }))
  assert.deepEqual(settings, { lang: 'zh-CN', continuous: true, interimResults: true })

  await page.evaluate(() => {
    window.__speechInstance.onspeechstart?.()
    window.__speechInstance.emit([[{ transcript: '第一句。' }]])
  })
  await expect(composer).toHaveValue('原有草稿 第一句。', { timeout: 3000 })
  await page.evaluate(() => window.__speechInstance.emit([
    [{ transcript: '第一句。' }],
    [{ transcript: '第二句' }],
  ]))
  await expect(composer).toHaveValue('原有草稿 第一句。第二句', { timeout: 3000 })
  assert.match(await page.locator('.workspace-notice').innerText(), /文字已实时写入输入框/)
  await page.screenshot({ path: path.join(output, 'speech-input-transcribed.png') })

  await page.getByTitle('停止语音输入', { exact: true }).click()
  assert.equal(await page.locator('.composer.listening').count(), 0)
  assert.match(await page.locator('.workspace-notice').innerText(), /语音输入已停止/)
  assert.equal(await composer.inputValue(), '原有草稿 第一句。第二句', '停止识别不得清空文字')

  await page.getByTitle('语音输入', { exact: true }).click()
  await page.evaluate(() => window.__speechInstance.fail('network'))
  const networkNotice = await page.locator('.workspace-notice').innerText()
  assert.match(networkNotice, /在线语音识别服务连接失败/)
  assert.match(networkNotice, /Win\+H/)
  assert.doesNotMatch(networkNotice, /语音输入已结束。$/, 'onend 不得覆盖具体错误原因')
  assert.equal(await composer.inputValue(), '原有草稿 第一句。第二句', '识别失败不得破坏原草稿')

  await page.getByTitle('语音输入', { exact: true }).click()
  await page.evaluate(() => window.__speechInstance.fail('language-not-supported'))
  assert.match(await page.locator('.workspace-notice').innerText(), /不支持中文语音识别/)

  await page.evaluate(() => {
    window.SpeechRecognition = undefined
    window.webkitSpeechRecognition = undefined
  })
  await page.getByTitle('语音输入', { exact: true }).click()
  assert.match(await page.locator('.workspace-notice').innerText(), /当前浏览器不支持语音识别/)

  assert.deepEqual(errors, [])
  console.log(JSON.stringify({
    result: 'PASS',
    realtimeTranscript: true,
    continuousChineseDictation: true,
    existingDraftPreserved: true,
    manualStopPreservesText: true,
    networkErrorNotOverwritten: true,
    unsupportedLanguageExplained: true,
    unsupportedBrowserExplained: true,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
