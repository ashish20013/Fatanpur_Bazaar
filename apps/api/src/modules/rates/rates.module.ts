import { Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { AppError } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { RatesService } from './rates.service';

const text = (max: number) => z.string().trim().min(1).max(max);
const ItemSchema = z
  .object({
    nameHi: text(120),
    nameEn: text(120),
    unitHi: text(40),
    unitEn: text(40),
    noteHi: z.string().trim().max(200).nullable().optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
const RatesSchema = z
  .object({
    rates: z
      .array(z.object({ itemId: z.number().int().positive(), rate: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/) }).strict())
      .min(1)
      .max(200),
  })
  .strict();
const SLUG = /^[a-z][a-z-]{1,39}$/;

/** v2 P9a — public rate boards (only those switched on). */
@Controller('rates')
@Public()
export class RatesController {
  constructor(private readonly rates: RatesService) {}

  @Get()
  boards(): Promise<unknown> {
    return this.rates.boards();
  }

  @Get(':slug')
  board(@Param('slug') slug: string): Promise<unknown> {
    if (!SLUG.test(slug)) throw new AppError('NOT_FOUND');
    return this.rates.board(slug);
  }
}

/** Admin + supervisor with rates.manage (owner 22 Dec). */
@Controller('admin/rates')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('rates.manage')
export class AdminRatesController {
  constructor(private readonly rates: RatesService) {}

  @Get()
  list(): Promise<unknown> {
    return this.rates.adminList();
  }

  @Post(':boardId/items')
  @RateLimit({ bucket: 'rates_write', by: 'user', limit: 300, windowSec: 3600 })
  add(@Param('boardId', ParseIntPipe) boardId: number, @Body(new ZodPipe(ItemSchema)) b: z.infer<typeof ItemSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.rates.addItem(boardId, b, u, clientIp(req));
  }

  @Patch('items/:id')
  @RateLimit({ bucket: 'rates_write', by: 'user', limit: 300, windowSec: 3600 })
  edit(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(ItemSchema.partial())) b: Partial<z.infer<typeof ItemSchema>>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.rates.updateItem(id, b, u, clientIp(req));
  }

  @Put(':boardId/rates')
  @RateLimit({ bucket: 'rates_write', by: 'user', limit: 300, windowSec: 3600 })
  save(@Param('boardId', ParseIntPipe) boardId: number, @Body(new ZodPipe(RatesSchema)) b: z.infer<typeof RatesSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.rates.setRates(boardId, b.rates, u, clientIp(req));
  }
}

/** v2 P9a (C152) — rate boards. */
@Module({ controllers: [RatesController, AdminRatesController], providers: [RatesService] })
export class RatesModule {}
