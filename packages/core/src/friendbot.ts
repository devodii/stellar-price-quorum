import { NetworkError } from './errors.js';
import { withRetry } from './rpc.js';

export const FRIENDBOT_URL = 'https://friendbot.stellar.org';

const ALREADY_FUNDED = 'createAccountAlreadyExist';

export async function fundWithFriendbot(publicKey: string, url = FRIENDBOT_URL): Promise<void> {
  await withRetry(
    async () => {
      const response = await fetch(`${url}?addr=${encodeURIComponent(publicKey)}`);
      if (response.ok) return;
      const body = await response.text();
      if (response.status === 400 && body.includes(ALREADY_FUNDED)) return;
      throw new NetworkError(`friendbot ${url} failed: HTTP ${response.status}`);
    },
    { baseDelayMs: 1000 },
  );
}
