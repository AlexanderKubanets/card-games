import { RANKS } from '../../shared/protocol.ts';
import type { ActionOption, Card, DurakMotion, DurakPair, SeatId, Suit } from '../../shared/protocol.ts';
import { deal, deck36, nextSeat, seatOrder, shuffled } from './cards.ts';
import { gameView, requireAction } from './game.ts';
import type { GameModule, GameState } from './game.ts';

export interface DurakState extends GameState {
  mode: 'durak';
  deck: Card[];
  discardSize?: number;
  trump: Suit;
  shownTrump?: Card;
  motion?: DurakMotion;
  attackerSeatId: SeatId;
  defenderSeatId: SeatId;
  activeSeatIds: SeatId[];
  pairs: DurakPair[];
  attackLimit: number;
  phase: 'attack' | 'defend' | 'throw';
  throwIndex: number;
  throwPasses: number;
}

function firstAttacker(hands: Record<SeatId, Card[]>, seats: SeatId[], trump: Suit) {
  let attacker = seats[0];
  let lowest: number = RANKS.length;
  for (const seat of seats) {
    for (const card of hands[seat]) {
      const rank = RANKS.indexOf(card.rank);
      if (card.suit === trump && rank < lowest) {
        lowest = rank;
        attacker = seat;
      }
    }
  }
  return attacker;
}

function throwOrder(state: DurakState) {
  const { activeSeatIds, attackerSeatId, defenderSeatId } = state;
  return seatOrder(activeSeatIds, attackerSeatId).filter(seat => seat !== defenderSeatId);
}

function canCover(cover: Card, attack: Card, trump: Suit) {
  if (cover.suit === attack.suit) return RANKS.indexOf(cover.rank) > RANKS.indexOf(attack.rank);
  return cover.suit === trump;
}

function throwCards(state: DurakState, seat: SeatId): Card[] {
  if (state.pairs.length >= state.attackLimit) return [];
  const ranks = new Set(state.pairs.flatMap(({ attack, cover }) => cover
    ? [attack.rank, cover.rank]
    : [attack.rank]));
  return state.hands[seat].filter(card => ranks.has(card.rank));
}

function countDiscard(state: DurakState) {
  if (state.discardSize !== undefined) return state.discardSize;
  const inHands = Object.values(state.hands).reduce((total, hand) => total + hand.length, 0);
  const onTable = state.pairs.reduce((total, pair) => total + (pair.cover ? 2 : 1), 0);
  return Math.max(0, 36 - state.deck.length - inHands - onTable);
}

function finishBout(state: DurakState, taken: boolean, motion: DurakMotion) {
  const cards = state.pairs.flatMap(({ attack, cover }) => cover ? [attack, cover] : [attack]);
  if (taken) {
    state.hands[state.defenderSeatId].push(...cards);
    motion.taken = { seatId: state.defenderSeatId, count: cards.length };
  } else {
    state.discardSize = countDiscard(state) + cards.length;
    motion.discarded = cards;
  }
  const draws: NonNullable<DurakMotion['draws']> = [];
  for (const seat of [...throwOrder(state), state.defenderSeatId]) {
    const hand = state.hands[seat];
    const count = Math.min(Math.max(0, 6 - hand.length), state.deck.length);
    if (count === 0) continue;
    hand.push(...state.deck.splice(0, count));
    draws.push({ seatId: seat, count });
  }
  if (draws.length) motion.draws = draws;
  if (!state.deck.length) state.activeSeatIds = state.activeSeatIds.filter(seat => state.hands[seat].length > 0);
  state.pairs = [];
  if (state.activeSeatIds.length < 2) {
    state.result = state.activeSeatIds.length ? { type: 'loser', seatId: state.activeSeatIds[0] } : { type: 'draw' };
    state.turnSeatId = null;
    return;
  }
  const active = (seat: SeatId) => state.activeSeatIds.includes(seat);
  const defender = state.defenderSeatId;
  state.attackerSeatId = !taken && active(defender) ? defender : nextSeat(state.seats, defender, active)!;
  state.defenderSeatId = nextSeat(state.seats, state.attackerSeatId, active)!;
  state.turnSeatId = state.attackerSeatId;
  state.attackLimit = Math.min(6, state.hands[state.defenderSeatId].length);
  state.phase = 'attack';
  state.throwIndex = 0;
  state.throwPasses = 0;
}

