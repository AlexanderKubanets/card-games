import { useEffect, useRef, useState, type ComponentType } from 'react'
import type { ActionOption, GameTable } from '../../shared/protocol'
import { CardBack, CardFace } from '../cards'
import { cardsText, suitInfo } from '../game-copy'
import { playerName, Seats } from '../room-info'
import type { ModeProps } from '../table-parts'
import { DurakHand } from './durak-hand'
import { DurakFlights, useDurakFlights, type PlayOrigin } from './durak-motion'
import type { Durak3DProps } from './durak-3d/table'
import './durak.css'

const moveLabels = { 'durak.attack': 'Атаковать', 'durak.cover': 'Отбить', 'durak.throw': 'Подкинуть' } as const
type CardMove = Extract<ActionOption, { type: keyof typeof moveLabels }>

const opponentPositions: Record<number, readonly string[]> = {
  2: ['top'],
  3: ['top-left', 'top-right'],
  4: ['left', 'top', 'right'],
  5: ['left', 'top-left', 'top-right', 'right'],
  6: ['left', 'top-left', 'top', 'top-right', 'right'],
}

function Deck({ table }: { table: Extract<GameTable, { mode: 'durak' }> }) {
  const { deckSize, trumpCard, shownTrump } = table
  const trump = suitInfo[table.trump]
  const knownTrump = trumpCard ?? shownTrump
  const layers = Math.min(5, Math.ceil(deckSize / 5))
  return <div className="durak-deck">
    <div className="durak-deck-cards">
      <div className="durak-trump">
        {knownTrump ? <CardFace card={knownTrump} /> :
          <span className={`playing-card${trump.red ? ' playing-card--red' : ''}`} aria-hidden="true">{trump.symbol}</span>}
      </div>
      {layers > 0 && <div className="durak-deck-stack" role="img" aria-label={'Колода: ' + cardsText(deckSize)}>
        {Array.from({ length: layers }, (_, index) => <CardBack key={index} />)}
      </div>}
    </div>
    <p className="durak-deck-caption">Козырь · {trump.name}</p>
    <p className="field-hint">{deckSize ? 'В колоде ' + cardsText(deckSize) : 'Колода пуста'}</p>
  </div>
}

type DurakProps = ModeProps<'durak'> & {
  turnMessage: string | null
}

const viewPreference = 'durak-table-view'

export function Durak(props: DurakProps) {
  const [dimension, setDimension] = useState<'2d' | '3d'>(() => {
    try { return localStorage.getItem(viewPreference) === '2d' ? '2d' : '3d' } catch { return '3d' }
  })
  const [scene, setScene] = useState<ComponentType<Durak3DProps> | null>(null)
  const [fallback, setFallback] = useState(false)

  useEffect(() => {
    if (dimension !== '3d' || scene || fallback) return
    let active = true
    void import('./durak-3d/table').then(({ default: component }) => {
      if (active) setScene(() => component)
    }).catch(() => { if (active) setFallback(true) })
    return () => { active = false }
  }, [dimension, scene, fallback])

  function choose(mode: '2d' | '3d') {
    setDimension(mode)
    setFallback(false)
    try { localStorage.setItem(viewPreference, mode) } catch { /* The preference remains valid in this view. */ }
  }

  const three = dimension === '3d' && !fallback
  const Scene = scene
  return <>
    <div className="durak-view-toggle" role="group" aria-label="Вид стола">
      {fallback && <span className="field-hint" role="status">Для 3D нужен WebGL 2.</span>}
      <button type="button" className="button" aria-pressed={three} onClick={() => choose('3d')}>3D</button>
      <button type="button" className="button" aria-pressed={!three} onClick={() => choose('2d')}>2D</button>
    </div>
    {three ? (Scene ? <Scene {...props} onUnavailable={() => setFallback(true)} />
      : <section className="panel room-panel" role="status">Загружаем 3D-стол…</section>)
      : <Durak2D {...props} />}
  </>
}

