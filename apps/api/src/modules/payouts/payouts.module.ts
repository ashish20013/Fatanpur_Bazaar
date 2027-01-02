import { Module } from '@nestjs/common';
import { AdminPayoutsController, SellerMoneyController } from './payouts.controller';
import { PayoutsService } from './payouts.service';

/** v2 P7b — partner money: shop ledger after commission, manual bank payouts, 24/48 h reminders (A41, C146). */
@Module({ controllers: [AdminPayoutsController, SellerMoneyController], providers: [PayoutsService], exports: [PayoutsService] })
export class PayoutsModule {}
