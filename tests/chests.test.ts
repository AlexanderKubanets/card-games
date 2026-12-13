import { expect, it } from 'vitest';
import { chests } from '../src/server/games/chests.ts';
import type { ChestsState } from '../src/server/games/chests.ts';
import { RANKS, SUITS } from '../src/shared/protocol.ts';
import type { Suit } from '../src/shared/protocol.ts';
import { card, randomForDeck, unchangedDeck } from './game-fixture.ts';

function table(size: number): ChestsState {
  const seats = ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, size);
  const initial = chests.start(seats, unchangedDeck);
  return {
    ...initial,
    hands: Object.fromEntries(seats.map(seat => [seat, []])),
    deck: [card('A', 'spades')],
    scores: Object.fromEntries(seats.map(seat => [seat, 0])),
  };
}

function guess(state: ChestsState, suits: Suit[] = ['clubs'], random = unchangedDeck) {
  const rank = chests.apply(state, 'a', { type: 'chests.rank', targetSeatId: 'b', rank: '6' }, random);
  const count = chests.apply(rank, 'a', { type: 'chests.count', count: suits.length }, random);
  return chests.apply(count, 'a', { type: 'chests.suits', suits }, random);
}

it.each([2, 3, 4, 5, 6])('transfers exactly one random card only when %i seats were dealt', size => {
  const state = table(size);
  state.hands.a = [card('K', 'clubs')];
  state.hands.b = [card('6', 'clubs'), card('A', 'clubs')];
  if (size >= 3) state.hands.c = [card('6', 'hearts'), card('6', 'spades')];
  const moved = guess(state);
  expect(moved.hands.b).toEqual([card('A', 'clubs')]);
  expect(moved.hands.a).toEqual([
    card('K', 'clubs'), card('6', 'clubs'), ...(size === 3 ? [card('6', 'spades')] : []),
  ]);
  if (size >= 3) expect(moved.hands.c).toHaveLength(size === 3 ? 1 : 2);
  expect(moved.turnSeatId).toBe('a');
});

it('skips auto-transfer without a match and files complete ranks after a transfer', () => {
  const state = table(3);
  state.hands.a = [card('6', 'diamonds'), card('6', 'spades')];
  state.hands.b = [card('6', 'clubs'), card('A', 'clubs')];
  state.hands.c = [card('6', 'hearts'), card('J', 'clubs')];
  const complete = guess(state);
  expect(complete.scores.a).toBe(1);
  expect(complete.hands.a).toEqual([]);
  expect(complete.hands.c).toEqual([card('J', 'clubs')]);
  state.hands.c = [card('J', 'clubs')];
  expect(guess(state).scores.a).toBe(0);
});

it('draws after a wrong exact guess, files a chest from the draw and passes the turn', () => {
  const state = table(3);
  state.hands.a = [card('9', 'clubs'), card('9', 'hearts'), card('9', 'spades')];
  state.hands.b = [card('6', 'hearts'), card('6', 'clubs')];
  state.hands.c = [card('6', 'spades')];
  state.deck = [card('9', 'diamonds')];
  const moved = guess(state);
  expect(moved.turnSeatId).toBe('b');
  expect(moved.hands.a).toEqual([]);
  expect(moved.scores.a).toBe(1);
  expect(moved.hands.c).toEqual(state.hands.c);
  expect(moved.deck).toEqual([]);
});

it.each([true, false])('scores the finished round with an empty deck (tie=%s)', tie => {
  let state = table(2);
  state.hands.a = [card('9', 'hearts')];
  state.hands.b = [card('K', 'clubs')];
  state.scores = { a: 4, b: tie ? 4 : 3 };
  state.deck = [];
  state = guess(state);
  expect(state.result).toBeNull();
  state = chests.apply(state, 'b', { type: 'chests.rank', targetSeatId: 'a', rank: '6' }, unchangedDeck);
  state = chests.apply(state, 'b', { type: 'chests.count', count: 1 }, unchangedDeck);
  state = chests.apply(state, 'b', { type: 'chests.suits', suits: ['clubs'] }, unchangedDeck);
  expect(state.result).toEqual(tie ? { type: 'draw' } : { type: 'winner', seatId: 'a' });
});

it('keeps question details and legal actions private and rejects invalid inputs', () => {
  const initial = table(3);
  initial.hands.b = [card('6', 'clubs')];
  const rank = chests.apply(initial, 'a', { type: 'chests.rank', targetSeatId: 'b', rank: '6' }, unchangedDeck);
  expect(chests.viewFor(rank, 'a').table).toMatchObject({ question: { rank: '6' }, step: 'count' });
  expect(chests.viewFor(rank, 'b')).toMatchObject({ table: { question: null, step: 'count' }, actions: [] });
  const count = chests.apply(rank, 'a', { type: 'chests.count', count: 2 }, unchangedDeck);
  expect(() => chests.apply(count, 'a', { type: 'chests.suits', suits: ['clubs', 'clubs'] }, unchangedDeck)).toThrow();
});

it('continues when every dealt hand is filed as a chest before the first question', () => {
  const seats = ['a', 'b', 'c', 'd', 'e', 'f'];
  const deck = [
    ...SUITS.flatMap(suit => RANKS.slice(0, 6).map(rank => card(rank, suit))),
    ...SUITS.flatMap(suit => RANKS.slice(6).map(rank => card(rank, suit))),
  ];
  const state = chests.start(seats, randomForDeck(deck));
  expect(Object.values(state.scores)).toEqual([1, 1, 1, 1, 1, 1]);
  expect(state.deck).toHaveLength(11);
  expect(state.turnSeatId).toBe('b');
  expect(chests.viewFor(state, 'b').actions).toEqual([{ type: 'chests.rank', targetSeatIds: ['a'] }]);
});
