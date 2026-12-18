import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';

/** v2 P5d — weekly / monthly plans (C122–C126). */
@Module({ imports: [PaymentsModule], controllers: [PlansController], providers: [PlansService], exports: [PlansService] })
export class PlansModule {}
