import { Module } from '@nestjs/common';
import { AdminComplaintsController, ComplaintPhotoController, ComplaintsController } from './complaints.controller';
import { ComplaintsService } from './complaints.service';

/** v2 P8a — complaints after delivery (A42, C149). Returns at the door live in delivery (A16 rules). */
@Module({ controllers: [ComplaintsController, AdminComplaintsController, ComplaintPhotoController], providers: [ComplaintsService] })
export class ComplaintsModule {}
