import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist')
const profile = path.join(root, 'test-results', 'diagnose-chrome-profile')
await fs.rm(profile, { recursive: true, force: true })

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  viewport: { width: 1440, height: 900 },
  args: [`--disable-extensions-except=${extensionRoot}`, `--load-extension=${extensionRoot}`],
})
const errors = []
try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()
  const diagnoseButton = page.getByRole('button', { name: '检测网页', exact: true })

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_DIAGNOSE') return Promise.reject(new Error('模拟检测通道断开'))
      return original(message)
    }
  })
  await diagnoseButton.click()
  await page.getByText('模拟检测通道断开', { exact: true }).waitFor()
  assert.equal(await diagnoseButton.isEnabled(), true, '检测失败后必须恢复按钮')
  assert.equal(await page.locator('.diagnose-button .spin').count(), 0)

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_DIAGNOSE') return new Promise(() => {})
      return original(message)
    }
  })
  const started = Date.now()
  await diagnoseButton.click()
  await page.getByText(/网页检测超时，已结束等待/).waitFor({ timeout: 20000 })
  const elapsed = Date.now() - started
  assert.ok(elapsed >= 14000 && elapsed < 20000, `检测应在约 15 秒结束，实际 ${elapsed}ms`)
  assert.equal(await diagnoseButton.isEnabled(), true, '检测超时后必须恢复按钮')
  assert.equal(await page.locator('.diagnose-button .spin').count(), 0)
  assert.deepEqual(errors, [])

  console.log(JSON.stringify({
    result: 'PASS',
    rejectedDiagnosisResetsButton: true,
    hangingDiagnosisTimesOut: true,
    timeoutMs: elapsed,
    consoleErrors: errors.length,
  }, null, 2))
} finally {
  await context.close()
}
