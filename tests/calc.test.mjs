// 計算・読み取りのテスト（Windows版 tests/Program.cs と同じ期待値）: node web/tests/calc.test.mjs
import {
  DEFAULT_RATES as rates, DEFAULT_PROFILE, calculate, salaryIncome, incomeTaxBasicDeduction, forecast, taxReturnEstimate, derivedSideIncomes,
  sideSocialOf, newSlip, slipKey, mfGross, filingPeriod, sideJobReturnFlow, paySocial, payNet, lifeInsuranceDeduction, annualTax, pureTakeHome,
} from '../js/calc.js';
import { refundBreakdown, refundText } from '../js/deduction.js';
import { parseSideDocument, parsePaySlip, toSeireki, joinOcrWords } from '../js/parse.js';

let failures = 0;
function check(name, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${actual} (期待 ${expected})`);
}
const b = v => (v ? 1 : 0);
const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);

// 生命保険料控除(新制度)
const LP = (general, medical = 0, pension = 0) => ({ general, medical, pension });
check('生保控除 12,500円(所得税)', lifeInsuranceDeduction(LP(12500), false), 12500);
check('生保控除 12,500円(住民税)', lifeInsuranceDeduction(LP(12500), true), 12250);
check('生保控除 3万(所得税)', lifeInsuranceDeduction(LP(30000), false), 25000);
check('生保控除 6万(所得税)', lifeInsuranceDeduction(LP(60000), false), 35000);
check('生保控除 10万(所得税上限)', lifeInsuranceDeduction(LP(100000), false), 40000);
check('生保控除 3区分10万(所得税12万上限)', lifeInsuranceDeduction(LP(100000, 100000, 100000), false), 120000);
check('生保控除 3区分10万(住民税7万上限)', lifeInsuranceDeduction(LP(100000, 100000, 100000), true), 70000);
check('生保控除 4万(住民税)', lifeInsuranceDeduction(LP(40000), true), 24000);
check('生保控除 なし', lifeInsuranceDeduction(null, false), 0);
{
  const t0 = annualTax(4000000, 0, 600000, DEFAULT_PROFILE, rates);
  const t1 = annualTax(4000000, 0, 600000, DEFAULT_PROFILE, rates, LP(12500));
  check('生保控除で課税所得が減る(千円未満切捨てのため1.3万)', t0.taxableIncome - t1.taxableIncome, 13000);
  check('生保控除で住民税の課税所得が減る(同上)', t0.residentTaxableIncome - t1.residentTaxableIncome, 13000);
}

// 給与所得(令和8年分): 最低保障74万円/住民税は69万円、4,000円刻み
check('給与所得 178万', salaryIncome(1780000, true), 1040000);
check('給与所得 300万', salaryIncome(3000000, true), 2020000);
check('給与所得 300.4万(刻み)', salaryIncome(3004000, true), 2020000 + 2800);
check('給与所得 500万', salaryIncome(5000000, true), 3560000);
check('給与所得 700万', salaryIncome(7000000, true), 5200000);
check('給与所得 1000万', salaryIncome(10000000, true), 8050000);
check('給与所得 100万(住民税)', salaryIncome(1000000, false), 310000);
check('178万 課税所得', salaryIncome(1780000, true) - incomeTaxBasicDeduction(1040000), 0);

// 月給30万・賞与なし・独身・40歳未満
const P = o => ({ ...DEFAULT_PROFILE, monthlyBase: 0, monthlyOvertime: 0, monthlyCommute: 0, bonuses: [], ...o });
const r = calculate(P({ monthlyBase: 300000 }), rates);
check('標準報酬', r.healthStandardMonthly, 300000);
check('健保 月', r.monthly.health, 14250);
check('支援金 月', r.monthly.childSupport, 345);
check('厚年 月', r.monthly.pension, 27450);
check('雇用 月', r.monthly.employment, 1500);
check('給与所得', r.tax.salaryIncome, 2440000);
check('社保控除', r.tax.socialDeduction, 522540);
check('所得税', r.tax.incomeTax, 44700);
check('住民税', r.tax.residentTax, 151200);
check('年 手取り', payNet(r.annual), 3600000 - 522540 - 44700 - 151200);

const r2 = calculate(P({ monthlyBase: 380000, monthlyCommute: 15000, isCareTarget: true, bonuses: [1800500, 0, 0] }), rates);
check('標準報酬 395,000', r2.healthStandardMonthly, 410000);
check('介護 月', r2.monthly.care, 3321);
check('厚年 賞与上限150万', r2.bonusPays[0].pension, 137250);
check('健保 賞与 1,800,000', r2.bonusPays[0].health, 85500);
check('課税支給に通勤含まず', r2.annual.taxable, 380000 * 12 + 1800500);

const r3 = calculate(P({ monthlyBase: 96000, isCareTarget: true }), rates);
check('介護 端数切上げ', r3.monthly.care, 794);
check('厚年 最低等級', r3.pensionStandardMonthly, 98000);
const r4 = calculate(P({ monthlyBase: 1000000 }), rates);
check('厚年 上限65万', r4.pensionStandardMonthly, 650000);
check('健保 100万', r4.healthStandardMonthly, 980000);
const r5 = calculate(P({ monthlyBase: 400000, hasSpouse: true, specificDependents: 1 }), rates);
check('配偶者控除', r5.tax.spouseDeduction, 380000);
check('扶養控除', r5.tax.dependentDeduction, 630000);

// ---- 年収見込み ----
const newData = () => ({ profile: { ...DEFAULT_PROFILE }, slips: [], sideSlips: [], sideExpenses: [], sideInvoices: [], years: {} });
const data = newData();
const addSlip = (month, taxable, social, tax) => data.slips.push(newSlip({
  payDate: `2026-${String(month).padStart(2, '0')}-25`, payTotal: taxable + 20000 + 50000, nonTaxable: 20000, expense: 50000, health: social, incomeTax: tax, residentTax: 10000,
}));
addSlip(8, 300000, 40000, 7000);
addSlip(10, 320000, 42000, 8000);
const fc = forecast(data, 2026, rates);
check('実績月数', fc.actualMonths, 2);
check('課税額面 見込み(平均31万×12)', fc.total.taxable, 3720000);
check('立替経費は実績のみ', fc.total.expense, 100000);
check('額面に立替を含まない', mfGross(fc.total), 3720000 + 240000);
check('見込み月は10か月', fc.bars.filter(x => x.isForecast).length, 10);
check('手取り = 額面-社保-年税額-住民税', fc.takeHome, mfGross(fc.total) - 41000 * 12 - fc.tax.incomeTax - 120000);
data.years[2026] = { plannedBonus: 500000, sideIncomes: [] };
const fc2 = forecast(data, 2026, rates);
check('賞与見込みの入力は年収見込みに入れない', fc2.total.taxable, 3720000);
delete data.years[2026];

// ---- 確定申告 ----
const side = (kind, o) => ({ name: '', kind, revenue: 0, expenses: 0, withheldTax: 0, ...o });
const none = taxReturnEstimate(fc, [], data.profile, rates);
check('別収入なし 不要', b(none.required), 0);
check('別収入なし 納付0', none.payable, 0);
const just20 = taxReturnEstimate(fc, [side('業務委託報酬', { revenue: 250000, expenses: 50000 })], data.profile, rates);
check('所得ちょうど20万は不要', b(just20.required), 0);
check('住民税申告は必要', b(just20.residentFilingOnly), 1);
const over = taxReturnEstimate(fc, [side('業務委託報酬', { revenue: 600000, expenses: 100000, withheldTax: 61260 })], data.profile, rates);
check('所得50万は必要', b(over.required), 1);
check('雑所得', over.combined.otherIncome, 500000);
check('所得税の増加(税率5%帯: 50万x5.105%)', Math.round(over.incomeTaxIncrease / 1000) * 1000, 26000);
check('住民税の増加 50万x10%', over.residentIncrease, 50000);
check('還付額 = 源泉 - 増加分(還付は1円単位)', over.payable, over.combined.incomeTax - over.mainWithheld - 61260);
const sideSalary = taxReturnEstimate(fc, [side('副業給与', { revenue: 210000 })], data.profile, rates);
check('副業給与21万は必要', b(sideSalary.required), 1);

// ---- 副業: 取り込んだ明細・経費の集計 ----
const sd = newData();
sd.slips.push(...data.slips);
sd.sideSlips.push(newSlip({ payDate: '2026-09-10', employer: 'カフェA', payTotal: 60000, nonTaxable: 5000, employment: 300, incomeTax: 1000 }));
sd.sideSlips.push(newSlip({ payDate: '2026-10-10', employer: 'カフェA', payTotal: 80000, employment: 400, incomeTax: 1500 }));
sd.sideSlips.push(newSlip({ payDate: '2025-12-10', employer: 'カフェA', payTotal: 99000 }));
sd.sideExpenses.push({ date: '2026-03-01', description: '書籍', amount: 3300 });
sd.sideExpenses.push({ date: '2026-04-01', description: 'ソフト', amount: 12000 });
const derived = derivedSideIncomes(sd, 2026);
check('副業先ごとに1行+経費1行', derived.length, 2);
check('副業給与は課税支給の合計(通勤除く)', derived[0].revenue, 135000);
check('副業の源泉徴収', derived[0].withheldTax, 2500);
check('経費合計', derived[1].expenses, 15300);
check('副業先の社会保険', sideSocialOf(sd, 2026), 700);
const se = taxReturnEstimate(fc, derived, sd.profile, rates, sideSocialOf(sd, 2026));
check('副業先の社保を控除に加算', se.combined.socialDeduction, fc.total.social + 700);
check('経費だけで報酬なし→警告対象', b(se.expensesWithoutRevenue), 1);
check('経費だけでは雑所得0', se.miscIncome, 0);
check('副業先が違えば別の明細', b(slipKey(newSlip({ payDate: '2026-09-10', employer: 'B' })) === slipKey(sd.sideSlips[0])), 0);

// ---- 請求書・領収書(テキスト行からの読取) ----
const inv1 = parseSideDocument(['請求書', '株式会社サンプル商事 御中', '請求日 2026年10月31日', '請求書番号 0012',
  'Webサイト制作 一式 100,000', '小計 100,000', '消費税(10%) 10,000', '源泉徴収税額 -10,210', 'ご請求金額 ¥99,790'], 'inv1.pdf');
check('請求書と判定(御中)', inv1.kind, '請求書');
check('請求書 取引先', inv1.invoice.client, '株式会社サンプル商事');
check('請求書 日付(請求日)', inv1.invoice.date, '2026-10-31');
check('請求書 源泉徴収', inv1.invoice.withheldTax, 10210);
check('請求書 報酬=請求額+源泉', inv1.invoice.revenue, 110000);
check('請求書 振込額', inv1.invoice.revenue - inv1.invoice.withheldTax, 99790);
const inv2 = parseSideDocument(['御請求書', '合同会社ABC 御中', '2026/11/05', 'デザイン料 50,000', '消費税 5,000', '合計(税込) 55,000円'], 'inv2.pdf');
check('源泉なし 報酬=合計', inv2.invoice.revenue, 55000);
check('源泉なし 源泉0', inv2.invoice.withheldTax, 0);
const inv3 = parseSideDocument(['請求書', '山田商店 御中', '発行日 2026/09/30', '合計(税込) 33,000', '源泉所得税 3,063', 'ご請求金額 29,937'], 'inv3.pdf');
check('税込合計あり 報酬=税込合計', inv3.invoice.revenue, 33000);
check('税込合計あり 源泉', inv3.invoice.withheldTax, 3063);
const rc = parseSideDocument(['領収書', '山田 様', '2026年10月12日', '株式会社テック書房', '合計 ¥2,200'], 'rc.pdf');
check('領収書と判定', rc.kind, '領収書');
check('領収書 金額', rc.expense.amount, 2200);
check('領収書 支払先', rc.expense.description, '株式会社テック書房');
const bill = parseSideDocument(['ご請求書', '山田 様', '2026/10/01', 'サーバー利用料 1,320円', 'ご請求金額 1,320円'], 'bill.pdf');
check('自分宛て請求書は経費', bill.kind, '領収書');
const sd2 = newData();
sd2.sideInvoices.push(inv1.invoice, inv2.invoice);
sd2.sideExpenses.push(rc.expense);
const d2 = derivedSideIncomes(sd2, 2026);
check('業務委託は1行', d2.length, 1);
check('業務委託 報酬合計', d2[0].revenue, 165000);
check('業務委託 経費', d2[0].expenses, 2200);
check('業務委託 源泉合計', d2[0].withheldTax, 10210);

const etc = parseSideDocument([
  '利 用 証 明 書 利 用 証 明 書', '２６年 　 ５月２６日 １９時１５分 ２６年 　 ５月２６日 ２１時４５分',
  '割引前料金 ￥１，０００－ 割引前料金 ￥１，５８０－', '割引△ ￥３７０－ 割引△ ￥６００－',
  '通行料金 ￥６３０－ 通行料金 ￥９８０－', '※通行料金の消費税率は１０％です。'], 'etc.pdf');
check('ETC 経費と判定', etc.kind, '領収書');
check('ETC 通行料金の合計(割引後)', etc.expense.amount, 1610);
check('ETC 日付(全角)', etc.expense.date, '2026-05-26');
const park = parseSideDocument(['本郷6丁目', '税率10%', '600円', 'カート、支払金額', '駐車料金', '2605月26日19:57', '26年05月26日20:51', '608209', '600円'], 'park.pdf');
check('駐車場 金額', park.expense.amount, 600);
check('駐車場 日付', park.expense.date, '2026-05-26');
check('駐車場 内容に費目', b(park.expense.description.startsWith('駐車料金')), 1);

// ---- 給与明細(座標付きの単語から) ----
check('和暦→西暦', toSeireki('支給日：令和08年01月25日'), '支給日：2026年01月25日');
const W = (text, x, y, w = text.length * 10) => ({ text, x, y, right: x + w });
// 支給・控除の2列。「合計」だけの合計行、年調過不足(マイナス)を含む
const words = [
  W('給与明細書', 200, 800), W('株式会社テスト工業', 60, 780), W('支給日：令和08年01月25日', 300, 780),
  W('支給', 140, 740), W('控除', 400, 740),
  W('基本給', 60, 720), W('300,000', 220, 720, 50), W('健康保険', 320, 720), W('14,250', 480, 720, 40),
  W('通勤手当', 60, 700), W('15,000', 220, 700, 40), W('厚生年金', 320, 700), W('27,450', 480, 700, 40),
  W('立替経費', 60, 680), W('5,000', 220, 680, 30), W('雇用保険', 320, 680), W('1,600', 480, 680, 30),
  W('残業手当', 60, 660), W('20,000', 220, 660, 40), W('所得税', 320, 660), W('7,000', 480, 660, 30),
  W('年調過不足', 320, 640), W('△3,000', 480, 640, 40),
  W('住民税', 320, 620), W('10,000', 480, 620, 40),
  W('合計', 60, 600), W('340,000', 220, 600, 50), W('合計', 320, 600), W('57,300', 480, 600, 40),
  W('差引支給額', 60, 570), W('282,700', 220, 570, 50),
];
const ps = parsePaySlip(words, '給与明細.pdf');
check('明細 支給日(和暦)', ps.slip.payDate, '2026-01-25');
check('明細 種別', ps.slip.kind, '給与');
check('明細 会社名', ps.employer, '株式会社テスト工業');
check('明細 支給合計(合計行を二重計上しない)', ps.slip.payTotal, 340000);
check('明細 立替経費', ps.slip.expense, 5000);
check('明細 非課税(通勤)', ps.slip.nonTaxable, 15000);
check('明細 健保', ps.slip.health, 14250);
check('明細 所得税(年調過不足を含む)', ps.slip.incomeTax, 4000);
check('明細 住民税', ps.slip.residentTax, 10000);
check('明細 その他控除0', ps.slip.otherDeduction, 0);
check('明細 警告なし', ps.warnings.length, 0);

check('OCRの空白を詰める', joinOcrWords('駐 車 料 金 600 円'), '駐車料金600円');
check('OCR 英字の間は残す', joinOcrWords('Example Books Inc.'), 'Example Books Inc.');

// ---- 手続きの流れ ----
const ymd = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const fp = filingPeriod(2026);
check('2026年分の申告開始 2027/2/16', ymd(fp.start), '2027-2-16');
check('2026年分の申告期限 2027/3/15', ymd(fp.end), '2027-3-15');
check('期限が日曜なら翌月曜', ymd(filingPeriod(2025).end), '2026-3-16');
const flowReq = sideJobReturnFlow(over, 2026);
check('申告必要: 判断は「はい」側', b(flowReq[1].yesIsActive), 1);
check('申告必要: e-Taxの手順が有効', flowReq.find(n => n.title.includes('e-Tax')).state, 'active');
check('申告必要: 自分で納付の注意あり', b(flowReq.some(n => n.kind === 'note' && n.title.includes('自分で納付'))), 1);
const flow20 = sideJobReturnFlow(just20, 2026);
check('20万以下: 判断は「いいえ」側', b(flow20[1].yesIsActive), 0);
check('20万以下: e-Taxの手順は薄く', flow20.find(n => n.title.includes('e-Tax')).state, 'dim');
check('20万以下: 住民税の納付書は有効', flow20.find(n => n.title.includes('住民税の納付書')).state, 'active');
check('副業給与あり: 普通徴収の注意', b(sideJobReturnFlow(sideSalary, 2026).some(n => n.title.includes('給与'))), 1);

// ---- 年末調整の精算済み ----
const yaSlips = m12 => Array.from({ length: 12 }, (_, i) => yaSlip(i + 1, i === 11 ? m12 : []));
function yaSlip(m, items) {
  const adj = items.reduce((a, i) => a + i.amount, 0);
  return { ...data.slips[0], id: `ya${m}`, payDate: `2026-${String(m).padStart(2, '0')}-25`, kind: '給与', incomeTax: 8000 + adj, items };
}
const yaBefore = forecast({ ...data, slips: yaSlips([]) }, 2026, rates);
check('年調の明細なし: 見込みのまま', b(yaBefore.isSettled), 0);
const yaAfter = forecast({ ...data, slips: yaSlips([{ name: '年調過不足税額', amount: -20000, isDeduction: true }]) }, 2026, rates);
check('年調の明細あり: 精算済み', b(yaAfter.isSettled), 1);
check('精算額は明細の額(還付は+)', yaAfter.settledAdjustment, 20000);
check('1年の所得税は実際に引かれた額', yaAfter.yearTax, 8000 * 12 - 20000);
check('翌年は見込みに戻る', b(forecast({ ...data, slips: yaSlips([]).map(s => ({ ...s, payDate: s.payDate.replace('2026', '2027') })) }, 2027, rates).isSettled), 0);

// ---- 純粋な手取り ----
const ptSlip = { ...data.slips[0], kind: '給与', payTotal: 320000, expense: 0, nonTaxable: 0, health: 15000, care: 0, childSupport: 0, pension: 27000, employment: 1600, incomeTax: 8292, residentTax: 10000, otherDeduction: 0, items: [{ name: '超過残業手当', amount: 20000, isDeduction: false }] };
check('純粋な手取り = 手取り − 残業代の手取り分', pureTakeHome(ptSlip), 258108 - 19303);
check('残業なしなら手取りと同じ', pureTakeHome({ ...ptSlip, items: [] }), 258108);
check('年末調整の還付は含めない', pureTakeHome({ ...ptSlip, incomeTax: 8292 - 30000, items: [...ptSlip.items, { name: '年調過不足税額', amount: -30000, isDeduction: true }] }), 258108 - 19303);

// ---- 年末調整で戻った理由の内訳 ----
const rb = refundBreakdown(yaAfter);
check('内訳の合計は還付額と一致', rb.basic + rb.life + rb.rest, 20000);
check('精算前は内訳を出さない', refundBreakdown(yaBefore), null);
check('説明に内訳が入る', b(refundText(yaAfter).includes('内訳') && !refundText(yaBefore).includes('内訳')), 1);

console.log(failures === 0 ? '\nすべてOK' : `\n${failures}件失敗`);
process.exit(failures === 0 ? 0 : 1);
