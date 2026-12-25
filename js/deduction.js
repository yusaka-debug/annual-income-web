// 手続きガイド: 「控除とは」と「基礎控除の上乗せ」の図解(Windows版 GuideDiagrams.cs と同じ内容)
import { box, svg } from './help.js';
import { incomeTaxBasicDeduction, incomeTaxBeforeReconstruction, lifeIsEmpty } from './calc.js';

export const BASIC_MAIN = 620000;   // 基礎控除の本則(令和8年分〜)

/** 基礎控除の段(合計所得の上限, 控除額)。上乗せ = 控除額 − 本則 */
export const BASIC_TIERS = [
  [4890000, 1040000, '〜489万円'],
  [6550000, 670000, '489〜655万円'],
  [23500000, 620000, '655〜2,350万円'],
  [Infinity, 480000, '2,350万円超'],
];

const man = v => `${Math.round(v / 10000).toLocaleString('ja-JP')}万`;
const yen = v => Math.round(v).toLocaleString('ja-JP');

/** 課税所得に対する所得税(復興税込・百円未満切捨て) */
export function incomeTaxOf(taxable) {
  const base = Math.floor(incomeTaxBeforeReconstruction(Math.floor(Math.max(0, taxable) / 1000) * 1000));
  return Math.floor(base * 1021 / 100000) * 100;
}

/** 所得税の限界税率(復興税込、%) */
export function marginalRate(taxable) {
  const r = taxable < 1950000 ? 5 : taxable < 3300000 ? 10 : taxable < 6950000 ? 20 : taxable < 9000000 ? 23 : taxable < 18000000 ? 33 : taxable < 40000000 ? 40 : 45;
  return r * 1.021;
}

/** 上乗せが無かった場合(本則だけ)との比較 */
export function basicBoost(t) {
  const basic = t.basicDeduction;
  const extra = Math.max(0, basic - BASIC_MAIN);
  const otherDeductions = t.socialDeduction + t.spouseDeduction + t.dependentDeduction + (t.lifeDeduction || 0);
  const withoutBoost = incomeTaxOf(t.totalIncome - otherDeductions - Math.min(basic, BASIC_MAIN));
  return { basic, extra, withoutBoost, saved: Math.max(0, withoutBoost - t.incomeTax) };
}

export const OLD_BASIC_2026 = 580000;   // 2026年の毎月の源泉徴収に使われた税額表の基礎控除(改正前)

/** 年末調整で戻った額の内訳(目安)。2026年分で、12か月そろって還付があったときだけ */
export function refundBreakdown(f) {
  if (f.year !== 2026 || f.actualMonths < 12 || !(f.settledAdjustment > 0)) return null;
  const t = f.tax, others = t.socialDeduction + t.spouseDeduction + t.dependentDeduction, lifeDed = t.lifeDeduction || 0;
  const now = incomeTaxOf(t.totalIncome - others - lifeDed - t.basicDeduction);
  const basic = Math.max(0, incomeTaxOf(t.totalIncome - others - lifeDed - Math.min(t.basicDeduction, OLD_BASIC_2026)) - now);
  const life = Math.max(0, incomeTaxOf(t.totalIncome - others - t.basicDeduction) - now);
  return { basic, life, rest: f.settledAdjustment - basic - life };
}

