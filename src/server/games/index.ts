import type { Mode } from '../../shared/protocol.ts';
import { bluff } from './bluff.ts';
import { chests } from './chests.ts';
import { durak } from './durak.ts';
import type { GameModule, GameState } from './game.ts';
import { oldMaid } from './old-maid.ts';

function register<State extends GameState>(mode: State['mode'], game: GameModule<State>): GameModule {
  function stateForMode(state: GameState): State {
    if (state.mode !== mode) throw new Error(`Game state ${state.mode} does not match mode ${mode}`);
    return state as State;
  }
  return {
    start: game.start,
    apply: (state, seat, action, random) => game.apply(stateForMode(state), seat, action, random),
    viewFor: (state, seat) => game.viewFor(stateForMode(state), seat),
  };
}

const games: Record<Mode, GameModule> = {
  chests: register('chests', chests),
  durak: register('durak', durak),
  'old-maid': register('old-maid', oldMaid),
  bluff: register('bluff', bluff),
};

export function gameFor(mode: Mode): GameModule {
  return games[mode];
}
