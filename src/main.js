import { createClient } from '@supabase/supabase-js';
import { CANTEENS, todayInChina, addDays, monthStart, parsePrice, money, splitReport, makeCsv } from './domain.js';
import './style.css';

const $ = id => document.getElementById(id);
const text = (id, value) => { $(id).textContent = value; };
const views = ['booking', 'report', 'account'];
const screens = ['setup', 'login', 'unavailable', 'dashboard'];
const radios = [...document.querySelectorAll('input[name="canteen"]')];
const nav = [...document.querySelectorAll('[data-view]')];
let profile = null;
let sessionUser = null;
let accountVersion = 0;
let bookingVersion = 0;
let reportVersion = 0;
let bookingLoaded = false;
let meal = null;
let loadedDate = null;
let saving = false;
let changePasswordPending = false;
let loggingOut = false;
let activeView = null;

const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';
const db = /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url) && key.startsWith('sb_publishable_')
  ? createClient(url, key, { auth: { detectSessionInUrl: false } }) : null;

function message(id, content = '', error = false) {
  text(id, content);
  $(id).classList.toggle('error', error);
}

function screen(visible) {
  for (const id of screens) $(id).hidden = id !== visible;
  $('app').setAttribute('aria-busy', 'false');
}

function resetDashboard() {
  profile = null;
  activeView = null;
  bookingVersion++;
  reportVersion++;
  saving = false;
  changePasswordPending = false;
  $('change-password').disabled = false;
  for (const id of ['display-name', 'booking-status']) text(id, '');
  for (const id of ['booking-message', 'report-message', 'account-message']) message(id);
  for (const id of ['upcoming-list', 'report-grid']) $(id).replaceChildren();
  reportPrices = {};
  priceMonth = null;
  $('password-form').reset();
}

async function applySession(session, force = false) {
  const uid = session?.user.id ?? null;
  if (!force && uid && uid === sessionUser) return;
  sessionUser = uid;
  const version = ++accountVersion;
  resetDashboard();
  $('sign-out').hidden = !uid;
  if (!uid) { screen('login'); return; }
  for (const id of screens) $(id).hidden = true;
  $('app').setAttribute('aria-busy', 'true');
  try {
    const { data, error } = await db.from('meal_profiles').select('user_id,display_name,is_admin,is_active')
      .eq('user_id', uid).maybeSingle();
    if (version !== accountVersion) return;
    if (error) throw error;
    if (!data?.is_active) {
      text('unavailable-message', '此账号未开通报餐权限，请联系管理员。');
      screen('unavailable');
      return;
    }
    profile = data;
    text('display-name', data.display_name);
    const today = refreshDates();
    $('meal-date').value = today;
    $('report-month').value = today.slice(0, 7);
    nav.find(button => button.dataset.view === 'report').hidden = !profile.is_admin;
    screen('dashboard');
    showView('booking');
  } catch {
    if (version !== accountVersion) return;
    text('unavailable-message', '暂时无法读取账号信息。请检查网络，或联系管理员。');
    screen('unavailable');
  }
}

function refreshDates() {
  const today = todayInChina();
  $('meal-date').min = today;
  $('meal-date').max = addDays(today, 90);
  text('today-label', `北京时间 · ${today}`);
  return today;
}

function showView(view) {
  if (!profile || !views.includes(view) || (view === 'report' && !profile.is_admin)) return;
  activeView = view;
  for (const id of views) $(id).hidden = id !== view;
  for (const button of nav) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (view === 'report') void loadReport();
  if (view === 'booking' && !saving) { void loadBooking(); void loadUpcoming(); }
}

function renderBookingControls() {
  const selected = radios.find(radio => radio.checked)?.value;
  $('canteen-options').disabled = !bookingLoaded || saving;
  $('save-meal').disabled = !bookingLoaded || saving || !selected || selected === meal;
  $('cancel-meal').disabled = !bookingLoaded || saving || !meal;
  $('save-meal').textContent = meal ? '确认改餐' : '确认报餐';
  $('meal-date').disabled = saving;
}

