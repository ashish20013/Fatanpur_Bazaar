import { Module } from '@nestjs/common';
import { TrackingModule } from '../tracking/tracking.module';
import { EscalationsModule } from '../escalations/escalations.module';
import { CallController } from './call.controller';
import { CallService } from './call.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { PresenceService } from './presence.service';

/** v2 P6a / P6a-2 / P6b — chat, presence, read ticks, voice call (C127–C136). */
@Module({ imports: [TrackingModule, EscalationsModule], controllers: [ChatController, CallController], providers: [ChatService, PresenceService, CallService], exports: [ChatService, PresenceService, CallService] })
export class ChatModule {}
