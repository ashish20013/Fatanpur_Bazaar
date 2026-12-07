import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StaffModule } from '../staff/staff.module';
import { PartnerAdminController, PartnerApplyController } from './partners.controller';
import { PartnersService } from './partners.service';

@Module({ imports: [AuthModule, StaffModule], controllers: [PartnerApplyController, PartnerAdminController], providers: [PartnersService] })
export class PartnersModule {}
