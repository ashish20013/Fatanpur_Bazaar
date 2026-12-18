import { Module } from '@nestjs/common';
import { TrackingModule } from '../tracking/tracking.module';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { PresenceService } from './presence.service';

/** v2 P6a / P6a-2 — chat, presence, read ticks (C127–C133). */
@Module({ imports: [TrackingModule], controllers: [ChatController], providers: [ChatService, PresenceService], exports: [ChatService, PresenceService] })
export class ChatModule {}
