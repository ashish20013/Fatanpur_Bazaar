import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminController, AdminSettingsController } from './admin.controller';
import { AdminService } from './admin.service';
import { AnalyticsService } from './analytics.service';

@Module({ imports: [AuthModule], controllers: [AdminController, AdminSettingsController], providers: [AdminService, AnalyticsService], exports: [AdminService] })
export class AdminModule {}
