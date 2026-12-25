// 年収・社会保険料・所得税・住民税の計算（Windows版 IncomeCalculator / Forecast / TaxFlow の移植）
// 金額はすべて円の整数で扱う。端数処理が C#（decimal）と同じ結果になるよう、割り算は整数で行う。

/** 料率の既定値（令和8年度・協会けんぽ福島支部 / 雇用保険 一般の事業） */
export const DEFAULT_RATES = {
  healthRate: 9.50,        // 健康保険料率(%、労使合計)
  careRate: 1.62,          // 介護保険料率(%、労使合計、40〜64歳)
  childSupportRate: 0.23,  // 子ども・子育て支援金率(%、労使合計)
  pensionRate: 18.30,      // 厚生年金保険料率(%、労使合計)
  employmentRate: 5.0,     // 雇用保険料率(‰、労働者負担)
  residentPerCapita: 5000, // 住民税均等割(森林環境税含む)
};

export const DEFAULT_PROFILE = {
  isCareTarget: false,       // 40〜64歳(介護保険第2号被保険者)
  hasSpouse: false,          // 配偶者控除の対象となる配偶者あり(70歳未満)
  generalDependents: 0,      // 一般の控除対象扶養親族(16〜18歳、23〜69歳)
  specificDependents: 0,     // 特定扶養親族(19〜22歳)
  elderlyDependents: 0,      // 老人扶養親族(70歳以上)
};

// 健康保険の標準報酬月額(第1〜50級)。厚生年金は88,000〜650,000の範囲(第1〜32級)。
const HEALTH_GRADES = [
  58000, 68000, 78000, 88000, 98000, 104000, 110000, 118000, 126000, 134000,
  142000, 150000, 160000, 170000, 180000, 190000, 200000, 220000, 240000, 260000,
  280000, 300000, 320000, 340000, 360000, 380000, 410000, 440000, 470000, 500000,
  530000, 560000, 590000, 620000, 650000, 680000, 710000, 750000, 790000, 830000,
  880000, 930000, 980000, 1030000, 1090000, 1150000, 1210000, 1270000, 1330000, 1390000,
];
const PENSION_MIN = 88000, PENSION_MAX = 650000;
const HEALTH_BONUS_ANNUAL_CAP = 5730000;   // 標準賞与額の年度累計上限(健保)
const PENSION_BONUS_CAP = 1500000;         // 標準賞与額の1回あたり上限(厚年)

const sum = (list, f = x => x) => list.reduce((a, x) => a + (Number(f(x)) || 0), 0);

/** num/den を「50銭以下切捨て・50銭超切上げ」で整数にする（num, den は整数） */
function roundHalfDownFrac(num, den) {
  const q = Math.floor(num / den);
  const r = num - q * den;
  return r * 2 > den ? q + 1 : q;
}

/** C# の Math.Round（偶数丸め） */
export function roundEven(x) {
  const f = Math.floor(x), d = x - f;
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return d > 0.5 ? f + 1 : f;
}

/** 被保険者負担分(労使折半)。ratePercent は小数3桁まで */
function employeeShare(standard, ratePercent) {
  const rate = Math.round(Number(ratePercent) * 1000);
  return roundHalfDownFrac(Math.round(standard) * rate, 200000);
}

/** 雇用保険料。perMille は小数2桁まで */
function employmentPremium(pay, perMille) {
  const rate = Math.round(Number(perMille) * 100);
  return roundHalfDownFrac(Math.round(pay) * rate, 100000);
}

function healthStandard(pay) {
  for (let i = 0; i < HEALTH_GRADES.length - 1; i++) {
    // 等級の境目は隣り合う標準報酬月額の中間
    if (pay < (HEALTH_GRADES[i] + HEALTH_GRADES[i + 1]) / 2) return HEALTH_GRADES[i];
  }
  return HEALTH_GRADES[HEALTH_GRADES.length - 1];
}
const pensionStandard = pay => Math.min(PENSION_MAX, Math.max(PENSION_MIN, healthStandard(pay)));

/** 1回の支給の内訳 */
export function pay(o = {}) {
  const p = { taxable: 0, nonTaxable: 0, health: 0, care: 0, childSupport: 0, pension: 0, employment: 0, incomeTax: 0, residentTax: 0, ...o };
  return p;
}
export const payGross = p => p.taxable + p.nonTaxable;
export const paySocial = p => p.health + p.care + p.childSupport + p.pension + p.employment;
export const payDeduction = p => paySocial(p) + p.incomeTax + p.residentTax;
export const payNet = p => payGross(p) - payDeduction(p);

/** 賞与1回分の社会保険料。acc.health は健保の年度累計(上限判定用、呼び出し側と共有) */
export function bonusSocial(amount, rates, isCareTarget, acc) {
  const b = pay({ taxable: amount });
  const standard = Math.floor(amount / 1000) * 1000;   // 標準賞与額(千円未満切捨て)
  const healthBase = Math.min(standard, Math.max(0, HEALTH_BONUS_ANNUAL_CAP - acc.health));
  acc.health += healthBase;
  const pensionBase = Math.min(standard, PENSION_BONUS_CAP);
  b.health = employeeShare(healthBase, rates.healthRate);
  b.care = isCareTarget ? employeeShare(healthBase, rates.careRate) : 0;
  b.childSupport = employeeShare(healthBase, rates.childSupportRate);
  b.pension = employeeShare(pensionBase, rates.pensionRate);
  b.employment = employmentPremium(amount, rates.employmentRate);
  return b;
}

