import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Knex } from 'knex';
import sharp from 'sharp';
import { SCOPED_ADMIN_DEFAULT_PERMISSIONS } from '@fb/shared-types';
import { referralCode } from '../../common/utils/ids';

type Role = 'CUSTOMER' | 'ADMIN' | 'SUPERVISOR' | 'DELIVERY_BOY' | 'SELLER' | 'WORKER' | 'DOCTOR';
/** Puts a picture that says it is only a test paper into private storage. */
type Papers = (userId: number, folder: 'kyc' | 'ride-docs') => Promise<{ file_path: string; file_mime: string; file_size: number }>;
interface Account {
  phone: string;
  role: Role;
  name: string;
  what: string;
  setup?: (t: Knex.Transaction, userId: number, papers: Papers) => Promise<void>;
}

/** Shops stand near the bazaar, so distances and riders behave as they will on live. */
async function shop(t: Knex.Transaction, userId: number, slug: string, name: string, lat: number, lng: number): Promise<number> {
  const had = (await t('sellers').where({ slug }).first('id')) as { id: number } | undefined;
  const row = { user_id: userId, name, name_hi: name, status: 'ACTIVE', address: 'फतनपुर बाज़ार', lat, lng, pin_source: 'MAP_PIN', pin_confirmed_at: t.fn.now(), commission_pct: 0 };
  if (had) {
    await t('sellers').where({ id: had.id }).update(row);
    return had.id;
  }
  const [id] = await t('sellers').insert({ ...row, slug });
  return id!;
}
async function vehicle(t: Knex.Transaction, riderId: number, papers: Papers, kind: string, reg: string, model: string, seats: number): Promise<void> {
  if (await t('ride_vehicles').where({ rider_id: riderId, reg_no: reg }).first('id')) return;
  const [id] = await t('ride_vehicles').insert({ rider_id: riderId, kind, reg_no: reg, model, colour: 'काला', seats, status: 'APPROVED', reviewed_at: t.fn.now() });
  const file = await papers(riderId, 'ride-docs');
  const doc = (k: string, no: string | null, expires: boolean): Record<string, unknown> => ({ vehicle_id: id, rider_id: riderId, kind: k, doc_no: no, expires_on: expires ? t.raw('CURDATE() + INTERVAL 2 YEAR') : null, ...file, status: 'ACCEPTED', reviewed_at: t.fn.now() });
  await t('ride_vehicle_docs').insert([doc('RC', reg, false), doc('LICENCE', null, true), doc('INSURANCE', null, true), doc('PUC', null, true), doc('PERMIT', null, true), doc('FITNESS', null, true), doc('PAN', null, false), doc('AADHAAR', null, false)]);
}
async function centre(t: Knex.Transaction, sellerId: number, kind: string, types: string, extra: Record<string, unknown>, services: Record<string, unknown>[]): Promise<void> {
  await t('care_centres')
    .insert({ seller_id: sellerId, kind, reg_no: `TEST-${sellerId}`, reg_till: t.raw('CURDATE() + INTERVAL 2 YEAR'), doctor: 'डॉ. अनिल वर्मा', doctor_reg: 'TEST-4471', types, verified_at: t.fn.now(), ...extra })
    .onConflict('seller_id')
    .ignore();
  if (!(await t('care_services').where({ seller_id: sellerId }).first('id'))) await t('care_services').insert(services.map((s) => ({ seller_id: sellerId, ...s })));
}

