import type { ActionOption, BluffChallenge, Card, Rank, SeatId } from '../../shared/protocol.ts';
import { deal, deck36, isRank, nextSeat, shuffled } from './cards.ts';
import { gameView, requireAction } from './game.ts';
import type { GameModule, GameState } from './game.ts';

export interface BluffState extends GameState {
  mode: 'bluff';
  pile: Card[];
  declaredRank: Rank | null;
  lastPlay: { seatId: SeatId; count: number } | null;
  pendingWinnerSeatId: SeatId | null;
  lastChallenge: BluffChallenge | null;
}

function awardWin(state: BluffState, winner: SeatId) {
  state.result = { type: 'winner', seatId: winner };
  state.turnSeatId = null;
  state.pendingWinnerSeatId = null;
}

function challenge(state: BluffState, challenger: SeatId) {
  const last = state.lastPlay;
  requireAction(last);
  const cards = state.pile.slice(-last.count);
  const truthful = cards.every(card => card.rank === state.declaredRank);
  const collectorSeatId = truthful ? challenger : last.seatId;
  const next = structuredClone(state);
  next.hands[collectorSeatId].push(...next.pile);
  next.pile = [];
  next.declaredRank = null;
  next.lastPlay = null;
  next.pendingWinnerSeatId = null;
  next.lastChallenge = { truthful, cards, collectorSeatId };
  if (truthful && state.pendingWinnerSeatId) awardWin(next, state.pendingWinnerSeatId);
  else next.turnSeatId = nextSeat(next.seats, collectorSeatId)!;
  return next;
}

function actionsFor(state: BluffState, seat: SeatId): ActionOption[] {
  if (state.result || state.turnSeatId !== seat) return [];
  if (state.pendingWinnerSeatId) return [{ type: 'bluff.accept' }, { type: 'bluff.challenge' }];
  const cardIds = state.hands[seat].map(card => card.id);
  const actions: ActionOption[] = [{
    type: 'bluff.play', cardIds, maxCards: Math.min(4, cardIds.length), declaredRank: state.declaredRank,
  }];
  if (state.lastPlay) actions.push({ type: 'bluff.challenge' });
  return actions;
}

export const bluff: GameModule<BluffState> = {
  start(seats, random) {
    const deck = shuffled(deck36(), random);
    return {
      mode: 'bluff', seats, hands: deal(deck, seats), result: null, turnSeatId: seats[0],
      pile: [], lastPlay: null, declaredRank: null, pendingWinnerSeatId: null, lastChallenge: null,
    };
  },

  apply(state, seat, action) {
    requireAction(!state.result && state.turnSeatId === seat);
    if (action.type === 'bluff.challenge') return challenge(state, seat);
    if (action.type === 'bluff.accept') {
      requireAction(state.pendingWinnerSeatId);
      const next = { ...state };
      awardWin(next, state.pendingWinnerSeatId);
      return next;
    }

    requireAction(action.type === 'bluff.play' && !state.pendingWinnerSeatId);
    const rank = state.declaredRank ?? action.rank;
    requireAction(isRank(rank) && (action.rank === undefined || action.rank === rank));
    const ids = action.cardIds;
    requireAction(Array.isArray(ids) && ids.length >= 1 && ids.length <= 4 && new Set(ids).size === ids.length);
    const selected = ids.map(id => state.hands[seat].find(card => card.id === id));
    requireAction(selected.every(card => card !== undefined));
    const next = structuredClone(state);
    next.hands[seat] = next.hands[seat].filter(card => !ids.includes(card.id));
    next.pile.push(...selected);
    next.declaredRank = rank;
    next.lastPlay = { seatId: seat, count: selected.length };
    next.lastChallenge = null;
    next.pendingWinnerSeatId = next.hands[seat].length ? null : seat;
    next.turnSeatId = nextSeat(next.seats, seat)!;
    return next;
  },

  viewFor(state, seat) {
    return gameView(state, seat, {
      mode: 'bluff', pileSize: state.pile.length, declaredRank: state.declaredRank,
      lastPlay: state.lastPlay, pendingWinnerSeatId: state.pendingWinnerSeatId, lastChallenge: state.lastChallenge,
    }, actionsFor(state, seat));
  },
};
