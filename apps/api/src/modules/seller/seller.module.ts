import { Module } from '@nestjs/common';
import { TrackingModule } from '../tracking/tracking.module';
import { SellerController } from './seller.controller';
import { SellerService } from './seller.service';

/** v2 P7a — shops pack their part of an order before the rider pool rings (A41, A55). */
@Module({ imports: [TrackingModule], controllers: [SellerController], providers: [SellerService], exports: [SellerService] })
export class SellerModule {}
