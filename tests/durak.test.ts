import { expect, it } from 'vitest';
import { durak } from '../src/server/games/durak.ts';
import type { DurakState } from '../src/server/games/durak.ts';
import type { GameAction } from '../src/shared/protocol.ts';
import { card, unchangedDeck } from './game-fixture.ts';

const play = (state: DurakState, seat: string, action: GameAction) => durak.apply(state, seat, action, unchangedDeck);

it('lets the host open if all trumps are still in the deck', () => {
  const state = durak.start(['a', 'b'], unchangedDeck);
  expect(state.turnSeatId).toBe('a');
  expect(state.trump).toBe('spades');
  expect(state.deck).toHaveLength(24);
});

it('allows five attacks in the first bout and up to six in subsequent bouts', () => {
  let state = durak.start(['a', 'b'], unchangedDeck);
  expect(state.attackLimit).toBe(5);
  state.hands.a = (['clubs', 'hearts', 'spades', 'diamonds'] as const).map(suit => card('6', suit));
  state.hands.a.push(card('7', 'clubs'), card('7', 'hearts'));
  state.hands.b = [card('8', 'clubs'), card('7', 'spades'), card('8', 'diamonds'),
    card('7', 'diamonds'), card('8', 'hearts'), card('9', 'clubs')];
  state = play(state, 'a', { type: 'durak.attack', cardId: '6-spades' });
  state = play(state, 'b', { type: 'durak.cover', cardId: '7-spades' });
  for (const [attack, cover] of [['6-diamonds', '7-diamonds'], ['6-clubs', '8-clubs'],
    ['6-hearts', '8-hearts'], ['7-clubs', '9-clubs']]) {
    state = play(state, 'a', { type: 'durak.throw', cardId: attack });
    state = play(state, 'b', { type: 'durak.cover', cardId: cover });
  }
  expect(state).toMatchObject({ attackLimit: 6, phase: 'attack', pairs: [], attackerSeatId: 'b' });
  expect(durak.viewFor(state, 'a').table).toMatchObject({
    discardSize: 10,
    motion: {
      played: { seatId: 'b', card: card('9', 'clubs') },
      discarded: [
        card('6', 'spades'), card('7', 'spades'), card('6', 'diamonds'), card('7', 'diamonds'),
        card('6', 'clubs'), card('8', 'clubs'), card('6', 'hearts'), card('8', 'hearts'),
        card('7', 'clubs'), card('9', 'clubs'),
      ],
    },
  });
});

it('describes the visible card movements without sending opponents’ drawn cards', () => {
  let state = durak.start(['a', 'b'], unchangedDeck);
  const trumpCard = state.deck.at(-1);
  expect(durak.viewFor(state, 'b').table).toMatchObject({
    motion: { deal: true, draws: [{ seatId: 'a', count: 6 }, { seatId: 'b', count: 6 }] },
  });
  state.deck = [trumpCard!];
  const attack = state.hands.a[0];
  state = play(state, 'a', { type: 'durak.attack', cardId: attack.id });
  expect(durak.viewFor(state, 'b').table).toMatchObject({ motion: { played: { seatId: 'a', card: attack } } });
  state = play(state, 'b', { type: 'durak.take' });
  expect(durak.viewFor(state, 'b').table).toMatchObject({
    trumpCard: null, shownTrump: trumpCard, discardSize: 0,
    motion: { taken: { seatId: 'b', count: 1 }, draws: [{ seatId: 'a', count: 1 }] },
  });
});

it('deals the trump card on a six-seat table and chooses the lowest trump holder', () => {
  const state = durak.start(['a', 'b', 'c', 'd', 'e', 'f'], unchangedDeck);
  expect(Object.values(state.hands).map(hand => hand.length)).toEqual([6, 6, 6, 6, 6, 6]);
  expect(state.deck).toEqual([]);
  expect(state.turnSeatId).toBe('d');
  expect(state.hands.f).toContainEqual(card('A', 'spades'));
  expect(durak.viewFor(state, 'a').table).toMatchObject({ trump: 'spades', trumpCard: null });
});

it('reconstructs the discard pile size for a saved game from before it was stored', () => {
  let state = durak.start(['a', 'b'], unchangedDeck);
  state.deck.splice(0, 4);
  delete state.discardSize;
  expect(durak.viewFor(state, 'a').table).toMatchObject({ discardSize: 4 });
  state = play(state, 'a', { type: 'durak.attack', cardId: state.hands.a[0].id });
  state = play(state, 'b', { type: 'durak.take' });
  expect(durak.viewFor(state, 'b').table).toMatchObject({ discardSize: 4 });
});

