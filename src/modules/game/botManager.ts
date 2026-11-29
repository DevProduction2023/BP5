import { Server } from 'socket.io';
import { RoundManager } from './roundManager';
import { BetPosition } from './cardEngine';
import { env } from '../../config/env';

export function startBotManager(roundManager: RoundManager, io: Server) {
  const positions: BetPosition[] = ['P1', 'P2', 'P3', 'P4'];

  setInterval(() => {
    // Only place bot bets during the BETTING phase
    if (roundManager.state !== 'BETTING') return;

    // Simulate bot activity (peak vs offpeak can be extended here)
    const activeBotsCount = Math.floor(Math.random() * 5) + 2; // 2 to 6 bots active

    for (let i = 0; i < activeBotsCount; i++) {
      setTimeout(() => {
        // Prevent betting if state changed during timeout
        if (roundManager.state !== 'BETTING') return;

        const randomPosition = positions[Math.floor(Math.random() * positions.length)];
        const fakeAmount = [10, 50, 100, 500][Math.floor(Math.random() * 4)];
        
        // Emit a fake bet_placed event to all clients to simulate activity
        // These don't affect real money or real settlement
        io.emit('best_of_five:others_bet', {
          userId: `bot_${Math.random().toString(36).substr(2, 5)}`,
          amount: fakeAmount,
          position: randomPosition,
        });

      }, Math.random() * 2000); // random delay up to 2s
    }
  }, 3000); // Run bot loop every 3 seconds during betting
}
