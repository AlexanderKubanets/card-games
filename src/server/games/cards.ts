import { randomInt } from 'node:crypto';
import { RANKS, SUITS } from '../../shared/protocol.ts';
import type { Card, Rank, SeatId, Suit } from '../../shared/protocol.ts';

export type Random = () => number;

export const serverRandom: Random = () => randomInt(0x1000000) / 0x1000000;

export function isRank(value: unknown): value is Rank {
  return RANKS.some(rank => rank === value);
}

export function isSuit(value: unknown): value is Suit {
  return SUITS.some(suit => suit === value);
}

export function deck36(): Card[] {
  return SUITS.flatMap(suit => RANKS.map(rank => ({ id: `${rank}-${suit}`, rank, suit })));
}

export function shuffled(cards: Card[], random: Random): Card[] {
  const deck = [...cards];
  for (let index = deck.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [deck[index], deck[swap]] = [deck[swap], deck[index]];
  }
  return deck;
}

export function deal(deck: Card[], seats: SeatId[], size = deck.length): Record<SeatId, Card[]> {
  const hands: Record<SeatId, Card[]> = Object.fromEntries(seats.map(seat => [seat, []]));
  for (let index = 0; index < size; index++) {
    hands[seats[index % seats.length]].push(deck.shift()!);
  }
  return hands;
}

export function seatOrder(seats: SeatId[], start: SeatId): SeatId[] {
  const index = seats.indexOf(start);
  return [...seats.slice(index), ...seats.slice(0, index)];
}

export function nextSeat(seats: SeatId[], after: SeatId, eligible = (_seat: SeatId) => true): SeatId | undefined {
  const [current, ...others] = seatOrder(seats, after);
  return [...others, current].find(eligible);
}
