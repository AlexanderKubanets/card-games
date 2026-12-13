import { useState } from 'react'
import { RANKS, type Rank } from '../../shared/protocol'
import { CardBack, CardFace } from '../cards'
import { cardsText, rankNames } from '../game-copy'
import { playerName } from '../room-info'
import { ActionPanel, Board, Hand, type ModeProps } from '../table-parts'

export function Bluff({ table, game, view, unavailable, send }: ModeProps<'bluff'>) {
  const [selected, setSelected] = useState<string[]>([])
  const [rank, setRank] = useState<Rank | ''>('')
  const play = game.actions.find(option => option.type === 'bluff.play')
  const accept = game.actions.some(option => option.type === 'bluff.accept')
  const challenge = game.actions.some(option => option.type === 'bluff.challenge')
  const { declaredRank, lastPlay, lastChallenge, pendingWinnerSeatId } = table

  function toggle(id: string) {
    setSelected(current => current.includes(id) ? current.filter(value => value !== id)
      : current.length < (play?.maxCards ?? 0) ? [...current, id] : current)
  }

  return <>
    <Board>
      {declaredRank && <p>Объявление: <strong>{rankNames[declaredRank]}</strong></p>}
      <p>В стопке: {cardsText(table.pileSize)}</p>
      {lastPlay && <>
        <p>{playerName(view.room, lastPlay.seatId)} выложил(а) {cardsText(lastPlay.count)}</p>
        <div className="card-row">{Array.from({ length: lastPlay.count }, (_, index) => <CardBack key={index} />)}</div>
      </>}
      {pendingWinnerSeatId && <p className="turn-message">{playerName(view.room, pendingWinnerSeatId)} выложил(а) последнюю карту. Заявление ещё можно оспорить.</p>}
      {lastChallenge && <div className="table-content">
        <p>{lastChallenge.truthful ? 'Заявление подтвердилось.' : 'Обнаружен блеф.'} Стопку забирает {playerName(view.room, lastChallenge.collectorSeatId)}.</p>
        <div className="card-row">{lastChallenge.cards.map(card => <CardFace key={card.id} card={card} />)}</div>
      </div>}
    </Board>
    <Hand cards={game.hand} selected={id => selected.includes(id)}
      canSelect={id => !unavailable && !!play?.cardIds.includes(id) && (selected.includes(id) || selected.length < play.maxCards)}
      select={toggle} />
    {(play || accept || challenge) && <ActionPanel>
      {play && <>
        <p className="muted">Выберите карты в руке. Выбрано {selected.length} из {play.maxCards}.</p>
        {play.declaredRank === null && <div className="field">
          <label htmlFor="bluff-rank">Объявить достоинство</label>
          <select id="bluff-rank" value={rank} disabled={unavailable} onChange={event => setRank(event.currentTarget.value as Rank | '')}>
            <option value="">Выберите достоинство</option>
            {RANKS.map(value => <option key={value} value={value}>{rankNames[value]}</option>)}
          </select>
        </div>}
      </>}
      <div className="action-row">
        {play && <button type="button" className="button button--primary"
          disabled={unavailable || selected.length === 0 || (!play.declaredRank && !rank)}
          onClick={() => void send({ type: 'bluff.play', cardIds: selected, ...(play.declaredRank === null && rank ? { rank } : {}) })}>
          Выложить карты
        </button>}
        {accept && <button type="button" className="button" disabled={unavailable}
          onClick={() => void send({ type: 'bluff.accept' })}>Верю</button>}
        {challenge && <button type="button" className="button" disabled={unavailable}
          onClick={() => void send({ type: 'bluff.challenge' })}>Не верю</button>}
      </div>
    </ActionPanel>}
  </>
}