/** 年末調整でお金が戻ってくる理由(Windows版 DeductionGuide.RefundText と同じ) */
export function refundText(f) {
  const r = refundBreakdown(f);
  const mine = r ? `\n\n■ あなたの${f.year}年に戻った ${yen(f.settledAdjustment)}円の内訳(アプリの計算による目安)\n・基礎控除が増えた分 … 約${yen(r.basic)}円\n` +
    (lifeIsEmpty(f.life) ? '・生命保険料控除 … 未入力(ホームで入力すると分かれて出ます)\n' : `・生命保険料控除 … 約${yen(r.life)}円\n`) +
    `・そのほか(賞与や月ごとの天引きの差など) … 約${yen(r.rest)}円` : '';
  return '■ なぜお金が戻ってくるのか\n毎月の給与と賞与から引かれる所得税は「だいたいこのくらい」で計算した前払いです。12月になると1年分の給与と控除が決まるので、会社が正しい税額を計算し直し、前払いが多かった分を返します。ボーナスではなく、払いすぎていた自分の税金が戻ったものです。\n\n■ 前払いが多くなる主な理由\n・基礎控除が増えたのに、毎月の天引きにはまだ入っていない(2026年は毎月の天引きが改正前の58万円で計算され、12月に最大104万円で計算し直し)\n・生命保険料・地震保険料・iDeCoなどの控除は、毎月の天引きには入らず年末にまとめて反映される\n・賞与から引かれる所得税は前の月の給与をもとにした率で決まり、残業が多い月の後などは多めになりやすい' +
    mine + '\n\n■ 戻ったお金は年収に入る?\n戻ったお金は給料が増えたわけではないので、年収(額面)には入りません。12月の手取りだけが増えます。';
}

/** 前払いした所得税と正しい税額をくらべる図。精算が済んでいれば自分の数字、まだなら例 */
export function refundDiagram(f) {
  const own = f.isSettled && f.actualMonths === 12 && f.settledAdjustment > 0;
  const tax = own ? f.yearTax : 90000, back = own ? f.settledAdjustment : 50000, paid = tax + back;
  const W = 340, w = Math.max(90, Math.min(W - 100, tax / paid * W));
  return svg(360, 190, `
    <text class="s" x="350" y="14" text-anchor="end">${own ? `${f.year}年のあなたの数字` : '数字は例です'}</text>
    <text class="s" x="10" y="32">前払いした税金（毎月の給与・賞与から）</text>
    ${box(10, 40, W, 40, `${yen(paid)}円`)}
    <text class="s" x="10" y="106">1年分の正しい税額</text>
    <text class="s" x="350" y="106" text-anchor="end">多かった分が戻る</text>
    ${box(10, 114, w, 40, `${yen(tax)}円`, '', 'acc')}
    ${box(10 + w, 114, W - w, 40, `${yen(back)}円`, '', 'ded2')}
    <text class="s" x="10" y="176">12月の年末調整で計算し直し</text>`, '年末調整で税金が戻る図').replace('class="dg-wrap"', 'class="dg-wrap dg-small"');
}

