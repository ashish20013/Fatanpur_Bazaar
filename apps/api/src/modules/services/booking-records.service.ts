import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { holdsRole } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { AppError } from '../../common/errors';
import { fourDigitCode } from '../../common/utils/ids';
import { hhmmToMinutes, minutesToHhmm } from '../../common/utils/time';
import { SettingsService } from '../settings/settings.service';

/** Creation + capacity check of service_bookings — used by order placement (A14 step 17, A24). */
@Injectable()
export class BookingRecordsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
  ) {}

  async technicianCount(conn: Knex | Knex.Transaction = this.db): Promise<number> {
    const [{ n }] = (await conn('users as u').join('staff_profiles as s', 's.user_id', 'u.id').where('u.status', 'ACTIVE').where(holdsRole('u', 'DELIVERY_BOY', 'SUPERVISOR')).where('s.is_available', 1).count({ n: '*' })) as { n: number }[];
    return Math.max(1, Number(n));
  }

  /**
   * C165 — who can do this job. A worker booking (C156) is done by WORKERS with that skill, everything else by our own
   * technicians: two separate pools, so ten masons are not limited by how many delivery riders are on duty.
   * `cats` = the job's own worker categories; null = the technicians' pool.
   */
  private async pool(conn: Knex | Knex.Transaction, productIds: number[]): Promise<{ cats: number[] | null; size: number }> {
    const rows = productIds.length
      ? ((await conn('products as p')
          .join('categories as c', 'c.id', 'p.category_id')
          .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
          .whereIn('p.id', productIds)
          .where((w) => w.where('c.worker_booking', 1).orWhere('pc.worker_booking', 1))
          .select('c.id as cid', 'pc.id as pid')) as { cid: number; pid: number | null }[])
      : [];
    if (!rows.length) return { cats: null, size: await this.technicianCount(conn) };
    const skills = [...new Set(rows.flatMap((r) => [Number(r.cid), ...(r.pid ? [Number(r.pid)] : [])]))];
    // "available" is today's switch; a booking is for another day, so every active worker with the skill counts
    const [{ n }] = (await conn('users as u').join('worker_skills as s', 's.user_id', 'u.id').where({ 'u.status': 'ACTIVE' }).where(holdsRole('u', 'WORKER')).whereIn('s.category_id', skills).countDistinct({ n: 'u.id' })) as { n: number }[];
    return { cats: [...new Set(rows.map((r) => Number(r.cid)))], size: Math.max(1, Number(n)) };
  }

  /** How many live (not cancelled) bookings of this pool each slot of the day already has. */
  private async booked(conn: Knex | Knex.Transaction, cats: number[] | null, date: string, start?: string, exceptId?: number): Promise<Record<string, number>> {
    const q = conn('service_bookings as b')
      .join('orders as o', 'o.id', 'b.order_id')
      .where('b.scheduled_date', date)
      .whereNotIn('o.status', ['CANCELLED', 'REJECTED', 'PAYMENT_FAILED'])
      .groupBy('b.slot_start')
      .select('b.slot_start')
      .count({ n: '*' });
    if (start) void q.where('b.slot_start', `${start}:00`);
    if (exceptId) void q.whereNot('b.id', exceptId);
    const items = conn('order_items as i')
      .join('products as p', 'p.id', 'i.product_id')
      .join('categories as c', 'c.id', 'p.category_id')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .whereRaw('i.order_id = b.order_id')
      .where((w) => w.where('c.worker_booking', 1).orWhere('pc.worker_booking', 1))
      .select(conn.raw('1'));
    void (cats ? q.whereExists(items.whereIn('c.id', cats)) : q.whereNotExists(items));
    const out: Record<string, number> = {};
    for (const r of (await q) as unknown as { slot_start: string; n: number }[]) out[String(r.slot_start).slice(0, 5)] = Number(r.n);
    return out;
  }

  /** For the customer's slot list. */
  async dayLoad(productId: number, date: string): Promise<{ size: number; bookedByStart: Record<string, number> }> {
    const { cats, size } = await this.pool(this.db, [productId]);
    return { size, bookedByStart: await this.booked(this.db, cats, date) };
  }

  /** Inside the booking transaction: is there still room? The slot's rows are locked first (two people, one last place). */
  async assertRoom(trx: Knex.Transaction, orderId: number, date: string, start: string, exceptId?: number): Promise<void> {
    await trx('service_bookings').where({ scheduled_date: date, slot_start: `${start}:00` }).forUpdate().select('id');
    const { cats, size } = await this.pool(trx, (await trx('order_items').where({ order_id: orderId }).pluck('product_id')) as number[]);
    if (((await this.booked(trx, cats, date, start, exceptId))[start] ?? 0) >= size) throw new AppError('SLOT_UNAVAILABLE');
  }

  async create(trx: Knex.Transaction, orderId: number, slot: { date: string; start: string }, visitingCharge: string, customerNote: string | null): Promise<void> {
    const slotMin = await this.settings.int('service_slot_minutes', 120);
    // Capacity re-checked inside the transaction (A24) — two customers can't both take the last slot.
    await this.assertRoom(trx, orderId, slot.date, slot.start);
    await trx('service_bookings').insert({
      order_id: orderId,
      scheduled_date: slot.date,
      slot_start: `${slot.start}:00`,
      slot_end: `${minutesToHhmm(hhmmToMinutes(slot.start) + slotMin)}:00`,
      visiting_charge: visitingCharge,
      completion_otp: fourDigitCode(),
      customer_note: customerNote,
    });
  }
}
