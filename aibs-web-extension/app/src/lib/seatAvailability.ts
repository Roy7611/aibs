import { useEffect, useState } from 'react'
import { isWebProviderReady, type WebProviderConfig } from '@/lib/webAI'
import type { AgentId } from '@/types'

export type SeatAvailabilityStatus = 'unknown' | 'checking' | 'ready' | 'unavailable'
export type SeatAvailabilitySource = 'helper' | 'manual' | 'api'

export interface SeatAvailability {
  agentId: AgentId
  status: SeatAvailabilityStatus
  source: SeatAvailabilitySource
  reason?: string
  url?: string
  updatedAt?: string
}

interface HelperStatusPayload {
  agentId: AgentId
  status: 'ready' | 'unavailable'
  reason?: string
  url?: string
  updatedAt?: string
}

interface HelperStateMessage {
  source: 'aibs-seat-helper'
  type: 'AIBS_HELPER_PONG' | 'AIBS_HELPER_STATE'
  requestId?: string
  statuses?: Partial<Record<AgentId, HelperStatusPayload>>
}

const MANUAL_READY_KEY = 'aibs-seat-manual-ready-v1'
const CHANNEL = 'aibs-seat-helper'

function readManualReady(): AgentId[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(MANUAL_READY_KEY) || '[]')
    return Array.isArray(value) ? value.filter((id): id is AgentId => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function confirmSeatManually(agentId: AgentId) {
  const ids = [...new Set([...readManualReady(), agentId])]
  localStorage.setItem(MANUAL_READY_KEY, JSON.stringify(ids))
  return ids
}

export function seatAvailabilityFor(
  agentId: AgentId,
  config: WebProviderConfig,
  helperConnected: boolean,
  helperStatuses: Partial<Record<AgentId, HelperStatusPayload>>,
  manualReady: AgentId[],
): SeatAvailability {
  if (config.mode === 'api') {
    return isWebProviderReady(config)
      ? { agentId, status: 'ready', source: 'api', reason: 'API 已配置，不依赖原网页登录。' }
      : { agentId, status: 'unavailable', source: 'api', reason: 'API 连接尚未配置完整。' }
  }
  if (helperConnected) {
    const detected = helperStatuses[agentId]
    if (detected) return { ...detected, source: 'helper' }
    return { agentId, status: 'unknown', source: 'helper', reason: '打开原网页后将自动检测对话框。' }
  }
  if (manualReady.includes(agentId)) {
    return { agentId, status: 'ready', source: 'manual', reason: '你已人工确认原网页存在可提问对话框。' }
  }
  return { agentId, status: 'unknown', source: 'manual', reason: '请打开原网页并确认能看到可提问对话框。' }
}

export function useSeatAvailability() {
  const [helperConnected, setHelperConnected] = useState(false)
  const [helperStatuses, setHelperStatuses] = useState<Partial<Record<AgentId, HelperStatusPayload>>>({})
  const [manualReady, setManualReady] = useState<AgentId[]>(readManualReady)

  useEffect(() => {
    let disposed = false
    let sawPong = false
    let requestSequence = 0
    const pending = new Map<string, (connected: boolean) => void>()

    const request = (type: 'AIBS_HELPER_PING' | 'AIBS_HELPER_QUERY') => new Promise<boolean>((resolve) => {
      const requestId = `web-${Date.now()}-${++requestSequence}`
      const timer = window.setTimeout(() => {
        pending.delete(requestId)
        resolve(false)
      }, 700)
      pending.set(requestId, (connected) => {
        window.clearTimeout(timer)
        resolve(connected)
      })
      window.postMessage({ source: 'aibs-web-workspace', type, requestId }, window.location.origin)
    })

    const onMessage = (event: MessageEvent<HelperStateMessage>) => {
      if (event.source !== window || event.origin !== window.location.origin) return
      const message = event.data
      if (!message || message.source !== CHANNEL) return
      if (message.type === 'AIBS_HELPER_PONG' && message.requestId) {
        sawPong = true
        setHelperConnected(true)
        pending.get(message.requestId)?.(true)
        pending.delete(message.requestId)
        return
      }
      if (message.type !== 'AIBS_HELPER_STATE') return
      if (message.requestId) {
        pending.get(message.requestId)?.(true)
        pending.delete(message.requestId)
      }
      if (!disposed && message.statuses) setHelperStatuses(message.statuses)
    }

    window.addEventListener('message', onMessage)
    const ping = async () => {
      const connected = await request('AIBS_HELPER_PING')
      if (disposed) return
      if (connected) {
        setHelperConnected(true)
        await request('AIBS_HELPER_QUERY')
      } else if (sawPong) {
        setHelperConnected(false)
        setHelperStatuses({})
      }
    }
    void ping()
    const interval = window.setInterval(() => void ping(), 1500)
    return () => {
      disposed = true
      window.clearInterval(interval)
      window.removeEventListener('message', onMessage)
      pending.forEach((resolve) => resolve(false))
      pending.clear()
    }
  }, [])

  function confirmManually(agentId: AgentId) {
    const ids = confirmSeatManually(agentId)
    setManualReady(ids)
  }

  return { helperConnected, helperStatuses, manualReady, confirmManually }
}
