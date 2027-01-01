import { join } from 'node:path';
import type { Knex } from 'knex';
import { createKnex } from '../../src/database/knex.provider';
import { runMigrations } from '../../src/database/migrate';
import type { ICacheProvider } from '../../src/common/cache/cache.provider';

let migrated = false;

/**
 * Applies every migrations/NNN_*.sql once per test process (idempotent — schema_migrations).
 * The app's own pool runs with multipleStatements OFF (safer), but a migration file is a batch of
 * statements, so migrations get a short-lived connection of their own — exactly like `cli.js migrate`.
 */
export async function ensureMigrated(_db: Knex): Promise<void> {
  if (migrated) return;
  const e = process.env;
  const mig = createKnex(
    { DB_HOST: e.DB_HOST ?? '127.0.0.1', DB_PORT: Number(e.DB_PORT ?? 3306), DB_NAME: e.DB_NAME ?? 'fb_test', DB_USER: e.DB_USER ?? 'fb', DB_PASSWORD: e.DB_PASSWORD ?? '', DB_POOL_MIN: 1, DB_POOL_MAX: 1 },
    { multipleStatements: true },
  );
  try {
    await runMigrations(mig, join(__dirname, '..', '..', 'src', 'database', 'migrations'));
  } finally {
    await mig.destroy();
  }
  migrated = true;
}

/**
 * Tables whose rows are seed data (migrations) or process-local bookkeeping, never test fixtures —
 * truncating them would force every spec to re-seed 34 permissions / 57 settings / the default
 * 6 km zone by hand. Fixtures live in everything else and are wiped before every test.
 */
const KEEP_TABLES = new Set(['schema_migrations', 'settings', 'permissions', 'role_permissions', 'service_zones', 'cron_state', 'rate_boards']);

async function tableNames(db: Knex, dbName: string): Promise<string[]> {
  const rows = (await db('information_schema.tables').where({ table_schema: dbName }).pluck('table_name')) as string[];
  return rows;
}

/**
 * Reset-between-tests (BUILD_PROMPT §15: "har test se pehle truncate+seed"). Also re-applies a
 * small set of baseline settings so tests never depend on the wall-clock (store hours) or on
 * verticals the owner ships OFF by default (SERVICE/PHARMACY) — and clears the whole in-process
 * cache (SettingsService/ServiceAreaService/CatalogService/IdentityService all share one LRU;
 * delPrefix('') matches every key since every key starts with '').
 *
 * ⚠️ DELETE, not TRUNCATE: TrackingService/TrackingGateway keep plain in-process Maps keyed by
 * `delivery_assignments.id` (live position, throttle/dedupe state, socket-cap bookkeeping) that
 * are NOT part of ICacheProvider, so `cache.delPrefix('')` cannot clear them. TRUNCATE resets
 * AUTO_INCREMENT, so the very next test's first assignment would be handed the same id as a
 * previous test's — and inherit that stale in-memory throttle/dedupe state (tracking.spec.ts's
 * "first ping always persists" and "duplicate ts" tests would then depend on execution order).
 * DELETE never resets the counter, so ids are unique for the lifetime of the process.
 */
export async function resetDb(db: Knex, cache: ICacheProvider, dbName: string): Promise<void> {
  await ensureMigrated(db);
  const tables = await tableNames(db, dbName);
  await db.raw('SET FOREIGN_KEY_CHECKS=0');
  for (const t of tables) {
    if (KEEP_TABLES.has(t)) continue;
    // P3a — the default seller is migration data (026), like settings: keep it, drop every other seller.
    // P5a — slot sets/slots are migration data (031): put the shipped ones back exactly
    if (t === 'delivery_slots' || t === 'slot_sets') continue;
    if (t === 'sellers') {
      await db.raw('DELETE FROM `sellers` WHERE is_default = 0');
      await db('sellers').where({ is_default: 1 }).update({ status: 'ACTIVE', cod_enabled: 1, commission_pct: '0.00' });
      continue;
    }
    await db.raw(`DELETE FROM \`${t}\``);
  }
  await reseedSlots(db);
  await db.raw('SET FOREIGN_KEY_CHECKS=1');
  await applyBaselineSettings(db);
  cache.delPrefix('');
}

