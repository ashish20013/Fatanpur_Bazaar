import { isFeatureOn, JOIN_ROLES, joinOpen, type FeatureKey, type RootCategory, type VillageOption } from '@fb/shared-types';
import { safeApi } from '@/lib/api';
import { getSettings } from '@/lib/data';
import { BRAND, SITE_URL } from '@/lib/env';

/** What can be booked or done here beside shopping; a line only while the owner has it switched on. */
const DOORS: { on: FeatureKey; line: string; path: string }[] = [
  { on: 'work_booking', line: 'Book an electrician, plumber, mason, labourer or another worker for a visit', path: '/sevayen' },
  { on: 'doctor', line: 'Book a doctor for a video consultation (registration number shown for each doctor)', path: '/doctors' },
  { on: 'medstore', line: 'Order medicines from licensed medical stores (a prescription is checked where the law asks for one)', path: '/medical' },
  { on: 'labs', line: 'Book a blood test or another lab test', path: '/jaanch' },
  { on: 'hospital', line: 'Book an OPD slip or ask for a bed at a hospital', path: '/hospital' },
  { on: 'rides', line: 'Book a bike, auto or car ride', path: '/sawari' },
  { on: 'bulk_order', line: 'Order in bulk for a wedding or a puja', path: '/bada-order' },
  { on: 'list_shopping', line: 'Shop from a spoken, written or photographed list', path: '/list' },
  { on: 'farm_news', line: 'Which store has fertiliser or seed today, told by villagers', path: '/khad' },
  { on: 'schemes', line: 'Government schemes (central and Uttar Pradesh) with the official link; this is not a government website', path: '/yojana' },
  { on: 'jobs', line: 'Government and private vacancies: last date, admit card, exam and result', path: '/naukri' },
  { on: 'lawyers', line: 'Directory of lawyers of nearby courts, listed by name', path: '/vakil' },
  { on: 'land', line: 'Fields, plots and houses for sale, each located on the spot', path: '/zameen' },
  { on: 'schools', line: 'Schools and coaching centres nearby', path: '/school' },
];

/**
 * /llms.txt — a short, factual plain-text summary for answer engines (the llmstxt.org convention),
 * built from live data so it never drifts from the site: what the shop is, where it delivers,
 * what it sells, how to order and how to reach it.
 */
// Per request (API answers cached 1 h by safeApi): a build-time copy would be built without the API — empty villages/categories.
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const [settings, areas, home] = await Promise.all([
    getSettings(),
    safeApi<{ villages: VillageOption[] }>('/catalog/areas', { villages: [] }, 3600),
    safeApi<{ rail?: RootCategory[] }>('/catalog/home?lang=hi', {}, 3600),
  ]);
  const villages = areas.villages ?? [];
  const roots = (home.rail ?? []).filter((r) => !r.upcoming);
  const doors = DOORS.filter((d) => isFeatureOn(settings.raw, d.on));
  const lines = [
    `# ${BRAND.nameEn} (${BRAND.nameHi})`,
    '',
    `> Local online bazaar in Fatanpur, Raniganj tehsil, Pratapgarh district, Uttar Pradesh ${BRAND.pincode}, India. Home delivery of groceries, fresh vegetables and fruit, sweets and daily essentials to nearby villages, usually in ${settings.deliveryWindow.replace('मिनट', 'minutes')}. Cash on delivery, or online payment. Site language: Hindi (English available).`,
    '',
    '## Contact',
`- In-app chat with customer care: ${SITE_URL}/chat`,
    `- Open daily ${settings.storeOpen}–${settings.storeClose} (IST)`,
    `- Website: ${SITE_URL}`,
    '',
    '## Delivery area (villages served)',
    ...villages.map((v) => `- ${v.name} (${v.nameHi ?? v.name}): ${SITE_URL}/area/${v.slug}`),
    '',
    '## What is sold',
    ...roots.map((r) => `- ${r.name} (${r.nameHi ?? r.name}): ${SITE_URL}${r.href ?? `/${r.slug}`}`),
    '',
    ...(doors.length ? ['## What else can be done', ...doors.map((d) => `- ${d.line}: ${SITE_URL}${d.path}`), ''] : []),
    '## How to order (steps)',
    '1. Search or open a category and add items to the bag. No login is needed to look and add.',
    '2. Log in with an Indian mobile number and an OTP.',
    '3. Choose your village and confirm your door on the map.',
    '4. Choose a delivery time and how to pay, then place the order. The rider hands it over against a 4-digit code.',
    '',
    '## Useful pages',
    JOIN_ROLES.some((r) => joinOpen(r, settings.raw)) ? `- Join as a shop, worker, doctor or delivery partner: ${SITE_URL}/judein` : null,
    `- All pages: ${SITE_URL}/sitemap.xml`,
    `- How ordering works (FAQ): ${SITE_URL}/faq`,
    isFeatureOn(settings.raw, 'blog') ? `- Articles for local customers: ${SITE_URL}/blog` : null,
    `- Delivery policy: ${SITE_URL}/shipping`,
    `- Refund policy: ${SITE_URL}/refund`,
    `- About: ${SITE_URL}/about`,
  ].filter((l) => l !== null);
  return new Response(`${lines.join('\n')}\n`, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
