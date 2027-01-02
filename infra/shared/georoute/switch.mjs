// mapswitch — which map is on, and how much of Google's free share is used, for ALL projects on this VPS (C253).
// One small process beside Valhalla, on the same internal network, without internet: it never talks to Google, it only counts.
// Every project's API asks BEFORE it uses Google. Anything unclear means "no", so a fault can cost a nicer map but never money.
//
//   POST /v1/take   {project, sku, percent?, day?}  → may I use Google once? counts it in the same step
//   GET  /v1/state?project=x                        → GOOGLE or OSM, why, until when, and the counts
//   POST /v1/fail   {project, sku, kind}            → Google refused: QUOTA (all, till its day ends) · DENIED (30 min) · DOWN (5 min)
//   POST /v1/raise  {project, sku, used}            → Google's own console shows more than we counted; can only go up
//   POST /v1/resume {project}                       → a wrong key is corrected: ask Google again
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

/** Google's monthly free share for a billing account in India; the count is shared by every project on that account. */
export const FREE = { web_map: 70_000, routes: 70_000 };
/** Never above this, whatever a project's panel says. */
const HARD = { percent: 90, day: 2_000 };
const DAY_MS = 86_400_000;
/** A project's own (lower) limits count for all, as long as it is still around. */
const PREFS_KEPT_MS = 2 * DAY_MS;

const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayOf = (ms) => pacific.format(ms);
/** The first moment after `ms` for which `key` changes: Google's day and month begin at midnight in California, summer time or not. */
function nextChange(ms, key, span) {
  const was = key(ms);
  let [lo, hi] = [ms, ms + span];
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (key(mid) === was) lo = mid;
    else hi = mid;
  }
  return hi;
}
export const dayEnd = (ms) => nextChange(ms, dayOf, 26 * 3_600_000);
export const monthEnd = (ms) => nextChange(ms, (x) => dayOf(x).slice(0, 7), 32 * DAY_MS);

