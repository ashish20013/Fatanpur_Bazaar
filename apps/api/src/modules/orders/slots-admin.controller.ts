import { Body, Controller, Get, Inject, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import type { Knex } from 'knex';
import { z } from 'zod';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { AppError, notFound } from '../../common/errors';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { KNEX } from '../../database/knex.provider';
import { AuditService } from '../audit/audit.service';
import { SlotsService } from './slots.service';

const Slot = z
  .object({
    slotSetId: z.number().int().positive(),
    labelHi: z.string().trim().min(1).max(60),
    labelEn: z.string().trim().min(1).max(60),
    minMinutes: z.number().int().min(0).max(2880),
    maxMinutes: z.number().int().min(10).max(2880),
    // null = the area's delivery fee; a number REPLACES it (C114)
    fee: z.string().regex(/^\d{1,4}(\.\d{1,2})?$/).nullable(),
    isDefault: z.boolean(),
    isActive: z.boolean(),
    requiresAdmin: z.boolean(),
    sortOrder: z.number().int().min(-99).max(999),
  })
  .strict();
const SlotPatch = Slot.omit({ slotSetId: true }).partial().strict();

/**
 * v2 P5a — Admin → Delivery slots (A38/A54): every slot editable, switchable and orderable;
 * a category (or its parent) can use another set (building material: 8 h / 24 h). Audited.
 */
@Controller('admin')
@Roles('ADMIN', 'SUPERVISOR')
export class SlotsAdminController {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly slots: SlotsService,
    private readonly audit: AuditService,
  ) {}

  @Get('slots')
  @RequirePermission('service_area.manage')
  async list(): Promise<unknown> {
    const [sets, rows, cats] = await Promise.all([
      this.db('slot_sets').orderBy('is_default', 'desc').orderBy('id').select('id', 'code', 'name_hi', 'name_en', 'is_default'),
      this.db('delivery_slots').orderBy('slot_set_id').orderBy('sort_order').orderBy('id').select('*'),
      this.db('categories').where({ is_active: 1 }).whereNull('feature_key').orderBy('parent_id').orderBy('sort_order').orderBy('id').limit(500).select('id', 'name', 'name_hi', 'parent_id', 'slot_set_id'),
    ]);
    return {
      sets: (sets as Record<string, unknown>[]).map((s) => ({
        id: Number(s.id),
        code: s.code,
        nameHi: s.name_hi,
        nameEn: s.name_en,
        isDefault: Number(s.is_default) === 1,
        slots: (rows as Record<string, unknown>[]).filter((r) => Number(r.slot_set_id) === Number(s.id)).map(view),
      })),
      categories: (cats as Record<string, unknown>[]).map((c) => ({ id: Number(c.id), name: c.name, nameHi: c.name_hi, parentId: c.parent_id === null ? null : Number(c.parent_id), slotSetId: c.slot_set_id === null ? null : Number(c.slot_set_id) })),
    };
  }

  @Post('slots')
  @RequirePermission('service_area.manage')
  async create(@Body(new ZodPipe(Slot)) b: z.infer<typeof Slot>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    if (b.minMinutes > b.maxMinutes) throw badRange();
    if (!(await this.db('slot_sets').where({ id: b.slotSetId }).first('id'))) throw notFound();
    const id = await this.db.transaction(async (trx) => {
      if (b.isDefault) await trx('delivery_slots').where({ slot_set_id: b.slotSetId }).update({ is_default: 0 });
      const [nid] = await trx('delivery_slots').insert(row(b, b.slotSetId));
      return nid as number;
    });
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'slot.create', entityType: 'delivery_slot', entityId: id, after: b, ip: clientIp(req) });
    this.slots.clear();
    return { id };
  }

  @Patch('slots/:id')
  @RequirePermission('service_area.manage')
  async update(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(SlotPatch)) b: z.infer<typeof SlotPatch>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    const before = await this.db('delivery_slots').where({ id }).first();
    if (!before) throw notFound();
    const min = b.minMinutes ?? Number(before.min_minutes);
    const max = b.maxMinutes ?? Number(before.max_minutes);
    if (min > max) throw badRange();
    const patch = row(b, Number(before.slot_set_id));
    delete patch.slot_set_id;
    await this.db.transaction(async (trx) => {
      if (b.isDefault) await trx('delivery_slots').where({ slot_set_id: before.slot_set_id }).whereNot({ id }).update({ is_default: 0 });
      if (Object.keys(patch).length) await trx('delivery_slots').where({ id }).update(patch);
    });
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'slot.update', entityType: 'delivery_slot', entityId: id, before: view(before), after: b, ip: clientIp(req) });
    this.slots.clear();
    return { id };
  }

  /** A category (and its children, unless they name their own) uses this slot set; null = default. */
  @Patch('categories/:id/slot-set')
  @RequirePermission('service_area.manage')
  async categorySet(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(z.object({ slotSetId: z.number().int().positive().nullable() }).strict())) b: { slotSetId: number | null }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    const cat = await this.db('categories').where({ id }).first('id', 'slot_set_id');
    if (!cat) throw notFound();
    if (b.slotSetId !== null && !(await this.db('slot_sets').where({ id: b.slotSetId }).first('id'))) throw notFound();
    await this.db('categories').where({ id }).update({ slot_set_id: b.slotSetId });
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'category.slot_set', entityType: 'category', entityId: id, before: { slotSetId: cat.slot_set_id }, after: b, ip: clientIp(req) });
    this.slots.clear();
    return { id, slotSetId: b.slotSetId };
  }
}

function badRange(): AppError {
  return new AppError('BUSINESS_RULE', { reason: 'कम से कम समय, ज़्यादा से ज़्यादा समय से बड़ा नहीं हो सकता', reasonEn: 'Minimum time cannot be more than the maximum' });
}

function row(b: Partial<z.infer<typeof Slot>>, setId: number): Record<string, unknown> {
  const r: Record<string, unknown> = { slot_set_id: setId };
  if (b.labelHi !== undefined) r.label_hi = b.labelHi;
  if (b.labelEn !== undefined) r.label_en = b.labelEn;
  if (b.minMinutes !== undefined) r.min_minutes = b.minMinutes;
  if (b.maxMinutes !== undefined) r.max_minutes = b.maxMinutes;
  if (b.fee !== undefined) r.fee = b.fee;
  if (b.isDefault !== undefined) r.is_default = b.isDefault ? 1 : 0;
  if (b.isActive !== undefined) r.is_active = b.isActive ? 1 : 0;
  if (b.requiresAdmin !== undefined) r.requires_admin = b.requiresAdmin ? 1 : 0;
  if (b.sortOrder !== undefined) r.sort_order = b.sortOrder;
  return r;
}

function view(r: Record<string, unknown>): Record<string, unknown> {
  return {
    id: Number(r.id),
    labelHi: r.label_hi,
    labelEn: r.label_en,
    minMinutes: Number(r.min_minutes),
    maxMinutes: Number(r.max_minutes),
    fee: r.fee === null ? null : String(r.fee),
    isDefault: Number(r.is_default) === 1,
    isActive: Number(r.is_active) === 1,
    requiresAdmin: Number(r.requires_admin) === 1,
    sortOrder: Number(r.sort_order),
  };
}
