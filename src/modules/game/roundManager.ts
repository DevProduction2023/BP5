import { Server } from 'socket.io';
import { Mutex } from 'async-mutex';
import crypto from 'crypto';
import prisma from '../../config/db';
import redis from '../../config/redis';
import { env } from '../../config/env';
import { CardEngine, BetPosition, RoundOutcome } from './cardEngine';
import { WalletSyncService } from '../sync/wallet.sync';
import { settlementQueue, PendingBet } from './settlementQueue';

export type GameState = 'PREP' | 'BETTING' | 'ROLLING' | 'RESULT';

interface BatchedBetRequest {
  amount: number;
  position: BetPosition;
  resolve: () => void;
  reject: (err: Error) => void;
}

export class RoundManager {
  private io: Server;
  public sync: WalletSyncService;

  public state: GameState = 'PREP';
  public roundId: string;
  public roundNumber = 0;
  public remainingTimeMs = 0;

  private timer: NodeJS.Timeout | null = null;
  private countdownInterval: NodeJS.Timeout | null = null;
  private phaseEndsAt = 0;

  private pendingBets = new Map<string, BatchedBetRequest[]>();
  private betBatchTimers = new Map<string, NodeJS.Timeout>();
  private userMutexes = new Map<string, Mutex>();
  public lockedBets: PendingBet[] = [];
  private betsSettled = false;
  private hurryUpEmitted = false;

  private currentDeal: RoundOutcome | null = null;
  private winHistory: any[] = [];

  constructor(io: Server) {
    this.io = io;
    this.sync = new WalletSyncService();
    this.roundId = this.generateRoundId();
  }