function Durak2D({ table, game, view, unavailable, send, turnMessage }: DurakProps) {
  const [selected, setSelected] = useState<{ id: string; revision: number }>()
  const arena = useRef<HTMLDivElement>(null)
  const { room, seatId } = view
  const selectedId = selected?.revision === room.revision ? selected.id : undefined
  const move = game.actions.find((option): option is CardMove =>
    option.type === 'durak.attack' || option.type === 'durak.cover' || option.type === 'durak.throw')
  const pass = game.actions.find(option => option.type === 'durak.pass')
  const take = game.actions.some(option => option.type === 'durak.take')
  const canPlay = (id: string) => !unavailable && !!move?.cardIds.includes(id)
  const { flights, finish, landingIds, rememberLaunch } = useDurakFlights({
    arena, revision: room.revision, seatId, motion: table.motion,
  })

  const playerIds = room.players.map(player => player.seatId)
  const ownIndex = playerIds.indexOf(seatId)
  const clockwise = [...playerIds.slice(ownIndex + 1), ...playerIds.slice(0, ownIndex)]
  const positions = new Map(clockwise.map((id, index) => [id, opponentPositions[playerIds.length][index]]))
  positions.set(seatId, 'self')

  function play(cardId: string, origin?: PlayOrigin) {
    if (!move || !canPlay(cardId)) return
    rememberLaunch(cardId, origin)
    void send({ type: move.type, cardId })
  }

  return <div className="durak-game" ref={arena}>
    <p className="turn-message durak-turn" role="status" title={turnMessage ?? undefined}>{turnMessage}</p>
    <div className="durak-arena" data-player-count={playerIds.length}>
      <section className="durak-felt" aria-labelledby="table-cards">
        <div className="durak-felt-header">
          <h2 id="table-cards">Карты на столе</h2>
          <p>В атаке {table.pairs.length} из {table.attackLimit}</p>
        </div>
        <Deck table={table} />
        <div className="durak-play-area">
          {table.pairs.length ? <div className="durak-pairs">{table.pairs.map(({ attack, cover }) =>
            <div className="durak-pair" key={attack.id}>
              <span className="durak-attack" data-table-card={attack.id}
                data-flying={landingIds.has(attack.id) || undefined}><CardFace card={attack} /></span>
              {cover && <span className="durak-cover" data-table-card={cover.id}
                data-flying={landingIds.has(cover.id) || undefined}><CardFace card={cover} /></span>}
            </div>)}</div> : <p className="muted">На столе пока пусто</p>}
        </div>
        <p className="durak-roles field-hint">
          <span>Атака · {playerName(room, table.attackerSeatId)}</span>
          <span>Защита · {playerName(room, table.defenderSeatId)}</span>
        </p>
      </section>
      <Seats view={view} positions={positions} />
    </div>
    <DurakHand cards={game.hand} storageKey={`durak-hand:${room.code}:${seatId}`}
      selected={selectedId} canPlay={canPlay} play={play} busy={unavailable}
      select={id => setSelected(selectedId === id ? undefined : { id, revision: room.revision })} />
    <div className="action-row durak-actions" role={move || take || pass ? 'group' : undefined}
      aria-label={move || take || pass ? 'Действия' : undefined}>
      {move && <button type="button" className="button button--primary"
        disabled={!selectedId || !canPlay(selectedId)}
        onClick={() => { if (selectedId) play(selectedId) }}>{moveLabels[move.type]}</button>}
      {take && <button type="button" className="button" disabled={unavailable}
        onClick={() => void send({ type: 'durak.take' })}>Взять</button>}
      {pass && <button type="button" className="button" disabled={unavailable}
        onClick={() => void send({ type: 'durak.pass' })}>{pass.endsBout ? 'Бито' : 'Пас'}</button>}
    </div>
    <DurakFlights flights={flights} finish={finish} />
  </div>
}
