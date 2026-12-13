import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import type { CommandResult, Mode, RoomStatus, SeatId } from '../shared/protocol.ts';
import type { GameState } from './games/game.ts';

interface RoomRow {
  code: string;
  mode: Mode;
  capacity: number;
  status: RoomStatus;
  revision: number;
  locked: number;
  game_state: string | null;
}

export interface Room extends Omit<RoomRow, 'locked' | 'game_state'> {
  locked: boolean;
  game: GameState | null;
}

export interface Seat {
  id: SeatId;
  position: number;
  name: string;
}

export class RoomStore {
  private readonly db: Database.Database;

  constructor(path: string) {
    this.db = new Database(path);
    try {
      this.db.pragma('foreign_keys = ON');
      this.db.pragma('journal_mode = WAL');
      this.db.pragma('synchronous = FULL');
      this.atomic(() => {
        const version = this.db.pragma('user_version', { simple: true });
        if (version === 0) {
          this.db.exec(readFileSync(new URL('./migrations/001-initial.sql', import.meta.url), 'utf8'));
        } else if (version !== 1) {
          throw new Error(`Unsupported SQLite schema version: ${version}`);
        }
      });
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  atomic<T>(work: () => T): T {
    return this.db.transaction(work).immediate();
  }

  room(code: string): Room | undefined {
    const row = this.db.prepare<[string], RoomRow>('SELECT * FROM rooms WHERE code = ?').get(code);
    if (!row) return;
    const { game_state, locked, ...room } = row;
    return { ...room, locked: locked === 1, game: game_state === null ? null : JSON.parse(game_state) };
  }

  insertRoom(code: string, mode: Mode, capacity: number) {
    return this.db.prepare('INSERT INTO rooms (code, mode, capacity) VALUES (?, ?, ?) ON CONFLICT(code) DO NOTHING')
      .run(code, mode, capacity).changes === 1;
  }

  seats(code: string): Seat[] {
    return this.db.prepare<[string], Seat>('SELECT id, position, name FROM seats WHERE room_code = ? ORDER BY position')
      .all(code);
  }

  seatForSession(code: string, hash: string): Seat | undefined {
    return this.db.prepare<[string, string], Seat>(
      'SELECT id, position, name FROM seats WHERE room_code = ? AND session_hash = ?',
    ).get(code, hash);
  }

  insertSeat(code: string, seat: Seat, hash: string) {
    this.db.prepare('INSERT INTO seats (room_code, id, position, name, session_hash) VALUES (?, ?, ?, ?, ?)')
      .run(code, seat.id, seat.position, seat.name, hash);
  }

  writeRoom(room: Room) {
    this.db.prepare('UPDATE rooms SET revision = ?, status = ?, locked = ?, game_state = ? WHERE code = ?')
      .run(room.revision, room.status, Number(room.locked), room.game === null ? null : JSON.stringify(room.game), room.code);
  }

  commandResult(code: string, seat: SeatId, commandId: string): CommandResult | undefined {
    const row = this.db.prepare<[string, SeatId, string], { result: string }>(
      'SELECT result FROM commands WHERE room_code = ? AND seat_id = ? AND command_id = ?',
    ).get(code, seat, commandId);
    if (row) return JSON.parse(row.result);
  }

  saveCommand(code: string, seat: SeatId, commandId: string, result: CommandResult) {
    this.db.prepare('INSERT INTO commands (room_code, seat_id, command_id, result) VALUES (?, ?, ?, ?)')
      .run(code, seat, commandId, JSON.stringify(result));
  }

  close() {
    this.db.close();
  }
}