async function applyBaselineSettings(db: Knex): Promise<void> {
  const changes: Record<string, string> = {
    // Store/service "open" 24x7 so quote/order tests never depend on the wall-clock IST hour.
    // P5b — routing back to the straight line (a test may point it at a fake server)
    routing_provider: 'STRAIGHT',
    staff_mfa_required: 'OFF',
 // C293 — a call test must not depend on the hour it runs at
    quiet_hours_from: '23:00',
    quiet_hours_till: '04:00',
    map_mode: 'AUTO',
    google_maps_web_key: '',
    google_maps_android_key: '',
    google_maps_server_key: '',
    map_switch_percent: '90',
    map_day_limit: '1800',
    map_switch_url: 'http://127.0.0.1:9',
    // P5d — plans off by default, the shipped choices
    feature_mail_login_enabled: '0',
    mail_otp_daily_max: '300',
    mail_login_button_show: '1',
    mail_login_button_invisible: '0',
    feature_plans_enabled: '0',
    feature_support_chat_enabled: '0',
    feature_voice_call_enabled: '0',
    call_max_seconds: '120',
    call_ring_seconds: '30',
    turn_url: '',
    turn_tenant: 'fb',
    chat_offline_send_enabled: '0',
    chat_nudge_minutes: '5',
    chat_escalate_minutes: '10',
    plan_gap_options: '1,2,3',
    routing_url: '',
    store_open_time: '00:00',
    store_close_time: '23:59',
    service_open_time: '00:00',
    service_close_time: '23:59',
    // Every vertical ON — day-1-OFF verticals (PHARMACY/AGRI_INPUT/SERVICE) are exercised by the
    // rx-gate and service-booking tests, which would otherwise see PRODUCT_UNAVAILABLE (Compliance
    // kill-switch), not the behaviour under test.
    vertical_VEGETABLES_enabled: '1',
    vertical_FRUITS_enabled: '1',
    vertical_GROCERY_enabled: '1',
    vertical_PHARMACY_enabled: '1',
    vertical_AGRI_INPUT_enabled: '1',
    vertical_SERVICE_enabled: '1',
    cod_enabled: '1',
    upi_enabled: '1',
    upi_vpa: 'fatanpurbazaar@hdfcbank',
    gateway_enabled: '0',
    allow_admin_creation: '1', // RBAC tests exercise ADMIN-creates-ADMIN explicitly
    // v2 P2.6 — migration 025 defaults (C75), so a test that flips them never leaks into the next
    show_support_phone: '0',
    product_images_max: '1',
    seller_video_enabled: '1',
    shop_strip_enabled: '1',
    testimonials_enabled: '1',
    // v2 P4 — a test that switches options or goes PROD must not leak into the next
    pay_opt_upi: '1',
    wallet_withdraw_enabled: '1',
    wallet_withdraw_min: '10.00',
    pay_opt_card: '1',
    pay_opt_netbanking: '1',
    pay_opt_wallet: '1',
    cashfree_mode: 'TEST',
    upi_direct_keep_after_live: '0',
    share_phone_rider_customer: '1',
    vapid_public_key: '',
    vapid_private_key: '',
    // v2 P9e — the link-out ships off and empty
    feature_other_bazaar_enabled: '0',
    other_bazaar_url: '',
    other_bazaar_name_hi: 'दूसरे बाज़ार से खरीदें',
    other_bazaar_name_en: 'Shop at another bazaar',
    // v2 P10 — rides ship off
    feature_rides_enabled: '0',
    feature_rides_app_enabled: '0',
    ride_bike_enabled: '0',
    ride_auto_enabled: '0',
    ride_taxi_enabled: '0',
    ride_rate_bike_per_km: '8.00',
    ride_rate_auto_per_km: '0.00',
    ride_rate_taxi_per_km: '0.00',
    ride_min_fare: '20.00',
    ride_detour_factor: '1.30',
    ride_max_km: '40',
    doctor_docs_required: 'NONE',
    feature_medstore_enabled: '0',
    feature_medstore_app_enabled: '0',
    feature_doctor_app_enabled: '0',
    feature_pharmacy_app_enabled: '0',
    feature_labs_app_enabled: '0',
    feature_hospital_app_enabled: '0',
    med_docs_required: 'DRUG_LICENCE,PHARMACIST,SHOP_PHOTO,PAN,AADHAAR',
    med_commission_pct: '0',
    med_accept_minutes: '10',
    med_quote_minutes: '20',
    med_pay_minutes: '120',
    med_delivery_by: 'STORE',
    med_delivery_fee: '20.00',
    pool_outside_minutes: '2',
    ring_times: '4',
    ring_times_order: '0',
    ring_times_seller: '0',
    ring_times_worker: '0',
    ring_times_medical: '0',
    ride_days_ahead: '7',
    ride_lead_minutes: '30',
    quiet_hours_enabled: '0',
    med_return_hours: '24',
    med_min_expiry_days: '30',
    med_max_delivery_fee: '100',
    med_blocked_words: 'codeine,tramadol,alprazolam,गर्भपात',
    feature_labs_enabled: '0',
    care_docs_required: 'CLINIC_REG,REGISTRATION,SHOP_PHOTO,PAN,AADHAAR',
    care_commission_pct: '0',
    care_accept_minutes: '15',
    care_lead_minutes: '60',
    care_days_ahead: '7',
    care_max_trip_fee: '500',
    care_blocked_words: 'लिंग जाँच,gender,sex determination',
    feature_hospital_enabled: '0',
    hospital_docs_required: 'CLINIC_REG,REGISTRATION,FIRE_NOC,BMW,SHOP_PHOTO,PAN,AADHAAR',
    hospital_commission_pct: '0',
    care_ambulance_minutes: '5',
    care_max_ambulance_fee: '3000',
    feature_work_booking_enabled: '0',
    work_max_price: '50000',
    work_reply_minutes: '30',
    rider_docs_required: 'NONE',
    shop_docs_required: 'NONE',
    work_docs_required: 'AADHAAR',
    ride_later_enabled: '1',
    deal_max_price: '20000',
    deal_days_ahead: '60',
    ride_ring_delivery_times: '2',
    ride_ring_delivery_gap: '2',
    ride_ring_only_times: '2',
    ride_ring_only_gap: '1',
    ride_scooty_enabled: '0',
    ride_rate_scooty_per_km: '0.00',
    ride_erickshaw_enabled: '0',
    ride_rate_erickshaw_per_km: '0.00',
    ride_bolero_enabled: '0',
    ride_rate_bolero_per_km: '0.00',
    ride_cancel_fee: '0.00',
    ride_commission_pct: '0',
    ride_pay_minutes: '15',
    ride_pickup_village_km: '5',
    // v2 P11a
    feature_smart_shelf_enabled: '0',
    shelf_items: '6',
    shelf_history_days: '180',
    feature_list_shopping_enabled: '0',
    list_voice_enabled: '1',
    feature_voice_guide_enabled: '0',
    feature_bulk_order_enabled: '0',
    bulk_advance_percent: '30',
    feature_list_photo_enabled: '0',
    list_photo_minutes: '30',
    list_photo_days: '30',
    bulk_contact_hours: '6',
    bulk_min_days: '1',
    bulk_quote_days: '3',
    voice_order_enabled: '1',
  };
  for (const [key, value] of Object.entries(changes)) {
    await db('settings').where({ key }).update({ value });
  }
}

