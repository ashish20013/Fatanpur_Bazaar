import type { Knex } from 'knex';
import { sortRoles, type Role } from '@fb/shared-types';
import { AppError } from './errors';
import { isGlobalAdmin, type AuthUser } from './types';

/** SQL for "this account has one of these roles", as its main one or beside it (C292). `alias` = how the query calls `users`. */
export function holdsRole(alias: string, ...roles: Role[]): (b: Knex.QueryBuilder) => void {
  return (b) => {
    b.whereIn(`${alias}.role`, roles).orWhereExists(function (this: Knex.QueryBuilder) {
      this.select(1).from('user_roles as held').whereRaw('held.user_id = ??.id', [alias]).whereIn('held.role', roles);
    });
  };
}

export async function heldRoles(conn: Knex | Knex.Transaction, userId: number): Promise<Role[]> {
  const main = (await conn('users').where({ id: userId }).first('role')) as { role: Role } | undefined;
  return main ? sortRoles([main.role, ...((await conn('user_roles').where({ user_id: userId }).pluck('role')) as Role[])]) : [];
}

/**
 * The only writer of a person's roles: the highest becomes `users.role`, the rest go beside it. The caller holds the
 * `users` row FOR UPDATE and afterwards calls identity.invalidate(). Rights ticked for an admin end with that role.
 */
export async function writeRoles(trx: Knex.Transaction, userId: number, roles: readonly Role[], by: number | null): Promise<{ before: Role[]; after: Role[] }> {
  const before = await heldRoles(trx, userId);
  const after = sortRoles(roles);
  const [main, ...beside] = after as [Role, ...Role[]];
  if (main !== before[0]) {
    await trx('users').where({ id: userId }).update({ role: main });
    if (before[0] === 'ADMIN' || main === 'CUSTOMER') await trx('user_permissions').where({ user_id: userId }).delete();
  }
  await trx('user_roles').where({ user_id: userId }).whereNotIn('role', beside.length ? beside : ['']).delete();
  if (beside.length) await trx('user_roles').insert(beside.map((role) => ({ user_id: userId, role, granted_by: by }))).onConflict(['user_id', 'role']).ignore();
  return { before, after };
}

/** C292 — a manager may be a rider or a shop as well: nobody but the owner signs off his own money, papers or application. */
export function notOwn(actor: AuthUser, userId: number | null | undefined): void {
  if (Number(userId) === actor.id && !isGlobalAdmin(actor)) throw new AppError('FORBIDDEN', { reason: 'यह आपका अपना है, इसे कोई दूसरा एडमिन देखेगा', reasonEn: 'This is your own; another admin has to decide it' });
}