  private generateRoundId() {
    return `B5-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  }

  private getUserMutex(userId: string): Mutex {
    if (!this.userMutexes.has(userId)) {
      this.userMutexes.set(userId, new Mutex());
    }
    return this.userMutexes.get(userId)!;
  }

  async start() {
    await this.recoverStuckRounds();
    await this.transitionTo('PREP');
  }

  private async recoverStuckRounds() {
    const stuck = await prisma.bestOfFiveRound.findMany({
      where: { status: { in: ['BETTING', 'ROLLING', 'RESULT'] } },
    });

    for (const round of stuck) {
      console.warn(`[RoundManager] Recovering stuck round ${round.roundId}`);
      const byUser = new Map<string, number>();
      for (const bet of this.lockedBets.filter((b) => b.userId)) {
        byUser.set(bet.userId, (byUser.get(bet.userId) ?? 0) + bet.amount);
      }
      for (const [userId, amount] of byUser.entries()) {
        await this.sync.releaseEntryFee(userId, amount, round.roundId).catch(console.error);
      }
      await prisma.bestOfFiveRound.update({
        where: { roundId: round.roundId },
        data: { status: 'SETTLED', settledAt: new Date() },
      });
    }
  }

  private async transitionTo(newState: GameState) {
    this.state = newState;
    let duration = 0;

    switch (newState) {
      case 'PREP': {
        if (this.lockedBets.length > 0 && !this.betsSettled) {
          for (const [userId, bets] of this.groupBetsByUser(this.lockedBets).entries()) {
            const total = bets.reduce((s, b) => s + b.amount, 0);
            await this.sync.releaseEntryFee(userId, total, this.roundId).catch(console.error);
          }
        }

        this.roundId = this.generateRoundId();
        this.lockedBets = [];
        this.pendingBets.clear();
        this.betsSettled = false;
        this.hurryUpEmitted = false;
        this.currentDeal = null;
        duration = env.PREP_TIMER_MS;

        // Load recent history to broadcast
        try {
          const history = await redis.lrange('b5:history', 0, 99);
          this.winHistory = history.map(h => JSON.parse(h));
        } catch (err) {
          console.error('Error loading history from redis:', err);
        }

        const round = await prisma.bestOfFiveRound.create({
          data: {
            roundId: this.roundId,
            status: 'PREP',
          },
        });
        this.roundNumber = round.roundNumber;
        break;
      }
      case 'BETTING':
        duration = env.BET_TIMER_MS;
        await prisma.bestOfFiveRound.update({
          where: { roundId: this.roundId },
          data: { status: 'BETTING' },
        });
        break;
      case 'ROLLING':
        duration = env.ROLLING_TIMER_MS;
        await prisma.bestOfFiveRound.update({
          where: { roundId: this.roundId },
          data: { status: 'ROLLING' },
        });
        this.currentDeal = CardEngine.evaluateRound(CardEngine.dealRound());
        this.io.emit('best_of_five:firstTwoCards', CardEngine.firstTwoIndices(this.currentDeal.deal));
        break;
      case 'RESULT':
        duration = env.RESULT_TIMER_MS;
        await prisma.bestOfFiveRound.update({
          where: { roundId: this.roundId },
          data: { status: 'RESULT' },
        });
        await this.settleRound();
        break;
    }

    this.remainingTimeMs = duration;
    this.phaseEndsAt = Date.now() + duration;
    this.broadcastState();
    this.startCountdownTicker();

    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.nextState(), duration);
  }

  private startCountdownTicker() {
    if (this.countdownInterval) clearInterval(this.countdownInterval);
    this.countdownInterval = setInterval(() => {
      this.remainingTimeMs = Math.max(0, this.phaseEndsAt - Date.now());

      if (this.state === 'BETTING' && this.remainingTimeMs <= 15000 && !this.hurryUpEmitted) {
        this.hurryUpEmitted = true;
        this.io.emit('best_of_five:hurry_up', { remainingTimeMs: this.remainingTimeMs });
      }

      if (this.remainingTimeMs <= 0 && this.countdownInterval) {
        clearInterval(this.countdownInterval);
      }
    }, 1000);
  }

  private async nextState() {
    switch (this.state) {
      case 'PREP':
        return this.transitionTo('ROLLING');
      case 'ROLLING':
        return this.transitionTo('BETTING');
      case 'BETTING':
        return this.transitionTo('RESULT');
      case 'RESULT':
        return this.transitionTo('PREP');
    }
  }

  public placeBet(userId: string, amount: number, position: BetPosition): Promise<void> {
    if (this.state !== 'BETTING') {
      return Promise.reject(new Error('Betting is closed'));
    }
    if (amount <= 0) {
      return Promise.reject(new Error('Invalid bet amount'));
    }

    return new Promise((resolve, reject) => {
      const batch = this.pendingBets.get(userId) ?? [];
      batch.push({ amount, position, resolve, reject });
      this.pendingBets.set(userId, batch);

      if (!this.betBatchTimers.has(userId)) {
        const timer = setTimeout(() => this.flushUserBets(userId), 250);
        this.betBatchTimers.set(userId, timer);
      }
    });
  }

  public async cancelBets(userId: string) {
    if (this.state !== 'BETTING') {
      throw new Error('Cannot cancel bets outside betting window');
    }

    const pending = this.pendingBets.get(userId);
    if (pending?.length) {
      const timer = this.betBatchTimers.get(userId);
      if (timer) clearTimeout(timer);
      this.betBatchTimers.delete(userId);
      this.pendingBets.delete(userId);
      for (const req of pending) req.resolve();
    }

    const userLocked = this.lockedBets.filter((b) => b.userId === userId);
    if (userLocked.length === 0) return;

    const total = userLocked.reduce((s, b) => s + b.amount, 0);
    await this.sync.releaseEntryFee(userId, total, this.roundId);
    this.lockedBets = this.lockedBets.filter((b) => b.userId !== userId);
  }

  private async flushUserBets(userId: string) {
    this.betBatchTimers.delete(userId);
    const requests = this.pendingBets.get(userId) ?? [];
    this.pendingBets.delete(userId);
    if (requests.length === 0) return;

    const mutex = this.getUserMutex(userId);
    await mutex.runExclusive(async () => {
      const bets: PendingBet[] = requests.map((r) => ({
        userId,
        amount: r.amount,
        position: r.position,
      }));
      const totalAmount = bets.reduce((s, b) => s + b.amount, 0);

      try {
        await this.sync.lockEntryFee(userId, totalAmount, this.roundId);
        this.lockedBets.push(...bets);
        this.io.to(`user:${userId}`).emit('best_of_five:bet_confirmed', { bets });
        for (const bet of bets) {
          this.io.emit('best_of_five:bet_placed', {
            userId,
            amount: bet.amount,
            position: bet.position,
          });
        }
        requests.forEach((r) => r.resolve());
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Bet lock failed';
        this.io.to(`user:${userId}`).emit('best_of_five:error', { message });
        requests.forEach((r) => r.reject(new Error(message)));
      }
    });
  }

  private async settleRound() {
    if (!this.currentDeal) {
      this.currentDeal = CardEngine.evaluateRound(CardEngine.dealRound());
    }

    const outcome = this.currentDeal;
    this.betsSettled = true;

    this.io.emit('best_of_five:session_result', {
      winningPositions: outcome.winningPositions,
      dealerWins: outcome.dealerWins,
      winning_details: {
        win_cards_position: outcome.winningPositions.map((pos) => {
          const hand = outcome.hands.find((h) => h.position === pos)!;
          return { player_name: pos, combination: hand.rankName };
        }),
        win_combinations: outcome.hands.map((h) => ({
          player_name: h.position,
          combination: h.rankName,
          sortedCards: h.cards.map((c) => c.index),
        })),
      },
    });

    try {
      const historyEntry = JSON.stringify({
        roundId: this.roundId,
        winningPositions: outcome.winningPositions,
        dealerWins: outcome.dealerWins
      });
      await redis.lpush('b5:history', historyEntry);
      await redis.ltrim('b5:history', 0, 99); // keep last 100
    } catch (err) {
      console.error('Failed to update redis history:', err);
    }

    if (this.lockedBets.length > 0) {
      await settlementQueue.add(`settle-${this.roundId}`, {
        roundId: this.roundId,
        roundNumber: this.roundNumber,
        outcome,
        bets: [...this.lockedBets],
      });
    } else {
      const dealerHand = outcome.hands.find((h) => h.position === 'dealer')?.rankName ?? null;
      await prisma.bestOfFiveRound.update({
        where: { roundId: this.roundId },
        data: {
          status: 'SETTLED',
          winningPositions: outcome.winningPositions,
          dealerHand,
          cardsSnapshot: outcome.deal as object,
          settledAt: new Date(),
        },
      });
    }
  }

  public getPublicState(userId?: string) {
    const publicBets = this.lockedBets.map((b) => ({
      userId: b.userId,
      amount: b.amount,
      position: b.position,
    }));

    return {
      roundId: this.roundId,
      state: this.state,
      remainingTimeMs: this.remainingTimeMs,
      history: this.winHistory,
      bets: publicBets,
      myBets: userId ? publicBets.filter((b) => b.userId === userId) : [],
    };
  }

  private broadcastState() {
    this.io.emit('best_of_five:state', this.getPublicState());
  }

  private groupBetsByUser(bets: PendingBet[]) {
    const map = new Map<string, PendingBet[]>();
    for (const bet of bets) {
      const list = map.get(bet.userId) ?? [];
      list.push(bet);
      map.set(bet.userId, list);
    }
    return map;
  }
}

export type { PendingBet, BetPosition };
