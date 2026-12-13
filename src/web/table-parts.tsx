import type { ReactNode } from 'react'
import type { Card, GameAction, GameTable, GameView, Mode, PlayerView } from '../shared/protocol'
import { CardFace } from './cards'

export type ModeProps<M extends Mode> = {
  table: Extract<GameTable, { mode: M }>
  game: GameView
  view: PlayerView
  unavailable: boolean
  send: (action: GameAction) => Promise<void>
}

export function Hand({ cards, canSelect, selected, select }: {
  cards: Card[]
  canSelect?: (id: string) => boolean
  selected?: (id: string) => boolean
  select?: (id: string) => void
}) {
  return <section className="panel room-panel" aria-labelledby="own-hand">
    <h2 id="own-hand">Ваша рука</h2>
    {cards.length > 0 ? <div className="card-row">
      {cards.map(card => <CardFace key={card.id} card={card} selected={selected?.(card.id)}
        onSelect={select && canSelect?.(card.id) ? () => select(card.id) : undefined} />)}
    </div> : <p className="muted">У вас нет карт</p>}
  </section>
}

export function ActionPanel({ children }: { children: ReactNode }) {
  return <section className="panel room-panel" aria-labelledby="available-actions">
    <h2 id="available-actions">Действия</h2>
    {children}
  </section>
}

export function Board({ children }: { children: ReactNode }) {
  return <section className="panel room-panel felt table-content" aria-labelledby="table-cards">
    <h2 id="table-cards">Карты на столе</h2>
    {children}
  </section>
}
