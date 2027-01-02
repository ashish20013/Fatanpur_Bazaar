import type { Knex } from 'knex';
import { AppError } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import type { RidesService } from '../rides/rides.service';
import { rule, type Row } from './medical.service';

/** His own saved address, inside the area we serve, as it is kept on an order (later edits of the address do not touch it). */
export async function shipFor(db: Knex, rides: RidesService, u: AuthUser, addressId: number): Promise<Record<string, string | number | null>> {
  const a = (await db('addresses as a').leftJoin('villages as v', 'v.id', 'a.village_id').where({ 'a.id': addressId, 'a.user_id': u.id }).whereNull('a.deleted_at').first('a.*', 'v.name as v_name', 'v.name_hi as v_name_hi', 'v.is_active as v_on')) as Row | undefined;
  if (!a) throw new AppError('VALIDATION_FAILED', {}, { field: 'addressId' });
  const served = Number(a.v_on) === 1 || (a.latitude !== null && (await rides.pickupServed({ lat: Number(a.latitude), lng: Number(a.longitude) }, null)));
  if (!served) throw rule('इस पते पर अभी डिलीवरी नहीं है', 'We do not deliver to this address yet', 'addressId');
  const text = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
  return { ship_name: String(a.receiver_name), ship_village: text(a.v_name_hi) ?? text(a.v_name) ?? text(a.area_text), ship_line1: String(a.line1), ship_landmark: text(a.landmark), ship_lat: text(a.latitude), ship_lng: text(a.longitude) };
}
