import { expect, it } from 'vitest';
import { oldMaid } from '../src/server/games/old-maid.ts';
import { card, unchangedDeck } from './game-fixture.ts';

it('removes all dealt pairs and leaves the queen of spades unmatched', () => {
  const state = oldMaid.start(['a', 'b', 'c'], unchangedDeck);
  const allCards = Object.values(state.hands).flat();
  expect(allCards).toContainEqual(card('Q', 'spades'));
  expect(allCards).not.toContainEqual(card('Q', 'clubs'));
  for (const hand of Object.values(state.hands)) {
    const colorRanks = hand.map(card => card.rank + (['hearts', 'diamonds'].includes(card.suit) ? 'r' : 'b'));
    expect(new Set(colorRanks).size).toBe(hand.length);
  }
});

it('skips empty hands, hides the source cards, and takes exactly the selected position', () => {
  const state = oldMaid.start(['a', 'b', 'c', 'd'], unchangedDeck);
  state.hands = {
    a: [card('6', 'clubs')], b: [], c: [card('Q', 'spades'), card('6', 'spades')], d: [card('A', 'hearts')],
  };
  state.turnSeatId = 'a';
  const view = oldMaid.viewFor(state, 'a');
  expect(view.actions).toEqual([{ type: 'old-maid.draw', count: 2, sourceSeatId: 'c' }]);
  expect(JSON.stringify(view)).not.toContain('Q-spades');
  expect(() => oldMaid.apply(state, 'a', { type: 'old-maid.draw', index: 2 }, unchangedDeck)).toThrow();
  const next = oldMaid.apply(state, 'a', { type: 'old-maid.draw', index: 1 }, unchangedDeck);
  expect(next.hands.a).toEqual([]);
  expect(next.hands.c).toEqual([card('Q', 'spades')]);
  expect(next.turnSeatId).toBe('c');
});

it('ends with the queen of spades as the final card', () => {
  const state = oldMaid.start(['a', 'b', 'c'], unchangedDeck);
  state.hands = { a: [card('6', 'clubs')], b: [], c: [card('Q', 'spades'), card('6', 'spades')] };
  state.turnSeatId = 'a';
  const next = oldMaid.apply(state, 'a', { type: 'old-maid.draw', index: 1 }, unchangedDeck);
  expect(next).toMatchObject({ result: { type: 'loser', seatId: 'c' }, turnSeatId: null });
});

it('randomizes the selectable positions after drawing an unmatched card', () => {
  const state = oldMaid.start(['a', 'b'], unchangedDeck);
  state.hands = { a: [card('6', 'clubs'), card('8', 'clubs')], b: [card('Q', 'spades'), card('7', 'hearts')] };
  state.turnSeatId = 'a';
  const next = oldMaid.apply(state, 'a', { type: 'old-maid.draw', index: 0 }, () => 0);
  expect(next.hands.a.map(card => card.id)).toEqual(['8-clubs', 'Q-spades', '6-clubs']);
  expect(oldMaid.viewFor(next, 'b').actions).toEqual([{ type: 'old-maid.draw', sourceSeatId: 'a', count: 3 }]);
});
