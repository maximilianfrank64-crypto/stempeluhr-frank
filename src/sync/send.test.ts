import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEEPALIVE_MAX_CHARS, sendMessage } from './send';
import type { SyncMessage } from '../core/sync';

const msg = (text: string): SyncMessage => ({
  v: 1,
  employee: 'Test',
  deviceId: 'd1',
  sentAt: '2026-12-05T12:00:00.000Z',
  item: { kind: 'dayNote', date: '2026-12-04', text, address: '', rapport: null },
});

describe('sendMessage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses keepalive only for small messages (browsers refuse keepalive over 64 KB)', async () => {
    const calls: RequestInit[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      calls.push(init);
      return new Response('{}', { status: 200 });
    });
    await sendMessage('https://x/webhook', 'k', msg('kurz'));
    await sendMessage('https://x/webhook', 'k', msg('x'.repeat(KEEPALIVE_MAX_CHARS + 10)));
    expect(calls[0]?.keepalive).toBe(true);
    expect(calls[1]?.keepalive).toBe(false);
  });

  it('reports a network failure as offline and 403 as auth', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(sendMessage('https://x', 'k', msg('a'))).rejects.toThrow('offline');
    vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
    await expect(sendMessage('https://x', 'k', msg('a'))).rejects.toThrow('auth');
  });
});
