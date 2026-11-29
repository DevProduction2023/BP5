import { Server, Socket } from 'socket.io';
import { verifySocketGLT } from '../middleware/auth';
import { RoundManager } from '../modules/game/roundManager';
import { BetPosition } from '../modules/game/cardEngine';

interface SocketUser {
  userId: string;
  email: string;
}

export const setupSocketHandlers = (io: Server, roundManager: RoundManager) => {
  io.use(verifySocketGLT);

  io.on('connection', (socket: Socket) => {
    const user = (socket as Socket & { user: SocketUser }).user;
    console.log(`User connected: ${user.userId}`);

    socket.join(`user:${user.userId}`);
    socket.emit('best_of_five:state', roundManager.getPublicState(user.userId));

    socket.on('best_of_five:place_bet', async (data: { amount: number; position: BetPosition }) => {
      try {
        if (!data.amount || !data.position) throw new Error('Invalid payload');
        await roundManager.placeBet(user.userId, data.amount, data.position);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Bet failed';
        socket.emit('best_of_five:error', { message });
      }
    });

    socket.on('best_of_five:cancel_bet', async () => {
      try {
        await roundManager.cancelBets(user.userId);
        socket.emit('best_of_five:state', roundManager.getPublicState(user.userId));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Cancel failed';
        socket.emit('best_of_five:error', { message });
      }
    });

    socket.on('disconnect', () => {
      console.log(`User disconnected: ${user.userId}`);
    });
  });
};
