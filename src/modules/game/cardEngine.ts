export type Suit = 'H' | 'D' | 'C' | 'S';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A';
export type BetPosition = 'P1' | 'P2' | 'P3' | 'P4';
export type HandRankName =
  | 'HighCard'
  | 'OnePair'
  | 'TwoPair'
  | 'ThreeOfAKind'
  | 'Straight'
  | 'Flush'
  | 'FullHouse'
  | 'FourOfAKind'
  | 'StraightFlush'
  | 'RoyalFlush';

export interface Card {
  suit: Suit;
  rank: Rank;
  index: number;
}

export interface EvaluatedHand {
  position: BetPosition | 'dealer';
  cards: Card[];
  rank: number;
  rankName: HandRankName;
  tiebreak: number[];
}

export interface RoundDeal {
  dealer: Card[];
  P1: Card[];
  P2: Card[];
  P3: Card[];
  P4: Card[];
}

export interface RoundOutcome {
  deal: RoundDeal;
  hands: EvaluatedHand[];
  winningPositions: BetPosition[];
  dealerWins: boolean;
}

const RANK_VALUES: Record<Rank, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10,
  J: 11, Q: 12, K: 13, A: 14,
};

const SUITS: Suit[] = ['H', 'D', 'C', 'S'];
const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

const HAND_RANK_NAMES: HandRankName[] = [
  'HighCard',
  'OnePair',
  'TwoPair',
  'ThreeOfAKind',
  'Straight',
  'Flush',
  'FullHouse',
  'FourOfAKind',
  'StraightFlush',
  'RoyalFlush',
];

export const DEFAULT_PAYOUT_MULTIPLIERS: Record<HandRankName, number> = {
  HighCard: 1,
  OnePair: 1,
  TwoPair: 2,
  ThreeOfAKind: 3,
  Straight: 4,
  Flush: 6,
  FullHouse: 10,
  FourOfAKind: 25,
  StraightFlush: 50,
  RoyalFlush: 100,
};

export class CardEngine {
  static createDeck(): Card[] {
    const deck: Card[] = [];
    let index = 0;
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        deck.push({ suit, rank, index });
        index += 1;
      }
    }
    return deck;
  }

  static shuffle<T>(items: T[]): T[] {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j]!, arr[i]!];
    }
    return arr;
  }

  static dealRound(): RoundDeal {
    const deck = this.shuffle(this.createDeck());
    const take = (n: number) => deck.splice(0, n);
    return {
      dealer: take(5),
      P1: take(5),
      P2: take(5),
      P3: take(5),
      P4: take(5),
    };
  }

  static firstTwoIndices(deal: RoundDeal) {
    return {
      dealerCards: deal.dealer.slice(0, 2).map((c) => c.index),
      P1: deal.P1.slice(0, 2).map((c) => c.index),
      P2: deal.P2.slice(0, 2).map((c) => c.index),
      P3: deal.P3.slice(0, 2).map((c) => c.index),
      P4: deal.P4.slice(0, 2).map((c) => c.index),
    };
  }

  static evaluateRound(deal: RoundDeal): RoundOutcome {
    const hands: EvaluatedHand[] = [
      this.evaluateHand('dealer', deal.dealer),
      this.evaluateHand('P1', deal.P1),
      this.evaluateHand('P2', deal.P2),
      this.evaluateHand('P3', deal.P3),
      this.evaluateHand('P4', deal.P4),
    ];

    const dealerHand = hands.find((h) => h.position === 'dealer')!;
    const winningPositions = (['P1', 'P2', 'P3', 'P4'] as BetPosition[]).filter((pos) => {
      const playerHand = hands.find((h) => h.position === pos)!;
      return this.compareHands(playerHand, dealerHand) > 0;
    });

    return {
      deal,
      hands,
      winningPositions,
      dealerWins: winningPositions.length === 0,
    };
  }

  static compareHands(a: EvaluatedHand, b: EvaluatedHand): number {
    if (a.rank !== b.rank) return a.rank - b.rank;
    for (let i = 0; i < Math.max(a.tiebreak.length, b.tiebreak.length); i += 1) {
      const av = a.tiebreak[i] ?? 0;
      const bv = b.tiebreak[i] ?? 0;
      if (av !== bv) return av - bv;
    }
    return 0;
  }

  static evaluateHand(position: EvalPosition, cards: Card[]): EvaluatedHand {
    const values = cards.map((c) => RANK_VALUES[c.rank]).sort((a, b) => b - a);
    const suits = cards.map((c) => c.suit);
    const isFlush = suits.every((s) => s === suits[0]);
    const straightHigh = this.straightHigh(values);
    const counts = this.rankCounts(values);
    const countValues = Object.values(counts).sort((a, b) => b - a);
    const uniqueDesc = [...new Set(values)].sort((a, b) => b - a);

    let rank = 0;
    let rankName: HandRankName = 'HighCard';
    let tiebreak = uniqueDesc;

    const isRoyal = isFlush && straightHigh === 14;
    const isStraightFlush = isFlush && straightHigh > 0;

    if (isRoyal) {
      rank = 9;
      rankName = 'RoyalFlush';
      tiebreak = [14];
    } else if (isStraightFlush) {
      rank = 8;
      rankName = 'StraightFlush';
      tiebreak = [straightHigh];
    } else if (countValues[0] === 4) {
      rank = 7;
      rankName = 'FourOfAKind';
      tiebreak = this.byCountThenRank(counts);
    } else if (countValues[0] === 3 && countValues[1] === 2) {
      rank = 6;
      rankName = 'FullHouse';
      tiebreak = this.byCountThenRank(counts);
    } else if (isFlush) {
      rank = 5;
      rankName = 'Flush';
      tiebreak = values;
    } else if (straightHigh > 0) {
      rank = 4;
      rankName = 'Straight';
      tiebreak = [straightHigh];
    } else if (countValues[0] === 3) {
      rank = 3;
      rankName = 'ThreeOfAKind';
      tiebreak = this.byCountThenRank(counts);
    } else if (countValues[0] === 2 && countValues[1] === 2) {
      rank = 2;
      rankName = 'TwoPair';
      tiebreak = this.byCountThenRank(counts);
    } else if (countValues[0] === 2) {
      rank = 1;
      rankName = 'OnePair';
      tiebreak = this.byCountThenRank(counts);
    }

    return { position, cards, rank, rankName, tiebreak };
  }

  static getPayoutMultiplier(rankName: HandRankName): number {
    return DEFAULT_PAYOUT_MULTIPLIERS[rankName] ?? 1;
  }

  private static straightHigh(values: number[]): number {
    const unique = [...new Set(values)].sort((a, b) => b - a);
    if (unique.includes(14)) unique.push(1);
    unique.sort((a, b) => b - a);

    let run = 1;
    for (let i = 0; i < unique.length - 1; i += 1) {
      if (unique[i]! - 1 === unique[i + 1]) {
        run += 1;
        if (run >= 5) return unique[i - 3] === 1 ? 5 : unique[i - 3]!;
      } else {
        run = 1;
      }
    }
    return 0;
  }

  private static rankCounts(values: number[]): Record<number, number> {
    return values.reduce<Record<number, number>>((acc, v) => {
      acc[v] = (acc[v] ?? 0) + 1;
      return acc;
    }, {});
  }

  private static byCountThenRank(counts: Record<number, number>): number[] {
    return Object.entries(counts)
      .map(([value, count]) => ({ value: Number(value), count }))
      .sort((a, b) => b.count - a.count || b.value - a.value)
      .flatMap(({ value, count }) => Array(count).fill(value));
  }
}

type EvalPosition = BetPosition | 'dealer';
