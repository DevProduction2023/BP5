import crypto from 'crypto';
import { env } from '../../config/env';

export interface SyncEvent {
  type: 'ENTRY_FEE_LOCK' | 'ENTRY_FEE_RELEASE' | 'GAME_CONCLUDED' | 'PLAYER_DISCONNECTED';
  payload: Record<string, unknown>;
  nonce: string;
  exp: number;
  signature?: string;
}

export interface GameConcludedPlayer {
  userId: string;
  rank: number;
  entryFee: number;
  prize: number;
  netGain: number;
  result: 'WIN' | 'LOSS';
}

export class WalletSyncService {
  private platformUrl: string;
  private webhookSecret: string;

  constructor() {
    this.platformUrl = env.PLATFORM_WEBHOOK_URL;
    this.webhookSecret = env.GAME_WEBHOOK_SECRET;
  }

  private generateNonce(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }

  private signEvent(event: SyncEvent): string {
    const { signature: _sig, ...rest } = event;
    return crypto.createHmac('sha256', this.webhookSecret).update(JSON.stringify(rest)).digest('hex');
  }

  async sendEvent(type: SyncEvent['type'], payload: Record<string, unknown>): Promise<void> {
    const nonce = this.generateNonce();
    const exp = Math.floor(Date.now() / 1000) + 300;

    const event: SyncEvent = { type, payload, nonce, exp };
    event.signature = this.signEvent(event);

    let baseUrl = this.platformUrl.replace(/\/$/, '');
    if (!baseUrl.endsWith('/webhook') && !baseUrl.endsWith('/webhook/sync') && !baseUrl.endsWith('/sync')) {
      baseUrl += '/webhook';
    }
    const url = baseUrl.endsWith('/sync') ? baseUrl : `${baseUrl}/sync`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
    });

    if (!response.ok) {
      let errorMsg = response.statusText;
      try {
        const errBody = (await response.json()) as { error?: string };
        if (errBody?.error) errorMsg = errBody.error;
      } catch {
        // ignore parse errors
      }
      throw new Error(`Platform webhook failed [${type}]: ${response.status} ${errorMsg}`);
    }
  }

  async lockEntryFee(userId: string, amount: number, gameId: string): Promise<void> {
    await this.sendEvent('ENTRY_FEE_LOCK', { userId, amount, gameId });
  }

  async releaseEntryFee(userId: string, amount: number, gameId: string): Promise<void> {
    await this.sendEvent('ENTRY_FEE_RELEASE', { userId, amount, gameId });
  }

  async sendGameConcluded(
    gameId: string,
    roomCode: string,
    entryFee: number,
    players: GameConcludedPlayer[],
  ): Promise<void> {
    const payload = {
      gameId,
      gameName: 'BEST_OF_FIVE',
      roomCode,
      entryFee,
      finishedAt: new Date().toISOString(),
      players,
    };

    const maxRetries = 3;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        await this.sendEvent('GAME_CONCLUDED', payload);
        return;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, attempt * 1000));
        }
      }
    }

    throw new Error(`GAME_CONCLUDED failed after ${maxRetries} retries: ${lastError?.message}`);
  }
}
