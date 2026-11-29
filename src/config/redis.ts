import Redis from 'ioredis';
import { env } from './env';

const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null, // REQUIRED to be null by BullMQ for background queues
  enableOfflineQueue: true, // Allow commands to queue while reconnecting
  retryStrategy: (times) => {
    if (times > 10) {
      return null; // Stop retrying after 10 attempts
    }
    return Math.min(times * 100, 3000);
  },
});

redis.on('connect', () => {
  console.log('✅ Redis connected');
});

redis.on('error', (error) => {
  console.error('❌ Redis error:', error.message);
});

export async function connectRedis() {
  try {
    await redis.ping();
    console.log('✅ Redis connection verified');
  } catch (error) {
    console.error('❌ Redis connection failed:', error);
    throw error;
  }
}

export async function disconnectRedis() {
  await redis.quit();
  console.log('🔌 Redis disconnected');
}

export default redis;
