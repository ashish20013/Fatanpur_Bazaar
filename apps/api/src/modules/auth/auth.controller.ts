import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Req } from '@nestjs/common';
import { CurrentUser, Public, RateLimit, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { AppError } from '../../common/errors';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { AuthService } from './auth.service';
import { TokenService, type DeviceInfo } from './token.service';
import { MfaService } from './mfa.service';
import { MfaCodeSchema, MfaLoginSchema, MfaTicketSchema, OtpSendSchema, OtpVerifySchema, RefreshSchema, type OtpSendDto, type OtpVerifyDto } from './auth.schemas';
import type { z } from 'zod';

/**
 * Tokens are always returned in the body. Web: the Next.js BFF stores them in httpOnly cookies on
 * its own domain (JS never sees them). Mobile: Keychain / EncryptedSharedPreferences.
 */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    private readonly mfa: MfaService,
  ) {}

  @Public()
  @Post('otp/send')
  @HttpCode(200)
  // C175: one address = one mobile tower = many people. Each login is one send + one or more tries; the per-number limits stay.
  @RateLimit({ bucket: 'login:ip', by: 'ip', limit: 90, windowSec: 900 })
  send(@Body(new ZodPipe(OtpSendSchema)) dto: OtpSendDto, @Req() req: AppRequest): Promise<unknown> {
    return this.auth.sendOtp(dto, clientIp(req));
  }

  /** Query params (?role=ADMIN) are never read here; body passes the role-less Zod schema. */
  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  @RateLimit({ bucket: 'login:ip', by: 'ip', limit: 90, windowSec: 900 })
  verify(@Body(new ZodPipe(OtpVerifySchema)) dto: OtpVerifyDto, @Req() req: AppRequest): Promise<unknown> {
    return this.auth.verifyOtp(dto, deviceOf(req, dto));
  }

  /** Second step of a staff login (C268). The ticket was given by /otp/verify and is no session by itself. */
  @Public()
  @Post('mfa/verify')
  @HttpCode(200)
  @RateLimit({ bucket: 'login:ip', by: 'ip', limit: 90, windowSec: 900 })
  mfaVerify(@Body(new ZodPipe(MfaLoginSchema)) b: z.infer<typeof MfaLoginSchema>, @Req() req: AppRequest): Promise<unknown> {
    return this.auth.verifyMfa(b.ticket, b.code, deviceOf(req, b));
  }

  @Public()
  @Post('mfa/setup')
  @HttpCode(200)
  @RateLimit({ bucket: 'login:ip', by: 'ip', limit: 90, windowSec: 900 })
  mfaSetup(@Body(new ZodPipe(MfaTicketSchema)) b: z.infer<typeof MfaTicketSchema>): Promise<unknown> {
    return this.mfa.start(this.mfa.readTicket(b.ticket));
  }

  @Public()
  @Post('mfa/setup/confirm')
  @HttpCode(200)
  @RateLimit({ bucket: 'login:ip', by: 'ip', limit: 90, windowSec: 900 })
  mfaSetupConfirm(@Body(new ZodPipe(MfaLoginSchema)) b: z.infer<typeof MfaLoginSchema>, @Req() req: AppRequest): Promise<unknown> {
    return this.auth.enableMfa(b.ticket, b.code, deviceOf(req, b));
  }

  // ── the same lock from the panel, for somebody already logged in ──
  @Get('mfa')
  @Roles('ADMIN', 'SUPERVISOR')
  mfaStatus(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.mfa.status(u);
  }

  @Post('mfa/start')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPERVISOR')
  mfaStart(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.mfa.start(u.id);
  }

  @Post('mfa/enable')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPERVISOR')
  async mfaEnable(@Body(new ZodPipe(MfaCodeSchema)) b: z.infer<typeof MfaCodeSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ backupCodes: string[] }> {
    return { backupCodes: await this.mfa.enable(u.id, b.code, clientIp(req)) };
  }

  @Post('mfa/backup-codes')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPERVISOR')
  async mfaBackup(@Body(new ZodPipe(MfaCodeSchema)) b: z.infer<typeof MfaCodeSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ backupCodes: string[] }> {
    return { backupCodes: await this.mfa.renewBackupCodes(u, b.code, clientIp(req)) };
  }

  @Post('mfa/disable')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPERVISOR')
  async mfaDisable(@Body(new ZodPipe(MfaCodeSchema)) b: z.infer<typeof MfaCodeSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.mfa.disable(u, b.code, clientIp(req));
    return { ok: true };
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  // every open phone asks once in 15 minutes; a refusal here would log people out
  @RateLimit({ bucket: 'refresh:ip', by: 'ip', limit: 600, windowSec: 900 })
  refresh(@Body(new ZodPipe(RefreshSchema)) body: z.infer<typeof RefreshSchema>, @Req() req: AppRequest): Promise<unknown> {
    const cookieToken = (req.cookies as Record<string, string> | undefined)?.fb_rt;
    const token = body.refreshToken ?? (cookieToken && /^[a-f0-9]{64}$/.test(cookieToken) ? cookieToken : undefined);
    if (!token) throw new AppError('UNAUTHENTICATED');
    const platform = (req.headers['x-platform'] as 'WEB' | 'ANDROID' | 'IOS' | undefined) ?? 'WEB';
    return this.auth.refresh(token, { platform: ['WEB', 'ANDROID', 'IOS'].includes(platform) ? platform : 'WEB', deviceId: body.deviceId, userAgent: req.headers['user-agent'], ip: clientIp(req) });
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentUser() u: AuthUser, @Req() req: AppRequest, @Body(new ZodPipe(RefreshSchema)) body: z.infer<typeof RefreshSchema>): Promise<{ ok: true }> {
    await this.auth.logout(u.id, sessionIdFrom(req), body.refreshToken);
    return { ok: true };
  }

  @Post('logout-all')
  @HttpCode(200)
  async logoutAll(@CurrentUser() u: AuthUser): Promise<{ revoked: number }> {
    return { revoked: await this.auth.logoutAll(u.id) };
  }

  @Get('me')
  me(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.auth.me(u.id);
  }

  @Get('sessions')
  sessions(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.auth.sessions(u.id);
  }

  @Delete('sessions/:id')
  async revoke(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<{ ok: true }> {
    await this.tokens.revokeSession(id, u.id, 'user_revoked');
    return { ok: true };
  }
}

function deviceOf(req: AppRequest, b: { platform: DeviceInfo['platform']; deviceId?: string }): DeviceInfo {
  return { platform: b.platform, deviceId: b.deviceId ?? (req.headers['x-device-id'] as string | undefined), userAgent: req.headers['user-agent'], ip: clientIp(req) };
}

/** `sid` claim of the (already verified) access token. */
function sessionIdFrom(req: AppRequest): number | undefined {
  const h = req.headers.authorization;
  if (!h) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(h.slice(7).split('.')[1] ?? '', 'base64url').toString('utf8')) as { sid?: number };
    return typeof payload.sid === 'number' ? payload.sid : undefined;
  } catch {
    return undefined;
  }
}
