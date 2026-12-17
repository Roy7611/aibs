import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Peer } from 'peerjs'
import type { DataConnection } from 'peerjs'
import { createMessage, getClientId, loadRoom, saveRoom } from '@/lib/brainstorm'
import type { BrainstormRoom } from '@/types/brainstorm'

type RoomEvent =
  | { type: 'room-info'; room: BrainstormRoom }
  | { type: 'room-state'; room: BrainstormRoom }
  | { type: 'join'; name: string }
  | { type: 'human-message'; text: string }

export type RoomConnectionStatus = 'connecting' | 'hosting' | 'preview' | 'joined' | 'error'

function peerHostId(roomId: string) {
  return `aibs-${roomId}`
}

function publicRoom(room: BrainstormRoom): BrainstormRoom {
  return {
    ...room,
    messages: room.messages.filter((message) => message.kind === 'system'),
    conclusion: null,
  }
}

export function useBrainstormRoom(roomId: string) {
  const localRoom = useMemo(() => loadRoom(roomId), [roomId])
  const localClientId = useMemo(() => getClientId(), [])
  const isHost = localRoom?.hostId === localClientId
  const [room, setRoom] = useState<BrainstormRoom | null>(localRoom)
  const [clientId, setClientId] = useState(isHost ? localClientId : '')
  const [status, setStatus] = useState<RoomConnectionStatus>('connecting')
  const [connectionError, setConnectionError] = useState('')
  const roomRef = useRef<BrainstormRoom | null>(localRoom)
  const connectionsRef = useRef(new Map<string, DataConnection>())
  const guestConnectionRef = useRef<DataConnection | null>(null)

  useEffect(() => {
    roomRef.current = room
  }, [room])

  const broadcast = useCallback((next: BrainstormRoom) => {
    const event: RoomEvent = { type: 'room-state', room: next }
    for (const connection of connectionsRef.current.values()) {
      if (connection.open) connection.send(event)
    }
  }, [])

  const updateRoom = useCallback((updater: (current: BrainstormRoom) => BrainstormRoom) => {
    if (!isHost) return
    setRoom((current) => {
      if (!current) return current
      const next = updater(current)
      roomRef.current = next
      saveRoom(next)
      broadcast(next)
      return next
    })
  }, [broadcast, isHost])

  const updateRoomRef = useRef(updateRoom)
  useEffect(() => {
    updateRoomRef.current = updateRoom
  }, [updateRoom])

  useEffect(() => {
    let disposed = false
    const connections = connectionsRef.current
    connections.clear()
    guestConnectionRef.current = null

    const options = {
      host: window.location.hostname,
      port: Number(window.location.port) || (window.location.protocol === 'https:' ? 443 : 80),
      path: '/peerjs',
      secure: window.location.protocol === 'https:',
      debug: 1,
      config: {
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      },
    }
    const peer = isHost ? new Peer(peerHostId(roomId), options) : new Peer(options)

    const handleHostEvent = (connection: DataConnection, event: RoomEvent) => {
      if (event.type === 'join') {
        const name = event.name.trim().slice(0, 20)
        if (!name) return
        updateRoomRef.current((current) => {
          if (current.participants.some((participant) => participant.id === connection.peer)) {
            return current
          }
          return {
            ...current,
            participants: [...current.participants, { id: connection.peer, name, role: '参会人', kind: 'human' }],
            messages: [...current.messages, {
              id: `system-${Date.now()}`,
              senderId: 'system',
              senderName: 'AI脑暴',
              kind: 'system',
              text: `${name} 通过 P2P 加入了脑暴。`,
              createdAt: new Date().toISOString(),
            }],
          }
        })
      }
      if (event.type === 'human-message') {
        const text = event.text.trim().slice(0, 500)
        if (!text) return
        updateRoomRef.current((current) => {
          const participant = current.participants.find((item) => item.id === connection.peer)
          if (!participant) return current
          return {
            ...current,
            messages: [...current.messages, createMessage(participant, text)],
          }
        })
      }
    }

    peer.on('open', (id) => {
      if (disposed) return
      if (isHost) {
        setClientId(localClientId)
        setStatus('hosting')
        return
      }
      setClientId(id)
      const connection = peer.connect(peerHostId(roomId), { reliable: true, serialization: 'json' })
      guestConnectionRef.current = connection
      connection.on('data', (data) => {
        if (disposed) return
        const event = data as RoomEvent
        if (event.type === 'room-info') {
          roomRef.current = event.room
          setRoom(event.room)
          setStatus('preview')
        }
        if (event.type === 'room-state') {
          roomRef.current = event.room
          setRoom(event.room)
          const joined = event.room.participants.some((participant) => participant.id === id)
          setStatus(joined ? 'joined' : 'preview')
        }
      })
      connection.on('open', () => setConnectionError(''))
      connection.on('close', () => {
        if (!disposed) setConnectionError('与主持人的 P2P 连接已断开，请重新打开邀请链接。')
      })
      connection.on('error', () => {
        if (!disposed) setConnectionError('P2P 连接失败，请确认你和主持人在同一局域网。')
      })
    })

    peer.on('connection', (connection) => {
      if (!isHost) return
      connection.on('open', () => {
        connectionsRef.current.set(connection.peer, connection)
        const current = roomRef.current
        if (current) {
          const event: RoomEvent = { type: 'room-info', room: publicRoom(current) }
          connection.send(event)
        }
      })
      connection.on('data', (data) => handleHostEvent(connection, data as RoomEvent))
      connection.on('close', () => connectionsRef.current.delete(connection.peer))
      connection.on('error', () => connectionsRef.current.delete(connection.peer))
    })

    peer.on('error', (error) => {
      if (disposed) return
      const message = error.type === 'peer-unavailable'
        ? '没有找到在线的主持人。请确认主持人已打开房间，且你们在同一个局域网。'
        : error.type === 'unavailable-id'
          ? '这个房间已经在另一个窗口中运行，请回到原窗口。'
          : '无法连接信令服务或建立 P2P，请检查局域网连接。'
      setConnectionError(message)
      setStatus('error')
    })

    return () => {
      disposed = true
      for (const connection of connections.values()) connection.close()
      connections.clear()
      guestConnectionRef.current?.close()
      peer.destroy()
    }
  }, [isHost, localClientId, localRoom, roomId])

  const joinRoom = useCallback((name: string) => {
    const event: RoomEvent = { type: 'join', name }
    guestConnectionRef.current?.send(event)
  }, [])

  const sendHumanMessage = useCallback((text: string) => {
    if (isHost) {
      updateRoom((current) => {
        const participant = current.participants.find((item) => item.id === localClientId)
        return participant
          ? { ...current, messages: [...current.messages, createMessage(participant, text)] }
          : current
      })
      return
    }
    const event: RoomEvent = { type: 'human-message', text }
    guestConnectionRef.current?.send(event)
  }, [isHost, localClientId, updateRoom])

  return {
    room,
    clientId,
    status,
    connectionError,
    isHost,
    updateRoom,
    joinRoom,
    sendHumanMessage,
  }
}
