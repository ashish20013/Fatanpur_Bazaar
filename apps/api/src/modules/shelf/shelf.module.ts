import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Put, Req, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { ShelfService, type SeasonInput } from './shelf.service';

const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d, { message: 'not a date' });
const SeasonSchema = z
  .object({
    labelHi: z.string().trim().min(1).max(80),
    labelEn: z.string().trim().max(80).nullable().optional(),
    startsOn: Day,
    endsOn: Day,
    isActive: z.boolean(),
    productIds: z.array(z.number().int().positive()).max(60),
  })
  .strict();

/** v2 P11a (A44) — the signed-in person's own "आपके लिए" row; there is no way to ask for somebody else's. */
@Controller('users/me/shelf')
export class ShelfController {
  constructor(private readonly shelf: ShelfService) {}

  @Get()
  mine(@CurrentUser() u: AuthUser, @Query('all') all?: string): Promise<unknown> {
    return this.shelf.mine(u.id, all === '1');
  }
}

@Controller('admin/shelf')
@Roles('ADMIN')
@RequirePermission('products.manage')
export class AdminShelfController {
  constructor(private readonly shelf: ShelfService) {}

  @Get()
  view(): Promise<unknown> {
    return this.shelf.admin();
  }

  @Post('seasons')
  @RateLimit({ bucket: 'shelf_write', by: 'user', limit: 100, windowSec: 3600 })
  add(@Body(new ZodPipe(SeasonSchema)) b: SeasonInput, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.shelf.saveSeason(null, b, u, clientIp(req));
  }

  @Put('seasons/:id')
  @RateLimit({ bucket: 'shelf_write', by: 'user', limit: 100, windowSec: 3600 })
  edit(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(SeasonSchema)) b: SeasonInput, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.shelf.saveSeason(id, b, u, clientIp(req));
  }

  @Post('recompute')
  @HttpCode(200)
  @RateLimit({ bucket: 'shelf_recompute', by: 'user', limit: 6, windowSec: 3600 })
  recompute(@CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.shelf.recompute(u, clientIp(req));
  }
}

@Module({ controllers: [ShelfController, AdminShelfController], providers: [ShelfService], exports: [ShelfService] })
export class ShelfModule {}
