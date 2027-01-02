import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { TALK_BY, TALK_SCOPES, TALK_SERVICES, TALK_WATCH, type TalkAdminView, type TalkRule } from '@fb/shared-types';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { forbidden } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { ChatService } from './chat.service';
import { TalkService } from './talk.service';

const Rule = z
  .object({
    service: z.enum(TALK_SERVICES),
    scope: z.enum(TALK_SCOPES),
    refKey: z.string().trim().max(40).default(''),
    chat: z.enum(TALK_BY).nullable(),
    call: z.enum(TALK_BY).nullable(),
    watch: z.enum(TALK_WATCH).nullable(),
    handlerId: z.number().int().positive().nullable(),
  })
  .strict();

/**
 * C301 — who talks to whom. The whole of it is the Global Admin's; whoever approves partners may set it for the one
 * person he is approving.
 */
@Controller('admin/talk-rules')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('partners.review')
export class TalkController {
  constructor(
    private readonly talk: TalkService,
    private readonly chat: ChatService,
  ) {}

  @Get()
  all(@CurrentUser() u: AuthUser): Promise<TalkAdminView> {
    if (!u.isGlobalAdmin) throw forbidden();
    return this.talk.admin();
  }

  /** The rules one person has of his own. */
  @Get('person/:id')
  async person(@Param('id', ParseIntPipe) id: number): Promise<TalkRule[]> {
    return (await this.talk.rules()).filter((r) => r.scope === 'LISTING' && r.refKey === String(id));
  }

  @Put()
  @HttpCode(200)
  @RateLimit({ bucket: 'talk_rules', by: 'user', limit: 240, windowSec: 3600 })
  async save(@Body(new ZodPipe(Rule)) b: z.infer<typeof Rule>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    if (b.scope !== 'LISTING' && !u.isGlobalAdmin) throw forbidden();
    await this.talk.save(b, u, clientIp(req));
    await this.chat.stopWatching();
    return { ok: true };
  }
}
