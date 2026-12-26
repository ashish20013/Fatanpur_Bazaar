import { Injectable } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';

export interface GatewayState {
  ready: boolean;
  driver: string;
  mode: string;
  reason: string | null;
}

/**
 * P4 — which ways to pay are open right now. Settings only (no orders/payments imports), so order
 * placement, the quote and the payments module all ask the SAME rule (MASTER §8 "PaymentRules").
 */
@Injectable()
export class PaymentMethodsService {
  constructor(private readonly settings: SettingsService) {}

  /** Cashfree `payment_methods` for the options switched on; '' = none. QR is part of UPI there. */
  async onlineMethods(): Promise<string> {
    const [upi, card, nb, wallet] = await Promise.all([
      this.settings.bool('pay_opt_upi', true),
      this.settings.bool('pay_opt_card', true),
      this.settings.bool('pay_opt_netbanking', true),
      this.settings.bool('pay_opt_wallet', true),
    ]);
    return [upi ? 'upi' : null, card ? 'cc,dc' : null, nb ? 'nb' : null, wallet ? 'app' : null].filter(Boolean).join(',');
  }

  /**
   * Is the gateway ready to take money? The switch AND the keys AND at least one option. Switching it
   * on before the keys are in place would show an option that fails at the last step of checkout.
   */
  async gatewayReady(): Promise<GatewayState> {
    const driver = await this.settings.str('payment_gateway_driver', 'cashfree');
    const mode = await this.settings.str('cashfree_mode', 'TEST');
    if (!(await this.settings.bool('gateway_enabled', false))) return { ready: false, driver, mode, reason: 'gateway_disabled' };
    if (driver === 'razorpay') return { ready: !!process.env.GATEWAY_KEY_ID && !!process.env.GATEWAY_KEY_SECRET, driver, mode, reason: null };
    const hasId = !!(process.env.CASHFREE_APP_ID || (await this.settings.str('cashfree_app_id')));
    const hasSecret = !!(process.env.CASHFREE_SECRET_KEY || (await this.settings.secret('cashfree_secret_key')));
    if (!hasId || !hasSecret) return { ready: false, driver, mode, reason: 'keys_missing' };
    // The client secret also signs the webhooks (Cashfree docs), so keys present = "paid" can be trusted.
    if (!(await this.onlineMethods())) return { ready: false, driver, mode, reason: 'no_option_on' };
    return { ready: true, driver, mode, reason: null };
  }

  /**
   * Owner 10 Dec — the old HDFC UPI direct (UTR + admin check) only until Cashfree is LIVE, then off.
   * "Live" = gateway ready in PROD mode. `upi_direct_keep_after_live` lets the owner keep it.
   * Orders already paid that way keep their verify/record screen either way.
   */
  async upiDirectAvailable(): Promise<boolean> {
    if (!(await this.settings.bool('upi_enabled', true)) || !(await this.settings.str('upi_vpa'))) return false;
    const g = await this.gatewayReady();
    return !(g.ready && g.mode === 'PROD' && !(await this.settings.bool('upi_direct_keep_after_live', false)));
  }

  /** For the quote / checkout: which buttons to draw (COD has its own rule set, A31). */
  async online(): Promise<{ upi: boolean; gateway: boolean; gatewayOptions: string[] }> {
    const [upi, g, m] = await Promise.all([this.upiDirectAvailable(), this.gatewayReady(), this.onlineMethods()]);
    return { upi, gateway: g.ready, gatewayOptions: g.ready ? m.split(',') : [] };
  }
}