async function loadBooking(date = $('meal-date').value, clearMessage = true) {
  const userId = profile?.user_id;
  if (!userId) return;
  const version = ++bookingVersion;
  if (clearMessage) message('booking-message');
  bookingLoaded = false;
  loadedDate = null;
  meal = null;
  for (const radio of radios) radio.checked = false;
  $('retry-booking').hidden = true;
  renderBookingControls();
  const today = refreshDates();
  if (!date || date < today || date > $('meal-date').max) {
    text('booking-status', '请选择今天至未来 90 天内的日期。');
    return;
  }
  text('booking-status', '正在查询这一天的报餐……');
  try {
    const { data, error } = await db.from('meal_bookings').select('canteen')
      .eq('user_id', userId).eq('meal_date', date).maybeSingle();
    if (version !== bookingVersion) return;
    if (error) throw error;
    meal = data?.canteen ?? null;
    loadedDate = date;
    bookingLoaded = true;
    text('booking-status', `${date} · ${meal ? `已报 ${CANTEENS[meal]}` : '尚未报餐'}`);
    for (const radio of radios) radio.checked = radio.value === meal;
    renderBookingControls();
  } catch {
    if (version !== bookingVersion) return;
    text('booking-status', '读取失败，未能确认这一天的报餐状态。');
    $('retry-booking').hidden = false;
  }
}

async function saveMeal(canteen) {
  const date = $('meal-date').value;
  if (!profile || saving || !bookingLoaded || loadedDate !== date) return;
  if (canteen === null && !window.confirm(`取消 ${date} 在${CANTEENS[meal]}的报餐？`)) return;
  const version = accountVersion;
  saving = true;
  renderBookingControls();
  message('booking-message', '正在提交……');
  try {
    const { error } = await db.rpc('set_meal', { p_date: date, p_canteen: canteen });
    if (version !== accountVersion) return;
    if (error) throw error;
    message('booking-message', canteen ? `已保存：${date} · ${CANTEENS[canteen]}` : `已取消 ${date} 的报餐`);
  } catch (error) {
    if (version !== accountVersion) return;
    const known = ['42501', '22023'].includes(error?.code);
    message('booking-message', known ? error.message : '未能确认提交结果，请查看重新加载后的报餐状态。', true);
  } finally {
    if (version === accountVersion) {
      await Promise.all([loadBooking(date, false), loadUpcoming()]);
      if (version === accountVersion) { saving = false; renderBookingControls(); if (activeView === 'report') void loadReport(); }
    }
  }
}

function node(tag, value, className) {
  const result = document.createElement(tag);
  if (value !== undefined) result.textContent = value;
  if (className) result.className = className;
  return result;
}

