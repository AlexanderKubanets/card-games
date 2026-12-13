import { expect, it } from 'vitest';
import { gameFor } from '../src/server/games/index.ts';
import { MODES } from '../src/shared/protocol.ts';
import type { ActionOption, GameAction } from '../src/shared/protocol.ts';

function choose(options: ActionOption[], random: () => number): GameAction {
  const action = options.find(option => option.type === 'durak.pass') ?? options[0];
  if (!action) throw new Error('The active player has no action');
  switch (action.type) {
    case 'chests.rank': return { type: action.type, rank: 'A', targetSeatId: action.targetSeatIds[0] };
    case 'chests.count': return { type: action.type, count: 4 };
    case 'chests.suits': return { type: action.type, suits: ['clubs', 'diamonds', 'spades', 'hearts'] };
    case 'durak.attack':
    case 'durak.cover':
    case 'durak.throw':
      return { type: action.type, cardId: action.cardIds[Math.floor(random() * action.cardIds.length)] };
    case 'old-maid.draw': return { type: action.type, index: Math.floor(random() * action.count) };
    case 'bluff.play': return { type: action.type, rank: action.declaredRank ?? 'A', cardIds: action.cardIds.slice(0, 4) };
    default: return { type: action.type };
  }
}

for (const mode of MODES) {
  it.each([5, 6])(`plays ${mode} to a result with %i seats`, capacity => {
    const seats = Array.from({ length: capacity }, (_, index) => String(index));
    let seed = 8913;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const game = gameFor(mode);
    let state = game.start(seats, random);
    for (let turn = 0; turn < 600 && !state.result; turn++) {
      const seatId = state.turnSeatId!;
      expect(seats).toContain(seatId);
      const { actions } = game.viewFor(state, seatId);
      state = game.apply(state, seatId, choose(actions, random), random);
    }
    expect(state.result).not.toBeNull();
    expect(state.turnSeatId).toBeNull();
    for (const seatId of seats) expect(game.viewFor(state, seatId).actions).toEqual([]);
  });
}
