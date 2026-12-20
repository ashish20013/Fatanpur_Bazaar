import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CurrentUser, RateLimit, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { SellerService } from './seller.service';

const orderNo = (v: string): string => {
  if (!/^[A-Z0-9-]{6,40}$/.test(v)) throw notFound();
  return v;
};

/** v2 P7a — the shop's panel (web /seller + app): its orders to pack, start, ready. */
@Controller('seller')
@Roles('SELLER')
export class SellerController {
  constructor(private readonly sellers: SellerService) {}

  @Get('home')
  home(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.sellers.home(u);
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
