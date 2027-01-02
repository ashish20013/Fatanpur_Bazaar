import { Body, Controller, Get, Param, ParseIntPipe, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { WORKS, type PersonWorks, type Work } from '@fb/shared-types';
import { CurrentUser, RateLimit, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { RolesService } from './roles.service';

const WorkSchema = z.object({ on: z.boolean(), reason: z.string().trim().min(3, 'वजह लिखें').max(255) });

/** C292 — what each person may work as. The service lets in the Global Admin alone. */
@Controller('admin/people')
@Roles('ADMIN')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get(':id/works')
  works(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<PersonWorks> {
    return this.roles.works(id, u);
  }

  @Put(':id/works/:work')
  @RateLimit({ bucket: 'account-works', by: 'user', limit: 120, windowSec: 3600 })
  set(@Param('id', ParseIntPipe) id: number, @Param('work', new ZodPipe(z.enum(WORKS))) work: Work, @Body(new ZodPipe(WorkSchema)) b: z.infer<typeof WorkSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<PersonWorks> {
    return this.roles.set(id, work, b.on, b.reason, u, clientIp(req));
  }
}