/**
 * 月給・賞与から1年分を計算する（シミュレーター）。
 * input: { monthlyBase, monthlyOvertime, monthlyCommute, bonuses: [], ...profile }
 */
export function calculate(input, rates) {
  const r = { monthly: pay(), bonusPays: [], annual: pay(), healthStandardMonthly: 0, pensionStandardMonthly: 0, tax: null };
  const m = r.monthly;
  m.taxable = (input.monthlyBase || 0) + (input.monthlyOvertime || 0);
  m.nonTaxable = input.monthlyCommute || 0;
  r.healthStandardMonthly = healthStandard(payGross(m));
  r.pensionStandardMonthly = pensionStandard(payGross(m));
  m.health = employeeShare(r.healthStandardMonthly, rates.healthRate);
  m.care = input.isCareTarget ? employeeShare(r.healthStandardMonthly, rates.careRate) : 0;
  m.childSupport = employeeShare(r.healthStandardMonthly, rates.childSupportRate);
  m.pension = employeeShare(r.pensionStandardMonthly, rates.pensionRate);
  m.employment = employmentPremium(payGross(m), rates.employmentRate);

  const acc = { health: 0 };
  for (const amount of (input.bonuses || []).filter(b => b > 0))
    r.bonusPays.push(bonusSocial(amount, rates, input.isCareTarget, acc));

  const a = r.annual, bs = r.bonusPays;
  a.taxable = m.taxable * 12 + sum(bs, b => b.taxable);
  a.nonTaxable = m.nonTaxable * 12;
  for (const k of ['health', 'care', 'childSupport', 'pension', 'employment']) a[k] = m[k] * 12 + sum(bs, b => b[k]);

  r.tax = annualTax(a.taxable, 0, paySocial(a), input, rates);
  a.incomeTax = r.tax.incomeTax;
  a.residentTax = r.tax.residentTax;

  // 年税額を毎月・賞与に按分(表示用)。所得税は「課税支給額−社会保険料」の比で按分。住民税は12か月で均等割り。
  const monthlyBase = m.taxable - paySocial(m);
  const weightTotal = monthlyBase * 12 + sum(bs, b => b.taxable - paySocial(b));
  if (weightTotal > 0) {
    for (const b of bs) b.incomeTax = Math.floor(r.tax.incomeTax * (b.taxable - paySocial(b)) / weightTotal);
    m.incomeTax = Math.floor((r.tax.incomeTax - sum(bs, b => b.incomeTax)) / 12);
  }
  m.residentTax = Math.floor(r.tax.residentTax / 12);
  return r;
}

/**
 * 1年分の所得税(令和8年分)と住民税(標準税率10%)。
 * salaryRevenue は給与収入の合計、otherIncome は給与以外の所得(収入−経費)。
 */
export function annualTax(salaryRevenue, otherIncome, social, p, rates, life = null) {
  const t = {
    salaryRevenue,
    salaryIncome: salaryIncome(salaryRevenue, true),
    otherIncome: Math.max(0, otherIncome),   // 雑所得の赤字は他の所得と損益通算できない
    socialDeduction: social,
    basicDeduction: 0, spouseDeduction: 0, dependentDeduction: 0,
    taxableIncome: 0, incomeTaxBase: 0, incomeTax: 0,
    residentTaxableIncome: 0, residentIncomeLevy: 0, residentPerCapita: 0,
  };
  const g = p.generalDependents || 0, sp = p.specificDependents || 0, el = p.elderlyDependents || 0;
  t.totalIncome = t.salaryIncome + t.otherIncome;

  // ---- 所得税 ----
  t.basicDeduction = incomeTaxBasicDeduction(t.totalIncome);
  t.spouseDeduction = p.hasSpouse ? spouseDeduction(t.totalIncome, 380000, 260000, 130000) : 0;
  t.dependentDeduction = g * 380000 + sp * 630000 + el * 480000;
  t.lifeDeduction = lifeInsuranceDeduction(life, false);
  t.residentLifeDeduction = lifeInsuranceDeduction(life, true);
  t.deductionTotal = t.socialDeduction + t.basicDeduction + t.spouseDeduction + t.dependentDeduction + t.lifeDeduction;
  t.taxableIncome = Math.floor(Math.max(0, t.totalIncome - t.deductionTotal) / 1000) * 1000;
  t.incomeTaxBase = Math.floor(incomeTaxBeforeReconstruction(t.taxableIncome));
  t.incomeTax = Math.floor(t.incomeTaxBase * 1021 / 100000) * 100;
  t.reconstruction = t.incomeTax - t.incomeTaxBase;

  // ---- 住民税 ----
  const residentTotal = salaryIncome(salaryRevenue, false) + t.otherIncome;
  const persons = 1 + (p.hasSpouse ? 1 : 0) + g + sp + el;
  // 均等割の非課税限度額(1級地)
  const exemptLimit = persons === 1 ? 450000 : 350000 * persons + 100000 + 210000;
  if (residentTotal > exemptLimit) {
    const residentBasic = residentTotal <= 24000000 ? 430000 : 0;
    const residentSpouse = p.hasSpouse ? spouseDeduction(residentTotal, 330000, 220000, 110000) : 0;
    const residentDeductions = social + residentBasic + residentSpouse + t.residentLifeDeduction + g * 330000 + sp * 450000 + el * 380000;
    t.residentTaxableIncome = Math.floor(Math.max(0, residentTotal - residentDeductions) / 1000) * 1000;

    // 調整控除(所得税との人的控除額の差に基づく)
    const personalDiff = 50000 + (p.hasSpouse ? 50000 : 0) + g * 50000 + sp * 180000 + el * 100000;
    let adjustment = 0;
    if (residentTotal <= 25000000) {
      adjustment = t.residentTaxableIncome <= 2000000
        ? Math.min(personalDiff, t.residentTaxableIncome) * 5 / 100
        : Math.max(personalDiff - (t.residentTaxableIncome - 2000000), 50000) * 5 / 100;
    }
    const levy = Math.max(0, t.residentTaxableIncome / 10 - adjustment);
    t.residentIncomeLevy = Math.floor(levy / 100) * 100;
    t.residentPerCapita = Number(rates.residentPerCapita) || 0;
  }
  t.residentTax = t.residentIncomeLevy + t.residentPerCapita;
  return t;
}

