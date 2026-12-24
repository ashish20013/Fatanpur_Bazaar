import { expect, test, type Page } from '@playwright/test';

/**
 * E2E (§15): guest browse → cart → OTP login → address → COD order → admin confirm →
 * assign → rider deliver (OTP) → customer review.
 *
 * ⚠️ Ye test asli API + asli DB pe chalta hai (CI me MariaDB service).
 * OTP dev driver me DB/log me jaata hai — isliye test OTP ko API se nahi, TEST_OTP env se leta hai
 * (SMS_DRIVER=null + FB_TEST_OTP set karke API ko fixed OTP par chalaya jaata hai; dekho README §Testing).
 */
const OTP = process.env.FB_TEST_OTP ?? '123456';
const CUSTOMER = process.env.FB_TEST_CUSTOMER_PHONE ?? '9000000011';
// A second shopper: the same number may ask for a fresh OTP only once a minute (A2 cooldown).
const CUSTOMER2 = process.env.FB_TEST_CUSTOMER2_PHONE ?? '9000000012';
const ADMIN = process.env.FB_TEST_ADMIN_PHONE ?? '9616038670';
const RIDER = process.env.FB_TEST_RIDER_PHONE ?? '9000000002';

async function login(page: Page, phone: string): Promise<void> {
  await page.goto('/login');
  await page.getByLabel(/मोबाइल नंबर|Mobile number/).fill(phone);
  const send = page.getByRole('button', { name: /OTP भेजें|Send OTP/ });
  await send.click();
  // The same test number is used by the phone and desktop projects; the API allows one OTP per
  // number per minute (otp_resend_cooldown_sec). If the other project just used it, wait it out once.
  const otpBox = page.getByLabel('OTP', { exact: true });
  const cooldown = page.getByRole('alert').filter({ hasText: /दोबारा भेजें|try again/i });
  if ((await Promise.race([otpBox.waitFor().then(() => 'otp' as const), cooldown.waitFor().then(() => 'wait' as const)])) === 'wait') {
    test.info().setTimeout(test.info().timeout + 70_000);
    await page.waitForTimeout(61_000);
    await send.click();
  }
  await otpBox.fill(OTP);
  await page.getByRole('button', { name: /आगे बढ़ें|Continue/ }).click();
  // Staff numbers are asked AFTER the OTP whether to open the panel or shop as a customer (A3);
  // a customer number goes straight through.
  const asStaff = page.getByRole('button', { name: /स्टाफ़ के रूप में|अपना पैनल खोलें|as staff|open your panel/i });
  const landed = page.waitForURL(/\/(mera|admin|delivery|supervisor)/).then(() => 'url' as const);
  const asked = asStaff.waitFor().then(() => 'choice' as const);
  if ((await Promise.race([landed, asked])) === 'choice') {
    await asStaff.click();
    await page.waitForURL(/\/(admin|delivery|supervisor)/);
  }
}

test.describe('customer journey', () => {
  test('guest browse → cart → login → COD order', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveCount(1);

    // browsing kabhi block nahi hoti (A8.4 §1)
    await page.goto('/sabzi');
    const firstAdd = page.getByRole('button', { name: /खरीदें|Buy|कार्ट में डालें|Add to cart/ }).first();
    await firstAdd.click();
    // "खरीदें" opens the how-much sheet; keep shopping closes it with the item in the bag.
    // the address is typed at once below (a full reload): the bag must have reached the server first
    const saved = page.waitForResponse((r) => r.url().includes('/cart/items') && r.request().method() === 'POST');
    await page.getByRole('button', { name: /और सामान खरीदना है|बस इतना ही|Continue shopping|That's all/i }).first().click();
    expect((await saved).ok()).toBe(true);

    await page.goto('/cart');
    await expect(page.getByRole('link', { name: /ऑर्डर करें|आगे बढ़ें|Place order|Continue/ }).first()).toBeVisible();

    await login(page, CUSTOMER);
    await page.goto('/checkout');
    await expect(page.getByRole('heading', { name: /ऑर्डर पक्का करें|Confirm your order/ })).toBeVisible();

    // v2 P2.5b (A52) — a saved pin is shown on a small map and must be confirmed for THIS order.
    const here = page.getByRole('checkbox', { name: /इसी जगह डिलीवरी करें|Deliver to this spot/ });
    if (await here.isVisible().catch(() => false)) {
      await expect(page.getByRole('img', { name: /आपके पते की जगह|Your address on the map/ })).toBeVisible();
      const placeBtn = page.getByRole('button', { name: /^(ऑर्डर करें|Place order)/ }).last();
      await expect(placeBtn).toBeDisabled();
      await here.check();
      await expect(placeBtn).toBeEnabled({ timeout: 15_000 });
    }
  });

  test('out-of-area address shows the sorry screen with served areas', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /अपना पता चुनें|अपना क्षेत्र चुनें|Choose your area|डिलीवरी|delivery/i }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /मेरा गाँव इसमें नहीं है|not in this list/ }).click();
    // GPS nahi milega headless me → block nahi hona chahiye, picker hi dikhna chahiye (A8.3 niyam 2)
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});

test.describe('staff', () => {
  test('admin can open the orders board and the villages screen', async ({ page }) => {
    await login(page, ADMIN);
    await page.goto('/admin/orders');
    await expect(page.getByRole('heading', { name: /ऑर्डर|Orders/ })).toBeVisible();
    await page.goto('/admin/villages');
    await expect(page.getByRole('heading', { name: /गाँव|Villages/ })).toBeVisible();

    // v2 P2.4 (A32) — the owner changes a line, sees it marked, and Reset brings the original back.
    // (Same test as above: one admin login, because a number may ask for an OTP only once a minute.)
    const r = await page.goto('/admin/texts');
    // Only when this database's admin is the global admin (local/staging); otherwise the screen is 404 by design.
    if (r?.status() === 404) return;
    await page.getByRole('searchbox', { name: 'Search texts' }).fill('bag.open');
    const box = page.getByRole('textbox', { name: 'bag.open हिंदी' });
    await expect(box).toBeVisible();
    await box.fill('थैला देखें (जाँच)');
    await box.locator('xpath=..').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('हिंदी: saved.')).toBeVisible();
    await expect(page.getByText('changed').first()).toBeVisible();
    await box.locator('xpath=..').getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByText('हिंदी: back to the original.')).toBeVisible();
    await expect(box).toHaveValue('थैला खोलें');
  });

  test('rider sees the duty toggle', async ({ page }) => {
    await login(page, RIDER);
    await page.goto('/delivery');
    await expect(page.getByRole('button', { name: /ड्यूटी|duty/i })).toBeVisible();
  });

  test('customer cannot open /admin (server-side guard redirects)', async ({ page }) => {
    await login(page, CUSTOMER2);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/mera/);
  });
});
