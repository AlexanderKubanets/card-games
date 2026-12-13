import type { ActionOption, Card, GameAction, GameResult, GameTable, GameView, Mode, SeatId } from '../../shared/protocol.ts';
import type { Random } from './cards.ts';

export interface GameState {
  mode: Mode;
  seats: SeatId[];
  hands: Record<SeatId, Card[]>;
  turnSeatId: SeatId | null;
  result: GameResult | null;
}

export interface GameModule<State extends GameState = GameState> {
  start(seats: SeatId[], random: Random): State;
  apply(state: State, seatId: SeatId, action: GameAction, random: Random): State;
  viewFor(state: State, seatId: SeatId): GameView;
}

export class InvalidAction extends Error {
  constructor() {
    super('Действие недоступно');
  }
}

export function requireAction(allowed: unknown): asserts allowed {
  if (!allowed) throw new InvalidAction();
}

export function gameView(state: GameState, seatId: SeatId, table: GameTable, actions: ActionOption[]): GameView {
  return {
    hand: state.hands[seatId],
    opponents: state.seats.filter(seat => seat !== seatId).map(seat => ({
      seatId: seat,
      handSize: state.hands[seat].length,
    })),
    turnSeatId: state.turnSeatId,
    result: state.result,
    table,
    actions,
  };
}
