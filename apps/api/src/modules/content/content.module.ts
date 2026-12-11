import { Module } from '@nestjs/common';
import { AdminContentController, AdminTextsController, ContentController } from './content.controller';
import { ContentService } from './content.service';
import { TextOverridesService } from './text-overrides.service';

@Module({ controllers: [ContentController, AdminContentController, AdminTextsController], providers: [ContentService, TextOverridesService], exports: [ContentService, TextOverridesService] })
export class ContentModule {}