/**
 * 生命保険料控除(新制度)。区分(一般・介護医療・個人年金)ごとに計算して合計する。
 * 所得税: 2万以下は全額、4万以下は1/2+1万、8万以下は1/4+2万、超えると4万。合計12万まで。
 * 住民税: 1.2万以下は全額、3.2万以下は1/2+6千、5.6万以下は1/4+1.4万、超えると2.8万。合計7万まで。
 */
export function lifeInsuranceDeduction(life, resident) {
  if (!life) return 0;
  const one = v => {
    const x = Math.max(0, Number(v) || 0);
    const d = resident
      ? (x <= 12000 ? x : x <= 32000 ? x / 2 + 6000 : x <= 56000 ? x / 4 + 14000 : 28000)
      : (x <= 20000 ? x : x <= 40000 ? x / 2 + 10000 : x <= 80000 ? x / 4 + 20000 : 40000);
    return Math.ceil(d);   // 1円未満は切り上げ
  };
  return Math.min(one(life.general) + one(life.medical) + one(life.pension), resident ? 70000 : 120000);
}
export const EMPTY_LIFE = { general: 0, medical: 0, pension: 0 };
export const lifeIsEmpty = l => !l || (Number(l.general) || 0) + (Number(l.medical) || 0) + (Number(l.pension) || 0) <= 0;

// ================= 通勤手当の根拠(申請書)と明細の照合。Windows版 Commute と同じ =================
const commuteMonthly = c => (c.legs || []).reduce((a, l) => a + (Number(l.monthly) || 0), 0);
export { commuteMonthly };
/** 明細の通勤手当(項目に「通勤」「交通費」を含む支給の合計。項目が無ければ非課税額) */
export function commuteAllowance(s) {
  const items = (s.items || []).filter(i => !i.isDeduction && /通勤|交通費/.test(i.name || ''));
  return items.length ? items.reduce((a, i) => a + (Number(i.amount) || 0), 0) : (Number(s.nonTaxable) || 0);
}
/** その日に有効な申請(適用開始日がその日以前で最も新しいもの) */
export function commuteFor(list, ymd) {
  return (list || []).filter(c => c.since && c.since <= ymd).sort((a, b) => (a.since < b.since ? 1 : -1))[0] || null;
}
/** 1年分の給与明細を、通勤手当と申請額が同じ月ごとにまとめる */
export function commuteCompare(slips, list) {
  const rows = [];
  for (const s of slips.filter(s => s.kind === '給与').sort((a, b) => (a.payDate < b.payDate ? -1 : 1))) {
    const paid = commuteAllowance(s), c = commuteFor(list, s.payDate), applied = c ? commuteMonthly(c) : null;
    const m = Number(s.payDate.slice(5, 7)), last = rows[rows.length - 1];
    if (last && last.paid === paid && last.applied === applied) last.last = m;
    else rows.push({ first: m, last: m, paid, applied });
  }
  return rows.map(r => ({ months: r.first === r.last ? `${r.first}月` : `${r.first}〜${r.last}月`, paid: r.paid, applied: r.applied }));
}

