import { Router } from 'express';
import prisma from '../../config/db';

const router = Router();

/**
 * GET /api/rounds/history
 * Fetch the last 20 settled rounds.
 */
router.get('/history', async (_req, res) => {
  try {
    const rounds = await prisma.bestOfFiveRound.findMany({
      where: { status: 'SETTLED' },
      orderBy: { startedAt: 'desc' },
      take: 20,
      select: {
        roundId: true,
        roundNumber: true,
        winningPositions: true,
        startedAt: true,
        settledAt: true,
      },
    });

    res.json(rounds);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch round history' });
  }
});

/**
 * GET /api/rounds/:roundId
 * Fetch detailed stats of a specific round, including all bets.
 */
router.get('/:roundId', async (req, res) => {
  try {
    const { roundId } = req.params;

    const round = await prisma.bestOfFiveRound.findUnique({
      where: { roundId },
      include: {
        bets: {
          select: {
            userId: true,
            amount: true,
            position: true,
            winAmount: true,
            netGain: true,
            result: true,
            combination: true,
          },
        },
      },
    });

    if (!round) {
      return res.status(404).json({ error: 'Round not found' });
    }

    res.json(round);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch round details' });
  }
});

export default router;
