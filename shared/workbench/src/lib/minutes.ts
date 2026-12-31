import type { MinutesIssue, Round, Topic, TopicMinutes } from '@/types'
import { seatCodeForAgent } from '@/lib/discussion'

const MINUTES_COLLECTOR_VERSION = 5

export function createEmptyTopicMinutes(): TopicMinutes {
  return {
    summary: '',
    summaryEdited: false,
    issues: [],
    collectedModerationKeys: [],
    collectedAnnotationIds: [],
    collectorVersion: MINUTES_COLLECTOR_VERSION,
    updatedAt: '',
  }
}

export function latestRecorderMinutes(topic: Topic): string {
  return [...topic.rounds].reverse().find((round) => round.moderation?.text.trim())?.moderation?.text || ''
}

function recorderQuestions(text: string): string[] {
  const questions: string[] = []
  for (const sourceLine of text.split(/\r?\n/)) {
    // 记录人可能使用 Markdown 加粗、列表、编号或引用块；显式标记出现在其他章节时也不能漏收。
    const line = sourceLine.trim().replace(/^(?:>\s*)?(?:[-*+]\s+|\d+[.、)]\s*|[（(]\d+[）)]\s*|[①-⑳]\s*)/, '')
    const match = line.match(/^(?:(?:\*\*|__|`)\s*)?(?:【\s*)?(?:待裁决问题|待裁决)(?:\s*】)?\s*(?:(?:\*\*|__|`)\s*)?[:：]\s*(?:(?:\*\*|__|`)\s*)?(.+?)\s*$/)
    const title = match?.[1]
      .replace(/(?:\*\*|__|`)+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (title && title !== '暂无' && !questions.includes(title)) questions.push(title)
  }
  return questions
}

function normalizeIssueTitle(title: string): string {
  return title.normalize('NFKC').toLocaleLowerCase('zh-CN').replace(/[\s\p{P}\p{S}]+/gu, '')
}

function newCollectedIssue(partial: Pick<MinutesIssue, 'id' | 'title' | 'description' | 'sourceType' | 'sourceLabel'> & Partial<MinutesIssue>): MinutesIssue {
  const now = new Date().toISOString()
  return {
    status: 'pending-evidence',
    evidence: [],
    ...partial,
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * 从已有的记录人纪要、求同存异和用户质疑增量采集结构化结果。
 * 已采集来源使用稳定 ID 去重；用户编辑过的问题和正文不被后续采集覆盖。
 */
export function collectTopicMinutes(topic: Topic): TopicMinutes {
  const previous = topic.minutes
  const base: TopicMinutes = previous ? {
    ...createEmptyTopicMinutes(),
    ...previous,
    issues: (previous.issues || []).map((issue) => ({ ...issue, evidence: issue.evidence || [] })),
    collectedModerationKeys: previous.collectedModerationKeys || [],
    collectedAnnotationIds: previous.collectedAnnotationIds || [],
  } : createEmptyTopicMinutes()
  const shouldRescanModerations = (previous?.collectorVersion || 0) < MINUTES_COLLECTOR_VERSION
  let changed = !previous || shouldRescanModerations
  const issues = [...base.issues]
  const collectedModerationKeys = [...base.collectedModerationKeys]
  const collectedAnnotationIds = [...base.collectedAnnotationIds]

  topic.rounds.forEach((round: Round, roundIndex) => {
    const moderation = round.moderation
    if (moderation) {
      const key = `${round.id}:${moderation.createdAt}`
      if (!collectedModerationKeys.includes(key)) {
        collectedModerationKeys.push(key)
        changed = true
      }
      if (shouldRescanModerations || !base.collectedModerationKeys.includes(key)) {
        const recorderSeat = moderation.seatCode || seatCodeForAgent(topic, moderation.chairmanId, round)
        recorderQuestions(moderation.text).forEach((title, questionIndex) => {
          const id = `recorder-${round.id}-${questionIndex + 1}`
          const normalizedTitle = normalizeIssueTitle(title)
          const existingIndex = issues.findIndex((issue) => issue.id === id || normalizeIssueTitle(issue.title) === normalizedTitle)
          if (existingIndex >= 0) {
            const existing = issues[existingIndex]
            if (!existing.sourceQuote) {
              issues[existingIndex] = { ...existing, sourceQuote: title }
              changed = true
            }
            return
          }
          issues.push(newCollectedIssue({
            id,
            title,
            description: '',
            sourceType: 'recorder',
            sourceLabel: `记录人【${recorderSeat}】· 第 ${roundIndex + 1} 轮`,
            sourceQuote: title,
            roundId: round.id,
          }))
          changed = true
        })
      }
    }

    const comparison = round.comparison
    if (comparison) {
      const key = `comparison:${round.id}:${comparison.createdAt}`
      if (!collectedModerationKeys.includes(key)) {
        collectedModerationKeys.push(key)
        changed = true
      }
      if (shouldRescanModerations || !base.collectedModerationKeys.includes(key)) {
        const recorderSeat = comparison.seatCode || seatCodeForAgent(topic, comparison.chairmanId, round)
        recorderQuestions(comparison.text).forEach((title, questionIndex) => {
          const id = `comparison-${round.id}-${questionIndex + 1}`
          const normalizedTitle = normalizeIssueTitle(title)
          const existingIndex = issues.findIndex((issue) => issue.id === id || normalizeIssueTitle(issue.title) === normalizedTitle)
          if (existingIndex >= 0) {
            const existing = issues[existingIndex]
            if (existing.roundId === round.id && !existing.sourceQuote) {
              issues[existingIndex] = { ...existing, sourceQuote: title }
              changed = true
            }
            return
          }
          issues.push(newCollectedIssue({
            id,
            title,
            description: '',
            sourceType: 'recorder',
            sourceLabel: `求同存异【${recorderSeat}】· 第 ${roundIndex + 1} 轮`,
            sourceQuote: title,
            roundId: round.id,
          }))
          changed = true
        })
      }
    }

    for (const annotation of round.annotations || []) {
      if (annotation.stance !== 'challenge') continue
      const id = `challenge-${annotation.id}`
      const existingIndex = issues.findIndex((issue) => issue.id === id)
      if (existingIndex >= 0 && !issues[existingIndex].sourceQuote) {
        issues[existingIndex] = { ...issues[existingIndex], sourceQuote: annotation.quote.trim() }
        changed = true
      }
      if (collectedAnnotationIds.includes(annotation.id)) continue
      if (existingIndex < 0) {
        const shortQuote = annotation.quote.trim().replace(/\s+/g, ' ').slice(0, 80)
        issues.push(newCollectedIssue({
          id,
          title: annotation.note.trim() || `对“${shortQuote}”的质疑`,
          description: `原文：“${annotation.quote.trim()}”${annotation.note.trim() ? `\n\n我的批注：${annotation.note.trim()}` : ''}`,
          sourceType: 'challenge',
          sourceLabel: `【I】质疑【${seatCodeForAgent(topic, annotation.agentId, round)}】· 第 ${roundIndex + 1} 轮`,
          status: 'pending-evidence',
          roundId: round.id,
          sourceQuote: annotation.quote.trim(),
          annotationId: annotation.id,
        }))
      }
      collectedAnnotationIds.push(annotation.id)
      changed = true
    }
  })

  let summary = base.summary
  if (!base.summaryEdited) {
    const latest = latestRecorderMinutes(topic)
    if (summary !== latest) {
      summary = latest
      changed = true
    }
  }

  if (!changed) return base
  return {
    ...base,
    summary,
    issues,
    collectedModerationKeys,
    collectedAnnotationIds,
    collectorVersion: MINUTES_COLLECTOR_VERSION,
    updatedAt: new Date().toISOString(),
  }
}

/** 更新结构化问题，同时保留尚未采集的记录人纪要和质疑。 */
export function patchTopicMinutesIssue(topic: Topic, issueId: string, patch: Partial<MinutesIssue>): TopicMinutes {
  const minutes = collectTopicMinutes(topic)
  return {
    ...minutes,
    issues: minutes.issues.map((issue) => issue.id === issueId ? { ...issue, ...patch, updatedAt: new Date().toISOString() } : issue),
    updatedAt: new Date().toISOString(),
  }
}
