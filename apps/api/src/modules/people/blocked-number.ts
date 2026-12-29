import type { Knex } from 'knex';
import type { Env } from '../../config/config.module';
import { hmacSha256 } from '../../common/utils/hash';

type Secret = Pick<Env, 'APP_SECRET'>;

/** Keyed, because ten digits can be guessed back from a plain hash. `phone` is the stored form (91 + 10 digits). */
export function numberHash(phone: string, env: Secret): string {
  return hmacSha256(`blocked-number:${phone}`, env.APP_SECRET);
}

/** Has the shop shut this number out? Asked before an account is opened for it, by the person or by an admin. */
export async function isNumberBlocked(db: Knex | Knex.Transaction, phone: string, env: Secret): Promise<boolean> {
  return Boolean(await db('blocked_numbers').where({ phone_hash: numberHash(phone, env) }).first('id'));
}