/** 給与所得(令和8年分)。最低保障額は本則69万円、所得税ではさらに特例加算5万円(計74万円)。 */
export function salaryIncome(revenue, withSpecialAddition) {
  if (revenue <= 0) return 0;
  let income;
  if (revenue < 6600000) {
    // 660万円未満は所得税法別表第五の刻み(4,000円単位)。190万円未満は最低保障額で決まる。
    const x = Math.floor(revenue / 4000) * 4000;
    income = x < 1900000 ? revenue : x < 3600000 ? x * 7 / 10 - 80000 : x * 8 / 10 - 440000;
  } else if (revenue < 8500000) income = revenue * 9 / 10 - 1100000;
  else income = revenue - 1950000;
  const minimumDeduction = withSpecialAddition ? 740000 : 690000;
  income = Math.min(income, revenue - minimumDeduction);
  return Math.floor(Math.max(0, income));
}

/** 所得税の基礎控除(令和8年分、本則62万円+特例加算) */
export function incomeTaxBasicDeduction(totalIncome) {
  if (totalIncome <= 4890000) return 1040000;
  if (totalIncome <= 6550000) return 670000;
  if (totalIncome <= 23500000) return 620000;
  if (totalIncome <= 24000000) return 480000;
  if (totalIncome <= 24500000) return 320000;
  if (totalIncome <= 25000000) return 160000;
  return 0;
}

function spouseDeduction(totalIncome, upTo900, upTo950, upTo1000) {
  if (totalIncome <= 9000000) return upTo900;
  if (totalIncome <= 9500000) return upTo950;
  if (totalIncome <= 10000000) return upTo1000;
  return 0;
}

/** 所得税額(復興特別所得税を含まない)。速算表。taxable は千円単位 */
export function incomeTaxBeforeReconstruction(taxable) {
  if (taxable <= 0) return 0;
  if (taxable < 1950000) return taxable * 5 / 100;
  if (taxable < 3300000) return taxable * 10 / 100 - 97500;
  if (taxable < 6950000) return taxable * 20 / 100 - 427500;
  if (taxable < 9000000) return taxable * 23 / 100 - 636000;
  if (taxable < 18000000) return taxable * 33 / 100 - 1536000;
  if (taxable < 40000000) return taxable * 40 / 100 - 2796000;
  return taxable * 45 / 100 - 4796000;
}

// ================= 給与明細 =================

export const PAY_KINDS = ['給与', '賞与'];
export const SIDE_KINDS = ['副業給与', '業務委託報酬'];
export const SLIP_FIELDS = ['payTotal', 'expense', 'nonTaxable', 'health', 'care', 'childSupport', 'pension', 'employment', 'incomeTax', 'residentTax', 'otherDeduction'];

