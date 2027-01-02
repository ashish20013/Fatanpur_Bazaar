import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CareCentresModule } from '../care/care-centres.module';
import { StaffModule } from '../staff/staff.module';
import { PartnerAdminController, PartnerApplyController, SellerOwnerController } from './partners.controller';
import { KycAdminController, KycDocumentsController, KycFileController } from './kyc-documents.controller';
import { KycDocumentsService } from './kyc-documents.service';
import { PartnersService } from './partners.service';

@Module({ imports: [AuthModule, StaffModule, CareCentresModule], controllers: [PartnerApplyController, PartnerAdminController, SellerOwnerController, KycDocumentsController, KycAdminController, KycFileController], providers: [PartnersService, KycDocumentsService], exports: [KycDocumentsService] })
export class PartnersModule {}
