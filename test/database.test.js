import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const schema = await readFile(new URL('../supabase/setup.sql', import.meta.url), 'utf8');
const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
const ADMIN = '00000000-0000-4000-8000-000000000003';
const INACTIVE = '00000000-0000-4000-8000-000000000004';
const NO_PROFILE = '00000000-0000-4000-8000-000000000005';

test('PostgreSQL enforces bookings, staff privacy, and administrator-only settlement', async () => {
  const db = new PGlite();
  try {
    // Minimal stand-in for Supabase's pre-existing Auth roles and UID function.
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to anon, authenticated;
    `);
    await db.exec(schema);
    for (const id of [A, B, ADMIN, INACTIVE, NO_PROFILE]) await db.query('insert into auth.users values ($1)', [id]);
    for (const [id, name, admin, active] of [[A, '员工甲', false, true], [B, '员工乙', false, true],
      [ADMIN, '结算管理员', true, true], [INACTIVE, '停用账号', true, false]]) {
      await db.query('insert into public.meal_profiles values ($1, $2, $3, $4)', [id, name, admin, active]);
    }
    async function login(id = null) {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id ?? '']);
      await db.exec(id ? 'set role authenticated' : 'set role anon');
    }
    const { rows: [{ today, yesterday, month, tooFar, day90 }] } = await db.query(`
      select d::text today, (d-1)::text yesterday, date_trunc('month',d::timestamp)::date::text as "month",
        (d+91)::text "tooFar", (d+90)::text "day90"
      from (select (now() at time zone 'Asia/Shanghai')::date d) as dates
    `);
    const booking = (date, canteen) => db.query('select public.set_meal($1, $2)', [date, canteen]);
    const report = date => db.query('select public.meal_month_report($1) as report', [date]);
    const forbidden = { code: '42501' };
    await login();
    await assert.rejects(booking(today, 'huashan'), forbidden);
    await assert.rejects(report(month), forbidden);
    await assert.rejects(db.query('select * from public.meal_bookings'), forbidden);
    await login(A);
    await booking(today, 'huashan');
    await booking(today, 'shiling');
    await assert.rejects(booking(today, 'other'), { code: '22023' });
    await assert.rejects(booking(yesterday, null), { code: '22023' });
    await assert.rejects(booking(tooFar, 'huashan'), { code: '22023' });
    await booking(day90, 'huashan');
    await booking(day90, null);
    assert.deepEqual((await db.query('select canteen from public.meal_bookings')).rows, [{ canteen: 'shiling' }]);
    await assert.rejects(db.query('update public.meal_profiles set is_admin = true'), forbidden);
    await assert.rejects(db.query('delete from public.meal_bookings'), forbidden);
    await assert.rejects(report(month), forbidden);
    await login(B);
    await booking(today, 'huashan');
    assert.deepEqual((await db.query('select user_id from public.meal_profiles')).rows, [{ user_id: B }]);
    assert.deepEqual((await db.query('select user_id from public.meal_bookings')).rows, [{ user_id: B }]);
    await login(INACTIVE);
    await assert.rejects(report(month), forbidden);
    await assert.rejects(booking(today, 'huashan'), forbidden);
    await login(NO_PROFILE);
    await assert.rejects(booking(today, 'shiling'), forbidden);
    await login(ADMIN);
    assert.deepEqual((await report(month)).rows[0].report, [
      { meal_date: today, canteen: 'shiling', display_name: '员工甲' },
      { meal_date: today, canteen: 'huashan', display_name: '员工乙' },
    ]);
    assert.deepEqual((await report('2000-01-01')).rows[0].report, []);
    await assert.rejects(report('2000-01-02'), { code: '22023' });
    await login(A);
    await booking(today, null);
    await login(ADMIN);
    assert.deepEqual((await report(month)).rows[0].report, [{ meal_date: today, canteen: 'huashan', display_name: '员工乙' }]);
  } finally {
    await db.close();
  }
});
