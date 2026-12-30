import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PeopleModule } from '../people/people.module';
import { StaffController } from './staff.controller';
import { TrackingModule } from '../tracking/tracking.module';
import { RolesController } from './roles.controller';
import { RolesService } from './roles.service';
import { StaffService } from './staff.service';

@Module({ imports: [AuthModule, PeopleModule, TrackingModule], controllers: [StaffController, RolesController], providers: [StaffService, RolesService], exports: [StaffService] })
export class StaffModule {}
