import { randomBytes, randomUUID } from 'node:crypto';
import { MODES } from '../shared/protocol.ts';
import type {
  ActionOption, CommandError, CommandResult, GameCommand, Mode, PlayerView, RoomEntry, RoomView, SeatId,
} from '../shared/protocol.ts';
import type { Random } from './games/cards.ts';
import { InvalidAction } from './games/game.ts';
import { gameFor } from './games/index.ts';
import { newSession, sessionHash } from './session.ts';
import type { Room, RoomStore, Seat } from './store.ts';

export class RoomError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function playerName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || [...name].length > 40 || /[\p{Cc}]/u.test(name)) {
    throw new RoomError(400, 'invalid_name', 'Введите имя длиной от 1 до 40 символов');
  }
  return name;
}

function roomCodeFormat(code: string): boolean {
  return /^[\da-f]{16}$/.test(code);
}

function commandShape(input: unknown): input is GameCommand {
  if (typeof input !== 'object' || input === null) return false;
  const { commandId, expectedRevision, action } = input as Partial<GameCommand>;
  return typeof commandId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(commandId)
    && typeof expectedRevision === 'number' && Number.isSafeInteger(expectedRevision) && expectedRevision >= 0
    && typeof action === 'object' && action !== null && typeof action.type === 'string';
}

type ConnectedSeats = ReadonlySet<SeatId>;

export class Rooms {
  constructor(private readonly store: RoomStore, private readonly random: Random) {}

  create(input: { name?: unknown; mode?: unknown; capacity?: unknown }, token = newSession()) {
    const name = playerName(input.name);
    const mode = MODES.find(mode => mode === input.mode);
    const capacity = input.capacity;
    if (!mode) throw new RoomError(400, 'invalid_mode', 'Выберите игровой режим');
    if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 2 || capacity > 6) {
      throw new RoomError(400, 'invalid_capacity', 'Выберите от 2 до 6 мест');
    }

    return this.store.atomic(() => {
      const code = this.insertRoom(mode, capacity);
      this.store.insertSeat(code, { id: randomUUID(), position: 0, name }, sessionHash(token));
      return { code, token };
    });
  }

  private insertRoom(mode: Mode, capacity: number): string {
    while (true) {
      const code = randomBytes(8).toString('hex');
      if (this.store.insertRoom(code, mode, capacity)) return code;
    }
  }

  join(code: string, input: { name?: unknown }, token = newSession()) {
    return this.store.atomic(() => {
      const room = this.getRoom(code);
      const hash = sessionHash(token);
      if (this.store.seatForSession(code, hash)) return { token, joined: false };
      if (room.locked) throw new RoomError(409, 'room_started', 'Партия уже началась');
      const position = this.store.seats(code).length;
      if (position >= room.capacity) throw new RoomError(409, 'room_full', 'Комната заполнена');
      this.store.insertSeat(code, { id: randomUUID(), position, name: playerName(input.name) }, hash);
      this.store.writeRoom({ ...room, revision: room.revision + 1 });
      return { token, joined: true };
    });
  }

  private getRoom(code: string): Room {
    const room = roomCodeFormat(code) ? this.store.room(code) : undefined;
    if (!room) throw new RoomError(404, 'room_not_found', 'Комната не найдена');
    return room;
  }

  authorize(code: unknown, token: string | undefined): SeatId | undefined {
    if (!token || typeof code !== 'string' || !roomCodeFormat(code)) return;
    return this.store.seatForSession(code, sessionHash(token))?.id;
  }

  entry(code: string, token: string | undefined, connected: ConnectedSeats): RoomEntry {
    const room = this.getRoom(code);
    const seats = this.store.seats(code);
    const seatId = this.authorize(code, token) ?? null;
    const roomView = this.roomView(room, seats, connected, seatId !== null);
    return {
      room: roomView,
      invitePath: '/room/' + code,
      seatId,
      view: seatId ? this.playerView(room, roomView, seatId, connected) : null,
    };
  }

  views(code: string, connected: ConnectedSeats): Map<SeatId, PlayerView> {
    const room = this.getRoom(code);
    const seats = this.store.seats(code);
    const roomView = this.roomView(room, seats, connected, true);
    return new Map(seats.filter(seat => connected.has(seat.id))
      .map(seat => [seat.id, this.playerView(room, roomView, seat.id, connected)]));
  }

  private roomView(room: Room, seats: Seat[], connected: ConnectedSeats, isMember: boolean): RoomView {
    return {
      code: room.code,
      mode: room.mode,
      capacity: room.capacity,
      occupiedSeats: seats.length,
      hostSeatId: seats[0].id,
      status: room.status,
      revision: room.revision,
      locked: room.locked,
      players: isMember ? seats.map(seat => ({
        seatId: seat.id, name: seat.name, connected: connected.has(seat.id),
      })) : [],
    };
  }

  private playerView(room: Room, roomView: RoomView, seatId: SeatId, connected: ConnectedSeats): PlayerView {
    const game = room.game === null ? null : gameFor(room.mode).viewFor(room.game, seatId);
    const actions: ActionOption[] = [...(game?.actions ?? [])];
    if (seatId === roomView.hostSeatId) {
      if (room.status === 'lobby' && roomView.occupiedSeats >= 2) actions.push({ type: 'room.start' });
      if (room.status === 'finished') actions.push({ type: 'room.rematch' });
    }
    const next = game?.turnSeatId;
    return { room: roomView, seatId, game, actions, waitingForSeatId: next && !connected.has(next) ? next : null };
  }

  command(code: string, seatId: SeatId, input: unknown): { result: CommandResult; changed: boolean; resync?: boolean } {
    return this.store.atomic(() => {
      const room = this.getRoom(code);
      if (!commandShape(input)) {
        return { result: { ok: false, error: 'invalid_command', revision: room.revision }, changed: false };
      }

      const cached = this.store.commandResult(code, seatId, input.commandId);
      if (cached) return { result: cached, changed: false, resync: true };

      const seats = this.store.seats(code);
      const error = input.expectedRevision === room.revision
        ? this.transition(room, seats, seatId, input.action)
        : 'stale_revision';
      if (!error) {
        room.revision++;
        this.store.writeRoom(room);
      }
      const result: CommandResult = error
        ? { ok: false, revision: room.revision, error }
        : { ok: true, revision: room.revision };
      this.store.saveCommand(code, seatId, input.commandId, result);
      return { result, changed: !error, resync: error === 'stale_revision' };
    });
  }

  private transition(room: Room, seats: Seat[], seatId: SeatId, action: GameCommand['action']): CommandError | undefined {
    if (action.type === 'room.start' || action.type === 'room.rematch') {
      if (seats[0].id !== seatId) return 'host_only';
      if (action.type === 'room.rematch') {
        if (room.status !== 'finished') return 'invalid_phase';
        room.status = 'lobby';
        room.game = null;
        return;
      }
      if (room.status !== 'lobby') return 'invalid_phase';
      if (seats.length < 2) return 'need_players';
      room.game = gameFor(room.mode).start(seats.map(seat => seat.id), this.random);
      room.status = room.game.result ? 'finished' : 'playing';
      room.locked = true;
      return;
    }

    if (room.status !== 'playing' || room.game === null) return 'invalid_phase';
    try {
      room.game = gameFor(room.mode).apply(room.game, seatId, action, this.random);
    } catch (error) {
      if (error instanceof InvalidAction) return 'invalid_action';
      throw error;
    }
    if (room.game.result) room.status = 'finished';
  }
}