function advanceThrow(state: DurakState, passed: boolean) {
  state.throwIndex = (state.throwIndex + 1) % (state.activeSeatIds.length - 1);
  state.throwPasses = passed ? state.throwPasses + 1 : 0;
}

function offerThrow(state: DurakState, motion: DurakMotion) {
  if (state.pairs.length >= state.attackLimit) return finishBout(state, false, motion);
  const order = throwOrder(state);
  while (state.throwPasses < order.length) {
    const seat = order[state.throwIndex];
    if (state.hands[seat].length > 0) {
      state.turnSeatId = seat;
      state.phase = 'throw';
      return;
    }
    advanceThrow(state, true);
  }
  finishBout(state, false, motion);
}

function actionsFor(state: DurakState, seat: SeatId): ActionOption[] {
  if (state.result || state.turnSeatId !== seat) return [];
  if (state.phase === 'attack') return [{ type: 'durak.attack', cardIds: state.hands[seat].map(card => card.id) }];
  if (state.phase === 'defend') {
    const attack = state.pairs.at(-1)!.attack;
    const cardIds = state.hands[seat].filter(card => canCover(card, attack, state.trump)).map(card => card.id);
    return [...(cardIds.length ? [{ type: 'durak.cover' as const, cardIds }] : []), { type: 'durak.take' }];
  }
  const order = throwOrder(state);
  const later = [...order.slice(state.throwIndex + 1), ...order.slice(0, state.throwIndex)]
    .slice(0, order.length - state.throwPasses - 1);
  const cardIds = throwCards(state, seat).map(card => card.id);
  return [
    ...(cardIds.length ? [{ type: 'durak.throw' as const, cardIds }] : []),
    { type: 'durak.pass', endsBout: !later.some(other => state.hands[other].length > 0) },
  ];
}

export const durak: GameModule<DurakState> = {
  start(seats, random) {
    const deck = shuffled(deck36(), random);
    const trump = deck.at(-1)!.suit;
    const hands = deal(deck, seats, seats.length * 6);
    const attackerSeatId = firstAttacker(hands, seats, trump);
    const defenderSeatId = nextSeat(seats, attackerSeatId)!;
    return {
      mode: 'durak', seats, hands, deck, trump, discardSize: 0, shownTrump: deck.at(-1), attackerSeatId, defenderSeatId,
      motion: { deal: true, draws: seats.map(seatId => ({ seatId, count: hands[seatId].length })) },
      turnSeatId: attackerSeatId, activeSeatIds: [...seats], result: null,
      pairs: [], phase: 'attack', attackLimit: Math.min(5, hands[defenderSeatId].length), throwIndex: 0, throwPasses: 0,
    };
  },

  apply(state, seat, action) {
    const option = actionsFor(state, seat).find(option => option.type === action.type);
    requireAction(option);
    const next = structuredClone(state);
    const motion: DurakMotion = {};
    next.motion = motion;
    next.shownTrump ??= state.deck.at(-1);
    if (action.type === 'durak.pass') {
      advanceThrow(next, true);
      offerThrow(next, motion);
      return next;
    }
    if (action.type === 'durak.take') {
      finishBout(next, true, motion);
      return next;
    }
    requireAction(action.type === 'durak.attack' || action.type === 'durak.throw' || action.type === 'durak.cover');
    requireAction('cardIds' in option && option.cardIds.includes(action.cardId));
    const index = next.hands[seat].findIndex(card => card.id === action.cardId);
    const [card] = next.hands[seat].splice(index, 1);
    motion.played = { seatId: seat, card };
    if (action.type === 'durak.cover') {
      next.pairs.at(-1)!.cover = card;
      offerThrow(next, motion);
    } else {
      next.pairs.push({ attack: card, cover: null });
      if (action.type === 'durak.throw') advanceThrow(next, false);
      next.turnSeatId = next.defenderSeatId;
      next.phase = 'defend';
    }
    return next;
  },

  viewFor(state, seat) {
    return gameView(state, seat, {
      mode: 'durak', deckSize: state.deck.length, trump: state.trump, trumpCard: state.deck.at(-1) ?? null,
      shownTrump: state.shownTrump, motion: state.motion, discardSize: countDiscard(state),
      attackerSeatId: state.attackerSeatId, defenderSeatId: state.defenderSeatId, activeSeatIds: state.activeSeatIds,
      pairs: state.pairs, attackLimit: state.attackLimit, phase: state.phase,
    }, actionsFor(state, seat));
  },
};