/** The slot sets and slots exactly as migration 031 ships them. */
async function reseedSlots(db: Knex): Promise<void> {
  await db.raw('DELETE FROM `delivery_slots`');
  await db.raw('DELETE FROM `slot_sets`');
  await db('slot_sets').insert([
    { id: 1, code: 'standard', name_hi: 'सामान्य', name_en: 'Standard', is_default: 1 },
    { id: 2, code: 'building', name_hi: 'भवन सामग्री', name_en: 'Building material', is_default: 0 },
  ]);
  const s = (set: number, hi: string, en: string, min: number, max: number, fee: string | null, def: number, so: number) => ({ slot_set_id: set, label_hi: hi, label_en: en, min_minutes: min, max_minutes: max, fee, is_default: def, sort_order: so });
  await db('delivery_slots').insert([
    s(1, '30–60 मिनट', '30–60 min', 30, 60, null, 1, 1),
    s(1, '2 घंटे में', 'Within 2 h', 60, 120, null, 0, 2),
    s(1, '4 घंटे में', 'Within 4 h', 120, 240, null, 0, 3),
    s(1, '6 घंटे में', 'Within 6 h', 240, 360, null, 0, 4),
    s(2, '8 घंटे में', 'Within 8 h', 240, 480, null, 1, 1),
    s(2, '24 घंटे में', 'Within 24 h', 480, 1440, '0.00', 0, 2),
  ]);
}