it('rejects invalid covers and ends the bout when the last eligible thrower passes', () => {
  let state = durak.start(['a', 'b', 'c'], unchangedDeck);
  state.hands.a = [card('6', 'clubs'), card('6', 'hearts')];
  state.hands.b = [card('7', 'clubs'), card('7', 'diamonds')];
  state.hands.c = [card('A', 'hearts')];
  state = play(state, 'a', { type: 'durak.attack', cardId: '6-clubs' });
  expect(() => play(state, 'b', { type: 'durak.cover', cardId: '7-diamonds' })).toThrow();
  state = play(state, 'b', { type: 'durak.cover', cardId: '7-clubs' });
  expect(durak.viewFor(state, 'a').actions).toContainEqual({ type: 'durak.pass', endsBout: false });
  state = play(state, 'a', { type: 'durak.pass' });
  expect(durak.viewFor(state, 'c').actions).toEqual([{ type: 'durak.pass', endsBout: true }]);
  state = play(state, 'c', { type: 'durak.pass' });
  expect(state).toMatchObject({ attackerSeatId: 'b', turnSeatId: 'b', pairs: [], phase: 'attack' });
});

it('passes throwing in seat order, restricts ranks and limits attacks to the original hand size', () => {
  let state = durak.start(['a', 'b', 'c'], unchangedDeck);
  state.hands.a = [card('6', 'clubs'), card('6', 'hearts')];
  state.hands.b = [card('7', 'clubs'), card('7', 'diamonds')];
  state.hands.c = [card('6', 'diamonds'), card('A', 'hearts')];
  state.attackLimit = state.hands.b.length;
  state = play(state, 'a', { type: 'durak.attack', cardId: '6-clubs' });
  state = play(state, 'b', { type: 'durak.cover', cardId: '7-clubs' });
  expect(() => play(state, 'c', { type: 'durak.throw', cardId: '6-diamonds' })).toThrow();
  state = play(state, 'a', { type: 'durak.pass' });
  expect(() => play(state, 'c', { type: 'durak.throw', cardId: 'A-hearts' })).toThrow();
  state = play(state, 'c', { type: 'durak.throw', cardId: '6-diamonds' });
  expect(state.attackLimit).toBe(2);
  state = play(state, 'b', { type: 'durak.cover', cardId: '7-diamonds' });
  expect(state).toMatchObject({ attackerSeatId: 'b', pairs: [], phase: 'attack' });
});

it('lets the defender take and draws clockwise starting with the attacker, defender last', () => {
  let state = durak.start(['a', 'b', 'c'], unchangedDeck);
  state.hands.a = [card('6', 'clubs')];
  state.hands.b = [card('7', 'clubs')];
  state.hands.c = [card('A', 'hearts')];
  state.deck = [card('9', 'clubs'), card('10', 'clubs'), card('J', 'clubs'), card('Q', 'clubs'),
    card('K', 'clubs'), card('A', 'clubs'), card('6', 'diamonds')];
  state = play(state, 'a', { type: 'durak.attack', cardId: '6-clubs' });
  state = play(state, 'b', { type: 'durak.take' });
  expect(state.hands.a.map(card => card.rank)).toEqual(['9', '10', 'J', 'Q', 'K', 'A']);
  expect(state.hands.c).toContainEqual(card('6', 'diamonds'));
  expect(state.hands.b).toEqual([card('7', 'clubs'), card('6', 'clubs')]);
  expect(state.attackerSeatId).toBe('c');
});

it('rotates throw priority after each accepted throw and returns to a previous thrower', () => {
  let state = durak.start(['a', 'b', 'c'], unchangedDeck);
  state.hands.a = [card('6', 'clubs'), card('6', 'hearts'), card('6', 'spades')];
  state.hands.b = [card('7', 'clubs'), card('7', 'hearts'), card('7', 'spades')];
  state.hands.c = [card('6', 'diamonds')];
  state.attackLimit = 3;
  state = play(state, 'a', { type: 'durak.attack', cardId: '6-clubs' });
  state = play(state, 'b', { type: 'durak.cover', cardId: '7-clubs' });
  state = play(state, 'a', { type: 'durak.throw', cardId: '6-hearts' });
  state = play(state, 'b', { type: 'durak.cover', cardId: '7-hearts' });
  expect(state.turnSeatId).toBe('c');
  state = play(state, 'c', { type: 'durak.pass' });
  expect(state.turnSeatId).toBe('a');
  state = play(state, 'a', { type: 'durak.throw', cardId: '6-spades' });
  state = play(state, 'b', { type: 'durak.cover', cardId: '7-spades' });
  expect(state).toMatchObject({ phase: 'attack', attackerSeatId: 'b' });
});

it.each([true, false])('eliminates empty hands only at bout end (draw=%s)', draw => {
  let state = durak.start(['a', 'b', 'c'], unchangedDeck);
  state.hands.a = [card('6', 'clubs')];
  state.hands.b = [card('7', 'clubs')];
  state.hands.c = draw ? [] : [card('A', 'hearts')];
  state.activeSeatIds = draw ? ['a', 'b'] : ['a', 'b', 'c'];
  state.deck = [];
  state = play(state, 'a', { type: 'durak.attack', cardId: '6-clubs' });
  expect(state.activeSeatIds).toContain('a');
  state = play(state, 'b', { type: 'durak.cover', cardId: '7-clubs' });
  if (!draw) state = play(state, 'c', { type: 'durak.pass' });
  expect(state.result).toEqual(draw ? { type: 'draw' } : { type: 'loser', seatId: 'c' });
});
