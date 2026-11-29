import { PrismaClient } from '../generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { env } from './env';

const pgPool = new Pool({
  connectionString: env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
  statement_timeout: 10000,
  idleTimeoutMillis: 30000,
});

const adapter = new PrismaPg(pgPool);

const prisma = new PrismaClient({
  log: ['error', 'warn'],
  errorFormat: 'pretty',
  adapter,
});

export async function connectDatabases() {
  let attempts = 0;
  const maxAttempts = 5;

  while (attempts < maxAttempts) {
    try {
      await prisma.$connect();
      console.log('✅ PostgreSQL connected');
      return;
    } catch (error) {
      attempts++;
      console.error(`❌ Database connection failed (Attempt ${attempts} of ${maxAttempts}):`, error);
      if (attempts >= maxAttempts) {
        throw error;
      }
      // Wait 2 seconds before retrying
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }
}

export async function disconnectDatabases() {
  await prisma.$disconnect();
  console.log('🔌 Databases disconnected');
}

export default prisma;
