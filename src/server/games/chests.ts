import { RANKS } from '../../shared/protocol.ts';
import type { ActionOption, Card, Rank, SeatId } from '../../shared/protocol.ts';
import { deal, deck36, isRank, isSuit, nextSeat, shuffled } from './cards.ts';
import type { Random } from './cards.ts';
import { gameView, requireAction } from './game.ts';
import type { GameModule, GameState } from './game.ts';

type Question = { targetSeatId: SeatId; rank: Rank; count?: number };

export interface ChestsState extends GameState {
  mode: 'chests';
  deck: Card[];
  scores: Record<SeatId, number>;
  question: Question | null;
  turnsWithoutTransfer: number;
}

function collect(state: ChestsState, seat: SeatId) {
  const hand = state.hands[seat];
  const completed = RANKS.filter(rank => hand.filter(card => card.rank === rank).length === 4);
  state.hands[seat] = hand.filter(card => !completed.includes(card.rank));
  state.scores[seat] += completed.length;
}

function targets(state: ChestsState, seat: SeatId): SeatId[] {
  return state.seats.filter(other => other !== seat && state.hands[other].length > 0);
}

function finishIfReady(state: ChestsState) {
  const scores = Object.values(state.scores);
  if (scores.reduce((total, score) => total + score, 0) !== RANKS.length
    && (state.deck.length > 0 || state.turnsWithoutTransfer < state.seats.length)) return;
  const best = Math.max(...scores);
  const leaders = state.seats.filter(seat => state.scores[seat] === best);
  state.result = leaders.length === 1 ? { type: 'winner', seatId: leaders[0] } : { type: 'draw' };
  state.turnSeatId = null;
}

function drawAndPass(state: ChestsState, seat: SeatId) {
  const drawn = state.deck.shift();
  if (drawn) state.hands[seat].push(drawn);
  else state.turnsWithoutTransfer++;
  state.turnSeatId = nextSeat(state.seats, seat)!;
}

function skipWithoutTargets(state: ChestsState) {
  // Drawing and passing also handles a deal whose hands were all filed as chests.
  while (state.turnSeatId) {
    if (targets(state, state.turnSeatId).length) return;
    const seat = state.turnSeatId;
    drawAndPass(state, seat);
    collect(state, seat);
    finishIfReady(state);
  }
}

function transfer(state: ChestsState, from: SeatId, to: SeatId, cards: Card[]) {
  const moved = new Set(cards.map(card => card.id));
  state.hands[from] = state.hands[from].filter(card => !moved.has(card.id));
  state.hands[to].push(...cards);
}

function autoTransfer(state: ChestsState, seat: SeatId, question: Question, random: Random) {
  if (state.seats.length !== 3) return;
  const third = state.seats.find(other => other !== seat && other !== question.targetSeatId)!;
  const matching = state.hands[third].filter(card => card.rank === question.rank);
  if (matching.length) transfer(state, third, seat, [matching[Math.floor(random() * matching.length)]]);
}

export const chests: GameModule<ChestsState> = {
  start(seats, random) {
    const deck = shuffled(deck36(), random);
    const state: ChestsState = {
      mode: 'chests', seats, deck, hands: deal(deck, seats, seats.length * 4),
      scores: Object.fromEntries(seats.map(seat => [seat, 0])),
      turnSeatId: seats[0], result: null, question: null, turnsWithoutTransfer: 0,
    };
    for (const seat of seats) collect(state, seat);
    finishIfReady(state);
    skipWithoutTargets(state);
    return state;
  },

  apply(state, seat, action, random) {
    requireAction(!state.result && state.turnSeatId === seat);
    const question = state.question;
    if (!question) {
      requireAction(action.type === 'chests.rank' && isRank(action.rank) && targets(state, seat).includes(action.targetSeatId));
      return { ...state, question: { targetSeatId: action.targetSeatId, rank: action.rank } };
    }

    if (question.count === undefined) {
      requireAction(action.type === 'chests.count' && Number.isInteger(action.count) && action.count >= 1 && action.count <= 4);
      return { ...state, question: { ...question, count: action.count } };
    }

    requireAction(action.type === 'chests.suits' && Array.isArray(action.suits)
      && action.suits.length === question.count && action.suits.every(isSuit)
      && new Set(action.suits).size === question.count);
    const next = structuredClone(state);
    const matching = next.hands[question.targetSeatId].filter(card => card.rank === question.rank);
    if (matching.length === question.count && matching.every(card => action.suits.includes(card.suit))) {
      transfer(next, question.targetSeatId, seat, matching);
      autoTransfer(next, seat, question, random);
      next.turnsWithoutTransfer = 0;
    } else {
      drawAndPass(next, seat);
    }
    collect(next, seat);
    next.question = null;
    finishIfReady(next);
    skipWithoutTargets(next);
    return next;
  },

  viewFor(state, seat) {
    const question = state.question;
    const step = !question ? 'rank' : question.count === undefined ? 'count' : 'suits';
    const actions: ActionOption[] = [];
    if (!state.result && state.turnSeatId === seat) {
      if (!question) actions.push({ type: 'chests.rank', targetSeatIds: targets(state, seat) });
      else if (question.count === undefined) actions.push({ type: 'chests.count', min: 1, max: 4 });
      else actions.push({ type: 'chests.suits', count: question.count });
    }
    return gameView(state, seat, {
      mode: 'chests', deckSize: state.deck.length, scores: state.scores, step,
      question: state.turnSeatId === seat ? question : null,
    }, actions);
  },
};
