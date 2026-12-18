import { Module } from '@nestjs/common';
import { TrackingModule } from '../tracking/tracking.module';
import { SupportController } from './support.controller';
import { SupportService } from './support.service';

/** v2 P6a — customer care chat (C127). */
@Module({ imports: [TrackingModule], controllers: [SupportController], providers: [SupportService], exports: [SupportService] })
export class SupportModule {}
