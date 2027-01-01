import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extensionRoot = path.join(root, 'dist-extension')
const output = path.join(root, 'test-results')
const profile = path.join(output, 'project-templates-chrome-profile')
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
const notFound = []

async function readStore(page, storeName) {
  return page.evaluate(async (name) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('aibs-workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const records = await new Promise((resolve, reject) => {
      const request = db.transaction(name, 'readonly').objectStore(name).getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return records
  }, storeName)
}

async function waitSendReady(page) {
  await page.getByRole('button', { name: '发送', exact: true }).waitFor({ timeout: 15000 })
}

async function openNewProjectDialog(page) {
  await page.getByRole('button', { name: '新话题', exact: true }).click()
  await page.getByLabel('话题所属项目').selectOption('__new__')
  await page.getByLabel('新项目模板').waitFor()
}

try {
  let worker = context.serviceWorkers()[0]
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 })
  const extensionId = new URL(worker.url()).host
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('response', (response) => { if (response.status() === 404) notFound.push(response.url()) })
  await page.goto(`chrome-extension://${extensionId}/workspace/index.html`)
  await page.getByText('从一个值得想清楚的问题开始').waitFor()

  await openNewProjectDialog(page)
  await page.getByLabel('新话题的项目名称').fill('商业计划验证项目')
  await page.getByLabel('新话题标题').fill('目标客户与商业模式')
  await page.getByLabel('新项目模板').selectOption('preset-business-plan')
  assert.match(await page.getByLabel('模板目录预览').innerText(), /## 商业模式与定价/)
  assert.match(await page.locator('.project-template-preview').innerText(), /演示文稿（pptx）.*Word 文档（docx）/s)
  await page.screenshot({ path: path.join(output, 'project-template-preview.png'), fullPage: true })
  await page.getByRole('button', { name: '创建话题', exact: true }).click()
  await page.locator('.conversation-title-copy strong').filter({ hasText: '目标客户与商业模式' }).waitFor()

  let projects = await readStore(page, 'projects')
  const businessProject = projects.find((project) => project.name === '商业计划验证项目')
  assert.ok(businessProject, '新项目应写入 IndexedDB')
  assert.equal(businessProject.template.id, 'preset-business-plan')
  assert.equal(businessProject.template.builtIn, true)
  assert.deepEqual(businessProject.template.outputFormats, ['pptx', 'docx'])
  assert.equal(businessProject.template.seatRoles.A, '毒舌VC')
  assert.match(businessProject.template.outline, /## 财务计划与融资需求/)
  const topicsAfterBusiness = await readStore(page, 'topics')
  const businessTopic = topicsAfterBusiness.find((topic) => topic.projectId === businessProject.id)
  assert.equal(businessTopic.seatRoles.A, '毒舌VC')
  assert.equal(businessTopic.seatRoles.B, '客户洞察官')

  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime)
    window.__templateAsks = []
    window.__templateSyntheses = []
    chrome.runtime.sendMessage = (message) => {
      if (message.type === 'AIBS_ASK') {
        window.__templateAsks.push(message)
        return Promise.resolve({
          ok: true,
          round: {
            id: `template-answer-${window.__templateAsks.length}`,
            prompt: message.prompt,
            createdAt: new Date().toISOString(),
            attachments: [],
            answers: Object.fromEntries(message.agentIds.map((agentId) => [agentId, {
              status: 'done', text: '先验证客户问题，再形成可执行结论。', html: '<p>先验证客户问题，再形成可执行结论。</p>', error: '', url: '',
            }])),
          },
        })
      }
      if (message.type === 'AIBS_SYNTHESIZE') {
        window.__templateSyntheses.push(message)
        return Promise.resolve({
          ok: true,
          round: {
            id: `template-recorder-${window.__templateSyntheses.length}`,
            prompt: message.prompt,
            createdAt: new Date().toISOString(),
            attachments: [],
            answers: {
              [message.chairmanId]: {
                status: 'done',
                text: '## 研究目标与当前问题\n验证商业模式。\n\n## 用户确认与裁决\n暂无。\n\n## 各方关键立场与依据\n先验证客户问题。\n\n## 共识与核心分歧\n暂无。\n\n## 下一步与所需证据\n待裁决：是否先访谈目标客户？',
                html: '', error: '', url: '',
              },
            },
          },
        })
      }
      return original(message)
    }
  })

  const composer = page.getByLabel('向所选 AI 席位提问')
  await composer.fill('请先分析最核心的客户问题。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => window.__templateAsks.length === 1)
  await waitSendReady(page)
  await composer.fill('继续分析定价假设。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => window.__templateAsks.length === 2)
  await waitSendReady(page)
  await page.getByRole('button', { name: '切换到自由辩论模式', exact: true }).click()
  await composer.fill('请围绕共识和分歧继续。')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => window.__templateSyntheses.length >= 1)
  await waitSendReady(page)

  const asks = await page.evaluate(() => window.__templateAsks)
  const firstPacket = asks[0].promptByAgent.deepseek
  const secondPacket = asks[1].promptByAgent.deepseek
  assert.match(firstPacket, /【项目成果模板】[\s\S]*模板名称：创业商业计划书/)
  assert.match(firstPacket, /你的讨论角色是“毒舌VC”/)
  assert.match(firstPacket, /首选成果格式：PPTX、DOCX/)
  assert.match(firstPacket, /## 获客与增长策略/)
  assert.doesNotMatch(secondPacket, /【项目成果模板】|## 获客与增长策略/, '稳定续问不得重复发送项目模板')
  const synthesis = await page.evaluate(() => window.__templateSyntheses[0])
  assert.match(synthesis.prompt, /【项目成果模板】[\s\S]*## 风险、验证与里程碑/)
  assert.match(synthesis.prompt, /项目成果模板只用于确定长期成果的演进方向，不改变本纪要的结构/)
  assert.match(synthesis.prompt, /## 下一步与所需证据/)

  await openNewProjectDialog(page)
  assert.equal(await page.getByLabel('新项目模板').locator('option[value="preset-product-development"]').count(), 0, '旧的混合模板不再用于新建项目')
  await page.getByLabel('新项目模板').selectOption('preset-product-feasibility')
  assert.match(await page.getByLabel('模板目录预览').innerText(), /## 技术可行性/)
  assert.match(await page.getByLabel('模板目录预览').innerText(), /## 立项结论与决策条件/)
  assert.doesNotMatch(await page.getByLabel('模板目录预览').innerText(), /## 功能需求与优先级/)
  await page.getByLabel('新话题的项目名称').fill('产品可研验证项目')
  await page.getByLabel('新话题标题').fill('是否值得立项')
  await page.getByRole('button', { name: '创建话题', exact: true }).click()
  await page.locator('.conversation-title-copy strong').filter({ hasText: '是否值得立项' }).waitFor()

  await openNewProjectDialog(page)
  await page.getByLabel('新项目模板').selectOption('preset-product-prd')
  assert.match(await page.getByLabel('模板目录预览').innerText(), /## 功能需求与优先级/)
  assert.match(await page.getByLabel('模板目录预览').innerText(), /## 验收标准与迭代计划/)
  assert.doesNotMatch(await page.getByLabel('模板目录预览').innerText(), /## 市场、竞品与差异化/)
  await page.getByLabel('新话题的项目名称').fill('产品PRD验证项目')
  await page.getByLabel('新话题标题').fill('定义首期产品需求')
  await page.screenshot({ path: path.join(output, 'product-template-split.png'), fullPage: true })
  await page.getByRole('button', { name: '创建话题', exact: true }).click()
  await page.locator('.conversation-title-copy strong').filter({ hasText: '定义首期产品需求' }).waitFor()

  projects = await readStore(page, 'projects')
  const feasibilityProject = projects.find((project) => project.name === '产品可研验证项目')
  const prdProject = projects.find((project) => project.name === '产品PRD验证项目')
  assert.ok(feasibilityProject)
  assert.ok(prdProject)
  assert.deepEqual(feasibilityProject.template.outputFormats, ['docx', 'pptx'])
  assert.deepEqual(feasibilityProject.template.seatRoles, { A: '市场取证者', B: '技术评估者', C: '毒舌VC' })
  assert.deepEqual(prdProject.template.outputFormats, ['docx'])
  assert.deepEqual(prdProject.template.seatRoles, { A: '用户代表', B: '技术架构师', C: '测试质疑者' })
  const prdTopic = (await readStore(page, 'topics')).find((topic) => topic.projectId === prdProject.id)
  assert.deepEqual(prdTopic.seatRoles, prdProject.template.seatRoles, 'PRD 席位角色应带入新话题')

  await openNewProjectDialog(page)
  await page.getByRole('button', { name: '管理模板', exact: true }).click()
  const manager = page.locator('.template-manager-dialog')
  await manager.waitFor()
  await manager.getByRole('button', { name: '新建自定义模板', exact: true }).click()
  await manager.getByRole('button', { name: '保存模板', exact: true }).click()
  assert.equal(await manager.getByRole('alert').innerText(), '请填写模板名称。')
  await manager.getByLabel('模板名称').fill('交付评审模板')
  await manager.getByRole('button', { name: '保存模板', exact: true }).click()
  assert.equal(await manager.getByRole('alert').innerText(), '请填写内容概要。')
  await manager.getByLabel('模板内容概要').fill('用于交付前集中评审范围、风险、验收标准和后续行动。')
  await manager.getByLabel('席位 A 角色预设').fill('红队评审')
  await manager.getByLabel('席位 B 角色预设').fill('证据核验')
  await manager.getByLabel('成果格式 Word 文档（docx）').uncheck()
  await manager.getByRole('button', { name: '保存模板', exact: true }).click()
  assert.equal(await manager.getByRole('alert').innerText(), '请至少选择一种首选成果格式。')
  await manager.getByLabel('成果格式 Word 文档（docx）').check()
  await manager.getByLabel('成果格式 演示文稿（pptx）').check()
  await manager.getByLabel('模板图标').selectOption('flask')
  await manager.getByLabel('模板二级 Markdown 目录').fill('# 交付评审报告\n## 范围\n### 非法三级目录')
  await manager.getByRole('button', { name: '保存模板', exact: true }).click()
  assert.equal(await manager.getByRole('alert').innerText(), '目录只支持 # 和 ## 两级标题。')
  const customOutline = '# 交付评审报告\n## 评审范围与目标\n## 交付风险与证据\n## 验收标准\n## 裁决与后续行动'
  await manager.getByLabel('模板二级 Markdown 目录').fill(customOutline)
  await manager.getByRole('button', { name: '保存模板', exact: true }).click()
  await manager.locator('.template-list-item').filter({ hasText: '交付评审模板' }).waitFor()
  await manager.screenshot({ path: path.join(output, 'project-template-manager.png') })
  await page.keyboard.press('Escape')
  await manager.waitFor({ state: 'hidden' })

  const customOption = page.getByLabel('新项目模板').locator('option').filter({ hasText: '交付评审模板' })
  const customId = await customOption.getAttribute('value')
  assert.ok(customId?.startsWith('template-'))
  await page.getByLabel('新项目模板').selectOption(customId)
  await page.getByLabel('新话题的项目名称').fill('自定义模板项目')
  await page.getByLabel('新话题标题').fill('首次交付评审')
  await page.getByRole('button', { name: '创建话题', exact: true }).click()
  await page.locator('.conversation-title-copy strong').filter({ hasText: '首次交付评审' }).waitFor()

  await page.reload()
  await page.locator('.conversation-title-copy strong').filter({ hasText: '首次交付评审' }).waitFor()
  let storedTemplates = await readStore(page, 'templates')
  assert.equal(storedTemplates.length, 1)
  assert.equal(storedTemplates[0].name, '交付评审模板')
  assert.equal(storedTemplates[0].icon, 'flask')
  assert.equal(storedTemplates[0].outline, customOutline)
  assert.deepEqual(storedTemplates[0].outputFormats, ['docx', 'pptx'])
  assert.deepEqual(storedTemplates[0].seatRoles, { A: '红队评审', B: '证据核验' })

  projects = await readStore(page, 'projects')
  const customProjectBefore = projects.find((project) => project.name === '自定义模板项目')
  assert.ok(customProjectBefore)
  assert.equal(customProjectBefore.template.seatRoles.A, '红队评审')
  const customTopic = (await readStore(page, 'topics')).find((topic) => topic.projectId === customProjectBefore.id)
  assert.equal(customTopic.seatRoles.A, '红队评审')
  assert.equal(customTopic.seatRoles.B, '证据核验')
  const snapshotBefore = structuredClone(customProjectBefore.template)

  await openNewProjectDialog(page)
  await page.getByRole('button', { name: '管理模板', exact: true }).click()
  await manager.waitFor()
  await manager.locator('.template-list-item').filter({ hasText: '交付评审模板' }).click()
  page.once('dialog', (dialog) => dialog.accept())
  await manager.getByRole('button', { name: '删除模板', exact: true }).click()
  await manager.locator('.template-list-item').filter({ hasText: '交付评审模板' }).waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await manager.waitFor({ state: 'hidden' })

  storedTemplates = await readStore(page, 'templates')
  assert.equal(storedTemplates.length, 0)
  projects = await readStore(page, 'projects')
  const customProjectAfter = projects.find((project) => project.name === '自定义模板项目')
  assert.deepEqual(customProjectAfter.template, snapshotBefore, '删除自定义模板不得改变历史项目快照')
  const reloadedBusinessProject = projects.find((project) => project.name === '商业计划验证项目')
  assert.deepEqual(reloadedBusinessProject.template, businessProject.template)

  assert.deepEqual(errors, [])
  assert.deepEqual(notFound, [])
  console.log(JSON.stringify({
    result: 'PASS',
    presetTemplateSnapshot: true,
    productTemplatesSplit: true,
    productTemplateRoles: { feasibility: feasibilityProject.template.seatRoles, prd: prdProject.template.seatRoles },
    outputFormats: businessProject.template.outputFormats,
    templateIncludedInIndependentAndRecorderPrompts: true,
    stableFollowupOmitsTemplate: true,
    customTemplateValidation: ['empty-name', 'empty-summary', 'no-output-format', 'third-level-heading'],
    customTemplatePersistedAfterReload: true,
    deletingTemplatePreservesProjectSnapshot: true,
    consoleErrors: errors.length,
    http404: notFound.length,
  }, null, 2))
} catch (error) {
  const currentPage = context.pages().at(-1)
  if (currentPage) await currentPage.screenshot({ path: path.join(output, 'project-templates-failure.png'), fullPage: true })
  console.error('项目模板回归错误：', JSON.stringify({ errors, notFound }))
  throw error
} finally {
  await context.close()
}
