import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { notFound } from '../../common/errors';
import { localPhone } from '../../common/utils/phone';
import { sha256 } from '../../common/utils/hash';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../../common/types';

/** Plain text only: no tags, no control characters, collapsed spaces, capped (MASTER §12). */
const clean = (s: string | null | undefined, max: number): string | null => {
  // Control characters → space (char codes, not a regex range: the lint rightly dislikes those).
  const noCtrl = [...(s ?? '')].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('');
  const t = noCtrl.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  return t || null;
};

/**
 * MASTER §6 — "पूछताछ करें": when buying is switched off for a product (or the customer just wants to
 * ask), a logged-in customer leaves a short message; staff see it in Admin → Enquiries. The customer's
 * number comes from their login, never from the form. P6 joins this to the customer-care chat.
 */
@Injectable()
export class EnquiriesService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly audit: AuditService,
  ) {}

  async create(user: AuthUser, b: { productId?: number | null; name?: string | null; village?: string | null; message: string }, ip: string): Promise<{ id: number }> {
    let productId: number | null = null;
    if (b.productId) {
      const p = await this.db('products').where({ id: b.productId }).first('id');
      if (!p) throw notFound();
      productId = Number(p.id);
    }
    const [id] = await this.db('enquiries').insert({
      user_id: user.id,
      product_id: productId,
      name: clean(b.name, 80),
      village: clean(b.village, 80),
      message: clean(b.message, 500) ?? '-',
      ip_hash: sha256(`enq:${ip}`),
    });
    return { id };
  }

  async list(q: { status?: string; page: number; perPage: number }): Promise<{ items: unknown[]; total: number }> {
    const base = this.db('enquiries as e').leftJoin('users as u', 'u.id', 'e.user_id').leftJoin('products as p', 'p.id', 'e.product_id');
    if (q.status && ['NEW', 'IN_PROGRESS', 'DONE'].includes(q.status)) base.where('e.status', q.status);
    else base.whereNot('e.status', 'DONE');
    const [{ total }] = (await base.clone().count({ total: 'e.id' })) as { total: number }[];
    const rows = (await base
      .clone()
      .orderBy('e.created_at', 'desc')
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage)
      .select('e.id', 'e.name', 'e.village', 'e.message', 'e.status', 'e.staff_note', 'e.created_at', 'e.handled_at', 'u.name as user_name', 'u.phone as user_phone', 'p.id as product_id', 'p.name as product_name', 'p.name_hi as product_name_hi', 'p.slug as product_slug')) as Record<string, unknown>[];
    return {
      items: rows.map((r) => ({
        id: Number(r.id),
        name: r.name ?? r.user_name ?? null,
        village: r.village ?? null,
        message: r.message,
        status: r.status,
        staffNote: r.staff_note ?? null,
        // staff-only screen (customers.view), same as the customers list
        phone: r.user_phone ? localPhone(String(r.user_phone)) || null : null,
        product: r.product_id ? { id: Number(r.product_id), name: r.product_name, nameHi: r.product_name_hi ?? null, slug: r.product_slug } : null,
        createdAt: new Date(r.created_at as string).toISOString(),
      })),
      total: Number(total),
    };
  }

  async update(id: number, b: { status?: 'NEW' | 'IN_PROGRESS' | 'DONE'; staffNote?: string | null }, actor: AuthUser, ip: string): Promise<{ ok: true }> {
    const before = await this.db('enquiries').where({ id }).first('id', 'status', 'staff_note');
    if (!before) throw notFound();
    const patch: Record<string, unknown> = { handled_by: actor.id, handled_at: this.db.fn.now() };
    if (b.status) patch.status = b.status;
    if (b.staffNote !== undefined) patch.staff_note = clean(b.staffNote, 500);
    await this.db('enquiries').where({ id }).update(patch);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'enquiry.update', entityType: 'enquiry', entityId: id, before: { status: before.status }, after: { status: b.status ?? before.status }, ip });
    return { ok: true };
  }
}
