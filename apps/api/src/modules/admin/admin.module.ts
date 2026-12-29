import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PeopleModule } from '../people/people.module';
import { AdminController, AdminSettingsController } from './admin.controller';
import { AdminService } from './admin.service';
import { AnalyticsService } from './analytics.service';

@Module({ imports: [AuthModule, PeopleModule], controllers: [AdminController, AdminSettingsController], providers: [AdminService, AnalyticsService], exports: [AdminService] })
export class AdminModule {}
