// データの保存（端末の localStorage）とモデル。スプレッドシート同期は sync.js
// 1件の給与明細・請求書・経費などを1レコードとして持ち、削除は deleted=true の墓標で残す（同期のため）
import { DEFAULT_RATES, DEFAULT_PROFILE, SLIP_FIELDS, newSlip, slipGross, slipKey, invoiceKey, expenseKey, yearOf } from './calc.js';

export const APP_VERSION = '1.12.0';

const KEY = 'aic.v1';
const SYNC_KEY = 'aic.sync';

export const state = {
  records: [],
  sync: { url: '', token: '', lastPush: 0, lastSyncAt: 0, status: 'off', error: '' },
};

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    state.records = raw ? (JSON.parse(raw).records || []) : [];
  } catch (e) { console.error(e); }
  try {
    const s = localStorage.getItem(SYNC_KEY);
    if (s) Object.assign(state.sync, JSON.parse(s));
  } catch (e) { console.error(e); }
  invalidate();
}
export function save() {
  invalidate();
  try { localStorage.setItem(KEY, JSON.stringify({ records: state.records })); }
  catch (e) { alert('端末に保存できませんでした（空き容量を確認してください）: ' + e.message); }
}
export function saveSync() {
  const { url, token, lastPush, lastSyncAt, checkedUrl } = state.sync;
  try { localStorage.setItem(SYNC_KEY, JSON.stringify({ url, token, lastPush, lastSyncAt, checkedUrl })); } catch {}
}

// ---------- レコード ⇔ モデル ----------
const num = v => Math.round(Number(v) || 0);
const live = type => state.records.filter(r => r.type === type && !r.deleted);

function slipFromRecord(r) {
  const x = r.extra || {};
  const s = newSlip({ id: r.id, payDate: r.date || '', kind: x.kind === '賞与' ? '賞与' : '給与', employer: x.employer || '', sourceFile: x.sourceFile || '', items: Array.isArray(x.items) ? x.items : [], times: Array.isArray(x.times) ? x.times.map(t => ({ name: t.name || '', hours: Number(t.hours) || 0 })) : [] });
  for (const k of SLIP_FIELDS) s[k] = num(x[k]);
  return s;
}
function slipToExtra(s) {
  const x = { kind: s.kind, employer: s.employer || '', sourceFile: s.sourceFile || '', items: (s.items || []).map(i => ({ name: i.name, amount: num(i.amount), isDeduction: !!i.isDeduction })) };
  // 勤怠の時間は取り込んだ明細にだけある。無いときは載せない(Windows版と同じ)
  if (s.times?.length) x.times = s.times.map(t => ({ name: t.name, hours: Number(t.hours) || 0 }));
  for (const k of SLIP_FIELDS) x[k] = num(s[k]);
  return x;
}
const invoiceFromRecord = r => ({ id: r.id, date: r.date || '', client: r.extra?.client || '', revenue: num(r.extra?.revenue), withheldTax: num(r.extra?.withheldTax), source: r.extra?.source || '' });
const expenseFromRecord = r => ({ id: r.id, date: r.date || '', description: r.extra?.description || '', amount: num(r.extra?.amount), source: r.extra?.source || '' });

let cache = null;
function invalidate() { cache = null; }

/** 計算用のデータ一式 { profile, rates, slips, sideSlips, sideExpenses, sideInvoices, years } */
export function appData() {
  if (cache) return cache;
  const years = {};
  for (const r of live('year')) {
    const y = Number(r.extra?.year || String(r.id).replace('year-', ''));
    if (y) years[y] = { plannedBonus: num(r.extra?.plannedBonus), sideIncomes: (r.extra?.sideIncomes || []).map(normSideIncome), life: normLife(r.extra?.life) };
  }
  cache = {
    profile: { ...DEFAULT_PROFILE, ...(state.records.find(r => r.id === 'profile' && !r.deleted)?.extra || {}) },
    rates: { ...DEFAULT_RATES, ...(state.records.find(r => r.id === 'rates' && !r.deleted)?.extra || {}) },
    slips: live('slip').map(slipFromRecord),
    sideSlips: live('sideSlip').map(slipFromRecord),
    sideInvoices: live('invoice').map(invoiceFromRecord),
    sideExpenses: live('expense').map(expenseFromRecord),
    years,
  };
  return cache;
}

