import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest } from '../../common/types';
import { CurrentUser, RateLimit, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { SellerService } from './seller.service';

const orderNo = (v: string): string => {
  if (!/^[A-Z0-9-]{6,40}$/.test(v)) throw notFound();
  return v;
};

const PinBody = z.object({ lat: z.number().finite(), lng: z.number().finite(), deviceFixId: z.number().int().positive().nullable().optional() }).strict();

/** v2 P7a — the shop's panel (web /seller + app): its orders to pack, start, ready. */
@Controller('seller')
@Roles('SELLER')
export class SellerController {
  constructor(private readonly sellers: SellerService) {}

  @Get('home')
  home(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.sellers.home(u);
  }

  @Put('pin')
  @HttpCode(200)
  @RateLimit({ bucket: 'seller_pin', by: 'user', limit: 20, windowSec: 3600 })
  pin(@Body(new ZodPipe(PinBody)) b: z.infer<typeof PinBody>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.sellers.setPin(u, b, clientIp(req));
  }

  @Get('orders')
  list(@Query('scope') scope: string | undefined, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.sellers.list(u, scope === 'done' ? 'done' : 'open');
  }

  @Post('orders/:orderNumber/start')
  @HttpCode(200)
  @RateLimit({ bucket: 'seller_act', by: 'user', limit: 120, windowSec: 600 })
  start(@Param('orderNumber') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.sellers.act(u, orderNo(n), 'ACCEPTED');
  }

  @Post('orders/:orderNumber/ready')
  @HttpCode(200)
  @RateLimit({ bucket: 'seller_act', by: 'user', limit: 120, windowSec: 600 })
  ready(@Param('orderNumber') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.sellers.act(u, orderNo(n), 'READY');
  }
}
