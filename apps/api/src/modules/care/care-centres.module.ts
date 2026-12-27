import { Module } from '@nestjs/common';
import { CareService } from './care.service';

/** Centres alone: the approval desk needs them without the booking machinery. */
@Module({ providers: [CareService], exports: [CareService] })
export class CareCentresModule {}
