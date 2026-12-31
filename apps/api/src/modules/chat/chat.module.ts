import { Module } from '@nestjs/common';
import { TrackingModule } from '../tracking/tracking.module';
import { EscalationsModule } from '../escalations/escalations.module';
import { CallController } from './call.controller';
import { CallService } from './call.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { PresenceService } from './presence.service';
import { TalkController } from './talk.controller';
import { TalkService } from './talk.service';

/** v2 P6a / P6a-2 / P6b — chat, presence, read ticks, voice call (C127–C136). */
@Module({ imports: [TrackingModule, EscalationsModule], controllers: [ChatController, CallController, TalkController], providers: [ChatService, TalkService, PresenceService, CallService], exports: [ChatService, TalkService, PresenceService, CallService] })
export class ChatModule {}
