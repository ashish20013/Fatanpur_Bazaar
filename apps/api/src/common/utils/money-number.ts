import type { Knex } from 'knex';
import { istDate, istYmd } from './time';

/** "PC-20261225-0007": one counter per kind and day; call inside the caller's transaction. */
export async function moneyNumber(trx: Knex.Transaction, prefix: 'PC' | 'WD'): Promise<string> {
  await trx.raw('INSERT INTO money_number_seq (prefix, day, n) VALUES (?, ?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE n = LAST_INSERT_ID(n + 1)', [prefix, istDate()]);
  const n = Number(((await trx.raw('SELECT LAST_INSERT_ID() AS n')) as [{ n: number }[]])[0][0]!.n);
  return `${prefix}-${istYmd()}-${String(n).padStart(4, '0')}`;
}
