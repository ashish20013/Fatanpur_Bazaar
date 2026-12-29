import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, Headers, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { validGuestKey } from '../cart/cart.service';
import { ChatService, isSupportStaff } from './chat.service';
import { PresenceService } from './presence.service';

const Msg = z.object({ body: z.string().min(1).max(2000) });
const Guest = z.object({ name: z.string().max(80).default(''), body: z.string().min(1).max(2000) });
const Ack = z.object({ upTo: z.number().int().positive(), read: z.boolean() });
const Upd = z.object({ status: z.enum(['OPEN', 'CLOSED']).optional(), assignedTo: z.number().int().positive().nullable().optional() });
const OrderNo = z.string().regex(/^FB-\d{8}-\d{4,}$/);
const before = (v?: string): number | null => (v && /^\d{1,18}$/.test(v) ? Number(v) : null);
const orderNo = (v: string): string => {
  if (!OrderNo.safeParse(v).success) throw notFound();
  return v;
};

/** v2 P6a-2 — chat for everybody (rules in ChatService), presence, ticks; customer-care hub. */
@Controller()
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly presence: PresenceService,
  ) {}

  /** The website says "I am here" every 45 s while a logged-in page is open (the app keeps a socket instead). */
  @Post('presence/ping')
  @HttpCode(200)
  @RateLimit({ bucket: 'presence_ping', by: 'user', limit: 240, windowSec: 600 })
  ping(@CurrentUser() u: AuthUser): { online: true } {
    this.presence.ping(u.id, isSupportStaff(u));
    return { online: true };
  }

  @Get('chats')
  list(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.chat.list(u);
  }

  @Get('chats/unread')
  unread(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.chat.unreadFor(u);
  }

  /** My conversation with customer care (made on first use). */
  @Get('chats/support')
  async support(@CurrentUser() u: AuthUser, @Headers('x-guest-key') g: string | undefined, @Query('before') b?: string): Promise<unknown> {
    await this.chat.gate();
    const key = validGuestKey(g);
    if (key) await this.chat.adoptGuest(u.id, key);
    const c = await this.chat.supportFor(u.id);
    return this.chat.view(c.id, u, before(b));
  }

  /** C240 — nobody rings customer care: he asks, they call. */
  @Post('chats/support/call-me')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_call_me', by: 'user', limit: 6, windowSec: 3600 })
  callMe(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.chat.askCall(u);
  }

  /** C232 — customer care without an account: the browser's own key is the only way back to it. */
  @Get('chats/guest')
  @Public()
  @RateLimit({ bucket: 'chat_guest_read', by: 'ip', limit: 3000, windowSec: 600 })
  async guest(@Headers('x-guest-key') g: string | undefined): Promise<unknown> {
    const key = validGuestKey(g);
    return { chat: key ? await this.chat.guestView(key) : null };
  }

  @Post('chats/guest')
  @HttpCode(200)
  @Public()
  @RateLimit({ bucket: 'chat_guest', by: 'ip', limit: 30, windowSec: 600 })
  async guestSend(@Headers('x-guest-key') g: string | undefined, @Body(new ZodPipe(Guest)) b: z.infer<typeof Guest>): Promise<unknown> {
    // the website's visitor already has his cart key (a cookie its scripts cannot read); the app has none and keeps this one
    const own = validGuestKey(g);
    const key = own ?? randomUUID();
    return { chat: await this.chat.guestSend(key, b.name, b.body), ...(own ? {} : { key }) };
  }

  /** C229 — patient ↔ doctor of a confirmed consultation. */
  @Post('chats/consult/:number')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_open', by: 'user', limit: 30, windowSec: 600 })
  openConsult(@Param('number') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!/^DC-\d{8}-\d{4,6}$/.test(n)) throw notFound();
    return this.chat.openConsultChat(u, n);
  }

  @Post('chats/land/:id')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_open', by: 'user', limit: 30, windowSec: 600 })
  openLand(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.chat.openLandChat(u, id);
  }

  /** Rider ↔ customer of an active delivery — either side opens it (C135). No seller ↔ customer chat. */
  @Post('chats/order/:orderNumber/rider')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_open', by: 'user', limit: 30, windowSec: 600 })
  openRider(@Param('orderNumber') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.chat.openRiderChat(u, orderNo(n));
  }

  /** v2 P10c — rider ↔ customer of an active ride (either side opens it). */
  @Post('chats/ride/:rideNumber')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_open', by: 'user', limit: 30, windowSec: 600 })
  openRide(@Param('rideNumber') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!/^RD-\d{8}-\d{4,6}$/.test(n)) throw notFound();
    return this.chat.openRideChat(u, n);
  }

  /** v2 P14d — customer ↔ rider of a booking for later. */
  @Post('chats/deal/:dealNumber')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_open', by: 'user', limit: 30, windowSec: 600 })
  openDeal(@Param('dealNumber') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!/^DL-\d{8}-\d{4,6}$/.test(n)) throw notFound();
    return this.chat.openDealChat(u, n);
  }

  /** v2 P14g — customer ↔ medical store of a paid medicine order. */
  @Post('chats/med/:medNumber')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_open', by: 'user', limit: 30, windowSec: 600 })
  openMed(@Param('medNumber') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!/^MD-\d{8}-\d{4,6}$/.test(n)) throw notFound();
    return this.chat.openMedChat(u, n);
  }

  /** C245 — customer ↔ the rider bringing (or fetching) the medicine. */
  @Post('chats/med-rider/:medNumber')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_open', by: 'user', limit: 30, windowSec: 600 })
  openMedRider(@Param('medNumber') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!/^MD-\d{8}-\d{4,6}$/.test(n)) throw notFound();
    return this.chat.openMedRiderChat(u, n);
  }

  /** v2 P14h — customer ↔ test centre of a paid booking. */
  @Post('chats/care/:bookingNo')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_open', by: 'user', limit: 30, windowSec: 600 })
  openCare(@Param('bookingNo') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!/^CB-\d{8}-\d{4,6}$/.test(n)) throw notFound();
    return this.chat.openCareChat(u, n);
  }

  /** Customer: the rider chat of this order, if there is one. */
  @Get('chats/order/:orderNumber')
  forOrder(@Param('orderNumber') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.chat.forOrderAsCustomer(u, orderNo(n));
  }

  @Get('chats/:id')
  async view(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Query('before') b?: string): Promise<unknown> {
    await this.chat.gate();
    return this.chat.view(id, u, before(b));
  }

  @Post('chats/:id/messages')
  @RateLimit({ bucket: 'chat_msg', by: 'user', limit: 30, windowSec: 600 })
  send(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Msg)) b: { body: string }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.chat.send(id, u, b.body);
  }

  @Post('chats/:id/ack')
  @HttpCode(200)
  @RateLimit({ bucket: 'chat_ack', by: 'user', limit: 300, windowSec: 600 })
  async ack(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Ack)) b: { upTo: number; read: boolean }, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    await this.chat.ackById(id, u, b.upTo, b.read);
    return { ok: true };
  }

  // ── customer care hub (SUPPORT conversations only) ──
  @Get('admin/support/threads')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  async hub(@Query() q: Record<string, string>, @CurrentUser() u: AuthUser): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const status = q.status === 'OPEN' || q.status === 'CLOSED' || q.status === 'LATE' ? q.status : undefined;
    const r = await this.chat.staffList({ status, mine: q.mine === '1', search: q.q?.trim().slice(0, 40) || undefined, page, perPage }, u);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Get('admin/support/threads/:id')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  thread(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Query('before') b?: string): Promise<unknown> {
    return this.chat.staffThread(id, u, before(b));
  }

  @Post('admin/support/threads/:id/messages')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  @RateLimit({ bucket: 'support_staff_msg', by: 'user', limit: 120, windowSec: 600 })
  reply(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Msg)) b: { body: string }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.chat.send(id, u, b.body);
  }

  @Post('admin/support/users/:userId/messages')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  @RateLimit({ bucket: 'support_staff_msg', by: 'user', limit: 120, windowSec: 600 })
  start(@Param('userId', ParseIntPipe) userId: number, @Body(new ZodPipe(Msg)) b: { body: string }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.chat.staffStart(u, userId, b.body);
  }

  @Patch('admin/support/threads/:id')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  update(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Upd)) b: z.infer<typeof Upd>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.chat.update(id, b, u, clientIp(req));
  }
}
