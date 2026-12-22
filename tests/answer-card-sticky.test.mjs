import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { chromium } from '@playwright/test'

const extensionId = 'fenkbcngmbbdpcandmdffhikjhngjdfl'
const workspaceUrl = `chrome-extension://${extensionId}/workspace/index.html`
await fs.mkdir('test-results', { recursive: true })
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223')
const context = browser.contexts()[0]
const errors = []
const missing = []

try {
  let workspace = context.pages().find((page) => page.url() === workspaceUrl)
  if (!workspace) {
    workspace = await context.newPage()
    await workspace.goto(workspaceUrl)
  }
  await workspace.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 0) })
  await new Promise((resolve) => setTimeout(resolve, 2500))

  workspace = await context.newPage()
  workspace.on('pageerror', (error) => errors.push(error.message))
  workspace.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  workspace.on('response', (response) => { if (response.status() === 404) missing.push(response.url()) })
  await workspace.goto(workspaceUrl)
  await workspace.locator('.answer-card').first().waitFor()

  const scroller = workspace.locator('.conversation-scroll')
  const originalTop = await scroller.evaluate((element) => element.scrollTop)
  const cards = workspace.locator('.answer-card[data-agent="chatgpt"]')
  let selectedIndex = -1
  let longest = 0
  for (let index = 0; index < await cards.count(); index += 1) {
    const height = await cards.nth(index).evaluate((element) => element.getBoundingClientRect().height)
    if (height > longest) { longest = height; selectedIndex = index }
  }
  assert.ok(selectedIndex >= 0 && longest > 1200, '没有找到可验证的长 GPT 回答。')
  const card = cards.nth(selectedIndex)
  const start = await card.evaluate((element) => {
    const root = document.querySelector('.conversation-scroll')
    const rect = element.getBoundingClientRect()
    const rootRect = root.getBoundingClientRect()
    return root.scrollTop + rect.top - rootRect.top
  })
  await scroller.evaluate((element, top) => element.scrollTo({ top: top + 600, behavior: 'instant' }), start)
  await workspace.waitForTimeout(250)
  const sticky = await card.evaluate((element) => {
    const root = document.querySelector('.conversation-scroll')
    const header = element.querySelector('.answer-header')
    return {
      headerTop: header.getBoundingClientRect().top,
      rootTop: root.getBoundingClientRect().top,
      cardBottom: element.getBoundingClientRect().bottom,
    }
  })
  assert.ok(Math.abs(sticky.headerTop - sticky.rootTop) <= 2, `卡片头未吸顶：${JSON.stringify(sticky)}`)
  assert.ok(sticky.cardBottom > sticky.rootTop + 100, '测试滚动已经越过当前卡片。')
  const peerHeaders = await card.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " answers-grid ")][1]').locator('.answer-card').evaluateAll((cards) => {
    const rootTop = document.querySelector('.conversation-scroll').getBoundingClientRect().top
    return cards.map((element) => ({
      agent: element.getAttribute('data-agent'),
      headerTop: element.querySelector('.answer-header').getBoundingClientRect().top,
      rootTop,
      cardBottom: element.getBoundingClientRect().bottom,
    }))
  })
  assert.ok(peerHeaders.length > 1, '本轮需要至少两张回答卡片来验证共同吸顶。')
  peerHeaders.forEach((peer) => {
    assert.ok(Math.abs(peer.headerTop - peer.rootTop) <= 2, `其他席位卡片头提前消失：${JSON.stringify(peer)}`)
    assert.ok(peer.cardBottom > peer.rootTop + 100, `席位吸顶范围未覆盖长回答：${JSON.stringify(peer)}`)
  })
  await workspace.screenshot({ path: 'test-results/answer-header-sticky.png' })

  await card.getByRole('button', { name: '收起 ChatGPT 回答', exact: true }).click()
  await card.locator('.answer-expand-preview').waitFor()
  await workspace.waitForTimeout(400)
  const actionsInOneRow = await card.evaluate((element) => {
    const footer = element.querySelector('.answer-actions')
    const expand = element.querySelector('.answer-expand-preview')
    if (!footer || !expand || expand.parentElement !== footer) return false
    const footerRect = footer.getBoundingClientRect()
    const expandRect = expand.getBoundingClientRect()
    return expandRect.top >= footerRect.top && expandRect.bottom <= footerRect.bottom + 1
  })
  assert.equal(actionsInOneRow, true, '展开阅读全文没有与原网页、复制合并为同一行。')
  const previewHeight = await card.locator('.answer-content').evaluate((element) => element.getBoundingClientRect().height)
  assert.ok(previewHeight <= 145, `收起后的内容过高：${previewHeight}`)
  await workspace.screenshot({ path: 'test-results/answer-card-collapsed.png' })

  const collapsedRange = await card.evaluate((element) => ({
    cardHeight: element.getBoundingClientRect().height,
    gridHeight: element.parentElement.getBoundingClientRect().height,
  }))
  assert.ok(Math.abs(collapsedRange.cardHeight - collapsedRange.gridHeight) <= 2, `收起卡片未覆盖本轮吸顶范围：${JSON.stringify(collapsedRange)}`)
  await scroller.evaluate((element, top) => element.scrollTo({ top: top + 600, behavior: 'instant' }), start)
  await workspace.waitForTimeout(200)
  const collapsedSticky = await card.evaluate((element) => ({
    headerTop: element.querySelector('.answer-header').getBoundingClientRect().top,
    rootTop: document.querySelector('.conversation-scroll').getBoundingClientRect().top,
  }))
  assert.ok(Math.abs(collapsedSticky.headerTop - collapsedSticky.rootTop) <= 2, `收起后头部提前退出吸顶：${JSON.stringify(collapsedSticky)}`)
  await workspace.screenshot({ path: 'test-results/answer-header-collapsed-sticky.png' })

  await card.getByRole('button', { name: '展开 ChatGPT 回答', exact: true }).click()
  await card.locator('.answer-expand-preview').waitFor({ state: 'detached' })
  assert.equal(await card.evaluate((element) => element.classList.contains('collapsed')), false)

  await card.getByRole('button', { name: '收起 ChatGPT 回答', exact: true }).click()
  const previewButton = card.getByRole('button', { name: '展开阅读全文', exact: true })
  await previewButton.waitFor()
  await previewButton.click()
  await card.locator('.answer-expand-preview').waitFor({ state: 'detached' })

  await scroller.evaluate((element, top) => element.scrollTo({ top: top + 600, behavior: 'instant' }), start)
  await card.getByRole('button', { name: '整栏阅读', exact: true }).click()
  await workspace.waitForFunction(() => document.querySelector('.answer-card.reading[data-agent="chatgpt"]'))
  const readingRound = card.locator('xpath=ancestor::section[contains(concat(" ", normalize-space(@class), " "), " discussion-round ")][1]')
  const otherCard = readingRound.locator('.answer-card:not(.reading):has(.answer-read-button)').first()
  const otherCardId = await otherCard.getAttribute('id')
  const stableOtherCard = workspace.locator(`#${otherCardId}`)
  await workspace.waitForTimeout(250)
  const miniHeaderSticky = await otherCard.evaluate((element) => ({
    headerTop: element.querySelector('.answer-header').getBoundingClientRect().top,
    rootTop: document.querySelector('.conversation-scroll').getBoundingClientRect().top,
  }))
  assert.ok(Math.abs(miniHeaderSticky.headerTop - miniHeaderSticky.rootTop) <= 2, `其他席位头未在聚焦模式中吸顶：${JSON.stringify(miniHeaderSticky)}`)
  await workspace.screenshot({ path: 'test-results/reading-seat-switch-sticky.png' })
  await otherCard.locator('.answer-read-button').click()
  await workspace.waitForFunction((id) => document.getElementById(id)?.classList.contains('reading') && !document.querySelector('.answer-card.reading[data-agent="chatgpt"]'), otherCardId)
  assert.equal(await stableOtherCard.evaluate((element) => element.classList.contains('reading')), true, '点击其他席位后没有切换阅读对象。')
  assert.equal(await card.evaluate((element) => element.classList.contains('reading')), false, '切换后仍保留了上一个整栏阅读席位。')
  await stableOtherCard.getByRole('button', { name: '退出整栏', exact: true }).click()
  assert.equal(await stableOtherCard.evaluate((element) => element.classList.contains('reading')), false)

  const roundSection = card.locator('xpath=ancestor::section[contains(concat(" ", normalize-space(@class), " "), " discussion-round ")][1]')
  const roundId = await roundSection.getAttribute('id')
  const collapsibleCards = roundSection.locator('.answer-card:has(.answer-collapse-button)')
  assert.ok(await collapsibleCards.count() > 1, '本轮需要至少两张回答卡片来验证统一收起。')
  await roundSection.locator('.round-collapse-button').click()
  await workspace.waitForFunction((id) => {
    const cards = Array.from(document.getElementById(id)?.querySelectorAll('.answer-card:has(.answer-collapse-button)') || [])
    return cards.length > 1 && cards.every((element) => element.classList.contains('collapsed'))
  }, roundId)
  assert.equal(await collapsibleCards.evaluateAll((cards) => cards.every((element) => element.classList.contains('collapsed'))), true, '轮次按钮没有收起全部回答。')
  assert.equal(await roundSection.locator('.collapsed-round-summary').count(), 0, '仍显示了旧的整轮收起提示条。')
  assert.equal(await roundSection.locator('.answers-grid').isVisible(), true, '整轮收起后回答多栏被隐藏。')
  await workspace.screenshot({ path: 'test-results/round-collapse-all-cards.png' })
  await roundSection.locator('.round-collapse-button').click()
  assert.equal(await collapsibleCards.evaluateAll((cards) => cards.every((element) => !element.classList.contains('collapsed'))), true, '轮次按钮没有展开全部回答。')

  const tableLayouts = await workspace.locator('.answer-content .markdown-table').evaluateAll((wrappers) => wrappers.map((wrapper) => {
    const table = wrapper.querySelector('table')
    const rows = Array.from(wrapper.querySelectorAll('table tr'))
    const headerCells = rows[0] ? Array.from(rows[0].cells) : []
    const bodyCells = rows[1] ? Array.from(rows[1].cells) : []
    return {
      display: getComputedStyle(wrapper).display,
      wrapperWidth: wrapper.getBoundingClientRect().width,
      contentWidth: wrapper.parentElement?.getBoundingClientRect().width || 0,
      fontSize: table ? Number.parseFloat(getComputedStyle(table).fontSize) : 0,
      tableCount: wrapper.querySelectorAll('table').length,
      hasHeader: !!wrapper.querySelector('table > thead'),
      columnsAligned: headerCells.length > 0 && headerCells.length === bodyCells.length && headerCells.every((cell, index) => Math.abs(cell.getBoundingClientRect().width - bodyCells[index].getBoundingClientRect().width) <= 1),
    }
  }))
  assert.ok(tableLayouts.length > 0, '没有找到可验证的回答表格。')
  tableLayouts.forEach((layout) => {
    assert.equal(layout.display, 'block', '表格外层不应再使用收缩的 table 布局。')
    assert.ok(Math.abs(layout.wrapperWidth - layout.contentWidth) <= 2, `表格未占满正文宽度：${JSON.stringify(layout)}`)
    assert.ok(layout.fontSize >= 13.4, `表格字号仍然过小：${JSON.stringify(layout)}`)
    assert.equal(layout.tableCount, 1, `表头和表体仍是分离表格：${JSON.stringify(layout)}`)
    assert.equal(layout.hasHeader, true, '合并后的表格缺少 thead。')
    assert.equal(layout.columnsAligned, true, `表头与内容列宽不一致：${JSON.stringify(layout)}`)
  })
  await workspace.locator('.answers-grid.debate-stream .answer-card[data-agent="kimi"] .markdown-table').first().scrollIntoViewIfNeeded()
  await workspace.screenshot({ path: 'test-results/table-rendering-fixed.png' })

  await scroller.evaluate((element, top) => element.scrollTo({ top, behavior: 'instant' }), originalTop)
  assert.deepEqual(errors, [], '浏览器控制台存在错误。')
  assert.deepEqual(missing, [], '页面存在 404 请求。')
  console.log(JSON.stringify({ result: 'PASS', stickyHeader: true, allRoundHeadersSticky: true, collapsedStickyHeader: true, headerCollapseAndExpand: true, collapsedActionsOneRow: true, previewExpand: true, readingModeToggle: true, stickyReadingSeatSwitch: true, singleReadingCard: true, roundCollapseAll: true, roundExpandAll: true, noRoundSummary: true, tableFullWidth: true, tableReadableFontSize: true, tableHeaderBodyMerged: true, tableColumnsAligned: true, consoleErrors: errors.length, notFound: missing.length }, null, 2))
} finally {
  await browser.close()
}