/** One login for every role and panel. The numbers are dummies; they only open with TEST_LOGIN_* in a staging .env. */
export const TEST_ACCOUNTS: Account[] = [
  { phone: '6000000001', role: 'ADMIN', name: 'टेस्ट मालिक', what: 'Global Admin: सब कुछ', setup: (t, id) => t('users').where({ id }).update({ is_global_admin: 1 }) },
  { phone: '6000000002', role: 'SUPERVISOR', name: 'टेस्ट सुपरवाइज़र', what: 'Supervisor पैनल' },
  {
    phone: '6000000003', role: 'DELIVERY_BOY', name: 'रमेश यादव', what: 'हमारा डिलीवरी बॉय: ऑर्डर, दवा और सवारी (बाइक)',
    setup: async (t, id, papers) => {
      await t('staff_profiles').where({ user_id: id }).update({ ride_only: 0, vehicle_type: 'BIKE' });
      await vehicle(t, id, papers, 'BIKE', 'UP72TS0001', 'Hero Splendor', 1);
    },
  },
  { phone: '6000000004', role: 'CUSTOMER', name: 'सावित्री देवी', what: 'ग्राहक' },
  {
    phone: '6000000005', role: 'DELIVERY_BOY', name: 'इमरान अली', what: 'बाहर का राइडर: सवारी; ऑर्डर तभी जब हमारा कोई न उठाए (ऑटो)',
    setup: async (t, id, papers) => {
      await t('staff_profiles').where({ user_id: id }).update({ ride_only: 1 });
      await vehicle(t, id, papers, 'AUTO', 'UP72TS0002', 'Bajaj RE', 3);
    },
  },
  {
    phone: '6000000006', role: 'SELLER', name: 'शिवम गुप्ता', what: 'दुकानदार: गुप्ता किराना',
    setup: async (t, id) => {
      const s = await shop(t, id, 'test-gupta-kirana', 'गुप्ता किराना स्टोर', 25.7431, 81.9552);
      if (await t('seller_offers').where({ seller_id: s }).first('id')) return;
      const p = (await t('products').where({ is_available: 1, prescription_required: 0 }).orderBy('id').limit(5).select('id', 'price')) as { id: number; price: string }[];
      if (p.length) await t('seller_offers').insert(p.map((x) => ({ product_id: x.id, seller_id: s, price: x.price, stock_qty: 40, status: 'APPROVED', approved_at: t.fn.now() })));
    },
  },
  {
    phone: '6000000007', role: 'DOCTOR', name: 'डॉ. नीलम सिंह', what: 'डॉक्टर: वीडियो सलाह',
    setup: async (t, id) => {
      await t('doctor_profiles')
        .insert({ user_id: id, display_name: 'डॉ. नीलम सिंह', qualification: 'MBBS', speciality: 'सामान्य रोग', reg_no: 'TEST-90211', council: 'UP Medical Council', experience_years: 9, languages: 'हिंदी, अवधी', fee: 200, is_listed: 1, is_available: 1, verified_at: t.fn.now() })
        .onConflict('user_id')
        .ignore();
      await t.raw("INSERT IGNORE INTO doctor_dept_map (doctor_id, dept_id) SELECT ?, id FROM doctor_depts WHERE slug = 'general'", [id]);
    },
  },
  {
    phone: '6000000008', role: 'WORKER', name: 'राजू विश्वकर्मा', what: 'मिस्त्री / मज़दूर: काम की बुकिंग',
    setup: async (t, id, papers) => {
      await t('worker_profiles').insert({ user_id: id, is_available: 1, about: 'बिजली और नल का काम' }).onConflict('user_id').ignore();
      await t.raw('INSERT IGNORE INTO worker_skills (user_id, category_id) SELECT ?, id FROM categories WHERE worker_booking = 1', [id]);
      if (!(await t('kyc_documents').where({ user_id: id, kind: 'AADHAAR' }).first('id'))) await t('kyc_documents').insert({ user_id: id, kind: 'AADHAAR', ...(await papers(id, 'kyc')), status: 'ACCEPTED', reviewed_at: t.fn.now() });
      if (await t('work_ads').where({ worker_id: id }).first('id')) return;
      const job = async (slug: string, title: string, price: number): Promise<void> => {
        const type = (await t('work_types').where({ slug }).first('id')) as { id: number } | undefined;
        if (type) await t('work_ads').insert({ worker_id: id, type_id: type.id, title, price_mode: 'FIXED', price, unit: 'JOB' });
      };
      await job('bijli-mistri', 'पंखा, स्विच और वायरिंग', 150);
      await job('nal-mistri', 'नल और पाइप की मरम्मत', 200);
    },
  },
  {
    phone: '6000000009', role: 'SELLER', name: 'दिनेश तिवारी', what: 'मेडिकल स्टोर: जनता मेडिकल',
    setup: async (t, id) => {
      const s = await shop(t, id, 'test-janta-medical', 'जनता मेडिकल स्टोर', 25.7438, 81.9561);
      await t('med_stores').insert({ seller_id: s, licence_no: 'TEST/20B/77', licence_till: t.raw('CURDATE() + INTERVAL 2 YEAR'), pharmacist: 'दिनेश तिवारी', pharmacist_reg: 'TEST-45871', verified_at: t.fn.now() }).onConflict('seller_id').ignore();
      if (await t('med_items').where({ seller_id: s }).first('id')) return;
      const item = (name: string, salt: string, form: string, pack: string, price: number, rx: number): Record<string, unknown> => ({ seller_id: s, name, salt, company: 'Test Pharma', form, pack, price, stock_qty: 50, rx_required: rx, expiry: t.raw('CURDATE() + INTERVAL 1 YEAR'), status: 'LIVE', consent_at: t.fn.now() });
      await t('med_items').insert([item('ORS पाउडर', 'Oral rehydration salts', 'POWDER', '21 ग्राम', 22, 0), item('पैरासिटामोल 500', 'Paracetamol 500 mg', 'TABLET', '10 गोली', 18, 0), item('अमोक्सिसिलिन 500', 'Amoxicillin 500 mg', 'TABLET', '10 गोली', 92, 1)]);
    },
  },
  {
    phone: '6000000010', role: 'SELLER', name: 'अमित सोनी', what: 'जाँच केंद्र: सोनी पैथोलॉजी',
    setup: async (t, id) =>
      centre(t, await shop(t, id, 'test-soni-lab', 'सोनी पैथोलॉजी', 25.7445, 81.9573), 'PATHOLOGY', 'LAB', { home_on: 1, home_fee: 40 }, [
        { type: 'LAB', name: 'खून की पूरी जाँच (CBC)', price: 250, report_hours: 12, at_home: 1 },
        { type: 'LAB', name: 'शुगर (खाली पेट)', price: 60, report_hours: 6, at_home: 1 },
      ]),
  },
  {
    phone: '6000000011', role: 'SELLER', name: 'डॉ. विवेक मिश्रा', what: 'अस्पताल: मिश्रा हॉस्पिटल',
    setup: async (t, id) =>
      centre(t, await shop(t, id, 'test-mishra-hospital', 'मिश्रा हॉस्पिटल', 25.7462, 81.9587), 'HOSPITAL', 'OPD,BED', { emergency: 1, ambulance_on: 1, ambulance_fee: 500 }, [
        { type: 'OPD', name: 'सामान्य ओपीडी', price: 200, doctor: 'डॉ. विवेक मिश्रा' },
        { type: 'BED', name: 'सामान्य वार्ड का बेड', price: 800, free_now: 6 },
      ]),
  },
  {
    phone: '6000000012', role: 'SUPERVISOR', name: 'पूजा शर्मा', what: 'ग्राहक सेवा: चैट और कॉल',
    setup: async (t, id) => {
      await t.raw("INSERT INTO user_permissions (user_id, permission_code, granted) VALUES (?, 'support.manage', 1) ON DUPLICATE KEY UPDATE granted = 1", [id]);
    },
  },
  {
    phone: '6000000013', role: 'ADMIN', name: 'टेस्ट मैनेजर', what: 'Admin (मालिक नहीं): सिर्फ़ दी गई अनुमति',
    setup: async (t, id) => {
      await t('users').where({ id }).update({ is_global_admin: 0 });
      // the same start as a new admin made in the panel; what the owner has changed since stays
      if (!(await t('user_permissions').where({ user_id: id }).first('user_id'))) await t('user_permissions').insert(SCOPED_ADMIN_DEFAULT_PERMISSIONS.map((c) => ({ user_id: id, permission_code: c, granted: 1 })));
    },
  },
  { phone: '6000000014', role: 'CUSTOMER', name: 'मोहन लाल', what: 'दूसरा ग्राहक: दोस्त बुलाओ और चैट की जाँच' },
];

