import { Injectable } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { TrackingGateway } from '../tracking/tracking.gateway';

/**
 * v2 P6a-2 — "online" = logged in AND the app or website is open (owner 19 Dec). The app keeps a socket while open;
 * the website sends a small ping every 45 s from any page while logged in. One API process (VPS) → in memory.
 */
@Injectable()
export class PresenceService {
  private readonly lastPing = new Map<number, number>();
  private readonly staffPing = new Map<number, number>();

  constructor(
    private readonly gateway: TrackingGateway,
    private readonly settings: SettingsService,
  ) {}

  /** Forget everybody (tests; a restart does the same). */
  reset(): void {
    this.lastPing.clear();
    this.staffPing.clear();
  }

  ping(userId: number, isSupportStaff: boolean): void {
    const now = Date.now();
    this.lastPing.set(userId, now);
    if (isSupportStaff) this.staffPing.set(userId, now);
    if (this.lastPing.size > 50_000) this.sweep(now);
  }

  private async windowMs(): Promise<number> {
    return Math.min(600, Math.max(30, await this.settings.int('presence_timeout_sec', 75))) * 1000;
  }

  private sweep(now: number): void {
    for (const [k, v] of this.lastPing) if (now - v > 600_000) this.lastPing.delete(k);
    for (const [k, v] of this.staffPing) if (now - v > 600_000) this.staffPing.delete(k);
  }

  async isOnline(userId: number): Promise<boolean> {
    if (this.gateway.isConnected(userId)) return true;
    const t = this.lastPing.get(userId);
    return t !== undefined && Date.now() - t <= (await this.windowMs());
  }

  /** Customer care is "online" when any staff member with support.manage is. */
  async supportOnline(): Promise<boolean> {
    if (this.gateway.supportStaffConnected()) return true;
    const w = await this.windowMs();
    const now = Date.now();
    for (const v of this.staffPing.values()) if (now - v <= w) return true;
    return false;
  }
}