export function newSlip(o = {}) {
  const s = { payDate: '', kind: '給与', employer: '', sourceFile: '', items: [], times: [] };
  for (const k of SLIP_FIELDS) s[k] = 0;
  return Object.assign(s, o);
}
// ---- 残業(Windows版 Overtime と同じ判定) ----
/** 支給項目の種類: fixed 固定残業(みなし) / extra 超過残業 / night 深夜 / holiday 休日 / '' 残業以外 */
export function overtimeKind(name) {
  if (name.includes('休日')) return 'holiday';
  if (name.includes('深夜')) return 'night';
  if (name.includes('固定残業') && !name.includes('超過')) return 'fixed';
  if (['残業', '時間外', '超過'].some(k => name.includes(k))) return 'extra';
  return '';
}
const payItems = s => (s.items || []).filter(i => !i.isDeduction);
export const overtimePay = (s, kind) => payItems(s).filter(i => overtimeKind(i.name) === kind).reduce((a, i) => a + i.amount, 0);
/** 残業代 = 超過・深夜・休日。みなし残業(固定残業)は毎月決まって出るので額面の側に入れ、ここには含めない */
export const overtimePayTotal = s => payItems(s).filter(i => ['extra', 'night', 'holiday'].includes(overtimeKind(i.name))).reduce((a, i) => a + i.amount, 0);
/** 純粋な額面 = 額面 − 残業代(超過・深夜・休日)。みなし残業は含んだまま */
export const pureGross = s => slipGross(s) - overtimePayTotal(s);
/** 純粋な手取り = 手取り − 残業代の手取り分 − 年末調整の精算額。残業代の手取り分は、その明細の雇用保険料と所得税の割合で概算(Windows版 Overtime.PureTakeHome と同じ) */
export function pureTakeHome(s) {
  const yearEnd = (s.items || []).filter(i => /年調|年末調整/.test(i.name));
  const adjusted = yearEnd.filter(i => i.isDeduction).reduce((a, i) => a + i.amount, 0);   // 所得税に含まれている精算分(還付はマイナス)
  const refund = yearEnd.filter(i => !i.isDeduction).reduce((a, i) => a + i.amount, 0) - adjusted;
  const over = overtimePayTotal(s), gross = slipGross(s);
  const employment = gross > 0 ? over * s.employment / gross : 0;
  const taxBase = slipTaxable(s) - slipSocial(s);
  const tax = taxBase > 0 ? (over - employment) * Math.max(0, s.incomeTax - adjusted) / taxBase : 0;
  return slipTakeHome(s) - refund - roundEven(over - employment - tax);
}
const isOver = n => ['法定外', '残業', '時間外'].some(k => n.includes(k));
const sumTimes = (s, f) => (s.times || []).filter(t => f(t.name)).reduce((a, t) => a + t.hours, 0);
/** 残業時間(法定外＋深夜法定外) */
export const overtimeHours = s => sumTimes(s, n => isOver(n) && !n.includes('休日'));
export const nightHours = s => sumTimes(s, n => isOver(n) && n.includes('深夜'));
export const holidayHours = s => sumTimes(s, n => n.includes('休日'));
/** 46.15 → "46:09" */
export function hm(hours) { const m = Math.round(hours * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; }

export const slipGross = s => s.payTotal - s.expense;                       // 額面(立替経費を除く)
export const slipTaxable = s => slipGross(s) - s.nonTaxable;                // 課税支給額
export const slipSocial = s => s.health + s.care + s.childSupport + s.pension + s.employment;
export const slipDeduction = s => slipSocial(s) + s.incomeTax + s.residentTax + s.otherDeduction;
export const slipNetPay = s => s.payTotal - slipDeduction(s);               // 振込額(立替経費込み)
export const slipTakeHome = s => slipGross(s) - slipDeduction(s);           // 手取り(立替経費を除く)
/** 同じ支給日・同じ種別の明細は重複とみなす */
export const slipKey = s => s.employer ? `${s.payDate}/${s.kind}/${s.employer}` : `${s.payDate}/${s.kind}`;
export const slipTitle = s => `${jpDate(s.payDate)}支給 ${s.kind}`;
export const invoiceKey = i => `${i.date}/${String(i.client || '').trim()}/${i.revenue}`;
export const expenseKey = e => `${e.date}/${e.amount}/${String(e.description || '').trim()}`;
export const invoicePayment = i => i.revenue - i.withheldTax;

export const yearOf = ymd => Number(String(ymd || '').slice(0, 4));
export const monthOf = ymd => Number(String(ymd || '').slice(5, 7));
export function jpDate(ymd) {
  if (!ymd) return '日付なし';
  return `${yearOf(ymd)}年${monthOf(ymd)}月${Number(ymd.slice(8, 10))}日`;
}
export function slashDate(ymd) {
  return ymd ? `${ymd.slice(0, 4)}/${ymd.slice(5, 7)}/${ymd.slice(8, 10)}` : '';
}

const cmpStr = (a, b) => a < b ? -1 : a > b ? 1 : 0;

// ---- 年ごとの集計（data は { profile, slips, sideSlips, sideExpenses, sideInvoices, years } ） ----
export const yearData = (data, year) => data.years?.[year] || { plannedBonus: 0, sideIncomes: [], life: { ...EMPTY_LIFE } };
export const slipsOf = (data, year) => data.slips.filter(s => yearOf(s.payDate) === year)
  .sort((a, b) => cmpStr(a.payDate, b.payDate) || PAY_KINDS.indexOf(a.kind) - PAY_KINDS.indexOf(b.kind));
export const sideSlipsOf = (data, year) => data.sideSlips.filter(s => yearOf(s.payDate) === year)
  .sort((a, b) => a.employer.localeCompare(b.employer, 'ja') || cmpStr(a.payDate, b.payDate));
export const sideExpensesOf = (data, year) => data.sideExpenses.filter(e => yearOf(e.date) === year).sort((a, b) => cmpStr(a.date, b.date));
export const sideInvoicesOf = (data, year) => data.sideInvoices.filter(e => yearOf(e.date) === year).sort((a, b) => cmpStr(a.date, b.date));

/** 取り込んだ副業の明細・請求書・経費を、確定申告の計算用に年額へまとめる */
export function derivedSideIncomes(data, year) {
  const groups = new Map();
  for (const s of sideSlipsOf(data, year)) {
    if (!groups.has(s.employer)) groups.set(s.employer, []);
    groups.get(s.employer).push(s);
  }
  const list = [...groups].map(([employer, g]) => ({
    name: `${employer}(明細${g.length}件)`, kind: '副業給与',
    revenue: sum(g, slipTaxable), expenses: 0, withheldTax: sum(g, s => s.incomeTax), derived: true,
  }));
  const invoices = sideInvoicesOf(data, year), expenses = sideExpensesOf(data, year);
  if (invoices.length || expenses.length) list.push({
    name: `業務委託(請求書${invoices.length}件・経費${expenses.length}件)`, kind: '業務委託報酬',
    revenue: sum(invoices, i => i.revenue), expenses: sum(expenses, e => e.amount), withheldTax: sum(invoices, i => i.withheldTax), derived: true,
  });
  return list;
}

/** 副業先の給与から引かれた社会保険料(社会保険料控除に加える) */
export const sideSocialOf = (data, year) => sum(sideSlipsOf(data, year), slipSocial);

// ================= 年収見込み =================

export function monthFigure(o = {}) {
  return { label: '', isForecast: false, hasBonus: false, taxable: 0, nonTaxable: 0, expense: 0, social: 0, incomeTax: 0, residentTax: 0, other: 0, ...o };
}
export const mfGross = m => m.taxable + m.nonTaxable;
export const mfTakeHome = m => mfGross(m) - m.social - m.incomeTax - m.residentTax - m.other;
function mfAdd(m, s) {
  m.taxable += slipTaxable(s);
  m.nonTaxable += s.nonTaxable;
  m.expense += s.expense;
  m.social += slipSocial(s);
  m.incomeTax += s.incomeTax;
  m.residentTax += s.residentTax;
  m.other += s.otherDeduction;
}

/** 登録済みの明細から1年分の年収を見込む */
export function forecast(data, year, rates) {
  const f = { year, bars: [], actual: monthFigure(), total: monthFigure() };
  const slips = slipsOf(data, year);
  const salaries = slips.filter(s => s.kind === '給与');
  f.actualMonths = new Set(salaries.map(s => monthOf(s.payDate))).size;

  // 給与明細1か月あたりの平均(同じ月に2枚ある場合も1か月として数える)
  const avg = monthFigure();
  for (const s of salaries) mfAdd(avg, s);
  if (f.actualMonths > 0) {
    for (const k of ['taxable', 'nonTaxable', 'social', 'incomeTax', 'residentTax', 'other']) avg[k] /= f.actualMonths;
    avg.expense = 0;
  }

  for (let month = 1; month <= 12; month++) {
    const bar = monthFigure({ label: `${month}月` });
    const inMonth = slips.filter(s => monthOf(s.payDate) === month);
    for (const s of inMonth) { mfAdd(bar, s); mfAdd(f.actual, s); }
    bar.hasBonus = inMonth.some(s => s.kind === '賞与');
    if (f.actualMonths > 0 && !inMonth.some(s => s.kind === '給与')) {
      bar.isForecast = true;
      for (const k of ['taxable', 'nonTaxable', 'social', 'incomeTax', 'residentTax', 'other']) bar[k] += roundEven(avg[k]);
    }
    f.bars.push(bar);
  }

  // 賞与は取り込んだ明細の分だけ数える(まだ明細がない賞与は見込みに入れない)

  for (const bar of f.bars)
    for (const k of ['taxable', 'nonTaxable', 'expense', 'social', 'incomeTax', 'residentTax', 'other']) f.total[k] += bar[k];

  f.life = yearData(data, year).life || { ...EMPTY_LIFE };
  f.tax = annualTax(f.total.taxable, 0, f.total.social, data.profile, rates, f.life);
  // 年末調整が済んだ明細(年調過不足)があれば実際の精算額。+なら還付、−なら追加徴収
  // 12月の明細だけを見る(1月に精算する会社だと翌年分に見えてしまうため)
  const settled = slips.filter(s => monthOf(s.payDate) === 12).flatMap(s => (s.items || []).filter(i => /年調|年末調整/.test(i.name)).map(i => ({ date: s.payDate, amount: i.isDeduction ? -i.amount : i.amount })));
  f.isSettled = settled.length > 0;
  f.settledAdjustment = f.isSettled ? sum(settled, x => x.amount) : null;
  f.settledDate = f.isSettled ? settled.map(x => x.date).sort().at(-1) : null;
  // 1年の所得税。12か月分そろって年末調整も済んでいれば実際に引かれた額、それまではアプリの計算
  f.yearTax = f.isSettled && f.actualMonths === 12 ? f.total.incomeTax : f.tax.incomeTax;
  f.yearEndAdjustment = f.total.incomeTax - f.tax.incomeTax;   // +なら還付、−なら追徴
  f.takeHome = mfGross(f.total) - f.total.social - f.yearTax - f.total.residentTax - f.total.other;
  f.hasData = f.actualMonths > 0;
  return f;
}

// ================= 確定申告の試算 =================

export const THRESHOLD = 200000;

/** 副業がある場合の確定申告の試算 */
export function taxReturnEstimate(main, sides, profile, rates, sideSocial = 0) {
  const e = {};
  e.sideSalaryRevenue = sum(sides.filter(s => s.kind === '副業給与'), s => s.revenue);
  e.miscRevenue = sum(sides.filter(s => s.kind === '業務委託報酬'), s => s.revenue);
  e.miscExpenses = sum(sides.filter(s => s.kind === '業務委託報酬'), s => s.expenses);
  e.miscIncome = Math.max(0, e.miscRevenue - e.miscExpenses);
  e.sideWithheld = sum(sides, s => s.withheldTax);
  e.sideSocial = sideSocial;
  e.judgedAmount = e.sideSalaryRevenue + e.miscIncome;   // 20万円判定の対象額

  e.mainOnly = main.tax;
  e.mainWithheld = main.tax.incomeTax;
  e.combined = annualTax(main.total.taxable + e.sideSalaryRevenue, e.miscIncome, main.total.social + sideSocial, profile, rates, main.life);

  // 給与収入2,000万円超は年末調整の対象外なので常に申告が必要
  e.required = e.judgedAmount > THRESHOLD || main.total.taxable + e.sideSalaryRevenue > 20000000;
  e.residentFilingOnly = !e.required && e.judgedAmount > 0;
  e.withheldTotal = e.mainWithheld + e.sideWithheld;
  const diff = e.combined.incomeTax - e.withheldTotal;
  e.payable = diff > 0 ? Math.floor(diff / 100) * 100 : diff;   // マイナスは還付
  e.residentIncrease = e.combined.residentTax - e.mainOnly.residentTax;
  e.incomeTaxIncrease = e.combined.incomeTax - e.mainOnly.incomeTax;
  e.totalBurden = e.incomeTaxIncrease + e.residentIncrease;
  e.expensesWithoutRevenue = e.miscExpenses > 0 && e.miscRevenue === 0;
  return e;
}

// ================= 手続きの流れ =================

const ymd = (y, m, d) => new Date(y, m - 1, d);
function nextWeekday(d) {
  const w = d.getDay();
  return w === 6 ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 2) : w === 0 ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) : d;
}
/** 確定申告の受付期間(翌年2/16〜3/15、土日なら翌月曜) */
export function filingPeriod(year) {
  return { start: nextWeekday(ymd(year + 1, 2, 16)), end: nextWeekday(ymd(year + 1, 3, 15)) };
}
export const mdOf = d => `${d.getMonth() + 1}/${d.getDate()}`;
const yen = v => Math.round(v).toLocaleString('ja-JP');

