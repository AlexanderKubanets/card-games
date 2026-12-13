import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { Card, DurakMotion, SeatId } from '../../shared/protocol'
import { CardBack, CardFace } from '../cards'

type Point = { x: number; y: number }
export type PlayOrigin = Point & { width: number; angle: number }
type Flight = {
  key: string
  from: Point
  to: Point
  delay: number
  kind: 'play' | 'take' | 'draw'
  card?: Card
  launch?: PlayOrigin
  landing?: { width: number; angle: number }
}

export function useDurakFlights({ arena, revision, seatId, motion }: {
  arena: RefObject<HTMLDivElement | null>
  revision: number
  seatId: SeatId
  motion?: DurakMotion
}) {
  const lastRevision = useRef<number | null>(null)
  const ownLaunch = useRef<{ id: string; revision: number; origin: PlayOrigin } | null>(null)
  const [flights, setFlights] = useState<Flight[]>([])

  function rememberLaunch(id: string, origin?: PlayOrigin) {
    const element = arena.current
    const bounds = element?.getBoundingClientRect()
    const card = element?.querySelector<HTMLElement>('[data-hand-card="' + CSS.escape(id) + '"] .playing-card')
    if (!bounds || !card) return
    const rect = card.getBoundingClientRect()
    const { x, y, width, angle } = origin ?? {
      x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, width: card.offsetWidth, angle: 0,
    }
    ownLaunch.current = { id, revision, origin: { x: x - bounds.left, y: y - bounds.top, width, angle } }
  }

  useLayoutEffect(() => {
    const previous = lastRevision.current
    lastRevision.current = revision
    const element = arena.current
    if (!element || !motion || previous === revision ||
      (!motion.deal && (previous === null || previous + 1 !== revision)) ||
      matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const bounds = element.getBoundingClientRect()
    const center = (target: Element | null): Point | undefined => {
      if (!target) return
      const rect = target.getBoundingClientRect()
      return { x: rect.left + rect.width / 2 - bounds.left, y: rect.top + rect.height / 2 - bounds.top }
    }
    const seat = (id: SeatId) => center(id === seatId
      ? element.querySelector('.durak-hand-row') ?? element.querySelector('.durak-hand')
      : element.querySelector('[data-durak-seat="' + CSS.escape(id) + '"]'))
    const board = center(element.querySelector('.durak-play-area'))
    const deck = center(element.querySelector('.durak-deck'))
    const next: Flight[] = []
    function fly(kind: Flight['kind'], from?: Point, to?: Point, delay = 0, card?: Card) {
      if (from && to) next.push({ kind, from, to, delay, card, key: revision + ':' + next.length })
    }

    if (motion.played) {
      const { card, seatId: player } = motion.played
      const location = element.querySelector<HTMLElement>('[data-table-card="' + CSS.escape(card.id) + '"]')
      const face = location?.querySelector<HTMLElement>('.playing-card')
      const origin = ownLaunch.current
      const launch = player === seatId && origin?.id === card.id && origin.revision === previous
        ? origin.origin : undefined
      const from = launch ?? seat(player)
      const to = center(face ?? null) ?? board
      if (from && to) next.push({
        kind: 'play', from, to, delay: 0, card, key: revision + ':play', launch,
        landing: face ? { width: face.offsetWidth, angle: location?.classList.contains('durak-cover') ? 6 : 0 } : undefined,
      })
    }
    if (motion.taken) {
      const { seatId: recipient, count } = motion.taken
      for (let index = 0; index < count; index++) fly('take', board, seat(recipient), index * 30)
    }
    const draws = motion.draws ?? []
    let delay = motion.played || motion.taken ? 280 : 0
    if (motion.deal) {
      for (let round = 0; round < Math.max(0, ...draws.map(draw => draw.count)); round++) {
        for (const draw of draws) {
          if (draw.count <= round) continue
          fly('draw', deck, seat(draw.seatId), delay)
          delay += 34
        }
      }
    } else {
      for (const draw of draws) {
        for (let index = 0; index < draw.count; index++) {
          fly('draw', deck, seat(draw.seatId), delay)
          delay += 42
        }
      }
    }
    if (next.length) setFlights(current => [...current, ...next])
  }, [arena, motion, revision, seatId])

  const landingIds = new Set(flights.flatMap(flight => flight.landing && flight.card ? [flight.card.id] : []))
  const finish = (key: string) => setFlights(current => current.filter(flight => flight.key !== key))
  return { flights, finish, landingIds, rememberLaunch }
}

export function DurakFlights({ flights, finish }: Pick<ReturnType<typeof useDurakFlights>, 'flights' | 'finish'>) {
  return <div className="durak-flights" aria-hidden="true">
    {flights.map(({ key, from, to, kind, delay, card, launch, landing }) =>
      <div key={key} className="durak-flight" data-flight={kind}
        data-landing={!!landing}
        style={{
          left: to.x, top: to.y, animationDelay: delay + 'ms',
          '--flight-x': from.x - to.x + 'px',
          '--flight-y': from.y - to.y + 'px',
          ...(landing && {
            '--flight-width': landing.width + 'px',
            '--flight-scale': launch ? launch.width / landing.width : 0.8,
            '--flight-angle': landing.angle + 'deg',
          }),
          '--launch-angle': (launch?.angle ?? -14) + 'deg',
        } as CSSProperties}
        onAnimationEnd={() => finish(key)}>
        {card ? <CardFace card={card} /> : <CardBack />}
      </div>
    )}
  </div>
}
