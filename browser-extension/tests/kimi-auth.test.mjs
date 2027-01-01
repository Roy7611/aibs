import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const runtime = path.resolve(root, '../shared/runtime')
const profile = path.join(root, 'test-results', 'kimi-auth-profile')
await fs.rm(profile, { recursive: true, force: true })
const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.AIBS_BROWSER || 'msedge',
  headless: true,
})

async function mockKimi(body, script) {
  const page = await context.newPage()
  await page.route('https://www.kimi.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: `<!doctype html><meta charset="utf-8"><title>Mock Kimi</title><body>${body}<script>${script}</script></body>`,
  }))
  await page.goto('https://www.kimi.com/')
  await page.addScriptTag({ path: path.join(runtime, 'config/selectors.js') })
  await page.addScriptTag({ path: path.join(runtime, 'lib/adapter.js') })
  return page
}

const composer = '<div class="chat-input-editor" role="textbox" contenteditable="true"></div><div class="send-button-container disabled"></div>'
const enableSend = `
const input=document.querySelector('.chat-input-editor');
const send=document.querySelector('.send-button-container');
input.addEventListener('input',()=>send.classList.toggle('disabled',!input.innerText.trim()));
`
const run = (page) => page.evaluate(async () => {
  try {
    const result = await globalThis.AIBS_ADAPTER.runAgent('验证登录状态')
    return { ok: true, result }
  } catch (error) {
    return { ok: false, code: error.code, message: error.message }
  }
})

try {
  const anonymous = await mockKimi(
    `<button data-testid="sidebar-new-project">新建项目</button><button>登录</button><span>登录以同步历史会话</span>${composer}`,
    `${enableSend}send.addEventListener('click',()=>document.body.insertAdjacentHTML('beforeend','<div role="dialog">微信扫码登录<br>手机号码登录<br>企业 SSO 登录</div>'));`,
  )
  const anonymousDiagnosis = await anonymous.evaluate(() => globalThis.AIBS_ADAPTER.diagnose())
  assert.equal(anonymousDiagnosis.ok, true)
  assert.equal(anonymousDiagnosis.status, 'ready')
  assert.equal(anonymousDiagnosis.authState, 'anonymous')
  assert.equal(anonymousDiagnosis.loginRequired, false)
  assert.equal(anonymousDiagnosis.projectCapability, 'unknown')
  const loginResult = await run(anonymous)
  assert.equal(loginResult.ok, false)
  assert.equal(loginResult.code, 'not_logged_in')
  assert.match(loginResult.message, /本次问题未发送/)
  const blockedDiagnosis = await anonymous.evaluate(() => globalThis.AIBS_ADAPTER.diagnose())
  assert.equal(blockedDiagnosis.ok, false)
  assert.equal(blockedDiagnosis.status, 'login-required')
  assert.equal(blockedDiagnosis.authState, 'anonymous')
  assert.equal(blockedDiagnosis.loginRequired, true)
  await anonymous.close()

  const payment = await mockKimi(
    `<button data-testid="sidebar-new-project">新建项目</button>${composer}`,
    `${enableSend}send.addEventListener('click',()=>document.body.insertAdjacentHTML('beforeend','<div role="dialog">支付宝扫码支付<br>大额支付推荐使用支付宝<br>支付即表示你已阅读协议</div>'));`,
  )
  assert.equal(await payment.evaluate(() => globalThis.AIBS_ADAPTER.diagnose().authState), 'signed-in')
  const paymentResult = await run(payment)
  assert.equal(paymentResult.ok, false)
  assert.equal(paymentResult.code, 'payment_required')
  assert.match(paymentResult.message, /订阅或充值页面/)
  await payment.close()

  console.log(JSON.stringify({
    result: 'PASS',
    anonymousNotMisreported: true,
    anonymousInputRemainsReady: true,
    loginDialogClassified: true,
    paymentDialogClassified: true,
    signedInProjectEvidencePreserved: true,
  }, null, 2))
} finally {
  await context.close()
}
