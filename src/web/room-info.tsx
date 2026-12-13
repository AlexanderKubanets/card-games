import type { Mode, PlayerView, RoomView, SeatId } from '../shared/protocol'
import { CardBack } from './cards'
import { cardsText, gameCopy } from './game-copy'

export function playerName(room: RoomView, seatId: SeatId | null) {
  const index = room.players.findIndex(player => player.seatId === seatId)
  if (index < 0) return 'Игрок'
  const { name } = room.players[index]
  return room.players.some(player => player.seatId !== seatId && player.name === name)
    ? `${name} (место ${index + 1})`
    : name
}

export function Seats({ view, positions }: { view: PlayerView; positions?: ReadonlyMap<SeatId, string> }) {
  const { room, game, seatId } = view
  const counts = new Map(game?.opponents.map(player => [player.seatId, player.handSize]))
  if (game) counts.set(seatId, game.hand.length)
  return <ul className={positions ? 'seats durak-seats' : 'seats'} aria-label="Игроки">
    {room.players.map(player => {
      const turn = player.seatId === game?.turnSeatId && room.status === 'playing'
      const count = counts.get(player.seatId)
      const details = [
        player.seatId === seatId ? 'Вы' : null,
        player.seatId === room.hostSeatId ? 'Создатель' : null,
        turn ? 'Ходит' : null,
        player.connected ? null : 'Не в сети',
        count === undefined ? null : cardsText(count),
      ].filter(Boolean)
      return <li className={`seat${turn ? ' seat--turn' : ''}`} key={player.seatId}
        data-position={positions?.get(player.seatId)} data-durak-seat={positions ? player.seatId : undefined}>
        <span className="seat-avatar" aria-hidden="true">{Array.from(player.name)[0]}</span>
        <span><span className="seat-name">{playerName(room, player.seatId)}</span>
          {details.length > 0 && <span className="seat-meta">{details.join(' · ')}</span>}
        </span>
        {positions && player.seatId !== seatId && !!count && <span className="durak-opponent-cards" aria-hidden="true">
          {Array.from({ length: Math.min(count, 3) }, (_, index) => <CardBack key={index} />)}
        </span>}
      </li>
    })}
  </ul>
}

export function Rules({ mode }: { mode: Mode }) {
  return <details className="rules">
    <summary>Правила игры</summary>
    <p>{gameCopy[mode].rules}</p>
    {mode === 'chests' && <p>При верном ответе в партии на троих третий игрок тоже отдаёт одну карту названного достоинства, если она у него есть.</p>}
  </details>
}
