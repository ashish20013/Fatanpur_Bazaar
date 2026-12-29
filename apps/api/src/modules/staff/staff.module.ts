import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PeopleModule } from '../people/people.module';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';

@Module({ imports: [AuthModule, PeopleModule], controllers: [StaffController], providers: [StaffService], exports: [StaffService] })
export class StaffModule {}
