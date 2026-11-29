import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import rateLimit from 'express-rate-limit';
import { env } from './config/env';
import { connectDatabases } from './config/db';
import redis from './config/redis';
import { setupSocketHandlers } from './socket/index';
import { RoundManager } from './modules/game/roundManager';
import { startSettlementWorker } from './modules/game/settlementQueue';
import historyRoutes from './modules/game/history.routes';
import { startBotManager } from './modules/game/botManager';

const app = express();
app.use(express.json());

const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 100, // limit each IP to 100 requests per windowMs
  message: { error: 'Too many requests, please try again later.' }
});

app.use('/api', apiLimiter);
app.use('/api/rounds', historyRoutes);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'best-of-five-backend' });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: env.ALLOWED_ORIGINS.split(',') },
});

const subClient = redis.duplicate();
io.adapter(createAdapter(redis, subClient));

async function bootstrap() {
  await connectDatabases();

  const roundManager = new RoundManager(io);
  await roundManager.start();

  setupSocketHandlers(io, roundManager);
  startSettlementWorker();
  startBotManager(roundManager, io);

  httpServer.listen(env.PORT, () => {
    console.log(`Best Of Five Backend listening on port ${env.PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Best of Five backend:', err);
  process.exit(1);
});
