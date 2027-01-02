import { RiderMapsService } from './rider-maps.service';
import { Module } from '@nestjs/common';
import { AdminDeliveryController, DeliveryController } from './delivery.controller';
import { DeliveryService } from './delivery.service';
import { TrackingModule } from '../tracking/tracking.module';
import { AlertsModule } from '../alerts/alerts.module';
import { SellerModule } from '../seller/seller.module';

@Module({ imports: [TrackingModule, AlertsModule, SellerModule], controllers: [DeliveryController, AdminDeliveryController], providers: [DeliveryService, RiderMapsService], exports: [DeliveryService, RiderMapsService] })
export class DeliveryModule {}