function canteenTable(headers, rows) {
  const table = node('table');
  const head = table.createTHead().insertRow();
  for (const heading of headers) {
    const cell = node('th', heading);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = table.createTBody();
  for (const fields of rows) {
    const row = body.insertRow();
    for (const value of fields) row.insertCell().textContent = value;
  }
  return table;
}

let upcomingVersion = 0;
async function loadUpcoming() {
  if (!profile) return;
  const version = ++upcomingVersion;
  const account = accountVersion;
  const userId = profile.user_id;
  const today = todayInChina();
  text('upcoming-list', '正在加载……');
  try {
    const { data, error } = await db.from('meal_bookings').select('meal_date,canteen').eq('user_id', userId)
      .gte('meal_date', today).lte('meal_date', addDays(today, 29)).order('meal_date');
    if (version !== upcomingVersion || account !== accountVersion) return;
    if (error) throw error;
    if (!data.length) text('upcoming-list', '未来 30 天还没有报餐。');
    else $('upcoming-list').replaceChildren(canteenTable(['用餐日期', '饭堂'], data.map(row => [row.meal_date, CANTEENS[row.canteen]])));
  } catch {
    if (version === upcomingVersion && account === accountVersion) text('upcoming-list', '暂时无法读取，请切换到其他栏目后再回来重试。');
  }
}

let reportPrices = {};
let priceMonth = null;

async function loadReport() {
  if (!profile?.is_admin) return;
  const version = ++reportVersion;
  const month = $('report-month').value;
  const grid = $('report-grid');
  if (month !== priceMonth) { reportPrices = {}; priceMonth = month; }
  grid.replaceChildren();
  message('report-message', '正在统计……');
  try {
    const { data: bookings, error } = await db.rpc('meal_month_report', { p_month: monthStart(month) });
    if (version !== reportVersion) return;
    if (error) throw error;
    const report = splitReport(bookings);
    for (const [id, name] of Object.entries(CANTEENS)) grid.append(reportCard(id, name, report[id], month, reportPrices[id] ?? ''));
    message('report-message', `${month} · 共 ${bookings.length} 餐，两间饭堂分别结算。`);
  } catch (error) {
    if (version === reportVersion) message('report-message', error instanceof Error ? error.message : '无法读取统计，请刷新重试。', true);
  }
}

function reportCard(id, name, rows, month, initialPrice) {
  const card = node('article', undefined, 'card report-card');
  const total = node('p', rows.length, 'total');
  total.append(node('small', '餐'));
  const label = node('label', '单价（元/餐）', 'compact-field');
  const price = node('input');
  price.id = `price-${id}`;
  price.type = 'text';
  price.inputMode = 'decimal';
  price.placeholder = '选填';
  price.value = initialPrice;
  label.append(price);
  const amount = node('p', '', 'status-line');
  amount.setAttribute('role', 'status');
  const exportButton = node('button', `导出${name} CSV`, 'button');
  exportButton.type = 'button';
  function update() {
    try {
      const cents = parsePrice(price.value);
      amount.textContent = cents === null ? '未填写单价，仅统计餐数' : `预计结算：¥${money(cents * rows.length)}`;
      price.removeAttribute('aria-invalid');
      exportButton.disabled = false;
    } catch (error) {
      amount.textContent = error.message;
      price.setAttribute('aria-invalid', 'true');
      exportButton.disabled = true;
    }
  }
  price.addEventListener('input', () => { reportPrices[id] = price.value; update(); });
  exportButton.addEventListener('click', () => {
    const csv = makeCsv(rows, id, parsePrice(price.value));
    const href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = node('a');
    link.href = href;
    link.download = `${month}-${name}-报餐明细.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 3000);
  });
  update();
  card.append(node('h4', name), total, label, amount, exportButton);
  if (rows.length) {
    const details = node('details');
    details.append(node('summary', '查看用餐明细'), canteenTable(['用餐日期', '员工'], rows.map(row => [row.date, row.name])));
    card.append(details);
  } else card.append(node('p', '本月暂无报餐。', 'hint'));
  return card;
}

async function retryAccount() {
  const { data } = await db.auth.getSession();
  await applySession(data.session, true);
}

if (!db) screen('setup');
else {
  // Do not issue awaited Supabase requests from inside its auth callback.
  db.auth.onAuthStateChange((event, session) => {
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
      setTimeout(() => void applySession(session), 0);
    }
  });
  $('retry-account').addEventListener('click', () => void retryAccount());
  $('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('login-button');
    if (button.disabled) return;
    button.disabled = true;
    message('login-message', '正在登录……');
    try {
      const { error } = await db.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
      if (error) throw error;
      message('login-message');
    } catch (error) {
      message('login-message', error?.code === 'invalid_credentials' ? '邮箱或密码不正确。' : '登录失败，请检查网络或联系管理员。', true);
    } finally {
      $('password').value = '';
      button.disabled = false;
    }
  });
  $('sign-out').addEventListener('click', async () => {
    if (loggingOut) return;
    loggingOut = true;
    $('sign-out').disabled = true;
    try {
      const { error } = await db.auth.signOut({ scope: 'local' });
      if (error) throw error;
      $('login-form').reset();
      message('login-message');
      await applySession(null);
    } catch {
      window.alert('暂未退出，请检查网络后重试。');
    } finally {
      loggingOut = false;
      $('sign-out').disabled = false;
    }
  });
  $('password-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!profile || changePasswordPending) return;
    const password = $('new-password').value;
    if (password !== $('confirm-password').value) { message('account-message', '两次输入的新密码不一致。', true); return; }
    const version = accountVersion;
    changePasswordPending = true;
    $('change-password').disabled = true;
    message('account-message', '正在更新……');
    try {
      const { error } = await db.auth.updateUser({ password });
      if (error) throw error;
      if (version !== accountVersion) return;
      $('password-form').reset();
      message('account-message', '密码已更新，下次请使用新密码登录。');
    } catch (error) {
      if (version === accountVersion) message('account-message', error?.code === 'same_password' ? '新密码不能与原密码相同。' : '密码更新失败，请重试或联系管理员。', true);
    } finally {
      if (version === accountVersion) { changePasswordPending = false; $('change-password').disabled = false; }
    }
  });
  for (const button of nav) button.addEventListener('click', () => showView(button.dataset.view));
  for (const radio of radios) radio.addEventListener('change', renderBookingControls);
  $('meal-date').addEventListener('change', () => void loadBooking());
  $('retry-booking').addEventListener('click', () => void loadBooking());
  $('save-meal').addEventListener('click', () => {
    const selected = radios.find(radio => radio.checked)?.value;
    if (selected) void saveMeal(selected);
  });
  $('cancel-meal').addEventListener('click', () => void saveMeal(null));
  $('report-month').addEventListener('change', () => void loadReport());
  $('refresh-report').addEventListener('click', () => void loadReport());
}
