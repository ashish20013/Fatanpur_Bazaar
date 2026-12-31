import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { cleanEmail, maskEmail } from '@fb/shared-types';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { MailService, explain, type MailProblem } from './mail.service';

export const emailField = z
  .string()
  .max(200)
  .transform((v, ctx) => {
    const e = cleanEmail(v);
    if (!e) ctx.addIssue({ code: 'custom', message: 'ईमेल सही नहीं है। ऐसे लिखें: naam@gmail.com' });
    return e ?? z.NEVER;
  });
const TestSchema = z.object({ to: emailField });

@Controller('admin/mail')
@Roles('ADMIN')
export class MailController {
  constructor(
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  /** The panel's "Test email" button: logs in and sends one letter to the address typed beside it. */
  @Post('test')
  @HttpCode(200)
  @RequirePermission('settings.manage')
  @RateLimit({ bucket: 'mail_test', by: 'user', limit: 10, windowSec: 600 })
  async test(@Body(new ZodPipe(TestSchema)) b: z.infer<typeof TestSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ sent: boolean; problem: MailProblem | null }> {
    let problem = await this.mail.problem();
    if (!problem) {
      await this.mail.send({ to: b.to, subject: 'फतनपुर बाज़ार: ईमेल जाँच / Test email', text: 'यह जाँच की ईमेल है। यह आप तक पहुँच गई, यानी लॉगिन के कोड भी पहुँचेंगे।\n\nThis is a test. It reached you, so login codes will too.' }).catch((e: unknown) => {
        problem = explain(e);
      });
    }
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'mail.test', entityType: 'setting', after: { to: maskEmail(b.to), result: problem?.code ?? 'SENT' }, ip: clientIp(req) });
    return { sent: !problem, problem };
  }
}
