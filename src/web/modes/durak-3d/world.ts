import * as THREE from 'three'
import type { Card, SeatId, Suit } from '../../../shared/protocol'
import { suitInfo } from '../../game-copy'
import type { CardSpot } from './moves'

export const feltHeight = 1.035
export const cardWidth = .40
const cardHeight = .56
const flat = -Math.PI / 2
const up = new THREE.Vector3(0, 1, 0)
const clubs = 0x214c3d

type Material = THREE.Material
type Geometry = THREE.BufferGeometry
export type Pose = { at: THREE.Vector3; rotation: THREE.Quaternion; size: number }
export type PlayerModel = {
  id: SeatId
  root: THREE.Group
  hand: THREE.Object3D
  marker: THREE.Mesh<Geometry, THREE.MeshBasicMaterial>
  aim: THREE.Vector3
}

function roundedCard(width: number, height: number, radius: number) {
  const x = -width / 2
  const y = -height / 2
  const shape = new THREE.Shape()
  shape.moveTo(x + radius, y)
  shape.lineTo(x + width - radius, y)
  shape.quadraticCurveTo(x + width, y, x + width, y + radius)
  shape.lineTo(x + width, y + height - radius)
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  shape.lineTo(x + radius, y + height)
  shape.quadraticCurveTo(x, y + height, x, y + height - radius)
  shape.lineTo(x, y + radius)
  shape.quadraticCurveTo(x, y, x + radius, y)
  const geometry = new THREE.ShapeGeometry(shape, 4)
  const positions = geometry.attributes.position
  const uv = geometry.attributes.uv
  for (let index = 0; index < positions.count; index++) {
    uv.setXY(index, positions.getX(index) / width + .5, positions.getY(index) / height + .5)
  }
  return geometry
}

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D unavailable')
  draw(ctx)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function seededRandom() {
  let seed = 9137
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function createCardMaterials() {
  const geometry = roundedCard(cardWidth, cardHeight, .032)
  const back = new THREE.MeshBasicMaterial({ map: canvasTexture(256, 360, ctx => {
    ctx.fillStyle = '#ead9ab'
    ctx.fillRect(0, 0, 256, 360)
    ctx.fillStyle = '#652d34'
    ctx.beginPath()
    ctx.roundRect(11, 11, 234, 338, 19)
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.strokeStyle = '#bb80596e'
    ctx.lineWidth = 3
    for (let x = -350; x <= 430; x += 22) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x + 360, 360)
      ctx.moveTo(x + 360, 0)
      ctx.lineTo(x, 360)
      ctx.stroke()
    }
    ctx.restore()
    ctx.strokeStyle = '#e8b675'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(18, 18, 220, 324, 14)
    ctx.stroke()
    ctx.fillStyle = '#632c33'
    ctx.beginPath()
    ctx.arc(128, 180, 41, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#f1cc86'
    ctx.font = '58px Georgia'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('✦', 128, 183)
  }) })
  const faces = new Map<string, THREE.MeshBasicMaterial>()

  function face(card?: { rank?: string; suit: Suit }) {
    if (!card) return back
    const key = (card.rank ?? '') + ':' + card.suit
    const existing = faces.get(key)
    if (existing) return existing
    const material = new THREE.MeshBasicMaterial({ map: canvasTexture(256, 360, ctx => {
      const { symbol, red } = suitInfo[card.suit]
      const paper = ctx.createLinearGradient(0, 0, 256, 360)
      paper.addColorStop(0, '#fff8ec')
      paper.addColorStop(1, '#e8d9ba')
      ctx.fillStyle = paper
      ctx.fillRect(0, 0, 256, 360)
      ctx.strokeStyle = '#b797573f'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.roundRect(10, 10, 236, 340, 14)
      ctx.stroke()
      ctx.fillStyle = red ? '#a7273d' : '#192925'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '112px Georgia, serif'
      ctx.fillText(symbol, 128, 184)
      if (card.rank) {
        function corner() {
          ctx.font = 'bold 42px Georgia, serif'
          ctx.fillText(card!.rank!, 35, 38)
          ctx.font = '30px Georgia, serif'
          ctx.fillText(symbol, 35, 70)
        }
        corner()
        ctx.translate(256, 360)
        ctx.rotate(Math.PI)
        corner()
      }
    }) })
    faces.set(key, material)
    return material
  }

  return {
    mesh(card?: { rank?: string; suit: Suit }) {
      const root = new THREE.Group()
      const front = new THREE.Mesh(geometry, face(card))
      const reverse = new THREE.Mesh(geometry, back)
      front.position.z = .0028
      reverse.position.z = -.0028
      reverse.rotation.y = Math.PI
      root.add(front, reverse)
      return { root, front }
    },
    setFace(mesh: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial>, card?: Card) {
      mesh.material = face(card)
    },
    dispose() {
      geometry.dispose()
      for (const material of [back, ...faces.values()]) {
        material.map?.dispose()
        material.dispose()
      }
    },
  }
}