/** フローチャートの1マス。kind: start/step/decision/note/end、state: normal/active/dim */
const node = (kind, title, o = {}) => ({ kind, title, detail: '', badge: '', branch: '', state: 'normal', yesIsActive: true, ...o });

/** 副業がある人の確定申告の流れ。自分の数字と、通る道(active)を入れて返す。 */
export function sideJobReturnFlow(e, year) {
  const { start, end } = filingPeriod(year);
  const hasSide = e.judgedAmount > 0 || e.miscRevenue > 0;
  const required = e.required;
  const path = required ? 'active' : 'dim';
  const list = [
    node('start', `${year}年の副業`, { detail: `副業給与 ${yen(e.sideSalaryRevenue)}円 + 報酬の所得 ${yen(e.miscIncome)}円` }),
    node('decision', '副業の所得が20万円を超える？', {
      badge: `あなた: ${yen(e.judgedAmount)}円`,
      branch: hasSide
        ? `確定申告は不要\n\nただし住民税の申告は必要\n→ 市区町村の窓口へ ${mdOf(end)}まで。「普通徴収(自分で納付)」を希望と伝える`
        : '副業の収入がなければ手続きは不要(年末調整だけでOK)',
      state: hasSide ? 'active' : 'normal', yesIsActive: required,
    }),
    node('step', '源泉徴収票を受け取る', { detail: '本業の会社(年末調整後)と、給与をもらった副業先から1枚ずつ', badge: `${year + 1}年1月`, state: path }),
    node('step', '請求書・領収書をそろえる', {
      detail: `取り込み済み: 報酬 ${yen(e.miscRevenue)}円 / 経費 ${yen(e.miscExpenses)}円 / 副業給与 ${yen(e.sideSalaryRevenue)}円\n領収書・請求書は申告後も5年間保存`, state: path,
    }),
    node('step', 'e-Taxで確定申告書を作って送信', {
      detail: '国税庁「確定申告書等作成コーナー」→ マイナンバーカード+スマホで送信。この画面の「確定申告書の主な内容」を見ながら入力',
      badge: `${mdOf(start)}〜${mdOf(end)}`, state: path,
    }),
    node('note', '第二表で住民税を「自分で納付」にする', {
      detail: '「住民税・事業税に関する事項」→「給与、公的年金等以外の所得に係る住民税の徴収方法」で『自分で納付』に○。会社に副業分の住民税を通知させないための最重要ポイント',
      state: path,
    }),
  ];
  if (e.sideSalaryRevenue > 0) list.push(node('note', '副業が「給与」の分は会社の住民税に合算されやすい', {
    detail: '上の『自分で納付』は給与以外の所得が対象。副業先に給与支払報告書を「普通徴収(普B・乙欄)」で出してもらい、市区町村の住民税課にも普通徴収にできるか確認する',
    state: hasSide ? 'active' : 'dim',
  }));
  list.push(node('step', e.payable >= 0 ? `所得税を納付 約${yen(e.payable)}円` : `所得税の還付 約${yen(-e.payable)}円`, {
    detail: e.payable >= 0
      ? `${mdOf(end)}までに e-Taxのダイレクト納付・スマホ決済・コンビニなどで。振替納税なら4月下旬に口座引落し`
      : '申告からおよそ1か月で指定した口座に振り込まれる',
    badge: e.payable >= 0 ? `期限 ${mdOf(end)}` : '1か月後', state: path,
  }));
  list.push(node('step', '住民税の納付書が自宅に届く', {
    detail: `副業分の住民税 約${yen(e.residentIncrease)}円を自分で納付(年4回か一括)。本人用の決定通知書で、会社の天引き額が本業分だけか確認`,
    badge: `${year + 1}年6月頃`, state: hasSide ? 'active' : 'dim',
  }));
  list.push(node('end', '完了', { state: hasSide ? 'active' : 'normal' }));
  return list;
}

