import { useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import type {
  ClientEvents, CommandError, CreateRoomRequest, GameAction, GameCommand,
  JoinRoomRequest, PlayerView, RoomEntry, ServerEvents,
} from '../shared/protocol'

export const roomEndpoint = (code: string) => `/api/rooms/${encodeURIComponent(code)}`

export function acceptRoomView(current: PlayerView, incoming: PlayerView) {
  return incoming.room.code === current.room.code && incoming.seatId === current.seatId &&
    incoming.room.revision >= current.room.revision ? incoming : current
}

const commandMessages: Record<CommandError, string> = {
  invalid_command: 'Команда не распознана',
  stale_revision: 'Стол обновился. Выберите действие ещё раз.',
  host_only: 'Это действие доступно создателю комнаты',
  need_players: 'Нужно минимум два игрока',
  invalid_phase: 'Это действие недоступно на текущем этапе',
  invalid_action: 'Это действие сейчас недоступно',
  not_a_member: 'Место в комнате не найдено',
  server_error: 'Сервер не смог обработать действие',
}

async function request(path: string, body?: CreateRoomRequest | JoinRoomRequest, signal?: AbortSignal): Promise<RoomEntry> {
  let response: Response
  try {
    response = await fetch(path, {
      signal, credentials: 'same-origin', cache: 'no-store',
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('Не удалось связаться с сервером')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.room) {
    throw new Error(typeof data?.message === 'string' ? data.message : 'Не удалось открыть комнату')
  }
  return data
}

export const createRoom = (body: CreateRoomRequest) => request('/api/rooms', body)
export const enterRoom = (code: string, body: JoinRoomRequest) => request(`${roomEndpoint(code)}/join`, body)
export const openRoom = (code: string, signal: AbortSignal) => request(roomEndpoint(code), undefined, signal)
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Не удалось выполнить запрос'

type RoomSocket = Socket<ServerEvents, ClientEvents>
type Connection = 'connecting' | 'online' | 'offline'

export function useRoomSocket(initial: PlayerView) {
  const [view, setView] = useState(initial)
  const [connection, setConnection] = useState<Connection>('connecting')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const viewRef = useRef(initial)
  const socketRef = useRef<RoomSocket | null>(null)
  const active = useRef<{ command: GameCommand; revision?: number; timer?: number } | null>(null)

  function finish() {
    window.clearTimeout(active.current?.timer)
    active.current = null
    setPending(false)
  }

  useEffect(() => {
    const socket: RoomSocket = io({
      auth: { code: initial.room.code }, autoConnect: false, ackTimeout: 2500, retries: 2,
    })
    socketRef.current = socket
    socket.on('room:view', incoming => {
      const current = viewRef.current
      const next = acceptRoomView(current, incoming)
      if (next === current) return
      viewRef.current = next
      setView(next)
      setConnection('online')
      if (active.current?.revision !== undefined && next.room.revision >= active.current.revision) finish()
    })
    socket.on('disconnect', () => setConnection('offline'))
    socket.on('connect_error', failure => {
      setConnection('offline')
      if (failure.message === 'not_a_member') setError(commandMessages.not_a_member)
    })
    socket.connect()
    return () => {
      socketRef.current = null
      window.clearTimeout(active.current?.timer)
      active.current = null
      socket.removeAllListeners()
      socket.disconnect()
    }
  }, [initial.room.code])

  function reconnect() {
    const socket = socketRef.current
    if (!socket) return
    socket.disconnect()
    setConnection('connecting')
    socket.connect()
  }

  async function send(action: GameAction) {
    const socket = socketRef.current
    if (!socket?.connected || connection !== 'online' || active.current) return
    const command: GameCommand = {
      commandId: Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, '0')).join(''),
      expectedRevision: viewRef.current.room.revision, action,
    }
    active.current = { command }
    setPending(true)
    setError('')

    try {
      // Socket.IO retries with the same arguments, including the original command ID.
      const result = await socket.emitWithAck('room:command', command)
      if (active.current?.command !== command) return
      if (!result.ok) setError(commandMessages[result.error])
      if (result.revision <= viewRef.current.room.revision) finish()
      else {
        active.current.revision = result.revision
        active.current.timer = window.setTimeout(reconnect, 2500)
      }
    } catch {
      if (active.current?.command !== command) return
      setError('Подтверждение не получено. Обновляем состояние стола.')
      reconnect()
      finish()
    }
  }

  return { view, connection, pending, error, send, reconnect }
}
