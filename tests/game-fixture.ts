import { deck36 } from '../src/server/games/cards.ts';
import type { Rank, Suit } from '../src/shared/protocol.ts';

const cards = deck36();

export function card(rank: Rank, suit: Suit) {
  return cards.find(card => card.rank === rank && card.suit === suit)!;
}

export const unchangedDeck = () => 0.999999;

export function randomForDeck(desired: ReturnType<typeof deck36>) {
  const deck = deck36();
  const values: number[] = [];
  for (let index = deck.length - 1; index > 0; index--) {
    const swap = deck.findIndex(card => card.id === desired[index].id);
    values.push((swap + 0.5) / (index + 1));
    [deck[index], deck[swap]] = [deck[swap], deck[index]];
  }
  return () => values.shift() ?? 0;
}
