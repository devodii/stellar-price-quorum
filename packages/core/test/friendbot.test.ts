import { afterEach, describe, expect, it, vi } from 'vitest';
import { NetworkError } from '../src/errors.js';
import { fundWithFriendbot } from '../src/friendbot.js';
import { SOURCE_ACCOUNT } from './support.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stubFetch(...responses: { ok: boolean; status: number; body?: string }[]) {
  const fetchStub = vi.fn();
  for (const response of responses) {
    fetchStub.mockResolvedValueOnce({
      ok: response.ok,
      status: response.status,
      text: async () => response.body ?? '',
    });
  }
  vi.stubGlobal('fetch', fetchStub);
  return fetchStub;
}

describe('fundWithFriendbot', () => {
  it('asks friendbot to fund the address', async () => {
    const fetchStub = stubFetch({ ok: true, status: 200 });
    await fundWithFriendbot(SOURCE_ACCOUNT, 'http://friendbot.test');
    expect(fetchStub).toHaveBeenCalledWith(`http://friendbot.test?addr=${SOURCE_ACCOUNT}`);
  });

  it('treats an already funded account as success', async () => {
    stubFetch({ ok: false, status: 400, body: 'op_already_exists createAccountAlreadyExist' });
    await expect(fundWithFriendbot(SOURCE_ACCOUNT)).resolves.toBeUndefined();
  });

  it('retries a failed request', async () => {
    vi.useFakeTimers();
    const fetchStub = stubFetch({ ok: false, status: 503 }, { ok: true, status: 200 });
    const done = fundWithFriendbot(SOURCE_ACCOUNT);
    await vi.runAllTimersAsync();
    await done;
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it('gives up with the status after the last attempt', async () => {
    vi.useFakeTimers();
    stubFetch({ ok: false, status: 500 }, { ok: false, status: 500 }, { ok: false, status: 500 });
    const outcome = expect(fundWithFriendbot(SOURCE_ACCOUNT)).rejects.toThrow(NetworkError);
    await vi.runAllTimersAsync();
    await outcome;
  });
});
