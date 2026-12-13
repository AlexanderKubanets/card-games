import { describe, expect, it } from 'vitest'
import { acceptRoomView, roomEndpoint } from '../src/web/client'
import type { PlayerView } from '../src/shared/protocol'

const view: PlayerView = {
  room: { code: 'ABC', mode: 'chests', capacity: 6, status: 'lobby', revision: 3,
    hostSeatId: 'owner', players: [], occupiedSeats: 0, locked: false },
  seatId: 'owner', actions: [], game: null, waitingForSeatId: null,
}

describe('room client', () => {
  it('ignores a snapshot from another room, seat or earlier revision', () => {
    expect(acceptRoomView(view, { ...view, room: { ...view.room, code: 'OTHER', revision: 4 } })).toBe(view)
    expect(acceptRoomView(view, { ...view, seatId: 'guest' })).toBe(view)
    expect(acceptRoomView(view, { ...view, room: { ...view.room, revision: 2 } })).toBe(view)
  })

  it('accepts presence updates at the same revision and newer game snapshots', () => {
    const presence = { ...view, room: { ...view.room, players: [{ seatId: 'owner', name: 'Анна', connected: true }] } }
    expect(acceptRoomView(view, presence)).toBe(presence)
    const next = { ...view, room: { ...view.room, revision: 4 } }
    expect(acceptRoomView(view, next)).toBe(next)
  })

  it('encodes the room code as a single API path segment', () => {
    expect(roomEndpoint('A B?')).toBe('/api/rooms/A%20B%3F')
  })
})
