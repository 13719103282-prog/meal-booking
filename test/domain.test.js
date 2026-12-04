import assert from 'node:assert/strict';
import test from 'node:test';
import { todayInChina, addDays, monthStart, parsePrice, money, splitReport, makeCsv } from '../src/domain.js';

test('Beijing date rolls over at 16:00 UTC; day arithmetic handles leaps', () => {
  assert.equal(todayInChina(new Date('2032-02-28T15:59:59Z')), '2032-02-28');
  assert.equal(todayInChina(new Date('2032-02-28T16:00:00Z')), '2032-02-29');
  assert.equal(addDays('2032-02-29', 1), '2032-03-01');
  assert.equal(monthStart('2032-12'), '2032-12-01');
  assert.throws(() => monthStart('2032-13'));
});

test('price arithmetic uses whole cents and distinguishes zero from blank', () => {
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice('0'), 0);
  assert.equal(money(parsePrice('12.35') * 3), '37.05');
  assert.throws(() => parsePrice('1.001'));
  assert.throws(() => parsePrice('-1'));
});

test('reports separate the two canteens and safely export Excel-readable Chinese CSV', () => {
  const report = splitReport([
    { meal_date: '2032-01-01', canteen: 'huashan', display_name: '姓名甲' },
    { meal_date: '2032-01-01', canteen: 'shiling', display_name: '=示例,"乙"' },
  ]);
  const a = makeCsv(report.huashan, 'huashan', null);
  const b = makeCsv(report.shiling, 'shiling', 1050);
  assert.equal(a.charCodeAt(0), 0xFEFF);
  assert.match(a, /姓名甲/);
  assert.doesNotMatch(a, /狮岭饭堂|单价/);
  assert.match(b, /"'=示例,""乙""","狮岭饭堂","1","10.50","10.50"/);
  assert.doesNotMatch(b, /花山饭堂|姓名甲/);
});
