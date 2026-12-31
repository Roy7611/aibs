import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profile = path.join(root, 'test-results', 'project-capability-profile')
await fs.rm(profile, { recursive: true, force: true })
const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: [`--disable-extensions-except=${path.join(root, 'dist-extension')}`, `--load-extension=${path.join(root, 'dist-extension')}`],
})
const errors = []
try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const workspace = await context.newPage()
  workspace.on('pageerror', (error) => errors.push(error.message))
  await workspace.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await workspace.getByLabel('向所选 AI 席位提问').waitFor()

  const sites = {
    kimi: {
      url: 'https://www.kimi.com/',
      body: '<button data-testid="sidebar-new-project">新建项目</button><div class="chat-input-editor" role="textbox" contenteditable="true"></div><div class="send-button-container disabled"></div>',
    },
    chatgpt: {
      url: 'https://chatgpt.com/',
      body: '<button aria-label="添加新项目">添加新项目</button><div id="prompt-textarea" contenteditable="true"></div><button data-testid="send-button"></button>',
    },
    claude: {
      url: 'https://claude.ai/new',
      body: '<a href="/projects">项目</a><div class="ProseMirror" role="textbox" contenteditable="true"></div><button aria-label="Send message"></button>',
    },
  }
  for (const [agentId, site] of Object.entries(sites)) {
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route(`${new URL(site.url).origin}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><meta charset="utf-8"><title>${agentId}</title>${site.body}` }))
    await page.goto(site.url)
    const diagnosis = await workspace.evaluate(async ({ agentId, origin }) => {
      const tab = (await chrome.tabs.query({ url: `${origin}/*` }))[0]
      return chrome.tabs.sendMessage(tab.id, { type: 'AIBS_DIAGNOSE' })
    }, { agentId, origin: new URL(site.url).origin })
    assert.equal(diagnosis.ok, true, `${agentId} 应可连线`)
    assert.equal(diagnosis.projectCapability, 'available', `${agentId} 应识别项目能力：${JSON.stringify(diagnosis)}`)
    assert.equal(diagnosis.authState, 'signed-in')
  }
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', projectCapable: ['kimi', 'chatgpt', 'claude'], buttonEntriesDetected: true, claudeProjectsRootDetected: true, consoleErrors: 0 }, null, 2))
} finally {
  await context.close()
}