export class Switch {
  constructor(path, { now = Date.now, free = FREE } = {}) {
    this.now = now;
    this.free = free;
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS used (period TEXT, sku TEXT, project TEXT, n INTEGER NOT NULL, PRIMARY KEY (period, sku, project));
      CREATE TABLE IF NOT EXISTS stops (project TEXT PRIMARY KEY, until INTEGER NOT NULL, reason TEXT NOT NULL, sku TEXT, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS prefs (project TEXT PRIMARY KEY, percent INTEGER NOT NULL, day INTEGER NOT NULL, seen INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    if (!this.meta('since')) {
      // Counting starts in the middle of a month: what was used before is unknown, so the days gone by count as fully used.
      const d = this.periods().day;
      const gone = (Number(d.slice(8)) - 1) / 31;
      for (const [sku, free] of Object.entries(this.free)) if (gone > 0) this.add(this.periods().month, sku, '(before)', Math.ceil(free * gone));
      this.setMeta('since', String(this.now()));
    }
  }

  meta(k) {
    return this.db.prepare('SELECT v FROM meta WHERE k = ?').get(k)?.v;
  }
  setMeta(k, v) {
    this.db.prepare('INSERT INTO meta VALUES (?, ?) ON CONFLICT DO UPDATE SET v = excluded.v').run(k, v);
  }
  /** The server's clock may jump back; the month and the day in use never do, or the same share would be spent twice. */
  periods() {
    const today = dayOf(this.now());
    const last = this.meta('day') ?? '';
    const day = today > last ? today : last;
    if (day !== last) this.setMeta('day', day);
    return { day, month: day.slice(0, 7) };
  }
  add(period, sku, project, n) {
    this.db.prepare('INSERT INTO used VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET n = n + excluded.n').run(period, sku, project, n);
  }
  sum(period, sku, project) {
    return Number(
      (project ? this.db.prepare('SELECT SUM(n) s FROM used WHERE period = ? AND sku = ? AND project = ?').get(period, sku, project) : this.db.prepare('SELECT SUM(n) s FROM used WHERE period = ? AND sku = ?').get(period, sku)).s ?? 0,
    );
  }
  limits() {
    const r = this.db.prepare('SELECT MIN(percent) p, MIN(day) d FROM prefs WHERE seen > ?').get(this.now() - PREFS_KEPT_MS);
    return { percent: Math.min(HARD.percent, r.p ?? HARD.percent), day: Math.min(HARD.day, r.d ?? HARD.day) };
  }
  monthLimit(sku) {
    return Math.floor((this.free[sku] * this.limits().percent) / 100);
  }
  stop(project, until, reason, sku) {
    const old = this.db.prepare('SELECT until FROM stops WHERE project = ?').get(project);
    if (old && old.until >= until) return;
    this.db.prepare('INSERT INTO stops VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET until = excluded.until, reason = excluded.reason, sku = excluded.sku, at = excluded.at').run(project, until, reason, sku ?? null, this.now());
  }
  /** The stop in force: the common one first, then the project's own. */
  stopped(project) {
    this.db.prepare('DELETE FROM stops WHERE until <= ?').run(this.now());
    return this.db.prepare("SELECT * FROM stops WHERE project IN ('*', ?) ORDER BY project = '*' DESC, until DESC LIMIT 1").get(project);
  }

  /** Reached the edge with any one service? Then Google rests for every service and every project, not only for that one. */
  atEdge() {
    const { day, month } = this.periods();
    for (const sku of Object.keys(this.free)) {
      if (this.sum(month, sku) >= this.monthLimit(sku)) return this.stop('*', monthEnd(this.now()), 'MONTH', sku);
      if (this.sum(day, sku) >= this.limits().day) this.stop('*', dayEnd(this.now()), 'DAY', sku);
    }
  }

  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  prefer(project, percent, day) {
    const clamp = (v, lo, hi) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : hi);
    this.db.prepare('INSERT INTO prefs VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET percent = excluded.percent, day = excluded.day, seen = excluded.seen').run(project, clamp(percent, 1, HARD.percent), clamp(day, 1, HARD.day), this.now());
  }

  take({ project, sku, percent, day }) {
    return this.tx(() => {
      this.prefer(project, percent, day);
      this.atEdge(); // the limits may have been lowered since
      const s = this.stopped(project);
      if (s) return { ok: false, mode: 'OSM', reason: s.reason, until: s.until };
      const p = this.periods();
      this.add(p.month, sku, project, 1);
      this.add(p.day, sku, project, 1);
      this.atEdge(); // the last one is still given; from here on everybody is told OSM
      return { ok: true, mode: 'GOOGLE' };
    });
  }
  state(project) {
    return this.tx(() => {
      this.atEdge();
      const s = this.stopped(project);
      const { day, month } = this.periods();
      const { percent, day: dayLimit } = this.limits();
      return {
        mode: s ? 'OSM' : 'GOOGLE',
        reason: s?.reason ?? null,
        sku: s?.sku ?? null,
        until: s?.until ?? null,
        shared: s?.project === '*',
        percent,
        monthEnds: monthEnd(this.now()),
        usage: Object.keys(this.free).map((sku) => ({ sku, free: this.free[sku], month: this.sum(month, sku), monthLimit: this.monthLimit(sku), day: this.sum(day, sku), dayLimit, mine: this.sum(month, sku, project) })),
      };
    });
  }
  fail({ project, sku, kind }) {
    return this.tx(() => {
      if (kind === 'QUOTA') this.stop('*', dayEnd(this.now()), 'GOOGLE_QUOTA', sku);
      else this.stop(project, this.now() + (kind === 'DENIED' ? 30 : 5) * 60_000, kind === 'DENIED' ? 'GOOGLE_DENIED' : 'GOOGLE_DOWN', sku);
      return { ok: true };
    });
  }
  raise({ sku, used }) {
    return this.tx(() => {
      const { month } = this.periods();
      const more = used - this.sum(month, sku);
      if (more > 0) this.add(month, sku, '(console)', more);
      this.atEdge();
      return { ok: true, month: this.sum(month, sku) };
    });
  }
  resume({ project }) {
    return this.tx(() => {
      this.db.prepare('DELETE FROM stops WHERE project = ?').run(project);
      // a limit that was raised again; Google's own refusal stays till its day is over
      this.db.prepare("DELETE FROM stops WHERE project = '*' AND reason IN ('MONTH', 'DAY')").run();
      this.atEdge();
      return { ok: true };
    });
  }
}

const PROJECT = /^[a-z0-9][a-z0-9_-]{0,39}$/;
/** null = refused; the caller then stays on OSM */
export function handle(sw, method, path, query, body) {
  if (method === 'GET' && path === '/health') return sw.state('health') && { ok: true };
  const project = method === 'GET' ? query.get('project') : body?.project;
  if (!PROJECT.test(project ?? '')) return null;
  if (method === 'GET' && path === '/v1/state') return sw.state(project);
  if (method !== 'POST') return null;
  if (path === '/v1/resume') return sw.resume({ project });
  if (!Object.hasOwn(sw.free, body.sku ?? '')) return null;
  if (path === '/v1/take') return sw.take(body);
  if (path === '/v1/fail' && ['QUOTA', 'DENIED', 'DOWN'].includes(body.kind)) return sw.fail(body);
  if (path === '/v1/raise' && Number.isInteger(body.used) && body.used >= 0 && body.used <= 10_000_000) return sw.raise(body);
  return null;
}

export function serve(sw, port, host = '0.0.0.0') {
  return createServer((req, res) => {
    const reply = (code, v) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(v));
    let text = '';
    req.on('data', (c) => {
      text += c;
      if (text.length > 2000) req.destroy();
    });
    req.on('end', () => {
      try {
        const u = new URL(req.url, 'http://x');
        const out = handle(sw, req.method, u.pathname, u.searchParams, text ? JSON.parse(text) : {});
        reply(out ? 200 : 400, out ?? { ok: false, mode: 'OSM' });
      } catch (e) {
        console.error(new Date().toISOString(), e.message);
        reply(500, { ok: false, mode: 'OSM' });
      }
    });
  }).listen(port, host);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = serve(new Switch(process.env.SWITCH_DB ?? '/state/usage.db'), Number(process.env.PORT ?? 8010));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => server.close(() => process.exit(0)));
}
