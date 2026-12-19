import { createHmac } from 'node:crypto';

/**
 * Server side of the shared call relay (coturn `use-auth-secret`, the TURN REST API scheme): a credential that works
 * only until `expiry`, signed with the relay secret of ONE project + environment (each has its own — see README.md).
 * The secret never leaves the server; the browser/app gets this short-lived pair only.
 * username = "<expiry unix s>:<tenant>-<userId>" — the tenant tag lets the relay's usage log be split per project.
 */
export function turnCredential(o: { secret: string; tenant: string; userId: number | string; ttlSec: number; nowMs?: number }): { username: string; credential: string; expiresAt: number } {
  if (!o.secret) throw new Error('relay secret missing');
  if (!/^[a-z0-9]{1,24}$/.test(o.tenant)) throw new Error('tenant must be 1–24 lowercase letters/digits');
  const ttl = Math.min(Math.max(Math.floor(o.ttlSec), 60), 3600);
  const expiresAt = Math.floor((o.nowMs ?? Date.now()) / 1000) + ttl;
  const username = `${expiresAt}:${o.tenant}-${o.userId}`;
  return { username, credential: createHmac('sha1', o.secret).update(username).digest('base64'), expiresAt };
}
