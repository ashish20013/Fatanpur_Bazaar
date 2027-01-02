import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { ITEM_UNITS, type ListingCategory } from '@fb/shared-types';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest } from '../../common/types';
import { CurrentUser, RateLimit, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { SellerService } from './seller.service';
import { SellerCatalogService } from './seller-catalog.service';

const orderNo = (v: string): string => {
  if (!/^[A-Z0-9-]{6,40}$/.test(v)) throw notFound();
  return v;
};

const money = z.string().regex(/^\d{1,7}(\.\d{1,2})?$/).refine((v) => Number(v) > 0, 'price must be above 0');
const OfferBody = z
  .object({
    productId: z.number().int().positive(),
    variantId: z.number().int().positive().nullable().optional(),
    price: money,
    stockQty: z.number().int().min(0).max(100000),
    codEnabled: z.boolean().optional(),
    buyEnabled: z.boolean().optional(),
  })
  .strict();
const OfferPatch = z.object({ price: money.optional(), stockQty: z.number().int().min(0).max(100000).optional(), codEnabled: z.boolean().optional(), buyEnabled: z.boolean().optional() }).strict();
const ItemBody = z
  .object({
    categoryId: z.number().int().positive(),
    name: z.string().trim().min(2).max(150),
    nameHi: z.string().trim().max(150).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    brand: z.string().trim().max(120).nullable().optional(),
    unit: z.enum(ITEM_UNITS),
    unitValue: z.number().positive().max(100000),
    price: money,
    stockQty: z.number().int().min(0).max(100000),
    codEnabled: z.boolean().optional(),
  })
  .strict();
const RequestBody = z
  .object({
    name: z.string().trim().min(2).max(150),
    pack: z.string().trim().min(1).max(60),
    price: money,
    stockQty: z.number().int().min(0).max(100000),
    categoryId: z.number().int().positive().nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

const PinBody = z.object({ lat: z.number().finite(), lng: z.number().finite(), deviceFixId: z.number().int().positive().nullable().optional() }).strict();

/** v2 P7a — the shop's panel (web /seller + app): its orders to pack, start, ready. */
@Controller('seller')
@Roles('SELLER')
export class SellerController {
  constructor(
    private readonly sellers: SellerService,
    private readonly listing: SellerCatalogService,
  ) {}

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

  // ── v2 P9b (C153) — the shop lists its own goods ──
  @Get('catalog')
  @RateLimit({ bucket: 'seller_search', by: 'user', limit: 120, windowSec: 600 })
  search(@Query('q') q: string | undefined, @Query('categoryId') cat: string | undefined, @CurrentUser() u: AuthUser): Promise<unknown> {
    const c = cat && /^\d{1,9}$/.test(cat) ? Number(cat) : undefined;
    return this.listing.search(u, (q ?? '').slice(0, 60), c);
  }

  @Get('offers')
  offers(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.listing.offers(u);
  }

  @Post('offers')
  @RateLimit({ bucket: 'seller_list', by: 'user', limit: 100, windowSec: 3600 })
  addOffer(@Body(new ZodPipe(OfferBody)) b: z.infer<typeof OfferBody>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.listing.addOffer(u, b, clientIp(req));
  }

  @Patch('offers/:id')
  @RateLimit({ bucket: 'seller_list', by: 'user', limit: 100, windowSec: 3600 })
  editOffer(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(OfferPatch)) b: z.infer<typeof OfferPatch>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.listing.updateOffer(u, id, b, clientIp(req));
  }

  @Delete('offers/:id')
  @RateLimit({ bucket: 'seller_list', by: 'user', limit: 100, windowSec: 3600 })
  removeOffer(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.listing.removeOffer(u, id, clientIp(req));
  }

  // ── C311 — an item that is not in the catalog yet ──
  @Get('categories')
  async categories(@CurrentUser() u: AuthUser): Promise<{ categories: ListingCategory[]; preferred: number | null }> {
    return { categories: await this.listing.categories(), preferred: await this.listing.defaultCategory(u) };
  }

  @Post('items')
  @RateLimit({ bucket: 'seller_list', by: 'user', limit: 100, windowSec: 3600 })
  addItem(@Body(new ZodPipe(ItemBody)) b: z.infer<typeof ItemBody>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.listing.addItem(u, b, clientIp(req));
  }

  @Put('items/:id')
  @RateLimit({ bucket: 'seller_list', by: 'user', limit: 100, windowSec: 3600 })
  editItem(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(ItemBody)) b: z.infer<typeof ItemBody>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.listing.updateItem(u, id, b, clientIp(req));
  }

  @Get('product-requests')
  requests(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.listing.requests(u);
  }

  @Post('product-requests')
  @RateLimit({ bucket: 'seller_list', by: 'user', limit: 100, windowSec: 3600 })
  addRequest(@Body(new ZodPipe(RequestBody)) b: z.infer<typeof RequestBody>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.listing.addRequest(u, b, clientIp(req));
  }
}
