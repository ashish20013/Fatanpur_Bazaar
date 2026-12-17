import { Module } from '@nestjs/common';
import { AdminContentController, AdminTextsController, ContentController } from './content.controller';
import { ContentService } from './content.service';
import { TextOverridesService } from './text-overrides.service';
import { TestimonialsService } from './testimonials.service';

@Module({ controllers: [ContentController, AdminContentController, AdminTextsController], providers: [ContentService, TextOverridesService, TestimonialsService], exports: [ContentService, TextOverridesService] })
export class ContentModule {}
