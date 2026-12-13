import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Card } from '../../shared/protocol'
import { CardFace } from '../cards'
import type { PlayOrigin } from './durak-motion'

type Gesture = { id: string; pointer: number; x: number; y: number; moved: boolean }
type CardPosition = { x: number; y: number; angle: number }

function storedOrder(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function settle(face: HTMLElement, { x, y, angle }: CardPosition) {
  if ((!x && !y && !angle) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (const animation of face.getAnimations()) animation.cancel()
  face.animate([
    { transform: 'translate(' + x + 'px, ' + y + 'px) rotate(' + angle + 'deg)' },
    { transform: 'none' },
  ], { duration: 210, easing: 'cubic-bezier(.2,.7,.25,1)' })
}

export function DurakHand({ cards, storageKey, selected, canPlay, select, play, busy }: {
  cards: Card[]
  storageKey: string
  selected?: string
  canPlay: (id: string) => boolean
  select: (id: string) => void
  play: (id: string, origin: PlayOrigin) => void
  busy: boolean
}) {
  const [order, setOrder] = useState(() => storedOrder(storageKey))
  const [drag, setDrag] = useState<{ id: string; x: number; y: number }>()
  const row = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const suppressClick = useRef(false)
  const held = useRef<string | undefined>(undefined)
  const previous = useRef(new Map<string, CardPosition>())
  const dropPositions = useRef<Map<string, CardPosition> | null>(null)
  const handById = new Map(cards.map(card => [card.id, card]))
  const orderedIds = [...new Set([...order, ...handById.keys()])].filter(id => handById.has(id))
  const layoutKey = orderedIds.join(',')

  function slots() {
    return [...(row.current?.querySelectorAll<HTMLElement>('[data-hand-card]') ?? [])]
  }

  function positions(useFaces: boolean) {
    const bounds = row.current?.parentElement?.getBoundingClientRect()
    const result = new Map<string, CardPosition>()
    if (!bounds) return result
    for (const slot of slots()) {
      const id = slot.dataset.handCard!
      const face = useFaces ? slot.firstElementChild : null
      const rect = (face ?? slot).getBoundingClientRect()
      result.set(id, {
        x: rect.left + rect.width / 2 - bounds.left, y: rect.top + rect.height / 2 - bounds.top,
        angle: face && slot.dataset.dragging === 'true' ? -5 : 0,
      })
    }
    return result
  }

  useLayoutEffect(() => {
    const before = dropPositions.current ?? previous.current
    const after = positions(false)
    dropPositions.current = null
    previous.current = after
    for (const slot of slots()) {
      const id = slot.dataset.handCard!
      const from = before.get(id)
      const to = after.get(id)
      const face = slot.firstElementChild
      if (from && to && face instanceof HTMLElement && slot.dataset.dragging !== 'true') {
        settle(face, { x: from.x - to.x, y: from.y - to.y, angle: from.angle })
      }
    }
  }, [layoutKey])

  useLayoutEffect(() => {
    if (!held.current || !drag) return
    const slot = slots().find(item => item.dataset.handCard === held.current)
    if (busy && slot) return
    held.current = undefined
    setDrag(undefined)
    const face = slot?.firstElementChild
    if (face instanceof HTMLElement) settle(face, { x: drag.x, y: drag.y, angle: -5 })
  }, [busy, layoutKey, drag])

  useEffect(() => {
    const inHand = new Set(cards.map(card => card.id))
    if (gesture.current && !inHand.has(gesture.current.id)) {
      gesture.current = null
      setDrag(undefined)
    }
    if (order.length === 0) return
    const kept = order.filter(id => inHand.has(id))
    if (kept.length !== order.length) setOrder(kept)
  }, [order, cards])

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(order)) } catch { /* Sorting still works for this view. */ }
  }, [storageKey, order])

  function moveCard(id: string, index: number) {
    const from = orderedIds.indexOf(id)
    if (index < 0 || index >= orderedIds.length || from < 0 || index === from) return false
    dropPositions.current = positions(true)
    const reordered = orderedIds.filter(other => other !== id)
    reordered.splice(index, 0, id)
    setOrder(reordered)
    return true
  }

  function begin(event: PointerEvent<HTMLDivElement>, id: string) {
    if (!event.isPrimary || event.button !== 0 || gesture.current || held.current) return
    const button = event.currentTarget.querySelector('button')
    if (!button) return
    for (const animation of event.currentTarget.firstElementChild?.getAnimations() ?? []) animation.cancel()
    button.setPointerCapture(event.pointerId)
    suppressClick.current = false
    gesture.current = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
  }

  function follow(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current
    if (!start || start.pointer !== event.pointerId) return
    const x = event.clientX - start.x
    const y = event.clientY - start.y
    if (!start.moved && Math.hypot(x, y) < 9) return
    start.moved = true
    setDrag({ id: start.id, x, y })
  }

  function end(event: PointerEvent<HTMLDivElement>, canceled: boolean) {
    const start = gesture.current
    if (!start || start.pointer !== event.pointerId) return
    gesture.current = null
    if (!start.moved) return
    suppressClick.current = true
    const x = event.clientX
    const y = event.clientY
    const dx = x - start.x
    const dy = y - start.y
    const face = event.currentTarget.firstElementChild as HTMLElement
    const putBack = () => {
      setDrag(undefined)
      if (drag) settle(face, { x: drag.x, y: drag.y, angle: -5 })
    }
    if (canceled) return putBack()

    const hand = row.current
    const targets = slots().filter(slot => slot.dataset.handCard !== start.id)
    const exact = targets.find(slot => {
      const rect = slot.getBoundingClientRect()
      return rect.left <= x && x <= rect.right && rect.top <= y && y <= rect.bottom
    })
    if (exact) {
      moveCard(start.id, orderedIds.indexOf(exact.dataset.handCard!))
      setDrag(undefined)
      return
    }

    const felt = hand?.closest('.durak-game')?.querySelector('.durak-felt')?.getBoundingClientRect()
    const overTable = felt && felt.left <= x && x <= felt.right && felt.top <= y && y <= felt.bottom
    if ((overTable || (dy < -40 && -dy > Math.abs(dx) * 1.15)) && canPlay(start.id)) {
      const origin = event.currentTarget.getBoundingClientRect()
      held.current = start.id
      setDrag({ id: start.id, x: dx, y: dy })
      play(start.id, {
        x: origin.left + origin.width / 2 + dx,
        y: origin.top + origin.height / 2 + dy,
        width: face.offsetWidth, angle: -5,
      })
      return
    }

    const bounds = hand?.getBoundingClientRect()
    if (!bounds || y < bounds.top - 10 || y > bounds.bottom + 10) return putBack()
    const closest = targets.reduce<{ id: string; distance: number } | undefined>((best, slot) => {
      const rect = slot.getBoundingClientRect()
      const distance = Math.hypot(x - (rect.left + rect.width / 2), y - (rect.top + rect.height / 2))
      return !best || distance < best.distance ? { id: slot.dataset.handCard!, distance } : best
    }, undefined)
    if (closest && moveCard(start.id, orderedIds.indexOf(closest.id))) setDrag(undefined)
    else putBack()
  }

  function sortWithKeys(event: KeyboardEvent<HTMLDivElement>, id: string, index: number) {
    if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    event.preventDefault()
    moveCard(id, index + (event.key === 'ArrowLeft' ? -1 : 1))
  }

  return <section className="durak-hand" aria-labelledby="own-hand">
    <h2 id="own-hand">Ваша рука</h2>
    {cards.length > 0 ? <>
      <div className="durak-hand-row card-row" ref={row}>
        {orderedIds.map((id, index) => {
          const moved = drag?.id === id ? drag : undefined
          return <div key={id} className="durak-hand-card" data-hand-card={id} data-playable={canPlay(id)}
            data-dragging={!!moved}
            onPointerDown={event => begin(event, id)} onPointerMove={follow}
            onPointerUp={event => end(event, false)} onPointerCancel={event => end(event, true)}
            onLostPointerCapture={event => end(event, true)} onKeyDown={event => sortWithKeys(event, id, index)}
            onClickCapture={event => {
              if (!suppressClick.current || event.detail === 0) return
              suppressClick.current = false
              event.stopPropagation()
            }}>
            <div className="durak-hand-face" style={moved ? {
              transform: 'translate(' + moved.x + 'px, ' + moved.y + 'px) rotate(-5deg)',
            } : undefined}>
              <CardFace card={handById.get(id)!} selected={selected === id} onSelect={() => { if (canPlay(id)) select(id) }} />
            </div>
          </div>
        })}
      </div>
      <p className="field-hint">Свайп вверх — сыграть карту. Перетащите карты, чтобы поменять порядок.</p>
    </> : <p className="muted">У вас нет карт</p>}
  </section>
}