/** 年末調整でやること */
export function yearEndFlow(year) {
  return [
    node('start', '年末調整 = 会社が1年分の所得税を精算', { detail: '毎月の給与から引かれた所得税は概算なので、12月に正しい年税額との差を戻す/追加で引く' }),
    node('step', '会社から書類(またはWeb入力)の案内が来る', { detail: '総務・経理からの案内に従う。提出は本業の会社だけ(副業先には出さない)', badge: `${year}年11月頃`, state: 'active' }),
    node('step', '① 扶養控除等(異動)申告書', { detail: '自分と家族(配偶者・扶養している子や親)の情報。変わりがなければ前年と同じ内容でOK', state: 'active' }),
    node('step', '② 基礎控除・配偶者控除等申告書', { detail: '今年の「合計所得金額の見込み」を書く。給与以外の所得の欄があるので、副業の所得(報酬−経費)も含めた見込みを書く', state: 'active' }),
    node('step', '③ 保険料控除申告書', { detail: '生命保険・地震保険・iDeCo・国民年金などを払っている人だけ。10〜11月に届く「控除証明書」を添付', state: 'active' }),
    node('decision', '住宅ローン控除の2年目以降？', { branch: '書かなくてよい\n(1年目は確定申告が必要)', yesIsActive: false }),
    node('step', '④ 住宅ローン控除申告書', { detail: '税務署から届く申告書と、銀行の残高証明書を提出', state: 'dim' }),
    node('step', '12月(または1月)の給与で精算される', { detail: '払い過ぎなら還付(手取りが増える)、足りなければ追加で引かれる', badge: `${year}年12月`, state: 'active' }),
    node('end', '源泉徴収票を受け取る', { detail: '確定申告で使うので保管する', badge: `${year + 1}年1月`, state: 'active' }),
  ];
}