const colors = [0x38596b, 0x914650, 0x6a7444, 0x526088, 0x9b6838, 0x346d63]
const skins = [0xc98d65, 0xad7153, 0xe9aa80, 0x87523b, 0xd19272, 0xb18160]

export function createWorld(scene: THREE.Scene, seatIds: SeatId[], names: ReadonlyMap<SeatId, string>) {
  const owned = new Set<{ dispose(): void }>()
  const keep = <T extends { dispose(): void }>(item: T): T => { owned.add(item); return item }
  const standard = (color: number, roughness = .72, metalness = 0) =>
    keep(new THREE.MeshStandardMaterial({ color, roughness, metalness }))
  const add = (parent: THREE.Object3D, geometry: Geometry, material: Material,
    x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  const cube = keep(new THREE.BoxGeometry())
  const sphere = keep(new THREE.SphereGeometry(1, 20, 12))
  const cylinder = keep(new THREE.CylinderGeometry(1, 1, 1, 70))
  const limb = keep(new THREE.CapsuleGeometry(1, 2, 4, 12))
  const box = (parent: THREE.Object3D, material: Material, position: number[], size: number[]) => {
    const mesh = add(parent, cube, material, position[0], position[1], position[2])
    mesh.scale.set(size[0], size[1], size[2])
    return mesh
  }
  const oval = (parent: THREE.Object3D, material: Material, position: number[], size: number[]) => {
    const mesh = add(parent, sphere, material, position[0], position[1], position[2])
    mesh.scale.set(size[0], size[1], size[2])
    return mesh
  }
  function link(parent: THREE.Object3D, material: Material, start: number[], end: number[], radius: number, stretch = 1) {
    const a = new THREE.Vector3(start[0], start[1], start[2])
    const b = new THREE.Vector3(end[0], end[1], end[2])
    const middle = a.clone().lerp(b, .5)
    const mesh = add(parent, limb, material, middle.x, middle.y, middle.z)
    mesh.scale.set(radius, a.distanceTo(b) * .32, radius * stretch)
    mesh.quaternion.setFromUnitVectors(up, b.sub(a).normalize())
    return mesh
  }

  scene.background = new THREE.Color(0x171d1d)
  scene.fog = new THREE.Fog(0x171d1d, 7.8, 16)
  scene.add(new THREE.HemisphereLight(0xffebce, 0x6b8985, 2.15))
  const key = new THREE.DirectionalLight(0xffddb4, 2.5)
  key.position.set(-2.2, 5.2, 2.4)
  scene.add(key)
  const fill = new THREE.DirectionalLight(0xb4def7, .85)
  fill.position.set(1, 2.7, -4)
  scene.add(fill)

  const walnut = standard(0x54321f, .52)
  const rim = standard(0x94613c, .46)
  const blackWood = standard(0x352620)
  const brass = standard(0xa4723c, .4, .44)
  const linen = standard(0x4c3b2b)
  const dark = standard(0x2a272b)
  const eyeWhite = standard(0xe4cdb0)
  const iris = standard(0x263230)
  const random = seededRandom()
  const wool = keep(canvasTexture(256, 256, ctx => {
    ctx.fillStyle = '#c9d4c7'
    ctx.fillRect(0, 0, 256, 256)
    for (let dot = 0; dot < 10500; dot++) {
      ctx.fillStyle = dot % 3 ? '#13181218' : '#ffffff45'
      ctx.fillRect(random() * 256, random() * 256, 1 + random() * 2, 1.5)
    }
  }))
  wool.wrapS = wool.wrapT = THREE.RepeatWrapping
  wool.repeat.set(3.2, 3.2)
  const felt = keep(new THREE.MeshStandardMaterial({ color: clubs, map: wool, roughness: .92 }))
  const carpet = standard(0x302721)
  const wall = standard(0x2c3634)
  const panel = standard(0x3e322b)
  const floor = add(scene, cylinder, carpet, 0, -.087, 0)
  floor.scale.set(10, .15, 10)
  const walls = new THREE.Group()
  scene.add(walls)
  for (let side = 0; side < 4; side++) {
    const wallSide = new THREE.Group()
    wallSide.rotation.y = side * Math.PI / 2
    walls.add(wallSide)
    box(wallSide, wall, [0, 2.25, -6.4], [13, 4.5, .15])
    box(wallSide, panel, [0, .54, -6.29], [13, 1.08, .11])
    box(wallSide, rim, [0, 1.08, -6.21], [13, .058, .07])
    for (const x of [-4.6, -2.35, 0, 2.35, 4.6]) {
      box(wallSide, walnut, [x, .55, -6.18], [.024, .97, .035])
    }
    for (const x of [-3.35, 3.35]) {
      box(wallSide, brass, [x, 2.68, -6.25], [.12, .48, .09])
      const glow = keep(new THREE.MeshBasicMaterial({ color: 0xf3be79 }))
      oval(wallSide, glow, [x, 2.98, -6.18], [.09, .18, .07])
    }
  }
  const frame = box(scene, rim, [0, 2.62, -6.24], [2.4, 1.29, .075])
  const picture = keep(new THREE.MeshBasicMaterial({ map: canvasTexture(512, 288, ctx => {
    const background = ctx.createLinearGradient(0, 0, 512, 288)
    background.addColorStop(0, '#211e27')
    background.addColorStop(1, '#4b4e43')
    ctx.fillStyle = background
    ctx.fillRect(0, 0, 512, 288)
    ctx.fillStyle = '#686135'
    ctx.beginPath()
    ctx.moveTo(0, 258)
    ctx.bezierCurveTo(120, 93, 154, 185, 251, 174)
    ctx.bezierCurveTo(393, 70, 453, 198, 512, 142)
    ctx.lineTo(512, 288)
    ctx.lineTo(0, 288)
    ctx.fill()
    ctx.fillStyle = '#c69459'
    ctx.beginPath()
    ctx.arc(363, 95, 29, 0, Math.PI * 2)
    ctx.fill()
  }) }))
  box(scene, picture, [0, 2.62, frame.position.z + .05], [2.24, 1.14, .032])

  const width = 2.28 + .24 * (seatIds.length - 2)
  const depth = 1.68 + .16 * (seatIds.length - 2)
  function tableLayer(material: Material, y: number, height: number, inset: number) {
    const layer = add(scene, cylinder, material, 0, y, 0)
    layer.scale.set(width - inset, height, depth - inset)
    return layer
  }
  const base = add(scene, cylinder, walnut, 0, .48, 0)
  base.scale.set(.55, .91, .55)
  tableLayer(blackWood, .872, .19, -.04)
  tableLayer(rim, .973, .106, 0)
  tableLayer(brass, 1.024, .020, .116)
  const surface = tableLayer(felt, feltHeight - .009, .018, .155)
  const fillet = new THREE.Shape()
  fillet.absellipse(0, 0, width - .27, depth - .27, 0, Math.PI * 2, false, 0)
  const loop = keep(new THREE.BufferGeometry().setFromPoints(fillet.getPoints(128)
    .map(point => new THREE.Vector3(point.x, feltHeight + .002, point.y))))
  scene.add(new THREE.LineLoop(loop, keep(new THREE.LineBasicMaterial({ color: 0xb3a471, transparent: true, opacity: .46 }))))

  const players = new Map<SeatId, PlayerModel>()
  seatIds.forEach((id, index) => {
    const angle = index * Math.PI * 2 / seatIds.length
    const root = new THREE.Group()
    root.position.set(Math.sin(angle) * (width + .52), 0, Math.cos(angle) * (depth + .57))
    root.rotation.y = Math.atan2(-root.position.x, -root.position.z)
    scene.add(root)
    const chair = new THREE.Group()
    root.add(chair)
    box(chair, walnut, [0, .62, -.08], [.73, .115, .65])
    box(chair, linen, [0, .68, -.045], [.66, .076, .57])
    for (const side of [-1, 1]) {
      for (const z of [-.35, .22]) box(chair, walnut, [side * .28, .31, z], [.077, .62, .076])
      box(chair, rim, [side * .31, 1.00, -.38], [.079, .85, .09])
    }
    box(chair, walnut, [0, 1.32, -.38], [.68, .15, .12])
    const marker = add(root, keep(new THREE.RingGeometry(.235, .26, 48)),
      keep(new THREE.MeshBasicMaterial({ color: 0xe5b86b, transparent: true, opacity: 0, side: THREE.DoubleSide })),
      0, feltHeight + .006, .70) as PlayerModel['marker']
    marker.rotation.x = flat
    const hand = new THREE.Object3D()
    hand.position.set(0, 1.36, .44)
    root.add(hand)
    players.set(id, { id, root, hand, marker, aim: root.localToWorld(new THREE.Vector3(0, 1.58, .12)) })
    if (index === 0) return

    const jacket = standard(colors[index % colors.length])
    const trim = standard(0xe1b178, .60)
    const skin = standard(skins[index % skins.length], .68)
    const hair = standard(index % 3 ? 0x392b24 : 0x765339)
    const body = new THREE.Group()
    root.add(body)
    oval(body, dark, [0, .78, .02], [.29, .18, .27])
    oval(body, jacket, [0, 1.14, -.068], [.32, .39, .205])
    oval(body, jacket, [0, 1.33, -.04], [.38, .20, .195])
    oval(body, trim, [0, 1.44, .117], [.095, .092, .035])
    oval(body, skin, [0, 1.51, -.004], [.114, .14, .109])
    oval(body, skin, [0, 1.70, .0], [.179, .22, .155])
    oval(body, hair, [0, 1.806, -.044], [.184, .128, .148])
    oval(body, hair, [-.122, 1.755, -.048], [.055, .143, .10])
    oval(body, hair, [.13, 1.755, -.05], [.05, .13, .095])
    for (const side of [-1, 1]) {
      oval(body, skin, [side * .17, 1.688, -.01], [.039, .059, .037])
      oval(body, eyeWhite, [side * .060, 1.722, .144], [.040, .014, .014])
      oval(body, iris, [side * .057, 1.721, .157], [.015, .012, .008])
      oval(body, hair, [side * .064, 1.751, .148], [.043, .008, .008]).rotation.z = side * .06
      link(body, dark, [side * .17, .78, .06], [side * .215, .72, .45], .103)
      link(body, dark, [side * .215, .72, .45], [side * .227, .11, .45], .078)
      oval(body, blackWood, [side * .23, .065, .54], [.095, .065, .158])
      link(body, jacket, [side * .297, 1.28, 0], [side * .36, 1.10, .27], .111)
      link(body, jacket, [side * .36, 1.10, .27], [side * .14, 1.24, .45], .078)
      oval(body, skin, [side * .128, 1.26, .469], [.071, .047, .065])
    }
    oval(body, skin, [0, 1.681, .154], [.033, .045, .031])
    oval(body, hair, [0, 1.623, .145], [.047, .008, .009])
    const material = keep(new THREE.SpriteMaterial({ map: keep(canvasTexture(320, 82, ctx => {
      ctx.fillStyle = '#172921ed'
      ctx.strokeStyle = '#c9a46cba'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.roundRect(2, 2, 316, 78, 20)
      ctx.fill()
      ctx.stroke()
      ctx.font = '600 35px system-ui, sans-serif'
      ctx.fillStyle = '#fbe9c8'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const name = names.get(id) ?? 'Игрок'
      const text = [...name]
      const size = text.length
      while (text.length > 1 && ctx.measureText(text.join('') + '…').width > 285) text.pop()
      ctx.fillText(text.length === size ? name : text.join('') + '…', 160, 43)
    })), depthWrite: false }))
    const label = new THREE.Sprite(material)
    label.position.set(0, 2.035, .02)
    label.scale.set(.73, .187, 1)
    root.add(label)
  })

  const camera = new THREE.PerspectiveCamera(54, 1, .035, 28)
  camera.position.set(0, 1.97, depth + .58)
  scene.add(camera)
  const sleeves = standard(0x3c554c)
  const ownSkin = standard(0xcd966b)
  for (const side of [-1, 1]) {
    link(camera, sleeves, [side * .57, -.61, -.49], [side * .29, -.397, -.86], .074)
    oval(camera, ownSkin, [side * .262, -.378, -.905], [.061, .041, .080])
  }

  function resizeCamera(aspect: number) {
    camera.aspect = aspect
    camera.fov = aspect < 1 ? 64 : 53
    camera.updateProjectionMatrix()
  }

  function pose(spot: CardSpot): Pose {
    const at = new THREE.Vector3()
    const rotation = new THREE.Quaternion()
    let size = 1
    switch (spot.zone) {
      case 'hand': {
        const offset = spot.index - (spot.count - 1) / 2
        if (spot.seatId === seatIds[0]) {
          const distance = .95
          const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * distance
          const halfWidth = halfHeight * camera.aspect
          size = Math.min(.48, halfWidth * 1.70 / cardWidth)
          const step = Math.min(.121, Math.max(.021, (halfWidth * 1.72 - cardWidth * size) / Math.max(1, spot.count - 1)))
          const fan = offset / Math.max(4, spot.count - 1)
          at.set(offset * step, -halfHeight * .624 - Math.abs(fan) * .045, -distance + spot.index * .002)
          rotation.setFromEuler(new THREE.Euler(-.08, 0, -fan * .38))
          camera.localToWorld(at)
          rotation.premultiply(camera.quaternion)
        } else {
          const player = players.get(spot.seatId)!
          const fan = offset / Math.max(4, spot.count - 1)
          at.set(-offset * Math.min(.095, .54 / Math.max(1, spot.count - 1)), -.018 - Math.abs(fan) * .06,
            .034 + spot.index * .008)
          player.hand.localToWorld(at)
          rotation.setFromEuler(new THREE.Euler(.13, Math.PI, -fan * .35))
          rotation.premultiply(player.root.quaternion)
          size = .66
        }
        break
      }
      case 'table': {
        const row = Math.floor(spot.index / 3)
        const column = spot.index % 3
        at.set((column - 1) * .57 + (spot.cover ? .105 : 0),
          feltHeight + .021 + (spot.cover ? .013 : 0), -.49 + row * .62 + (spot.cover ? .13 : 0))
        rotation.setFromEuler(new THREE.Euler(flat, 0, spot.cover ? -.12 : .035 - column * .034))
        break
      }
      case 'deck':
      case 'discard': {
        const deck = spot.zone === 'deck'
        const narrow = camera.aspect < .85
        const spread = narrow ? .73 : Math.min(1.34, width * .57)
        at.set((deck ? -1 : 1) * spread, feltHeight + .016 + Math.min(13, spot.index) * .012,
          narrow ? -.93 : -.27)
        rotation.setFromEuler(new THREE.Euler(Math.PI / 2, 0, deck ? .14 : -.19))
        size = .96
        break
      }
    }
    return { at, rotation, size }
  }

  return { camera, resizeCamera, pose, players, surface, dispose: () => { owned.forEach(item => item.dispose()) } }
}
