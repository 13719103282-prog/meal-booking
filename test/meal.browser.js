import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Intercept all requests to the fake Supabase host; no real accounts or network.
async function mockSupabase(page, admin) {
  const id = '00000000-0000-4000-8000-000000000001';
  const user = { id, email: 'employee@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
  const bookings = new Map();
  await page.route('https://testmealbooking.supabase.co/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const query = url.searchParams;
    let json;
    if (url.pathname === '/auth/v1/token') {
      json = { access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600, token_type: 'bearer', user };
    } else if (url.pathname === '/auth/v1/logout') {
      return route.fulfill({ status: 204 });
    } else if (url.pathname === '/rest/v1/meal_profiles') {
      json = [{ user_id: id, display_name: '测试员工', is_admin: admin, is_active: true }];
    } else if (url.pathname === '/rest/v1/meal_bookings') {
      const date = query.get('meal_date');
      json = date?.startsWith('eq.')
        ? (bookings.has(date.slice(3)) ? [{ canteen: bookings.get(date.slice(3)) }] : [])
        : [...bookings].map(([meal_date, canteen]) => ({ meal_date, canteen }));
    } else if (url.pathname === '/rest/v1/rpc/set_meal') {
      const { p_date, p_canteen } = req.postDataJSON();
      if (p_canteen === null) bookings.delete(p_date);
      else bookings.set(p_date, p_canteen);
      json = null;
    } else if (url.pathname === '/rest/v1/rpc/meal_month_report' && admin) {
      const { p_month } = req.postDataJSON();
      json = [
        { meal_date: p_month, canteen: 'huashan', display_name: '员工甲' },
        { meal_date: p_month, canteen: 'shiling', display_name: '员工乙' },
        { meal_date: p_month, canteen: 'shiling', display_name: '员工丙' },
      ];
    } else {
      return route.fulfill({ status: 500, json: { message: 'unexpected test request' } });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json) });
  });
  await page.goto('/');
  await expect(page).toHaveTitle('报餐');
  await expect(page.getByRole('heading', { level: 1, name: '报餐', exact: true })).toBeVisible();
  await page.getByLabel('邮箱').fill(user.email);
  await page.getByLabel('密码', { exact: true }).fill('test-only-password');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '你好，测试员工' })).toBeVisible();
}

test('employee selects a canteen, switches without duplication, cancels and signs out', async ({ page }) => {
  await mockSupabase(page, false);
  await expect(page.getByRole('button', { name: '统计结算' })).toBeHidden();
  await expect(page.locator('#booking-status')).toContainText('尚未报餐');
  await page.getByRole('radio', { name: '花山饭堂' }).check();
  await page.getByRole('button', { name: '确认报餐' }).click();
  await expect(page.locator('#booking-status')).toContainText('已报 花山饭堂');
  await page.getByRole('radio', { name: '狮岭饭堂' }).check();
  await page.getByRole('button', { name: '确认改餐' }).click();
  await expect(page.locator('#booking-status')).toContainText('已报 狮岭饭堂');
  await expect(page.locator('#upcoming-list tbody tr')).toHaveCount(1);
  await expect(page.locator('#upcoming-list')).toContainText('狮岭饭堂');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '取消当天报餐' }).click();
  await expect(page.locator('#booking-status')).toContainText('尚未报餐');
  await expect(page.locator('#upcoming-list')).toContainText('没有报餐');
  expect(await page.locator('body').evaluate(body => body.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(page.getByRole('heading', { name: '登录报餐' })).toBeVisible();
});

test('administrator sees separate totals, independent prices, and separate export files', async ({ page }) => {
  await mockSupabase(page, true);
  await page.getByRole('button', { name: '统计结算' }).click();
  const huashan = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '花山饭堂' }) });
  const shiling = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '狮岭饭堂' }) });
  await huashan.getByRole('textbox').fill('10.50');
  await shiling.getByRole('textbox').fill('12.35');
  await expect(huashan).toContainText('¥10.50');
  await expect(shiling).toContainText('¥24.70');
  await shiling.getByRole('textbox').fill('12.345');
  await expect(shiling.getByRole('button', { name: '导出狮岭饭堂 CSV' })).toBeDisabled();
  const download = page.waitForEvent('download');
  await huashan.getByRole('button', { name: '导出花山饭堂 CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toContain('花山饭堂');
  const csv = await readFile(await file.path(), 'utf8');
  expect(csv).toContain('员工甲');
  expect(csv).not.toContain('员工乙');
});