/** 控除とは: 給与収入 → 給与所得 → 課税所得 → 所得税 の滝グラフ */
export function deductionWaterfall(t, hasData) {
  if (!hasData) t = { salaryRevenue: 4000000, salaryIncome: 2760000, socialDeduction: 600000, basicDeduction: incomeTaxBasicDeduction(2760000), spouseDeduction: 0, dependentDeduction: 0 };
  const rev = Math.max(1, t.salaryRevenue);
  const x0 = 150, W = 470, k = W / rev;
  const empDed = t.salaryRevenue - t.salaryIncome;
  const other = t.spouseDeduction + t.dependentDeduction + (t.lifeDeduction || 0);
  const taxable = Math.max(0, t.salaryIncome - t.socialDeduction - t.basicDeduction - other);
  const tax = incomeTaxOf(taxable);
  const seg = (x, y, w, title, sub, cls) => w <= 0 ? '' : w >= 64 ? box(x, y, w, 46, title, sub, cls)
    : `<rect class="bx ${cls}" x="${x}" y="${y}" width="${w}" height="46" rx="6"/>`;
  const rowLabel = (y, a, b) => `<text class="t" x="10" y="${y + 20}">${a}</text><text class="s" x="10" y="${y + 38}">${b}</text>`;
  let x = x0;
  const w1 = empDed * k, w2 = t.salaryIncome * k;
  const ws = t.socialDeduction * k, wb = t.basicDeduction * k, wo = other * k, wt = taxable * k;
  const x2 = x0 + w1;
  let row3 = '', cx = x2;
  for (const [w, title, sub, cls] of [[ws, ws >= 84 ? '社会保険料' : '社保', man(t.socialDeduction), 'ded'], [wb, '基礎控除', man(t.basicDeduction), 'ded2'], [wo, '扶養など', man(other), 'ded'], [wt, '課税所得', man(taxable), 'acc']]) {
    row3 += seg(cx, 150, w, title, sub, cls); cx += w;
  }
  const small = [[ws, `社会保険料 ${man(t.socialDeduction)}`], [wb, `基礎控除 ${man(t.basicDeduction)}`], [wo, `扶養など ${man(other)}`]].filter(([w, s]) => w > 0 && w < 64).map(([, s]) => s);
  const body = `
    ${rowLabel(10, '① 給与収入', '額面の1年分')}
    ${box(x0, 10, W, 46, '給与収入', man(t.salaryRevenue))}
    ${rowLabel(80, '② 給与所得', '会社員の経費の代わり')}
    ${seg(x0, 80, w1, '給与所得控除', man(empDed), 'ded')}${seg(x2, 80, w2, '給与所得', man(t.salaryIncome), 'acc')}
    <line class="guide" x1="${x2}" y1="56" x2="${x2}" y2="80"/>
    ${rowLabel(150, '③ 課税所得', '人それぞれの控除')}
    ${row3}
    <line class="guide" x1="${x2}" y1="126" x2="${x2}" y2="150"/><line class="guide" x1="${x0 + W}" y1="126" x2="${x0 + W}" y2="150"/>
    ${small.length ? `<text class="s" x="${x2}" y="214">※細い部分: ${small.join('・')}</text>` : ''}
    ${rowLabel(226, '④ 所得税', '課税所得 × 税率')}
    ${box(x0, 226, 300, 46, `${man(taxable)} × ${marginalRate(taxable) <= 5.2 ? '5%' : '税率'}（＋復興税）`, '')}
    <text class="t" x="${x0 + 316}" y="${226 + 29}">＝ 所得税 ${yen(tax)}円</text>
    <text class="s" x="10" y="300">${hasData ? 'あなたの今年の見込み（給与明細から）' : '例: 年収400万円・独身の場合（給与明細を取り込むとあなたの数字になります）'}。色の濃い部分にだけ税金がかかる</text>`;
  return svg(640, 312, body, '控除で税金がかかる金額が決まる流れの図');
}

/** 基礎控除の段と上乗せ(あなたの段を強調) */
export function basicTiers(t, hasData) {
  const total = hasData ? t.totalIncome : -1;
  const x0 = 170, k = 380 / 1040000;
  const wMain = BASIC_MAIN * k;
  let rows = '';
  BASIC_TIERS.forEach(([limit, amount, label], i) => {
    const lower = i === 0 ? 0 : BASIC_TIERS[i - 1][0];
    const mine = total >= 0 && total > lower && total <= limit;
    const y = 44 + i * 58;
    const extra = Math.max(0, amount - BASIC_MAIN);
    rows += `<text class="t" x="10" y="${y + 18}">${label}</text>`;
    if (mine) rows += `<text class="s me" x="10" y="${y + 36}">あなた（約${man(total)}）</text>`;
    if (amount >= BASIC_MAIN) {
      rows += `<rect class="bx ${mine ? 'mine' : ''}" x="${x0}" y="${y}" width="${wMain}" height="40" rx="6"/><text class="s" x="${x0 + wMain / 2}" y="${y + 25}" text-anchor="middle">本則 62万</text>`;
      if (extra > 0) rows += `<rect class="bx acc" x="${x0 + wMain + 2}" y="${y}" width="${extra * k}" height="40" rx="6"/>` +
        (extra * k > 50 ? `<text class="t" x="${x0 + wMain + 2 + extra * k / 2}" y="${y + 25}" text-anchor="middle">+${man(extra)}</text>` : '');
      rows += `<text class="t" x="${x0 + wMain + extra * k + 12}" y="${y + 25}">${man(amount)}${extra > 0 && extra * k <= 50 ? `（+${man(extra)}）` : extra === 0 ? '（上乗せなし）' : ''}</text>`;
    } else {
      rows += `<rect class="bx note" x="${x0}" y="${y}" width="${amount * k}" height="40" rx="6"/><text class="s" x="${x0 + amount * k / 2}" y="${y + 25}" text-anchor="middle">48万→0</text>` +
        `<text class="t" x="${x0 + amount * k + 12}" y="${y + 25}">段階的に減ってゼロへ</text>`;
    }
  });
  const body = `
    <rect class="bx" x="${x0}" y="8" width="14" height="14" rx="3"/><text class="s" x="${x0 + 20}" y="20">本則（みんな同じ）</text>
    <rect class="bx acc" x="${x0 + 150}" y="8" width="14" height="14" rx="3"/><text class="s" x="${x0 + 170}" y="20">上乗せ（令和8・9年分の特例）</text>
    ${rows}
    <text class="s" x="10" y="292">左の金額は「合計所得」（給与だけなら給与所得＝年収から給与所得控除を引いた額）</text>`;
  return svg(640, 304, body, '令和8年分の基礎控除の段の図');
}

