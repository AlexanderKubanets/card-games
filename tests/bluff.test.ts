import { expect, it } from 'vitest';
import { bluff } from '../src/server/games/bluff.ts';
import type { BluffState } from '../src/server/games/bluff.ts';
import type { GameAction } from '../src/shared/protocol.ts';
import { card, unchangedDeck } from './game-fixture.ts';

const play = (state: BluffState, player: string, action: GameAction) => bluff.apply(state, player, action, unchangedDeck);

it.each([2, 3, 4, 5, 6])('deals all 36 cards to %i seats', size => {
  const state = bluff.start(['a', 'b', 'c', 'd', 'e', 'f'].slice(0, size), unchangedDeck);
  const hands = Object.values(state.hands);
  expect(hands.flat()).toHaveLength(36);
  expect(Math.max(...hands.map(hand => hand.length)) - Math.min(...hands.map(hand => hand.length))).toBeLessThan(2);
});

it.each([true, false])('accepts a continuation, then assigns the entire pile after a challenge (truthful=%s)', truthful => {
  let state = bluff.start(['a', 'b', 'c'], unchangedDeck);
  state.hands = {
    a: [card('6', 'clubs'), card('8', 'diamonds')],
    b: [card('6', 'diamonds'), card('7', 'spades'), card('A', 'spades')],
    c: [card('10', 'clubs')],
  };
  state = play(state, 'a', { type: 'bluff.play', rank: '6', cardIds: ['6-clubs'] });
  expect(() => play(state, 'b', { type: 'bluff.play', rank: '7', cardIds: ['7-spades'] })).toThrow();
  const hidden = truthful ? '6-diamonds' : '7-spades';
  state = play(state, 'b', { type: 'bluff.play', cardIds: [hidden] });
  const view = bluff.viewFor(state, 'c');
  expect(view.table).toMatchObject({ pileSize: 2, declaredRank: '6', lastPlay: { seatId: 'b', count: 1 } });
  expect(JSON.stringify(view)).not.toContain(hidden);
  const collector = truthful ? 'c' : 'b';
  state = play(state, 'c', { type: 'bluff.challenge' });
  expect(state.hands[collector].map(card => card.id)).toEqual(expect.arrayContaining(['6-clubs', hidden]));
  expect(state.turnSeatId).toBe(truthful ? 'a' : 'c');
  expect(bluff.viewFor(state, 'a').table).toMatchObject({
    pileSize: 0, lastChallenge: { truthful, collectorSeatId: collector, cards: [{ id: hidden }] },
  });
});

it.each(['accept', 'challenge-true', 'challenge-false'])('keeps the final card open to %s', outcome => {
  let state = bluff.start(['a', 'b'], unchangedDeck);
  state.hands = { a: [card('6', 'clubs')], b: [card('7', 'clubs')] };
  const rank = outcome === 'challenge-true' ? '6' : '7';
  state = play(state, 'a', { type: 'bluff.play', cardIds: ['6-clubs'], rank });
  expect(state.result).toBeNull();
  expect(bluff.viewFor(state, 'b').actions).toEqual([{ type: 'bluff.accept' }, { type: 'bluff.challenge' }]);
  state = play(state, 'b', { type: outcome === 'accept' ? 'bluff.accept' : 'bluff.challenge' });
  if (outcome === 'challenge-false') {
    expect(state.hands.a).toEqual([card('6', 'clubs')]);
    expect(state).toMatchObject({ result: null, turnSeatId: 'b' });
  } else {
    expect(state).toMatchObject({ result: { type: 'winner', seatId: 'a' }, turnSeatId: null });
  }
});
