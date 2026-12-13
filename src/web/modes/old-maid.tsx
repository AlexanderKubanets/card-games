import { CardBack } from '../cards'
import { cardsText } from '../game-copy'
import { playerName } from '../room-info'
import { Board, Hand, type ModeProps } from '../table-parts'

export function OldMaid({ table, game, view, unavailable, send }: ModeProps<'old-maid'>) {
  const draw = game.actions.find(option => option.type === 'old-maid.draw')
  const source = draw?.sourceSeatId ?? table.sourceSeatId
  const count = draw?.count ?? game.opponents.find(player => player.seatId === source)?.handSize ?? 0

  return <>
    <Board>
      {source ? <>
        <p>{draw ? 'Выберите закрытую карту.' : 'Сейчас тянут карту.'} Рука игрока — <strong>{playerName(view.room, source)}</strong></p>
        {count > 0 && <>
          <p className="muted">{cardsText(count)}</p>
          <div className="card-row">{Array.from({ length: count }, (_, index) =>
            <CardBack key={index} label={`Закрытая карта ${index + 1}`}
              onSelect={draw && !unavailable ? () => void send({ type: 'old-maid.draw', index }) : undefined} />)}</div>
        </>}
      </> : <p className="muted">Пары сбрасываются автоматически.</p>}
    </Board>
    <Hand cards={game.hand} />
  </>
}
