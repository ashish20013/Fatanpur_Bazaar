import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { ContactService } from './contact.service';
import { MailCodeService } from './mail-code.service';
import { MfaService } from './mfa.service';
import { TokenService } from './token.service';

@Module({ imports: [MailModule], controllers: [AuthController], providers: [AuthService, TokenService, MfaService, MailCodeService, ContactService], exports: [TokenService, MfaService, ContactService] })
export class AuthModule {}