export function deductionTexts(t, hasData, year) {
  const rate = hasData ? marginalRate(Math.max(0, t.taxableIncome)) : 5.105;
  const per10k = Math.round(10000 * rate / 100);
  const what = '■ 控除とは\n税金を計算する前に、収入から差し引いてよい金額のことです。差し引いた残り(課税所得)にだけ税率がかかるので、控除が増えるほど税金は減ります。\n\n' +
    '■ 2段階で差し引く\n① 給与所得控除 … 会社員の必要経費の代わり。年収で自動的に決まり、手続きはいりません。\n' +
    '② 所得控除 … 人それぞれの事情で差し引くもの。\n・基礎控除 … 全員(下の図)\n・社会保険料控除 … 給与から引かれた健康保険・厚生年金・雇用保険など全額\n・配偶者控除・扶養控除 … 家族を養っている人\n・生命保険料・地震保険料・iDeCo … 年末調整で書類を出す\n・医療費控除・寄附金控除(ふるさと納税) … 確定申告で\n\n' +
    '■ 税額控除はもっと強い\n住宅ローン控除などの「税額控除」は、税金そのものから直接引きます。所得控除10万円より、税額控除10万円の方がずっと大きく効きます。\n\n' +
    `■ あなたの目安\n${hasData ? '' : '(給与明細を取り込むとあなたの数字になります)'}所得控除が1万円増えると、所得税は約${yen(per10k)}円(税率${rate.toFixed(2)}%)、翌年の住民税は約1,000円(10%)減ります。`;
  let mine = '';
  if (hasData) {
    const b = basicBoost(t);
    mine = `■ あなたの${year}年の場合\n合計所得 約${man(t.totalIncome)}円 → 基礎控除 ${yen(b.basic)}円` +
      (b.extra > 0 ? `(本則62万円 ＋ 上乗せ${man(b.extra)}円)\n上乗せが無ければ所得税は約${yen(b.withoutBoost)}円。上乗せで約${yen(b.saved)}円減ります。` : '(上乗せなし)') + '\n\n';
  }
  const boost = '■ 基礎控除の上乗せとは\n物価高への対策として、令和7年・8年の税制改正で基礎控除が引き上げられました。誰でも受けられる本則62万円に、合計所得が少ない人ほど大きい「上乗せ(特例)」が付きます。令和8・9年分は、合計所得489万円以下(年収でおよそ665万円以下)なら合計104万円です。\n\n' +
    mine +
    '■ 年末調整で戻ってくる理由\n上乗せ分は、毎月の給与から引かれる所得税(源泉徴収)には入っていません。12月の年末調整で1年分を計算し直すときにまとめて反映されるので、その分が還付として戻ってきます。手続きはいつもの「基礎控除申告書」を出すだけです。\n\n' +
    '■ 注意\n・上乗せは令和8・9年分だけの特例で、令和10年分以降は縮小される予定です。\n・住民税の基礎控除(43万円)は変わりません。住民税は上乗せで減りません。';
  return { what, boost };
}