const normLife = l => ({ general: num(l?.general), medical: num(l?.medical), pension: num(l?.pension) });
const normSideIncome = s => ({ name: String(s.name || ''), kind: s.kind === '副業給与' ? '副業給与' : '業務委託報酬', revenue: num(s.revenue), expenses: num(s.expenses), withheldTax: num(s.withheldTax) });

function put(rec) {
  rec.updatedAt = Date.now();
  rec.deleted = false;
  const i = state.records.findIndex(r => r.id === rec.id);
  if (i < 0) state.records.push(rec); else state.records[i] = rec;
}

/** 給与明細を保存(新規 or 更新)。side=true は副業先の明細 */
export function putSlip(slip, side = false, store = true) {
  put({ id: slip.id || uid(), type: side ? 'sideSlip' : 'slip', date: slip.payDate, title: `${slip.kind}${slip.employer ? ' ' + slip.employer : ''}`, amount: slipGross(slip), extra: slipToExtra(slip) });
  if (store) save();
}
export function putInvoice(inv, store = true) {
  put({ id: inv.id || uid(), type: 'invoice', date: inv.date, title: inv.client, amount: num(inv.revenue), extra: { client: inv.client, revenue: num(inv.revenue), withheldTax: num(inv.withheldTax), source: inv.source || '' } });
  if (store) save();
}
export function putExpense(e, store = true) {
  put({ id: e.id || uid(), type: 'expense', date: e.date, title: e.description, amount: num(e.amount), extra: { description: e.description, amount: num(e.amount), source: e.source || '' } });
  if (store) save();
}
export function removeRecords(ids, store = true) {
  for (const id of ids) {
    const r = state.records.find(x => x.id === id);
    if (r) { r.deleted = true; r.updatedAt = Date.now(); }
  }
  if (store) save();
}
export function setProfile(p) {
  // 通勤手当の根拠(commutes)など、画面の設定に無い項目は今の値を残す
  put({ id: 'profile', type: 'profile', date: '', title: '本人・家族', amount: 0, extra: { ...DEFAULT_PROFILE, ...appData().profile, ...p } });
  save();
}
export function setRates(rates) {
  put({ id: 'rates', type: 'rates', date: '', title: '料率', amount: 0, extra: { ...DEFAULT_RATES, ...rates } });
  save();
}
export function setYear(year, patch, store = true) {
  const cur = appData().years[year] || { plannedBonus: 0, sideIncomes: [], life: normLife() };
  const next = { ...cur, ...patch };
  put({ id: `year-${year}`, type: 'year', date: '', title: `${year}年`, amount: num(next.plannedBonus), extra: { year, plannedBonus: num(next.plannedBonus), sideIncomes: next.sideIncomes.map(normSideIncome), life: normLife(next.life) } });
  if (store) save();
}

/** 画面の対象年の候補(データのある年+今年) */
export function yearsList(current) {
  const d = appData();
  const set = new Set([new Date().getFullYear(), current]);
  for (const s of [...d.slips, ...d.sideSlips]) if (s.payDate) set.add(yearOf(s.payDate));
  for (const e of [...d.sideExpenses, ...d.sideInvoices]) if (e.date) set.add(yearOf(e.date));
  for (const y of Object.keys(d.years)) set.add(Number(y));
  return [...set].filter(Boolean).sort((a, b) => b - a);
}

export const findSlipByKey = (slip, side) => (side ? appData().sideSlips : appData().slips).find(s => s.id !== slip.id && slipKey(s) === slipKey(slip));
export const findInvoiceByKey = inv => appData().sideInvoices.find(i => i.id !== inv.id && invoiceKey(i) === invoiceKey(inv));
export const findExpenseByKey = e => appData().sideExpenses.find(x => x.id !== e.id && expenseKey(x) === expenseKey(e));

// ---------- Windows版のデータ(income_data.json / income_calc_settings.json) ----------
const dateOf = v => String(v || '').slice(0, 10);
const kindOf = (v, list) => typeof v === 'number' ? list[v] || list[0] : list.includes(v) ? v : list[0];

