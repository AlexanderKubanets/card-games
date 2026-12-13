import { expect, it } from 'vitest';
import { durak } from '../src/server/games/durak.ts';
import type { GameView } from '../src/shared/protocol.ts';
import { planMoves, type TableFrame } from '../src/web/modes/durak-3d/moves';
import { card, unchangedDeck } from './game-fixture.ts';

function frame(game: GameView, revision: number): TableFrame {
  if (game.table.mode !== 'durak') throw new Error('Expected Durak');
  return { revision, seatId: 'a', seats: ['a', 'b'], hand: game.hand, dealtHand: game.hand, opponents: game.opponents,
    table: game.table };
}

it('deals into both hands without learning the opponent cards', () => {
  const view = frame(durak.viewFor(durak.start(['a', 'b'], unchangedDeck), 'a'), 1);
  const plan = planMoves(null, view);
  const deal = plan.moves.filter(move => move.kind === 'draw');
  expect(deal).toHaveLength(12);
  expect(deal.map(move => move.to.zone === 'hand' && move.to.seatId)).toEqual(Array.from({ length: 6 }, () => ['a', 'b']).flat());
  expect(deal.filter(move => move.to.zone === 'hand' && move.to.seatId === 'b')
    .every(move => move.card === undefined)).toBe(true);
});

it('shows the last cover landing before all cards move to the discard pile and players draw', () => {
  let state = durak.start(['a', 'b'], unchangedDeck);
  state.attackLimit = 1;
  state.hands.a = [card('6', 'clubs')];
  state.hands.b = [card('7', 'clubs')];
  state = durak.apply(state, 'a', { type: 'durak.attack', cardId: '6-clubs' }, unchangedDeck);
  const before = frame(durak.viewFor(state, 'a'), 2);
  state = durak.apply(state, 'b', { type: 'durak.cover', cardId: '7-clubs' }, unchangedDeck);
  const plan = planMoves(before, frame(durak.viewFor(state, 'a'), 3));
  const cover = plan.moves.find(move => move.kind === 'play')!;
  const sweep = plan.moves.filter(move => move.kind === 'discard');
  expect(cover).toMatchObject({ card: card('7', 'clubs'), from: { zone: 'hand', seatId: 'b' },
    to: { zone: 'table', index: 0, cover: true } });
  expect(sweep.map(move => move.card?.id)).toEqual(['6-clubs', '7-clubs']);
  expect(sweep[0].start).toBeGreaterThanOrEqual(cover.start + cover.duration);
  expect(plan.moves.find(move => move.kind === 'draw')!.start).toBeGreaterThanOrEqual(sweep.at(-1)!.start + sweep.at(-1)!.duration);
});

it('takes the known table cards into the defender hand before drawing from the deck', () => {
  let state = durak.start(['a', 'b'], unchangedDeck);
  state = durak.apply(state, 'a', { type: 'durak.attack', cardId: state.hands.a[0].id }, unchangedDeck);
  const before = frame(durak.viewFor(state, 'a'), 2);
  state = durak.apply(state, 'b', { type: 'durak.take' }, unchangedDeck);
  const plan = planMoves(before, frame(durak.viewFor(state, 'a'), 3));
  const take = plan.moves.find(move => move.kind === 'take')!;
  expect(take.to).toMatchObject({ zone: 'hand', seatId: 'b', index: 6 });
  expect(plan.moves.find(move => move.kind === 'draw')!.start).toBeGreaterThanOrEqual(take.start + take.duration);
  expect(plan.cards.find(visual => visual.key === take.key)?.card).toBeUndefined();
});

it('resynchronizes an interrupted scene without replaying unseen moves', () => {
  let state = durak.start(['a', 'b'], unchangedDeck);
  const before = frame(durak.viewFor(state, 'a'), 1);
  const attack = state.hands.a[0];
  state = durak.apply(state, 'a', { type: 'durak.attack', cardId: attack.id }, unchangedDeck);
  const plan = planMoves(before, frame(durak.viewFor(state, 'a'), 4));
  expect(plan.moves).toEqual([]);
  expect(plan.cards.find(visual => visual.key === attack.id)?.spot).toMatchObject({ zone: 'table' });
});
