import { Global, Module } from '@nestjs/common';
import { WalletService } from './wallet.service';
import { WalletController, WithdrawalsAdminController } from './wallet.controller';
import { WithdrawalsService } from './withdrawals.service';

@Global()
@Module({ providers: [WalletService, WithdrawalsService], controllers: [WalletController, WithdrawalsAdminController], exports: [WalletService] })
export class WalletModule {}
