import { SYNC_AUTH_HEADER } from '../config';
import type { SyncMessage } from '../core/sync';

/** Stay well below the 64 KB keepalive limit of the browsers (05.12.2026). */
export const KEEPALIVE_MAX_CHARS = 60_000;

/** POST one message to the n8n webhook. Throws with a short reason on failure. */
export async function sendMessage(url: string, accessKey: string, msg: SyncMessage): Promise<void> {
  const body = JSON.stringify(msg);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [SYNC_AUTH_HEADER]: accessKey },
      body,
      // Browsers refuse keepalive requests over 64 KB (TypeError, looked like "offline").
      // Rapport photos make a message much bigger, so keepalive only for small messages.
      keepalive: body.length < KEEPALIVE_MAX_CHARS,
    });
  } catch {
    throw new Error('offline');
  }
  if (res.status === 401 || res.status === 403) throw new Error('auth');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
