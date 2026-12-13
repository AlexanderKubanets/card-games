import * as THREE from 'three'
import type { Card, SeatId, Suit } from '../../../shared/protocol'
import { discardCount, planMoves, type CardMove, type SceneCard, type TableFrame } from './moves'
import { createCardMaterials, createWorld, type Pose } from './world'

type Pointer = { x: number; y: number }
type CardMesh = ReturnType<ReturnType<typeof createCardMaterials>['mesh']>
type Track = { card?: SceneCard; moves: CardMove[] }
type Drag = { key: string; plane: THREE.Plane; offset: THREE.Vector3; pose: Pose; released: boolean }

const ease = (value: number) => value * value * (3 - 2 * value)
const forward = new THREE.Vector3()
const hit = new THREE.Vector3()

export function createTableRenderer(container: HTMLDivElement, initial: TableFrame,
  names: ReadonlyMap<SeatId, string>, failed: () => void) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { antialias: true, alpha: false })
  if (!context) throw new Error('WebGL 2 unavailable')
  const renderer = new THREE.WebGLRenderer({ canvas, context })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.17
  canvas.setAttribute('aria-hidden', 'true')

  const scene = new THREE.Scene()
  const world = createWorld(scene, initial.seats, names)
  const cards = createCardMaterials()
  container.append(canvas)
  const meshes = new Map<string, CardMesh>()
  const stock: CardMesh[] = []
  const discards: CardMesh[] = []
  for (let index = 0; index < 14; index++) {
    const draw = cards.mesh()
    const discard = cards.mesh()
    scene.add(draw.root, discard.root)
    stock.push(draw)
    discards.push(discard)
  }
  let trump: { piece: CardMesh; key: string } | undefined
  let displayed: TableFrame | null = null
  let timeline = new Map<string, Track>()
  const queue: TableFrame[] = []
  let job = { time: 0, length: 0, dealt: [] as number[], swept: [] as number[] }
  let drag: Drag | undefined
  let drop: { key: string; pose: Pose; zone: 'play' | 'sort'; revision: number } | undefined
  let returning: { key: string; pose: Pose; time: number } | undefined
  let selected: string | undefined
  let highlighted: SeatId | null = null
  const pointerRay = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const preference = matchMedia('(prefers-reduced-motion: reduce)')
  let yaw = 0
  let pitch = -.31
  let aimYaw = yaw
  let aimPitch = pitch
  let lastTime = performance.now()
  let raf = 0
  let pendingRender = true
  let disposed = false

  function resize() {
    const width = Math.max(1, container.clientWidth)
    const height = Math.max(1, container.clientHeight)
    world.resizeCamera(width / height)
    renderer.setSize(width, height, false)
    pendingRender = true
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  const onLost = (event: Event) => {
    event.preventDefault()
    failed()
  }
  canvas.addEventListener('webglcontextlost', onLost)

  function pointAt(point: Pointer) {
    const bounds = canvas.getBoundingClientRect()
    ndc.set(((point.x - bounds.left) / bounds.width) * 2 - 1, 1 - ((point.y - bounds.top) / bounds.height) * 2)
    pointerRay.setFromCamera(ndc, world.camera)
  }

  function begin(frame: TableFrame, time: number) {
    const previous = displayed
    displayed = frame
    const { cards: visible, moves } = planMoves(previous, frame)
    const tracks = new Map<string, Track>(visible.map(card => [card.key, { card, moves: [] }]))
    const allowed = preference.matches ? [] : moves
    for (const move of allowed) {
      const current = tracks.get(move.key)
      if (current) current.moves.push(move)
      else tracks.set(move.key, { moves: [move] })
    }

    for (const [key, piece] of meshes) {
      if (tracks.has(key)) continue
      piece.root.removeFromParent()
      meshes.delete(key)
    }
    for (const [key, track] of tracks) {
      if (meshes.has(key)) continue
      const initialFace = track.card?.card ?? track.moves[0]?.card
      const piece = cards.mesh(initialFace)
      piece.root.userData.cardKey = key
      scene.add(piece.root)
      meshes.set(key, piece)
    }
    if (drop && frame.revision >= drop.revision &&
      !allowed.some(move => move.key === drop?.key && move.kind === drop.zone)) {
      if (drop.zone === 'sort' && !preference.matches) returning = { key: drop.key, pose: drop.pose, time }
      drop = undefined
      if (drag?.released) drag = undefined
    }

    timeline = tracks
    job = {
      time,
      length: Math.max(0, ...allowed.map(move => move.start + move.duration)),
      dealt: allowed.filter(move => move.kind === 'draw').map(move => move.start),
      swept: allowed.filter(move => move.kind === 'discard').map(move => move.start + move.duration),
    }
    container.dataset.moving = String(job.length !== 0 || queue.length !== 0)
    container.dataset.animation = [...new Set(allowed.map(move => move.kind))].join(' ')
    const revealed = frame.table.trumpCard ?? frame.table.shownTrump
    const trumpKey = frame.table.deckSize > 0 && revealed ? revealed.id : frame.table.trump
    if (trump?.key !== trumpKey) {
      trump?.piece.root.removeFromParent()
      const piece = cards.mesh(frame.table.deckSize > 0 && revealed ? revealed : { suit: frame.table.trump })
      scene.add(piece.root)
      trump = { piece, key: trumpKey }
    }
    pendingRender = true
  }

  function copyPose(pose: Pose): Pose {
    return { at: pose.at.clone(), rotation: pose.rotation.clone(), size: pose.size }
  }

  function apply(piece: CardMesh, pose: Pose, card?: Card) {
    piece.root.visible = true
    piece.root.position.copy(pose.at)
    piece.root.quaternion.copy(pose.rotation)
    piece.root.scale.setScalar(pose.size)
    cards.setFace(piece.front, card)
  }

  function travel(scenePose: Pose, destination: Pose, amount: number, arc: number) {
    const progress = ease(amount)
    const from = copyPose(scenePose)
    from.at.lerp(destination.at, progress)
    from.at.y += Math.sin(Math.PI * amount) * arc
    from.rotation.slerp(destination.rotation, progress)
    from.size = THREE.MathUtils.lerp(from.size, destination.size, progress)
    return from
  }

  function render(time: number) {
    if (!displayed) return
    const elapsed = preference.matches ? job.length : time - job.time
    const movesStillInPlay = elapsed < job.length
    if (!movesStillInPlay && drop && displayed.revision >= drop.revision) {
      if (drag?.released) drag = undefined
      drop = undefined
    }
    for (const [key, track] of timeline) {
      const piece = meshes.get(key)!
      const movement = track.moves.find(move => elapsed < move.start + move.duration)
      if (movement) {
        if (movement.kind === 'draw' && elapsed < movement.start) {
          piece.root.visible = false
          continue
        }
        const amount = THREE.MathUtils.clamp((elapsed - movement.start) / movement.duration, 0, 1)
        const source = drop?.key === key && drop.zone === movement.kind && drop.revision === displayed.revision
          ? drop.pose : world.pose(movement.from)
        const destination = world.pose(movement.to)
        const arc = movement.kind === 'sort' ? .022 : movement.kind === 'discard' ? .13 : .34
        apply(piece, travel(source, destination, amount, arc), movement.card)
        continue
      }
      const final = track.card
      if (!final) {
        piece.root.visible = false
        continue
      }
      let pose = world.pose(final.spot)
      if (returning?.key === key) {
        const amount = Math.min(1, (time - returning.time) / 190)
        pose = travel(returning.pose, pose, amount, .035)
      }
      if (drag?.key === key && !track.moves.some(move => move.kind === 'play')) pose = drag.pose
      else if (key === selected && final.spot.zone === 'hand') {
        pose.at.add(new THREE.Vector3(0, .068, .025).applyQuaternion(world.camera.quaternion))
      }
      apply(piece, pose, final.card)
    }
    if (!movesStillInPlay && !queue.length) {
      if (container.dataset.moving === 'true') container.dataset.moving = 'false'
    }

    const deckCount = displayed.table.deckSize + job.dealt.filter(start => elapsed < start).length
    const discarded = discardCount(displayed) - job.swept.filter(end => elapsed < end).length
    for (const [index, piece] of stock.entries()) {
      piece.root.visible = index < deckCount
      if (piece.root.visible) {
        const pose = world.pose({ zone: 'deck', index })
        piece.root.position.copy(pose.at)
        piece.root.quaternion.copy(pose.rotation)
      }
    }
    for (const [index, piece] of discards.entries()) {
      piece.root.visible = index < discarded
      if (piece.root.visible) {
        const pose = world.pose({ zone: 'discard', index })
        piece.root.position.copy(pose.at)
        piece.root.quaternion.copy(pose.rotation)
      }
    }
    if (trump) {
      const pose = world.pose({ zone: 'deck', index: 0 })
      const offset = world.camera.aspect < .85 ? -.105 : -.25
      trump.piece.root.position.copy(pose.at)
        .add(new THREE.Vector3(deckCount > 0 ? offset : 0, -.008, deckCount > 0 ? .22 : 0))
      trump.piece.root.rotation.set(-Math.PI / 2, 0, -.52)
    }
    for (const [id, player] of world.players) player.marker.material.opacity = id === highlighted ? .86 : 0
    renderer.render(scene, world.camera)
  }

  function tick(time: number) {
    if (disposed) return
    const dt = time - lastTime
    lastTime = time
    if (queue.length && (preference.matches || time - job.time >= job.length)) begin(queue.shift()!, time)
    const looking = Math.abs(yaw - aimYaw) + Math.abs(pitch - aimPitch) > .0007
    if (looking) {
      const blend = preference.matches ? 1 : 1 - Math.exp(-dt / 75)
      yaw = THREE.MathUtils.lerp(yaw, aimYaw, blend)
      pitch = THREE.MathUtils.lerp(pitch, aimPitch, blend)
    }
    world.camera.rotation.set(pitch, yaw, 0, 'YXZ')
    world.camera.updateMatrixWorld()
    if (returning && time - returning.time >= 190) {
      returning = undefined
      pendingRender = true
    }
    if (pendingRender || looking || time - job.time < job.length || container.dataset.moving === 'true' || returning) {
      render(time)
      pendingRender = false
    }
    raf = requestAnimationFrame(tick)
  }
  begin(initial, performance.now())
  raf = requestAnimationFrame(tick)

  return {
    update(frame: TableFrame, turn: SeatId | null) {
      if (highlighted !== turn) {
        highlighted = turn
        pendingRender = true
      }
      const newest = queue.at(-1) ?? displayed!
      if (newest.revision === frame.revision && newest.hand.every((card, index) => card.id === frame.hand[index]?.id)
        && newest.hand.length === frame.hand.length) return
      if (newest.revision === frame.revision && queue.length) queue[queue.length - 1] = frame
      else queue.push(frame)
      container.dataset.moving = 'true'
    },
    select(key?: string) {
      selected = key
      pendingRender = true
    },
    turn(dx: number, dy: number) {
      aimYaw = THREE.MathUtils.clamp(aimYaw + dx, -1.60, 1.60)
      aimPitch = THREE.MathUtils.clamp(aimPitch + dy, -.59, .36)
    },
    focus(id?: SeatId) {
      const player = id ? world.players.get(id) : undefined
      if (!player) {
        aimYaw = 0
        aimPitch = -.31
        return
      }
      const direction = player.aim.clone().sub(world.camera.position)
      aimYaw = Math.atan2(-direction.x, -direction.z)
      aimPitch = Math.atan2(direction.y, Math.hypot(direction.x, direction.z))
    },
    pick(point: Pointer, exclude?: string) {
      pointAt(point)
      const targets = [...timeline].flatMap(([key, track]) => {
        const piece = meshes.get(key)
        const spot = track.card?.spot
        return key !== exclude && piece?.root.visible && spot?.zone === 'hand' && spot.seatId === displayed?.seatId
          ? [piece.front] : []
      })
      const result = pointerRay.intersectObjects(targets, false)[0]
      return result?.object.parent?.userData.cardKey as string | undefined
    },
    overTable(point: Pointer) {
      pointAt(point)
      return pointerRay.intersectObject(world.surface, false).length > 0
    },
    dragCard(key: string, start: Pointer, point: Pointer) {
      if (drag?.released) return
      const piece = meshes.get(key)
      if (!piece) return
      if (drag?.key !== key) {
        const pose = { at: piece.root.position.clone(), rotation: piece.root.quaternion.clone(), size: piece.root.scale.x }
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(world.camera.getWorldDirection(forward), pose.at)
        pointAt(start)
        if (!pointerRay.ray.intersectPlane(plane, hit)) return
        drag = { key, plane, offset: pose.at.clone().sub(hit), pose, released: false }
      }
      pointAt(point)
      if (pointerRay.ray.intersectPlane(drag.plane, hit)) drag.pose.at.copy(hit).add(drag.offset)
      pendingRender = true
    },
    release(zone: 'play' | 'sort', revision: number) {
      if (!drag) return
      drop = { key: drag.key, pose: copyPose(drag.pose), zone, revision }
      drag.released = true
    },
    cancel() {
      if (!drag) return
      if (!preference.matches) returning = { key: drag.key, pose: copyPose(drag.pose), time: performance.now() }
      drag = undefined
      drop = undefined
      pendingRender = true
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(raf)
      observer.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost)
      world.dispose()
      cards.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
