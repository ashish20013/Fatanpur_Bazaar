import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { MfaService } from './mfa.service';
import { TokenService } from './token.service';

@Module({ controllers: [AuthController], providers: [AuthService, TokenService, MfaService], exports: [TokenService, MfaService] })
export class AuthModule {}
