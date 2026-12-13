import type { Card, GameTable, GameView, SeatId } from '../../../shared/protocol'

export type DurakTable = Extract<GameTable, { mode: 'durak' }>
export type TableFrame = {
  revision: number
  seatId: SeatId
  seats: SeatId[]
  hand: Card[]
  dealtHand: Card[]
  opponents: GameView['opponents']
  table: DurakTable
}

export type CardSpot =
  | { zone: 'hand'; seatId: SeatId; index: number; count: number }
  | { zone: 'table'; index: number; cover: boolean }
  | { zone: 'deck' | 'discard'; index: number }

export type SceneCard = { key: string; card?: Card; spot: CardSpot }
export type CardMove = {
  key: string
  card?: Card
  from: CardSpot
  to: CardSpot
  start: number
  duration: number
  kind: 'draw' | 'play' | 'take' | 'discard' | 'sort'
}

const handSpot = (seatId: SeatId, index: number, count: number): CardSpot => ({ zone: 'hand', seatId, index, count })
const tableSpot = (index: number, cover: boolean): CardSpot => ({ zone: 'table', index, cover })
const backKey = (id: SeatId, index: number) => 'back:' + id + ':' + index

function handCount(frame: TableFrame, seatId: SeatId) {
  return seatId === frame.seatId ? frame.hand.length
    : frame.opponents.find(player => player.seatId === seatId)?.handSize ?? 0
}

function exposedCards(table: DurakTable): SceneCard[] {
  return table.pairs.flatMap(({ attack, cover }, index) => {
    const cards: SceneCard[] = [{ key: attack.id, card: attack, spot: tableSpot(index, false) }]
    if (cover) cards.push({ key: cover.id, card: cover, spot: tableSpot(index, true) })
    return cards
  })
}

export function visibleCards(frame: TableFrame): SceneCard[] {
  return [
    ...frame.hand.map((card, index) => ({ key: card.id, card, spot: handSpot(frame.seatId, index, frame.hand.length) })),
    ...frame.opponents.flatMap(({ seatId, handSize }) => Array.from({ length: handSize }, (_, index) =>
      ({ key: backKey(seatId, index), spot: handSpot(seatId, index, handSize) }))),
    ...exposedCards(frame.table),
  ]
}

export function discardCount(frame: TableFrame) {
  return frame.table.discardSize ?? Math.max(0,
    36 - frame.table.deckSize - frame.hand.length -
    frame.opponents.reduce((total, player) => total + player.handSize, 0) - exposedCards(frame.table).length)
}

export function planMoves(previous: TableFrame | null, frame: TableFrame) {
  const cards = visibleCards(frame)
  const moves: CardMove[] = []
  const motion = frame.table.motion
  const deal = motion?.deal && previous?.revision !== frame.revision
  if ((!previous && !deal) || (previous && !deal && frame.revision > previous.revision + 1)) return { cards, moves }

  const before = new Map((previous && !deal ? visibleCards(previous) : []).map(card => [card.key, card]))
  const after = new Map(cards.map(card => [card.key, card]))
  const gameMotion = deal || previous?.revision !== frame.revision ? motion : undefined
  const played = gameMotion?.played
  const previousTable = previous ? exposedCards(previous.table) : []
  const table = new Map(previousTable.map(card => [card.key, card]))
  const moved = new Set<string>()
  function move(key: string, from: CardSpot, to: CardSpot, kind: CardMove['kind'], start: number, duration: number, card?: Card) {
    moves.push({ key, from, to, kind, start, duration, card })
    moved.add(key)
  }

  let time = 0
  if (played && previous && !deal) {
    const currentCount = handCount(previous, played.seatId)
    const origin = played.seatId === frame.seatId ? before.get(played.card.id)
      : before.get(backKey(played.seatId, currentCount - 1))
    const covered = previous.table.phase === 'defend'
    const target = after.get(played.card.id) ?? {
      key: played.card.id, card: played.card, spot: tableSpot(
        covered ? Math.max(0, previous.table.pairs.length - 1) : previous.table.pairs.length, covered,
      ),
    }
    if (origin) {
      move(played.card.id, origin.spot, target.spot, 'play', 0, 320, played.card)
      time = 320
    }
    table.set(target.key, target)
  }

  if (gameMotion?.taken) {
    const { seatId, count } = gameMotion.taken
    const oldCount = previous ? handCount(previous, seatId) : 0
    const newCount = handCount(frame, seatId)
    let offset = 0
    for (const source of [...table.values()].slice(0, count)) {
      const key = seatId === frame.seatId ? source.key : backKey(seatId, oldCount + offset)
      const target = after.get(key)
      if (target) move(key, source.spot, target.spot, 'take', time + offset * 31, 310, source.card)
      offset++
    }
    if (newCount > oldCount && offset) time += 310 + (offset - 1) * 31
  } else {
    const cleared = gameMotion && !frame.table.pairs.length ? [...table.values()].flatMap(card => card.card ?? []) : []
    const discard = gameMotion?.discarded ?? cleared
    const oldCount = previous ? discardCount(previous) : 0
    discard.forEach((card, index) => {
      const source = table.get(card.id)
      if (source) move(card.id, source.spot, { zone: 'discard', index: oldCount + index },
        'discard', time + index * 24, 305, card)
    })
    if (discard.length) time += 305 + (discard.length - 1) * 24
  }

  const draws = gameMotion?.draws ?? []
  const firstFrameDraws = deal ? Math.max(0, ...draws.map(draw => draw.count)) : 0
  const drawOrder = deal
    ? Array.from({ length: firstFrameDraws }, (_, index) =>
      draws.filter(draw => index < draw.count).map(draw => ({ ...draw, index }))).flat()
    : draws.flatMap(draw => Array.from({ length: draw.count }, (_, index) => ({ ...draw, index })))
  drawOrder.forEach(({ seatId, count, index }, step) => {
    const indexInHand = handCount(frame, seatId) - count + index
    const key = seatId === frame.seatId ? frame.dealtHand[indexInHand]?.id : backKey(seatId, indexInHand)
    const target = key ? after.get(key) : undefined
    const stockIndex = frame.table.deckSize + drawOrder.length - step - 1
    if (target) move(target.key, { zone: 'deck', index: stockIndex }, target.spot, 'draw',
      time + step * (deal ? 23 : 38), 345, target.card)
  })

  for (const card of cards) {
    if (moved.has(card.key) || card.spot.zone !== 'hand') continue
    const from = before.get(card.key)?.spot
    if (from?.zone !== 'hand' || (from.index === card.spot.index && from.count === card.spot.count)) continue
    move(card.key, from, card.spot, 'sort', 0, 210, card.card)
  }
  return { cards, moves }
}