/** e-Tax(スマホ+マイナンバーカード)での確定申告の手順 */
export function eTaxFlow(year) {
  const { start, end } = filingPeriod(year);
  return [
    node('start', '準備するもの', { detail: 'マイナンバーカード・スマホ(マイナポータルアプリ)・源泉徴収票(本業/副業)・請求書と領収書の集計(このアプリ)' }),
    node('step', '国税庁「確定申告書等作成コーナー」を開く', { detail: '「作成開始」→「e-Tax(マイナンバーカード方式)」→ 所得税を選ぶ', badge: `${mdOf(start)}〜`, state: 'active' }),
    node('step', '給与所得を入力', { detail: '源泉徴収票の「支払金額」「源泉徴収税額」「社会保険料等の金額」を、本業・副業先の分それぞれ入力', state: 'active' }),
    node('step', '雑所得(業務)を入力', { detail: '業務委託の報酬(請求書の合計)と必要経費(領収書の合計)、差し引かれた源泉徴収税額', state: 'active' }),
    node('step', '所得控除を入力', { detail: '年末調整で出したもの(保険料など)は源泉徴収票から自動。医療費控除・ふるさと納税はここで追加', state: 'active' }),
    node('note', '住民税の徴収方法で「自分で納付」を選ぶ', { detail: '住民税等入力の画面(第二表)。副業を会社に知られたくない人は必ず', state: 'active' }),
    node('step', '内容を確認して送信', { detail: 'マイナンバーカードをスマホで読み取って電子署名→送信。控えのPDFを保存', state: 'active' }),
    node('end', '納付 or 還付', { detail: `納付は${mdOf(end)}まで / 還付は約1か月後に口座へ`, badge: `期限 ${mdOf(end)}`, state: 'active' }),
  ];
}

/** 1年の手続きの年表。color は CSS 変数名 */
export function timeline(year) {
  const { start, end } = filingPeriod(year);
  return [
    { date: ymd(year, 10, 15), title: '控除証明書が届く', detail: '生命保険・地震保険・iDeCoなど。年末調整で使うので捨てない', color: 'other' },
    { date: ymd(year, 11, 15), title: '年末調整の書類提出', detail: '本業の会社へ扶養控除等・基礎控除・保険料控除の申告書', color: 'takehome' },
    { date: ymd(year, 12, 25), title: '年末調整で精算', detail: '12月の給与で還付 or 追加徴収', color: 'takehome' },
    { date: ymd(year + 1, 1, 20), title: '源泉徴収票を受け取る', detail: '本業と副業先(給与)の両方。請求書・領収書も集計', color: 'social' },
    { date: start, title: '確定申告スタート', detail: `${mdOf(start)}〜${mdOf(end)}。e-Taxで提出(還付だけなら1月から可)`, color: 'incometax' },
    { date: end, title: '申告・納付の期限', detail: '所得税の納付期限も同じ日', color: 'bad' },
    { date: ymd(year + 1, 4, 22), title: '振替納税の引落し', detail: '振替納税を選んだ人だけ', color: 'other' },
    { date: ymd(year + 1, 6, 10), title: '住民税の通知', detail: '副業分は自宅に納付書(自分で納付を選んだ場合)', color: 'resident' },
  ];
}
