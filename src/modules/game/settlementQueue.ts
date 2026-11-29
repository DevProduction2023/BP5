import { Queue, Worker, Job } from 'bullmq';
import redis from '../../config/redis';
import prisma from '../../config/db';
import {
  BetPosition,
  CardEngine,
  HandRankName,
  RoundOutcome,
} from './cardEngine';
import { WalletSyncService, GameConcludedPlayer } from '../sync/wallet.sync';

export interface PendingBet {
  userId: string;
  amount: number;
  position: BetPosition;
}

export interface SettlementJobData {
  roundId: string;
  roundNumber: number;
  outcome: RoundOutcome;
  bets: PendingBet[];
}

const syncService = new WalletSyncService();

export const settlementQueue = new Queue<SettlementJobData>('b5-settlement', {
  connection: redis as never,
  defaultJobOptions: {
    attempts: 10,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: true,
  },
});

function handByPosition(outcome: RoundOutcome, position: BetPosition | 'dealer') {
  return outcome.hands.find((h) => h.position === position)!;
}

export function startSettlementWorker() {
  const worker = new Worker<SettlementJobData>(
    'b5-settlement',
    async (job: Job<SettlementJobData>) => {
      const { roundId, roundNumber, outcome, bets } = job.data;
      console.log(`[BullMQ] Settling Best of Five round ${roundId}`);

      const playerResults = new Map<string, GameConcludedPlayer>();
      const dbPromises: Promise<unknown>[] = [];
      const merged = new Map<string, { amount: number; position: BetPosition }>();

      for (const bet of bets) {
        const key = `${bet.userId}:${bet.position}`;
        const existing = merged.get(key) ?? { amount: 0, position: bet.position };
        existing.amount += bet.amount;
        merged.set(key, existing);
      }

      for (const [key, bet] of merged.entries()) {
        const [userId] = key.split(':');
        const isWin = outcome.winningPositions.includes(bet.position);
        const playerHand = handByPosition(outcome, bet.position);
        const multiplier = isWin ? CardEngine.getPayoutMultiplier(playerHand.rankName) : 0;
        const winAmount = isWin ? (multiplier + 1) * bet.amount : 0;
        const netGain = winAmount - bet.amount;
        const result: 'WIN' | 'LOSS' = isWin ? 'WIN' : 'LOSS';

        const aggregate = playerResults.get(userId!) ?? {
          userId: userId!,
          rank: 2,
          entryFee: 0,
          prize: 0,
          netGain: 0,
          result: 'LOSS' as const,
        };

        aggregate.entryFee += bet.amount;
        aggregate.prize += winAmount;
        aggregate.netGain += netGain;
        if (aggregate.netGain > 0) {
          aggregate.result = 'WIN';
          aggregate.rank = 1;
        }
        playerResults.set(userId!, aggregate);

        dbPromises.push(
          prisma.bestOfFiveBet.upsert({
            where: {
              roundId_userId_position: {
                roundId,
                userId: userId!,
                position: bet.position,
              },
            },
            create: {
              roundId,
              userId: userId!,
              amount: bet.amount,
              position: bet.position,
              combination: playerHand.rankName,
              winAmount,
              netGain,
              result,
              isWin,
            },
            update: {
              amount: bet.amount,
              combination: playerHand.rankName,
              winAmount,
              netGain,
              result,
              isWin,
            },
          }),
        );
      }

      const players = Array.from(playerResults.values());

      if (players.length > 0) {
        await syncService.sendGameConcluded(roundId, `B5-${roundNumber}`, 0, players);
      }

      try {
        await prisma.bestOfFiveRound.update({
          where: { roundId },
          data: {
            status: 'SETTLED',
            winningPositions: outcome.winningPositions,
            dealerHand: handByPosition(outcome, 'dealer').rankName,
            cardsSnapshot: outcome.deal as object,
            settledAt: new Date(),
          },
        });
        await Promise.all(dbPromises);
      } catch (dbErr) {
        console.error(`[BullMQ] DB error for round ${roundId}. Wallet sync succeeded.`, dbErr);
      }

      console.log(`[BullMQ] Settlement completed for round ${roundId}`);
    },
    { connection: redis as never },
  );

  worker.on('failed', (job, err) => {
    console.error(`[BullMQ] Job ${job?.id} failed:`, err.message);
  });

  return worker;
}

export type { HandRankName };
