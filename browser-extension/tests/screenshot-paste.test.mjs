import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'screenshot-paste-chrome-profile')
const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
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

async function paste(page, { image = false, text = '' } = {}) {
  return page.getByLabel('向所选 AI 席位提问').evaluate((textarea, { image: withImage, text: plainText, base64 }) => {
    const data = new DataTransfer()
    if (plainText) data.setData('text/plain', plainText)
    if (withImage) {
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
      data.items.add(new File([bytes], 'clipboard.png', { type: 'image/png' }))
    }
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    return { notPrevented: textarea.dispatchEvent(event), fileCount: data.files.length }
  }, { image, text, base64: pngBase64 })
}

try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  const composer = page.getByLabel('向所选 AI 席位提问')
  assert.equal(await page.getByRole('button', { name: '发送', exact: true }).isDisabled(), true)
  assert.equal((await paste(page, { text: '普通文字粘贴' })).notPrevented, true, '普通文字粘贴不应被附件处理阻止')
  assert.equal(await page.locator('.attachment-chip').count(), 0, '普通文字不应生成附件')

  await paste(page, { image: true })
  const imageChip = page.locator('.attachment-chip.image-attachment')
  await imageChip.waitFor()
  assert.match(await imageChip.innerText(), /截图-\d{8}-\d{6}\.png/)
  assert.equal(await composer.inputValue(), '')
  assert.equal(await page.getByRole('button', { name: '发送', exact: true }).isEnabled(), true, '只有截图时也应允许发送')
  assert.ok(await imageChip.locator('.attachment-thumbnail img').evaluate((image) => image.complete && image.naturalWidth === 1))
  await page.locator('.composer-zone').screenshot({ path: path.join(output, 'screenshot-paste-chip.png') })

  await imageChip.getByRole('button', { name: /^预览 截图-/ }).click()
  const preview = page.locator('.attachment-preview-dialog')
  await preview.waitFor()
  assert.ok(await preview.locator(':scope > img').evaluate((image) => image.complete && image.naturalWidth === 1))
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'hidden' })

  await page.getByLabel('添加本地附件').setInputFiles({ name: '补充说明.md', mimeType: 'text/markdown', buffer: Buffer.from('# 补充') })
  assert.equal(await page.locator('.attachment-chip').count(), 2)
  await page.getByRole('button', { name: '移除 补充说明.md', exact: true }).click()
  assert.equal(await page.locator('.attachment-chip').count(), 1)
  await imageChip.getByRole('button', { name: /^移除 截图-/ }).click()
  assert.equal(await page.locator('.attachment-chip').count(), 0)
  assert.equal(await page.getByRole('button', { name: '发送', exact: true }).isDisabled(), true)

  await paste(page, { image: true, text: '图文混合粘贴' })
  await page.locator('.attachment-chip.image-attachment').waitFor()
  assert.equal(await page.locator('.attachment-chip').count(), 1)
  await page.getByRole('button', { name: /^移除 截图-/ }).click()
  await paste(page, { image: true })
  await page.locator('.attachment-chip.image-attachment').waitFor()

  await page.evaluate(() => {
    window.__askMessages = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_ASK') {
        window.__askMessages.push(message)
        return Promise.resolve({
          ok: true,
          round: {
            id: 'mock-screenshot-round',
            prompt: message.prompt,
            createdAt: new Date().toISOString(),
            stage: 'think',
            attachments: [],
            answers: Object.fromEntries(message.agentIds.map((id) => [id, {
              status: 'done', text: '已读取截图。', html: '<p>已读取截图。</p>', error: '', url: '',
            }])),
          },
        })
      }
      if (message.type === 'AIBS_SYNTHESIZE') {
        return Promise.resolve({
          ok: true,
          round: {
            id: 'mock-screenshot-minutes', prompt: message.prompt, createdAt: new Date().toISOString(), stage: 'think', attachments: [],
            answers: {
              [message.chairmanId]: {
                status: 'done', error: '', url: '',
                text: '## 研究目标与当前问题\n分析截图。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n已读取截图。\n\n## 共识与核心分歧\n暂无。\n\n## 下一步与所需证据\n继续补充材料。',
                html: '<h2>研究目标与当前问题</h2><p>分析截图。</p><h2>用户确认与裁决</h2><p>暂无。</p><h2>各方关键立场与依据</h2><p>已读取截图。</p><h2>共识与核心分歧</h2><p>暂无。</p><h2>下一步与所需证据</h2><p>继续补充材料。</p>',
              },
            },
          },
        })
      }
      return Promise.resolve({ ok: true })
    }
  })

  assert.equal(await composer.inputValue(), '')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => window.__askMessages?.length === 1)
  await page.waitForFunction(() => document.querySelectorAll('.answer-status.done').length === 2)
  const message = await page.evaluate(() => window.__askMessages[0])
  assert.equal(message.prompt, '请分析这张截图。')
  assert.equal(message.attachments.length, 1)
  assert.match(message.attachments[0].name, /^截图-\d{8}-\d{6}\.png$/)
  assert.equal(message.attachments[0].type, 'image/png')
  assert.equal(message.attachments[0].data, pngBase64)
  assert.ok(message.attachments[0].size > 0)
  assert.match(await page.locator('.round-attachments').innerText(), /截图-\d{8}-\d{6}\.png/)
  assert.equal(await page.locator('.attachment-chip').count(), 0, '发送成功后应清空待发送截图')
  assert.equal(await page.locator('.user-question').last().innerText(), '请分析这张截图。')
  await page.locator('.discussion-round').last().screenshot({ path: path.join(output, 'screenshot-paste-sent.png') })

  await page.waitForTimeout(300)
  assert.deepEqual(errors, [], `浏览器不应出现错误：${errors.join('\n')}`)
  console.log('截图粘贴、预览、删除、普通文字粘贴及纯截图附件发送均通过；无浏览器错误。')
} finally {
  await context.close()
}
