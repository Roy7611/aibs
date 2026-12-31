import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const siteRoot = path.join(root, 'store', 'edge')
const artifacts = path.join(root, 'test-results')
await fs.mkdir(artifacts, { recursive: true })

const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname)
    const relative = pathname === '/' ? 'privacy-policy.html' : pathname.replace(/^\/+/, '')
    const filename = path.resolve(siteRoot, relative)
    if (!filename.startsWith(`${path.resolve(siteRoot)}${path.sep}`)) {
      response.writeHead(403).end('Forbidden')
      return
    }
    const content = await fs.readFile(filename)
    response.writeHead(200, {
      'Content-Type': path.extname(filename) === '.html' ? 'text/html; charset=utf-8' : 'application/octet-stream',
    })
    response.end(content)
  } catch {
    response.writeHead(404).end('Not found')
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
const origin = `http://127.0.0.1:${address.port}`

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
const consoleErrors = []
const pageErrors = []
const failedResponses = []
const requestUrls = []
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
page.on('pageerror', (error) => pageErrors.push(error.message))
page.on('response', (response) => { if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`) })
page.on('request', (request) => requestUrls.push(request.url()))

try {
  await page.goto(`${origin}/privacy-policy.html`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { name: 'AI头脑风暴 隐私政策', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'AI Brain Storm Privacy Policy', exact: true }).waitFor()
  assert.match(await page.title(), /AI头脑风暴 隐私政策/)
  assert.equal(await page.locator('article#zh[lang="zh-CN"]').count(), 1)
  assert.equal(await page.locator('article#en[lang="en"]').count(), 1)
  assert.match(await page.locator('body').textContent(), /上海申扬计算机科技有限公司/)
  assert.equal(await page.locator('a[href="mailto:roshion.luo@syclive.com"]').count(), 3)
  assert.equal(await page.locator('a[href="https://www.syclive.com/"]').count(), 4)
  assert.equal(await page.locator('script[src], img[src], link[rel="stylesheet"], button').count(), 0)
  assert.equal(await page.locator('text=/【|填写实际公开发布日期|填写支持/').count(), 0)

  const missingAnchors = await page.evaluate(() => Array.from(document.querySelectorAll('a[href^="#"]'))
    .map((link) => link.getAttribute('href'))
    .filter((href) => !href || href === '#' || !document.getElementById(href.slice(1))))
  assert.deepEqual(missingAnchors, [])

  await page.locator('a[href="#en"]').click()
  assert.equal(await page.evaluate(() => location.hash), '#en')
  await page.locator('a[href="#zh"]').click()
  assert.equal(await page.evaluate(() => location.hash), '#zh')
  await page.locator('a[href="#zh-sharing"]').click()
  assert.equal(await page.evaluate(() => location.hash), '#zh-sharing')
  await page.locator('a[href="#zh-contact"]').click()
  assert.equal(await page.evaluate(() => location.hash), '#zh-contact')

  await page.goto(`${origin}/privacy-policy.html`, { waitUntil: 'networkidle' })
  await page.screenshot({ path: path.join(artifacts, 'privacy-policy-desktop.png'), fullPage: true })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)

  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(`${origin}/privacy-policy.html`, { waitUntil: 'networkidle' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  assert.equal(await page.locator('meta[name="viewport"]').count(), 1)
  await page.screenshot({ path: path.join(artifacts, 'privacy-policy-mobile.png'), fullPage: true })

  assert.deepEqual(consoleErrors, [])
  assert.deepEqual(pageErrors, [])
  assert.deepEqual(failedResponses, [])
  assert.equal(requestUrls.every((url) => url.startsWith(origin) || url.startsWith('data:')), true)
  const htmlBytes = (await fs.stat(path.join(siteRoot, 'privacy-policy.html'))).size
  console.log(JSON.stringify({
    title: await page.title(),
    desktop: '1440 x 1000, no horizontal overflow',
    mobile: '375 x 812, no horizontal overflow',
    consoleErrors,
    pageErrors,
    failedResponses,
    requestCount: requestUrls.length,
    htmlBytes,
    screenshots: ['privacy-policy-desktop.png', 'privacy-policy-mobile.png'],
  }, null, 2))
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}
