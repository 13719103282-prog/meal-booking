export const CANTEENS = Object.freeze({ huashan: '花山饭堂', shiling: '狮岭饭堂' });

const chinaDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });

export function todayInChina(now = new Date()) {
  const parts = Object.fromEntries(chinaDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function addDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function monthStart(month) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('请选择有效的结算月份');
  return `${month}-01`;
}

export function parsePrice(value) {
  const text = value.trim();
  if (!text) return null;
  if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(text)) throw new Error('请输入有效单价，最多两位小数');
  const [yuan, fraction = ''] = text.split('.');
  return Number(yuan) * 100 + Number(fraction.padEnd(2, '0'));
}

export function money(cents) {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

export function splitReport(bookings) {
  const result = { huashan: [], shiling: [] };
  for (const row of bookings) {
    if (!Object.hasOwn(result, row.canteen)) throw new Error('报餐数据不完整，请刷新后重试');
    result[row.canteen].push({ date: row.meal_date, name: row.display_name });
  }
  return result;
}

function csvCell(value) {
  let text = String(value);
  // Protect exported employee names from spreadsheet formula interpretation.
  if (/^[\s﻿]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function makeCsv(rows, canteen, price) {
  const headings = ['用餐日期', '员工', '饭堂', '餐数', ...(price === null ? [] : ['单价（元）', '金额（元）'])];
  const records = rows.map(row => [row.date, row.name, CANTEENS[canteen], 1,
    ...(price === null ? [] : [money(price), money(price)])]);
  return '﻿' + [headings, ...records].map(record => record.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