/**
 * Makes every test account ready to use, or puts it back as it was meant to be. Safe to run again: it never touches another number.
 * Only numbers listed in TEST_LOGIN_PHONES are made, and that list cannot exist on the live site (config/env.ts).
 */
export async function setupTestAccounts(db: Knex, allowed: readonly string[], storage: string): Promise<Account[]> {
  const done: Account[] = [];
  const papers: Papers = async (userId, folder) => {
    const picture = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#f7f5f0"/><rect x="30" y="30" width="840" height="540" fill="none" stroke="#166b3c" stroke-width="6"/><text x="450" y="320" font-size="90" font-family="sans-serif" text-anchor="middle" fill="#166b3c">TEST PAPER</text></svg>')).jpeg({ quality: 80 }).toBuffer();
    const rel = `private/${folder}/${userId}/test-paper.jpg`;
    await mkdir(join(storage, 'private', folder, String(userId)), { recursive: true, mode: 0o700 });
    await writeFile(join(storage, rel), picture, { mode: 0o600 });
    return { file_path: rel, file_mime: 'image/jpeg', file_size: picture.length };
  };
  for (const a of TEST_ACCOUNTS.filter((x) => allowed.includes(x.phone))) {
    await db.transaction(async (t) => {
      const phone = `91${a.phone}`;
      const had = (await t('users').where({ phone }).forUpdate().first('id')) as { id: number } | undefined;
      let id = had?.id;
      if (id) await t('users').where({ id }).update({ role: a.role, status: 'ACTIVE', name: a.name });
      else {
        [id] = await t('users').insert({ phone, name: a.name, role: a.role, status: 'ACTIVE', phone_verified: 1, referral_code: referralCode(10) });
        await t('wallets').insert({ user_id: id, balance: 0 });
      }
      if (['ADMIN', 'SUPERVISOR', 'DELIVERY_BOY'].includes(a.role)) await t('staff_profiles').insert({ user_id: id, employee_code: `EMP-${String(id).padStart(3, '0')}`, designation: 'Test', joined_on: t.raw('CURDATE()') }).onConflict('user_id').ignore();
      await a.setup?.(t, id!, papers);
    });
    done.push(a);
  }
  return done;
}