function slipFromWin(s) {
  return newSlip({
    payDate: dateOf(s.PayDate), kind: kindOf(s.Kind, ['給与', '賞与']), employer: s.Employer || '', sourceFile: s.SourceFile || '',
    payTotal: num(s.PayTotal), expense: num(s.Expense), nonTaxable: num(s.NonTaxable), health: num(s.Health), care: num(s.Care),
    childSupport: num(s.ChildSupport), pension: num(s.Pension), employment: num(s.Employment), incomeTax: num(s.IncomeTax),
    residentTax: num(s.ResidentTax), otherDeduction: num(s.OtherDeduction),
    items: (s.Items || []).map(i => ({ name: i.Name || '', amount: num(i.Amount), isDeduction: !!i.IsDeduction })),
    times: (s.Times || []).map(t => ({ name: t.Name || '', hours: Number(t.Hours) || 0 })),
  });
}
const slipToWin = s => ({
  PayDate: `${s.payDate}T00:00:00`, Kind: s.kind, Employer: s.employer, SourceFile: s.sourceFile,
  PayTotal: s.payTotal, Expense: s.expense, NonTaxable: s.nonTaxable, Health: s.health, Care: s.care, ChildSupport: s.childSupport,
  Pension: s.pension, Employment: s.employment, IncomeTax: s.incomeTax, ResidentTax: s.residentTax, OtherDeduction: s.otherDeduction,
  Items: (s.items || []).map(i => ({ Name: i.name, Amount: i.amount, IsDeduction: i.isDeduction })),
  Times: (s.times || []).map(t => ({ Name: t.name, Hours: t.hours })),
});

/** どのファイルか判定する: 'data'(income_data.json) / 'rates'(income_calc_settings.json) / 'backup'(このアプリ) / null */
export function detectJson(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (obj.app === 'annual-income-calc' && Array.isArray(obj.records)) return 'backup';
  if ('Slips' in obj || 'Profile' in obj || 'Years' in obj) return 'data';
  if ('HealthRate' in obj && 'PensionRate' in obj) return 'rates';
  return null;
}

/** Windows版の income_data.json を取り込む。同じ支給日・種別などのものは上書き。戻り値は件数 */
export function importWindowsData(obj) {
  const c = { slips: 0, sideSlips: 0, invoices: 0, expenses: 0, replaced: 0, years: 0 };
  const upsert = (item, existing, putFn) => {
    if (existing) { item.id = existing.id; c.replaced++; }
    putFn(item);
  };
  for (const w of obj.Slips || []) {
    const s = slipFromWin(w); if (!s.payDate) continue;
    upsert(s, appData().slips.find(x => slipKey(x) === slipKey(s)), v => putSlip(v, false, false)); c.slips++; invalidate();
  }
  for (const w of obj.SideSlips || []) {
    const s = slipFromWin(w); if (!s.payDate) continue;
    upsert(s, appData().sideSlips.find(x => slipKey(x) === slipKey(s)), v => putSlip(v, true, false)); c.sideSlips++; invalidate();
  }
  for (const w of obj.SideInvoices || []) {
    const inv = { date: dateOf(w.Date), client: w.Client || '', revenue: num(w.Revenue), withheldTax: num(w.WithheldTax), source: w.Source || '' };
    upsert(inv, appData().sideInvoices.find(x => invoiceKey(x) === invoiceKey(inv)), v => putInvoice(v, false)); c.invoices++; invalidate();
  }
  for (const w of obj.SideExpenses || []) {
    const e = { date: dateOf(w.Date), description: w.Description || '', amount: num(w.Amount), source: w.Source || '' };
    upsert(e, appData().sideExpenses.find(x => expenseKey(x) === expenseKey(e)), v => putExpense(v, false)); c.expenses++; invalidate();
  }
  for (const [y, w] of Object.entries(obj.Years || {})) {
    const year = Number(y); if (!year) continue;
    setYear(year, {
      plannedBonus: num(w.PlannedBonus),
      sideIncomes: (w.SideIncomes || []).map(s => ({ name: s.Name, kind: kindOf(s.Kind, ['副業給与', '業務委託報酬']), revenue: s.Revenue, expenses: s.Expenses, withheldTax: s.WithheldTax })),
      life: normLife({ general: w.Life?.General, medical: w.Life?.Medical, pension: w.Life?.Pension }),
    }, false);
    c.years++; invalidate();
  }
  if (obj.Profile) {
    const p = obj.Profile;
    put({ id: 'profile', type: 'profile', date: '', title: '本人・家族', amount: 0, extra: {
      isCareTarget: !!p.IsCareTarget, hasSpouse: !!p.HasSpouse, generalDependents: num(p.GeneralDependents),
      specificDependents: num(p.SpecificDependents), elderlyDependents: num(p.ElderlyDependents),
      commutes: (obj.Commutes || []).map(c => ({ since: dateOf(c.Since), previous: num(c.Previous), source: c.Source || '',
        legs: (c.Legs || []).map(l => ({ mode: l.Mode || '', from: l.From || '', to: l.To || '', roundTrip: num(l.RoundTrip), monthly: num(l.Monthly) })) })) } });
  }
  save();
  return c;
}

