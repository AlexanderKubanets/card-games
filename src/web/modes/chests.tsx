import { useState } from 'react'
import { RANKS, SUITS, type Suit } from '../../shared/protocol'
import { cardsText, rankNames, suitInfo } from '../game-copy'
import { playerName } from '../room-info'
import { ActionPanel, Board, Hand, type ModeProps } from '../table-parts'

export function Chests({ table, game, view, unavailable, send }: ModeProps<'chests'>) {
  const [target, setTarget] = useState<string>()
  const [suits, setSuits] = useState<Suit[]>([])
  const askRank = game.actions.find(option => option.type === 'chests.rank')
  const askCount = game.actions.find(option => option.type === 'chests.count')
  const askSuits = game.actions.find(option => option.type === 'chests.suits')
  const { question } = table
  const targetSeatId = target && askRank?.targetSeatIds.includes(target) ? target : undefined

  function toggleSuit(suit: Suit) {
    setSuits(previous => previous.includes(suit) ? previous.filter(value => value !== suit)
      : previous.length < (askSuits?.count ?? 0) ? [...previous, suit] : previous)
  }

  return <>
    <Board>
      <p>В колоде: {cardsText(table.deckSize)}</p>
      <ul aria-label="Собранные сундуки">{view.room.players.map(player =>
        <li key={player.seatId}>{playerName(view.room, player.seatId)} — {table.scores[player.seatId] ?? 0}</li>)}</ul>
      {question && <div className="question-summary">
        <p>Противник — <strong>{playerName(view.room, question.targetSeatId)}</strong></p>
        <p>Достоинство: <strong>{rankNames[question.rank]}</strong></p>
        {question.count !== undefined && <p>Количество: {cardsText(question.count)}</p>}
      </div>}
    </Board>
    <Hand cards={game.hand} />
    {(askRank || askCount || askSuits) && <ActionPanel>
      {askRank && <>
        <p>У кого спросить?</p>
        <div className="action-row">
          {askRank.targetSeatIds.map(id => <button key={id} type="button" className="button" disabled={unavailable}
            aria-pressed={targetSeatId === id} onClick={() => setTarget(id)}>Спросить у {playerName(view.room, id)}</button>)}
        </div>
        {targetSeatId && <>
          <p>Выберите достоинство</p>
          <div className="action-row">{RANKS.map(rank => <button key={rank} type="button" className="button"
            disabled={unavailable} onClick={() => void send({ type: 'chests.rank', targetSeatId, rank })}>
            {rankNames[rank]}
          </button>)}</div>
        </>}
      </>}
      {askCount && <>
        <p>Сколько таких карт у соперника?</p>
        <div className="action-row">
          {Array.from({ length: askCount.max - askCount.min + 1 }, (_, index) => askCount.min + index)
            .map(count => <button key={count} type="button" className="button" disabled={unavailable}
              onClick={() => void send({ type: 'chests.count', count })}>{cardsText(count)}</button>)}
        </div>
      </>}
      {askSuits && <>
        <p>Укажите все масти. Выбрано {suits.length} из {askSuits.count}.</p>
        <div className="action-row">{SUITS.map(suit => {
          const { name, symbol } = suitInfo[suit]
          const selected = suits.includes(suit)
          return <button key={suit} type="button" className="button" aria-pressed={selected}
            disabled={unavailable || (!selected && suits.length >= askSuits.count)} onClick={() => toggleSuit(suit)}>
            <span aria-hidden="true">{symbol}</span>{name[0].toUpperCase() + name.slice(1)}
          </button>
        })}</div>
        <button type="button" className="button button--primary" disabled={unavailable || suits.length !== askSuits.count}
          onClick={() => void send({ type: 'chests.suits', suits: SUITS.filter(suit => suits.includes(suit)) })}>Подтвердить масти</button>
      </>}
    </ActionPanel>}
  </>
}
