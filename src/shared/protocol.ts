export const MODES = ['chests', 'durak', 'old-maid', 'bluff'] as const;
export const RANKS = ['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const;
export const SUITS = ['clubs', 'diamonds', 'hearts', 'spades'] as const;

export type Mode = (typeof MODES)[number];
export type Rank = (typeof RANKS)[number];
export type Suit = (typeof SUITS)[number];
export type SeatId = string;
export type Card = { id: string; rank: Rank; suit: Suit };
export type RoomStatus = 'lobby' | 'playing' | 'finished';

export type GameAction =
  | { type: 'room.start' | 'room.rematch' }
  | { type: 'chests.rank'; targetSeatId: SeatId; rank: Rank }
  | { type: 'chests.count'; count: number }
  | { type: 'chests.suits'; suits: Suit[] }
  | { type: 'durak.attack' | 'durak.cover' | 'durak.throw'; cardId: string }
  | { type: 'durak.pass' | 'durak.take' }
  | { type: 'old-maid.draw'; index: number }
  | { type: 'bluff.play'; cardIds: string[]; rank?: Rank }
  | { type: 'bluff.accept' | 'bluff.challenge' };

// Each option describes a currently permitted action and the bounds of its inputs.
export type ActionOption =
  | { type: 'room.start' | 'room.rematch' }
  | { type: 'chests.rank'; targetSeatIds: SeatId[] }
  | { type: 'chests.count'; min: number; max: number }
  | { type: 'chests.suits'; count: number }
  | { type: 'durak.attack'; cardIds: string[] }
  | { type: 'durak.cover'; cardIds: string[] }
  | { type: 'durak.throw'; cardIds: string[] }
  | { type: 'durak.pass'; endsBout: boolean }
  | { type: 'durak.take' }
  | { type: 'old-maid.draw'; sourceSeatId: SeatId; count: number }
  | { type: 'bluff.play'; cardIds: string[]; maxCards: number; declaredRank: Rank | null }
  | { type: 'bluff.accept' | 'bluff.challenge' };

export type GameResult =
  | { type: 'winner'; seatId: SeatId }
  | { type: 'loser'; seatId: SeatId }
  | { type: 'draw' };

export type DurakPair = { attack: Card; cover: Card | null };
export type DurakMotion = {
  deal?: true;
  played?: { seatId: SeatId; card: Card };
  taken?: { seatId: SeatId; count: number };
  discarded?: Card[];
  draws?: { seatId: SeatId; count: number }[];
};
export type BluffChallenge = { truthful: boolean; cards: Card[]; collectorSeatId: SeatId };

export type GameTable =
  | {
    mode: 'chests';
    deckSize: number;
    scores: Record<SeatId, number>;
    step: 'rank' | 'count' | 'suits';
    question: { targetSeatId: SeatId; rank: Rank; count?: number } | null;
  }
  | {
    mode: 'durak';
    deckSize: number;
    trump: Suit;
    discardSize?: number;
    trumpCard: Card | null;
    shownTrump?: Card;
    motion?: DurakMotion;
    attackerSeatId: SeatId;
    defenderSeatId: SeatId;
    activeSeatIds: SeatId[];
    pairs: DurakPair[];
    attackLimit: number;
    phase: 'attack' | 'defend' | 'throw';
  }
  | { mode: 'old-maid'; sourceSeatId: SeatId | null }
  | {
    mode: 'bluff';
    declaredRank: Rank | null;
    pileSize: number;
    lastPlay: { seatId: SeatId; count: number } | null;
    pendingWinnerSeatId: SeatId | null;
    lastChallenge: BluffChallenge | null;
  };

export interface GameView {
  hand: Card[];
  opponents: { seatId: SeatId; handSize: number }[];
  turnSeatId: SeatId | null;
  result: GameResult | null;
  actions: ActionOption[];
  table: GameTable;
}

export interface RoomView {
  code: string;
  mode: Mode;
  capacity: number;
  occupiedSeats: number;
  hostSeatId: SeatId;
  status: RoomStatus;
  revision: number;
  locked: boolean;
  players: { seatId: SeatId; name: string; connected: boolean }[];
}

export interface PlayerView {
  room: RoomView;
  seatId: SeatId;
  game: GameView | null;
  actions: ActionOption[];
  waitingForSeatId: SeatId | null;
}

/** POST /api/rooms */
export interface CreateRoomRequest {
  name: string;
  mode: Mode;
  capacity: number;
}

/** POST /api/rooms/:code/join */
export interface JoinRoomRequest { name: string }

/** Returned by either POST and by GET /api/rooms/:code. */
export interface RoomEntry {
  room: RoomView;
  invitePath: string;
  seatId: SeatId | null;
  view: PlayerView | null;
}

export interface GameCommand {
  commandId: string;
  expectedRevision: number;
  action: GameAction;
}

export type CommandError =
  | 'invalid_command' | 'stale_revision' | 'host_only' | 'need_players'
  | 'invalid_phase' | 'invalid_action' | 'not_a_member' | 'server_error';

export type CommandResult =
  | { ok: true; revision: number }
  | { ok: false; revision: number; error: CommandError };

/** Connect with Socket.IO handshake auth { code } and the room session cookie. */
export interface ClientEvents {
  'room:command': (command: GameCommand, ack: (result: CommandResult) => void) => void;
}

export interface ServerEvents {
  'room:view': (view: PlayerView) => void;
}
