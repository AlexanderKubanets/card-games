import type { GameAction, GameResult, GameView, PlayerView } from '../shared/protocol'
import { Bluff } from './modes/bluff'
import { Chests } from './modes/chests'
import { Durak } from './modes/durak'
import { OldMaid } from './modes/old-maid'
import { playerName, Rules, Seats } from './room-info'

type TableProps = {
  view: PlayerView
  game: GameView
  unavailable: boolean
  send: (action: GameAction) => Promise<void>
}

function ModeContent(props: TableProps) {
  const { table } = props.game
  switch (table.mode) {
    case 'chests': return <Chests {...props} table={table} />
    case 'durak': return <Durak {...props} table={table} turnMessage={turnText(props.view, props.game)} />
    case 'old-maid': return <OldMaid {...props} table={table} />
    case 'bluff': return <Bluff {...props} table={table} />
  }
}

function resultText(view: PlayerView, result: GameResult) {
  if (result.type === 'draw') return 'Ничья'
  const name = playerName(view.room, result.seatId)
  return result.type === 'winner' ? `Победитель — ${name}` : `Проиграл игрок ${name}`
}

function turnText(view: PlayerView, game: GameView) {
  if (view.waitingForSeatId) return `Ждём, когда ${playerName(view.room, view.waitingForSeatId)} вернётся в игру`
  if (!game.turnSeatId) return null
  return game.turnSeatId === view.seatId ? 'Ваш ход' : `Ходит ${playerName(view.room, game.turnSeatId)}`
}

export function Table({ view, game, unavailable, send }: TableProps) {
  const rematch = view.actions.some(option => option.type === 'room.rematch')
  const { result } = game
  const isDurak = game.table.mode === 'durak'
  const resultPanel = result && <section className="panel room-panel result" aria-labelledby="game-result" aria-live="polite">
    <div><p className="muted">Партия завершена</p><h2 id="game-result">{resultText(view, result)}</h2></div>
    {rematch ? <button type="button" className="button button--primary" disabled={unavailable}
      onClick={() => void send({ type: 'room.rematch' })}>Реванш</button>
      : <p className="muted">Создатель комнаты может предложить реванш.</p>}
  </section>
  return <div className="table-layout">
    {!isDurak && <section className="panel room-panel" aria-labelledby="table-players">
      <div className="felt-header">
        <h2 id="table-players">За столом</h2>
        {!result && <p className="turn-message" role="status">{turnText(view, game)}</p>}
      </div>
      <Seats view={view} />
    </section>}
    {!isDurak && resultPanel}
    <ModeContent key={isDurak ? view.room.code : view.room.revision}
      view={view} game={game} unavailable={unavailable} send={send} />
    {isDurak && resultPanel}
    <Rules mode={view.room.mode} />
  </div>
}