export function importWindowsRates(obj) {
  setRates({
    healthRate: Number(obj.HealthRate), careRate: Number(obj.CareRate), childSupportRate: Number(obj.ChildSupportRate),
    pensionRate: Number(obj.PensionRate), employmentRate: Number(obj.EmploymentRate), residentPerCapita: num(obj.ResidentPerCapita),
  });
}

/** Windows版でそのまま読める income_data.json */
export function exportWindowsData() {
  const d = appData();
  const p = d.profile;
  const years = {};
  for (const [y, v] of Object.entries(d.years)) years[y] = {
    PlannedBonus: v.plannedBonus,
    Life: { General: v.life?.general || 0, Medical: v.life?.medical || 0, Pension: v.life?.pension || 0 },
    SideIncomes: v.sideIncomes.map(s => ({ Name: s.name, Kind: s.kind, Revenue: s.revenue, Expenses: s.expenses, WithheldTax: s.withheldTax })),
  };
  return JSON.stringify({
    Profile: { IsCareTarget: !!p.isCareTarget, HasSpouse: !!p.hasSpouse, GeneralDependents: p.generalDependents, SpecificDependents: p.specificDependents, ElderlyDependents: p.elderlyDependents },
    Commutes: (p.commutes || []).map(c => ({ Since: `${c.since}T00:00:00`, Previous: c.previous || 0, Source: c.source || '',
      Legs: (c.legs || []).map(l => ({ Mode: l.mode, From: l.from, To: l.to, RoundTrip: l.roundTrip || 0, Monthly: l.monthly || 0 })) })),
    Slips: d.slips.map(slipToWin),
    SideSlips: d.sideSlips.map(slipToWin),
    SideExpenses: d.sideExpenses.map(e => ({ Date: `${e.date}T00:00:00`, Description: e.description, Amount: e.amount, Source: e.source })),
    SideInvoices: d.sideInvoices.map(i => ({ Date: `${i.date}T00:00:00`, Client: i.client, Revenue: i.revenue, WithheldTax: i.withheldTax, Source: i.source })),
    Years: years,
  }, null, 2);
}
export function exportWindowsRates() {
  const r = appData().rates;
  return JSON.stringify({ HealthRate: r.healthRate, CareRate: r.careRate, ChildSupportRate: r.childSupportRate, PensionRate: r.pensionRate, EmploymentRate: r.employmentRate, ResidentPerCapita: r.residentPerCapita }, null, 2);
}

/** このアプリのバックアップ(全レコード) */
export const exportBackup = () => JSON.stringify({ app: 'annual-income-calc', version: APP_VERSION, exportedAt: new Date().toISOString(), records: state.records }, null, 1);
export function importBackup(obj) {
  // 今のレコードは削除扱いにして(同期で他の端末にも伝わるように)、バックアップの内容で置き換える
  const now = Date.now();
  const incoming = new Map(obj.records.map(r => [r.id, { ...r, updatedAt: now }]));
  for (const r of state.records) if (!incoming.has(r.id) && !r.deleted) { r.deleted = true; r.updatedAt = now; }
  for (const [id, r] of incoming) {
    const i = state.records.findIndex(x => x.id === id);
    if (i < 0) state.records.push(r); else state.records[i] = r;
  }
  save();
}
