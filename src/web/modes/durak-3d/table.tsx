import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { ActionOption, SeatId } from '../../../shared/protocol'
import { cardsText, rankNames, suitInfo } from '../../game-copy'
import { playerName } from '../../room-info'
import type { ModeProps } from '../../table-parts'
import { discardCount, type TableFrame } from './moves'
import { createTableRenderer } from './renderer'
import './table.css'

const moveLabels = { 'durak.attack': 'Атаковать', 'durak.cover': 'Отбить', 'durak.throw': 'Подкинуть' } as const
type Playable = Extract<ActionOption, { type: keyof typeof moveLabels }>
type Gesture = {
  pointer: number
  key?: string
  revision: number
  origin: { x: number; y: number }
  last: { x: number; y: number }
  moved: boolean
}

export type Durak3DProps = ModeProps<'durak'> & { turnMessage: string | null; onUnavailable: () => void }

function readOrder(key: string) {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : []
  } catch {
    return []
  }
}

export default function Durak3D({ table, game, view, unavailable, send, turnMessage, onUnavailable }: Durak3DProps) {
  const { room, seatId } = view
  const orderKey = 'durak-hand:' + room.code + ':' + seatId
  const [order, setOrder] = useState(() => readOrder(orderKey))
  const [selected, setSelected] = useState<{ key: string; revision: number }>()
  const [cameraTarget, setCameraTarget] = useState<SeatId | null>()
  const [restoring, setRestoring] = useState(false)
  const canvasHost = useRef<HTMLDivElement>(null)
  const renderer = useRef<ReturnType<typeof createTableRenderer> | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const sentDrop = useRef<number | null>(null)
  const unavailableCallback = useRef(onUnavailable)
  unavailableCallback.current = onUnavailable

  const actualHand = new Map(game.hand.map(card => [card.id, card]))
  const hand = [...new Set([...order, ...actualHand.keys()])].flatMap(id => actualHand.get(id) ?? [])
  const roomIds = room.players.map(player => player.seatId)
  const ownIndex = roomIds.indexOf(seatId)
  const seats = [...roomIds.slice(ownIndex), ...roomIds.slice(0, ownIndex)]
  const frame: TableFrame = {
    revision: room.revision, seatId, seats, hand, dealtHand: game.hand, opponents: game.opponents, table,
  }
  const latest = useRef(frame)
  latest.current = frame
  const selectedKey = selected?.revision === room.revision ? selected.key : undefined
  const move = game.actions.find((option): option is Playable =>
    option.type === 'durak.attack' || option.type === 'durak.cover' || option.type === 'durak.throw')
  const take = game.actions.some(option => option.type === 'durak.take')
  const pass = game.actions.find(option => option.type === 'durak.pass')
  const canPlay = (key: string) => !unavailable && !!move?.cardIds.includes(key)
  const seatLayout = seats.join(',')

  useEffect(() => {
    const host = canvasHost.current
    if (!host) return
    let active: ReturnType<typeof createTableRenderer>
    try {
      const names = new Map(latest.current.seats.map(id => [id, playerName(room, id)]))
      active = createTableRenderer(host, latest.current, names, () => unavailableCallback.current())
    } catch {
      unavailableCallback.current()
      return
    }
    renderer.current = active
    host.dataset.renderer = 'webgl'
    return () => {
      renderer.current = null
      active.dispose()
    }
  }, [room.code, seatLayout])

  useEffect(() => {
    renderer.current?.update(latest.current, game.turnSeatId)
  })

  useEffect(() => { renderer.current?.select(selectedKey) }, [selectedKey])

  useEffect(() => {
    if (sentDrop.current === null) return
    if (sentDrop.current === room.revision && !unavailable) renderer.current?.cancel()
    if (sentDrop.current !== room.revision || !unavailable) sentDrop.current = null
  }, [room.revision, unavailable, restoring])

  useEffect(() => {
    const inHand = new Set(game.hand.map(card => card.id))
    if (order.some(id => !inHand.has(id))) setOrder(order.filter(id => inHand.has(id)))
  }, [game.hand, order])

  useEffect(() => {
    try { localStorage.setItem(orderKey, JSON.stringify(order)) } catch { /* The game works without storage. */ }
  }, [orderKey, order])

  function choose(key: string) {
    if (canPlay(key)) setSelected(selectedKey === key ? undefined : { key, revision: room.revision })
  }

  function play(key: string, fromDrag = false) {
    if (!move || !canPlay(key)) return
    if (fromDrag) {
      sentDrop.current = room.revision
      renderer.current?.release('play', room.revision + 1)
    }
    void send({ type: move.type, cardId: key }).finally(() => {
      if (fromDrag) setRestoring(value => !value)
    })
  }

  function reorder(key: string, index: number, fromDrag = false) {
    if (index < 0 || index >= hand.length || hand[index]?.id === key) return
    if (fromDrag) renderer.current?.release('sort', room.revision)
    const result = hand.map(card => card.id).filter(id => id !== key)
    result.splice(index, 0, key)
    setOrder(result)
  }

  function focus(id?: SeatId) {
    setCameraTarget(id)
    renderer.current?.focus(id)
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || gesture.current || sentDrop.current !== null) return
    const origin = { x: event.clientX, y: event.clientY }
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current = {
      pointer: event.pointerId, key: renderer.current?.pick(origin), revision: room.revision, origin, last: origin, moved: false,
    }
  }

  function follow(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current
    if (!current || current.pointer !== event.pointerId) return
    const point = { x: event.clientX, y: event.clientY }
    if (!current.moved && Math.hypot(point.x - current.origin.x, point.y - current.origin.y) < 8) return
    current.moved = true
    if (current.key) renderer.current?.dragCard(current.key, current.origin, point)
    else {
      setCameraTarget(null)
      renderer.current?.turn((point.x - current.last.x) * .007, (point.y - current.last.y) * .0045)
    }
    current.last = point
  }

  function stop(event: PointerEvent<HTMLDivElement>, canceled = false) {
    const current = gesture.current
    if (!current || current.pointer !== event.pointerId) return
    gesture.current = null
    const scene = renderer.current
    if (canceled) return scene?.cancel()
    if (!current.key) return
    if (!current.moved) return choose(current.key)
    const point = { x: event.clientX, y: event.clientY }
    const target = scene?.pick(point, current.key)
    if (target) {
      const index = hand.findIndex(card => card.id === target)
      if (index >= 0) return reorder(current.key, index, true)
    }
    const dx = point.x - current.origin.x
    const dy = point.y - current.origin.y
    if (current.revision === room.revision && canPlay(current.key) &&
      (scene?.overTable(point) || (dy < -40 && -dy > Math.abs(dx) * 1.15))) {
      scene?.dragCard(current.key, current.origin, point)
      return play(current.key, true)
    }
    scene?.cancel()
  }

  function steer(event: KeyboardEvent<HTMLDivElement>) {
    const step = .19
    const shift: Record<string, [number, number]> = {
      ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step / 2], ArrowDown: [0, -step / 2],
    }
    if (event.key === 'Home') {
      event.preventDefault()
      focus()
    } else if (shift[event.key]) {
      event.preventDefault()
      setCameraTarget(null)
      renderer.current?.turn(...shift[event.key])
    }
  }

  const trump = suitInfo[table.trump]
  const discarded = discardCount(frame)
  return <section className="durak-three" aria-label="Игровой стол">
    <div className="durak-three-stage">
      <div className="durak-three-canvas" ref={canvasHost} role="group" tabIndex={0}
        aria-label="Игровой стол 3D" aria-describedby="durak-three-help"
        onPointerDown={start} onPointerMove={follow} onPointerUp={event => stop(event)}
        onPointerCancel={event => stop(event, true)} onLostPointerCapture={event => stop(event, true)}
        onKeyDown={steer} />
      <div className="durak-three-hud" aria-label="Карты на столе">
        <p className="durak-three-turn" role="status" title={turnMessage ?? undefined}>{turnMessage ?? 'Партия завершена'}</p>
        <div className="durak-three-counters">
          <span title={'Козырь · ' + trump.name}><b aria-hidden="true">{trump.symbol}</b> {trump.name}</span>
          <span>Колода <b>{table.deckSize}</b></span>
          <span>Отбой <b>{discarded}</b></span>
          <span>В атаке <b>{table.pairs.length}/{table.attackLimit}</b></span>
        </div>
      </div>
      <div className="durak-three-camera" role="group" aria-label="Камера">
        <button type="button" className="button" aria-pressed={cameraTarget === undefined}
          aria-label="Смотреть на стол" onClick={() => focus()}>Стол</button>
        {seats.slice(1).map(id => <button key={id} type="button" className="button"
          aria-label={'Смотреть на игрока ' + playerName(room, id)} aria-pressed={cameraTarget === id}
          title={playerName(room, id)} onClick={() => focus(id)}>
          {playerName(room, id)} <b>{game.opponents.find(player => player.seatId === id)?.handSize ?? 0}</b>
        </button>)}
      </div>
      <div className="durak-three-actions action-row" role={move || take || pass ? 'group' : undefined}
        aria-label={move || take || pass ? 'Действия' : undefined}>
        {move && <button type="button" className="button button--primary"
          disabled={!selectedKey || !canPlay(selectedKey)}
          onClick={() => { if (selectedKey) play(selectedKey) }}>{moveLabels[move.type]}</button>}
        {take && <button type="button" className="button" disabled={unavailable}
          onClick={() => void send({ type: 'durak.take' })}>Взять</button>}
        {pass && <button type="button" className="button" disabled={unavailable}
          onClick={() => void send({ type: 'durak.pass' })}>{pass.endsBout ? 'Бито' : 'Пас'}</button>}
      </div>
    </div>
    <p className="field-hint" id="durak-three-help">
      Потяните фон, чтобы осмотреться. Перетащите карту к другой для сортировки или на стол для хода.
    </p>
    <details className="durak-three-cards">
      <summary>Ваша рука · {cardsText(hand.length)}</summary>
      <div className="action-row">
        {hand.map((card, index) => <button key={card.id} type="button" className="button"
          aria-pressed={selectedKey === card.id} aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
          onClick={() => choose(card.id)}
          onKeyDown={event => {
            if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
            event.preventDefault()
            reorder(card.id, index + (event.key === 'ArrowLeft' ? -1 : 1))
          }}>{rankNames[card.rank]}, {suitInfo[card.suit].name}</button>)}
      </div>
      {table.pairs.length > 0 && <p className="field-hint">На столе {table.pairs.flatMap(pair =>
        [pair.attack, pair.cover]).flatMap(card => card ? rankNames[card.rank] + ', ' + suitInfo[card.suit].name : []).join(' · ')}</p>}
    </details>
  </section>
}
