import { useEffect, useRef, useState, type FormEvent } from 'react'
import { MODES, type Mode, type PlayerView, type RoomEntry, type RoomView } from '../shared/protocol'
import { CardFace } from './cards'
import { createRoom, enterRoom, errorMessage, openRoom, useRoomSocket } from './client'
import { gameCopy } from './game-copy'
import { Rules, Seats } from './room-info'
import { Table } from './table'

const capacities = [2, 3, 4, 5, 6]

function NameField() {
  return <div className="field">
    <label htmlFor="guest-name">Ваше имя</label>
    <input id="guest-name" name="name" placeholder="Например, Анна" required maxLength={40} autoComplete="nickname" />
  </div>
}

export function Landing() {
  const [mode, setMode] = useState<Mode>('chests')
  const [capacity, setCapacity] = useState(4)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    if (!name) return setError('Введите имя')
    setBusy(true)
    setError('')
    try {
      const room = await createRoom({ name, mode, capacity })
      window.location.assign(room.invitePath)
    } catch (failure) {
      setError(errorMessage(failure))
      setBusy(false)
    }
  }

  return <main className="landing">
    <section className="intro">
      <h1>Карты на стол, <em>друзей в игру.</em></h1>
      <p>Выберите игру, отправьте друзьям ссылку и садитесь за один стол.</p>
      <div className="card-fan" aria-hidden="true">
        <CardFace card={{ rank: 'Q', suit: 'spades' }} />
        <CardFace card={{ rank: 'K', suit: 'hearts' }} />
        <CardFace card={{ rank: 'A', suit: 'clubs' }} />
      </div>
    </section>
    <section className="panel form-panel" aria-labelledby="create-title">
      <h2 id="create-title">Новая комната</h2>
      <form className="form-grid" onSubmit={submit}>
        <fieldset disabled={busy}>
          <legend>Игра</legend>
          <div className="game-options">
            {MODES.map(value => {
              const details = gameCopy[value]
              return <label className="game-option" key={value}>
                <input type="radio" name="mode" value={value} checked={value === mode}
                  aria-labelledby={`game-${value}`} onChange={() => setMode(value)} />
                <span className="game-option-body">
                  <span className="game-icon" aria-hidden="true">{details.icon}</span>
                  <span className="game-option-name" id={`game-${value}`}>{details.name}</span>
                  <span className="game-caption">{details.tagline}</span>
                </span>
              </label>
            })}
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Количество мест</legend>
          <div className="capacity-options">
            {capacities.map(value => <label className="capacity-option" key={value}>
              <input type="radio" name="capacity" value={value} checked={value === capacity} onChange={() => setCapacity(value)} />
              <span>{value}</span>
            </label>)}
          </div>
        </fieldset>
        <NameField />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button button--primary" disabled={busy}>{busy ? 'Создаём комнату…' : 'Создать комнату'}</button>
      </form>
    </section>
  </main>
}

function JoinRoom({ entry, onJoined }: { entry: RoomEntry; onJoined: (entry: RoomEntry) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { room } = entry

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    if (!name) return setError('Введите имя')
    setBusy(true)
    setError('')
    try {
      onJoined(await enterRoom(room.code, { name }))
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  return <main className="panel room-panel route-message">
    <p className="muted">Приглашение в игру</p>
    <h1>{gameCopy[room.mode].name}</h1>
    {room.locked ? <p role="alert" className="error">Партия уже началась</p>
      : <form className="form-grid" onSubmit={submit}>
        <NameField />
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button button--primary" disabled={busy}>{busy ? 'Входим…' : 'Войти в комнату'}</button>
      </form>}
  </main>
}

function Invite({ invitePath }: { invitePath: string }) {
  const url = new URL(invitePath, window.location.origin).href
  const inputRef = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Ссылка скопирована')
    } catch {
      inputRef.current?.focus()
      inputRef.current?.select()
      setNotice('Ссылка выделена. Скопируйте её вручную.')
    }
  }

  return <div className="field">
    <label htmlFor="room-invite">Ссылка для друзей</label>
    <div className="invite-row">
      <input id="room-invite" ref={inputRef} value={url} readOnly onFocus={event => event.currentTarget.select()} />
      <button type="button" className="button" onClick={copy}>Скопировать</button>
    </div>
    {notice && <p className="field-hint" role="status">{notice}</p>}
  </div>
}

function RoomHeading({ room, connection }: { room: RoomView; connection: ReturnType<typeof useRoomSocket>['connection'] }) {
  const lobby = room.status === 'lobby'
  const status = connection === 'online' ? 'В сети' : connection === 'connecting' ? 'Подключение…' : 'Связь потеряна'
  return <div className="room-head">
    <div>
      <p className="muted">{lobby ? gameCopy[room.mode].name : 'Игровой стол'}</p>
      <h1>{lobby ? 'Лобби' : gameCopy[room.mode].name}</h1>
    </div>
    <span className="status" role="status" data-online={connection === 'online'}>{status}</span>
  </div>
}

function RoomSession({ initial, invitePath }: { initial: PlayerView; invitePath: string }) {
  const { view, connection, pending, error, send, reconnect } = useRoomSocket(initial)
  const { room } = view
  const unavailable = connection !== 'online' || pending
  const isHost = view.seatId === room.hostSeatId
  const playingDurak = room.status !== 'lobby' && view.game?.table.mode === 'durak'
  const feedback = <>
    {error && <p className="error room-feedback" role="alert">{error}</p>}
    {connection === 'offline' && <div className="room-feedback">
      <button type="button" className="button" onClick={reconnect}>Подключиться снова</button>
    </div>}
  </>
  return <main>
    <RoomHeading room={room} connection={connection} />
    {!playingDurak && feedback}
    {room.status === 'lobby' ? <div className="room-layout">
      <section className="panel room-panel" aria-labelledby="lobby-players">
        <h2 id="lobby-players">За столом {room.occupiedSeats} из {room.capacity}</h2>
        <Seats view={view} />
        {isHost ? <>
          {room.occupiedSeats < 2 && <p className="field-hint">Для начала партии нужен ещё один игрок.</p>}
          <button type="button" className="button button--primary"
            disabled={unavailable || !view.actions.some(option => option.type === 'room.start')}
            onClick={() => void send({ type: 'room.start' })}>Начать партию</button>
        </> : <p className="field-hint">Ожидаем, когда создатель начнёт партию.</p>}
      </section>
      <aside className="panel room-panel">
        <Invite invitePath={invitePath} />
        <Rules mode={room.mode} />
      </aside>
    </div> : view.game && <Table view={view} game={view.game} unavailable={unavailable} send={send} />}
    {playingDurak && feedback}
  </main>
}

export function RoomRoute({ code }: { code: string }) {
  const [entry, setEntry] = useState<RoomEntry>()
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void openRoom(code, controller.signal).then(setEntry).catch(failure => {
      if (!controller.signal.aborted) setError(errorMessage(failure))
    })
    return () => controller.abort()
  }, [code])

  if (error) return <RouteMessage message={error} />
  if (!entry) return <main className="panel room-panel route-message" role="status">Открываем комнату…</main>
  if (!entry.view) return <JoinRoom entry={entry} onJoined={setEntry} />
  return <RoomSession initial={entry.view} invitePath={entry.invitePath} />
}

export function RouteMessage({ message }: { message: string }) {
  return <main className="panel room-panel route-message">
    <p className="error" role="alert">{message}</p>
    <a href="/">На главную</a>
  </main>
}
