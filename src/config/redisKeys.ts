export const RedisKeys = {
  currentRound: () => 'b5:round:current',
  session: (userId: string) => `b5:session:${userId}`,
  lock: (roundId: string, userId: string) => `b5:lock:${roundId}:${userId}`,
  winHistory: (roomCode = 'global') => `b5:history:${roomCode}`,
} as const;
