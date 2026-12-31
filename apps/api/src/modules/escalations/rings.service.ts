import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { toSqlDateTime } from '../../common/utils/time';
import { SettingsService } from '../settings/settings.service';

export type RingGroup = 'order' | 'seller' | 'worker' | 'medical';

/**
 * C299 (owner 31 Dec) — a request rings its people `ring_times` times, evenly over the minutes it may wait, and only
 * then goes to the admin. The first ring is the caller's own (the moment the request is made); `next` says when the
 * second, third … are due. A turn is claimed in `request_rings`, so two clocks never ring the same turn.
 */
@Injectable()
export class RingsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
  ) {}

  async times(group: RingGroup): Promise<number> {
    const own = await this.settings.int(`ring_times_${group}`, 0);
    return Math.min(10, Math.max(1, own || (await this.settings.int('ring_times', 4))));
  }

  /** Seconds between two rings when it may wait `waitSec` in all. Never closer than the clock itself runs. */
  async gapSec(group: RingGroup, waitSec: number): Promise<number> {
    return Math.max(30, Math.floor(waitSec / (await this.times(group))));
  }

  /**
   * The turn that is due now (2, 3, …) or null. `kind` + `refId` is the request, `since` the moment it began to wait: a
   * new wait of the same request starts from the first turn again.
   */
  async next(group: RingGroup, kind: string, refId: number, since: Date | string, waitSec: number): Promise<number | null> {
    const from = new Date(since);
    const waited = Math.floor((Date.now() - from.getTime()) / 1000);
    const turn = Math.min(await this.times(group), Math.floor(waited / (await this.gapSec(group, waitSec))) + 1);
    if (turn < 2) return null;
    const at = toSqlDateTime(from);
    await this.db.raw(
      'INSERT INTO request_rings (kind, ref_id, since, n) VALUES (?, ?, ?, 1) ON DUPLICATE KEY UPDATE n = IF(since = VALUES(since), n, 1), since = VALUES(since)',
      [kind, refId, at],
    );
    const claimed = await this.db('request_rings').where({ kind, ref_id: refId, since: at }).where('n', '<', turn).update({ n: turn });
    return claimed ? turn : null;
  }

  // ── "I am busy" ──
  /** False when he had already said so: pressing again must not hurry the next ones. */
  async decline(kind: string, refId: number, userId: number): Promise<boolean> {
    const [r] = (await this.db.raw('INSERT IGNORE INTO job_declines (kind, ref_id, user_id) VALUES (?, ?, ?)', [kind, refId, userId])) as [{ affectedRows: number }];
    return r.affectedRows > 0;
  }
  async declined(kind: string, refId: number, conn: Knex | Knex.Transaction = this.db): Promise<Set<number>> {
    return new Set(((await conn('job_declines').where({ kind, ref_id: refId }).pluck('user_id')) as number[]).map(Number));
  }
  /** A new search asks everybody again, except the one who has just given it back. */
  async askAgain(kind: string, refId: number, except: number | null, conn: Knex | Knex.Transaction = this.db): Promise<void> {
    await conn('job_declines').where({ kind, ref_id: refId }).delete();
    if (except) await conn('job_declines').insert({ kind, ref_id: refId, user_id: except });
  }
}
