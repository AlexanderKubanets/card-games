import type { Card, SeatId } from '../../shared/protocol.ts';
import { deal, deck36, nextSeat, shuffled } from './cards.ts';
import { gameView, requireAction } from './game.ts';
import type { GameModule, GameState } from './game.ts';

interface OldMaidState extends GameState {
  mode: 'old-maid';
}

function discardPairs(hand: Card[]): Card[] {
  const unmatched = new Map<string, Card>();
  for (const card of hand) {
    const color = card.suit === 'hearts' || card.suit === 'diamonds' ? 'red' : 'black';
    const key = card.rank + color;
    if (!unmatched.delete(key)) unmatched.set(key, card);
  }
  return [...unmatched.values()];
}

function settle(state: OldMaidState, after: SeatId) {
  const nonempty = state.seats.filter(seat => state.hands[seat].length > 0);
  if (nonempty.length === 1) {
    state.result = { type: 'loser', seatId: nonempty[0] };
    state.turnSeatId = null;
  } else {
    state.turnSeatId = nextSeat(state.seats, after, seat => state.hands[seat].length > 0)!;
  }
}

function sourceSeat(state: OldMaidState, drawer: SeatId): SeatId {
  return nextSeat(state.seats, drawer, seat => seat !== drawer && state.hands[seat].length > 0)!;
}

export const oldMaid: GameModule<OldMaidState> = {
  start(seats, random) {
    const deck = shuffled(deck36().filter(card => card.id !== 'Q-clubs'), random);
    const hands = deal(deck, seats);
    for (const seat of seats) hands[seat] = discardPairs(hands[seat]);
    const state: OldMaidState = { mode: 'old-maid', seats, hands, turnSeatId: null, result: null };
    settle(state, seats.at(-1)!);
    return state;
  },

  apply(state, seat, action, random) {
    requireAction(!state.result && state.turnSeatId === seat && action.type === 'old-maid.draw');
    const source = sourceSeat(state, seat);
    requireAction(Number.isInteger(action.index) && action.index >= 0 && action.index < state.hands[source].length);
    const next = structuredClone(state);
    const [card] = next.hands[source].splice(action.index, 1);
    next.hands[seat] = shuffled(discardPairs([...next.hands[seat], card]), random);
    settle(next, seat);
    return next;
  },

  viewFor(state, seat) {
    const source = state.turnSeatId ? sourceSeat(state, state.turnSeatId) : null;
    const actions = source && state.turnSeatId === seat
      ? [{ type: 'old-maid.draw' as const, sourceSeatId: source, count: state.hands[source].length }]
      : [];
    return gameView(state, seat, { mode: 'old-maid', sourceSeatId: source }, actions);
  },
};
