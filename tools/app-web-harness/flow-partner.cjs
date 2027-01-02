// App flow (customer): login with a staging test number → Profile → "डिलीवरी बॉय / राइडर रजिस्ट्रेशन" → category → apply.
// Needs FB_TEST_OTP (staging test code — never commit it) and a CUSTOMER test number in FB_PHONE.
const { openApp, shot } = require('./lib.cjs');
const dir = process.argv[2];
const phone = process.env.FB_PHONE || '6000000006';
const otp = process.env.FB_TEST_OTP;
const step = (m) => console.log('→', m);
(async () => {
  const { browser, page, errors } = await openApp();
  const texts = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300);
  try {
    await page.waitForTimeout(2500);
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(1500);
    step('profile (guest): ' + (await texts()).slice(0, 160));
    await page.getByText('लॉगिन करें', { exact: true }).first().click();
    await page.waitForTimeout(1500);
    await page.locator('input:visible').first().fill(phone);
    await page.getByText(/OTP भेजें/).first().click();
    await page.waitForTimeout(3000);
    step('otp screen: ' + (await texts()).slice(0, 160));
    await page.locator('input:visible').first().fill(otp);
    await page.getByText(/लॉगिन करें|आगे बढ़ें|सत्यापित/).last().click();
    await page.waitForTimeout(4000);
    step('after verify: ' + (await texts()).slice(0, 200));
    await shot(page, dir, 'after_login');
    const later = page.getByText('बाद में', { exact: true });
    if (await later.count()) { await later.first().click(); await page.waitForTimeout(2500); }
    await page.getByRole('tab', { name: /प्रोफ़ाइल/ }).or(page.getByRole('link', { name: /प्रोफ़ाइल/ })).first().click();
    await page.waitForTimeout(3000);
    await shot(page, dir, 'profile_customer');
    await page.getByText('डिलीवरी बॉय / राइडर रजिस्ट्रेशन', { exact: true }).filter({ visible: true }).last().click();
    await page.waitForTimeout(3000);
    await shot(page, dir, 'partner_form');
    await page.getByText('भाड़ा गाड़ी', { exact: true }).filter({ visible: true }).last().click();
    await page.waitForTimeout(1500);
    const inputs = page.locator('input:visible, textarea:visible');
    await inputs.nth(0).fill('App Test Rider');
    await inputs.nth(1).fill('Bike');
    await inputs.nth(2).fill('Ramapur');
    await page.getByText('आवेदन भेजें', { exact: true }).last().click();
    await page.waitForTimeout(3500);
    step('after submit: ' + (await texts()).slice(0, 220));
    await shot(page, dir, 'partner_sent');
  } catch (e) {
    console.log('FAIL', e.message.split('\n')[0]);
    await shot(page, dir, 'fail');
  }
  console.log('errors:', errors.slice(0, 5));
  await browser.close();
})();
