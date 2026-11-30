// 給与明細・請求書・領収書の読み取り（Windows版 PaySlipParser / SideDocumentParser の移植）
// ここは文字と座標（または行）だけを扱う純粋な処理。PDF から文字を取り出すのは pdfread.js。
import { newSlip, slipDeduction, slipNetPay } from './calc.js';

const yen = v => Math.round(v).toLocaleString('ja-JP');
const pad2 = n => String(n).padStart(2, '0');
const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
export const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

/** 「令和08年」「平成31年」を西暦の「2026年」「2019年」に置き換える */
export function toSeireki(s) {
  return String(s).replace(/(令和|平成)\s*(元|\d{1,2})\s*年/g, (_, era, n) => `${(era === '令和' ? 2018 : 1988) + (n === '元' ? 1 : Number(n))}年`);
}

// ================= 給与明細 =================

const COMPANY_RE = /(株式会社|有限会社|合同会社)[^\s　]{1,20}|[^\s　]{1,20}(株式会社|有限会社|合同会社)|[^\s　]{1,20}[（(]株[)）]/;
const AMOUNT_RE = /^[-△▲]?\d[\d,]*$/;
// 「2026（令和08）年」のように和暦が併記されていても読めるよう、年の手前の括弧書きは読み飛ばす
const PAY_DATE_RE = /支給日\s*[：:]?\s*(?<y>\d{4})\s*([（(][^）)]*[）)])?\s*年\s*(?<m>\d{1,2})\s*月\s*(?<d>\d{1,2})\s*日/;
const FILE_DATE_RE = /(?<y>\d{4})年(?<m>\d{1,2})月(?<d>\d{1,2})日支給/;
const MONTH_RE = /(?<y>\d{4})\s*([（(][^）)]*[）)])?\s*年\s*(?<m>\d{1,2})\s*月分/;

const TIME_RE = /^\d{1,3}(:\d{2}|\.\d{1,2})$/;
const isAmount = s => AMOUNT_RE.test(s);
/** 「46:09」→46.15、「1.62」→1.62(時間) */
function parseHours(s) {
  const p = s.split(':');
  return p.length === 2 ? Math.round((Number(p[0]) + Number(p[1]) / 60) * 1e4) / 1e4 : Number(s);
}
function parseAmount(s) {
  const negative = /^[-△▲]/.test(s);
  const v = Number(s.replace(/\D/g, ''));
  return negative ? -v : v;
}
function matchDate(m) {
  if (!m) return null;
  const y = Number(m.groups.y), mo = Number(m.groups.m), d = m.groups.d ? Number(m.groups.d) : 1;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${pad2(mo)}-${pad2(Math.min(d, daysInMonth(y, mo)))}`;
}

function addDeduction(s, name, amount) {
  if (name.includes('介護')) s.care += amount;
  else if (name.includes('健康保険')) s.health += amount;
  else if (['子ども', '子育て', '支援金'].some(k => name.includes(k))) s.childSupport += amount;
  else if (name.includes('厚生年金')) s.pension += amount;
  else if (name.includes('雇用保険')) s.employment += amount;
  // 年末調整の過不足(マイナスなら還付)は所得税の精算なので所得税に含める
  else if (['所得税', '年調', '年末調整'].some(k => name.includes(k))) s.incomeTax += amount;
  else if (['住民税', '市民税', '町民税', '村民税'].some(k => name.includes(k))) s.residentTax += amount;
  else s.otherDeduction += amount;
}
const isDeductionName = name => ['保険', '年金', '支援金', '所得税', '住民税', '市民税'].some(k => name.includes(k));

function header(words, text) {
  return words.find(w => w.text === text)
    || words.find(w => w.text.startsWith(text) && w.text.length <= text.length + 2 && !w.text.includes('合計'))
    || null;
}

/**
 * 文字選択できるPDFの給与明細を読み取る。
 * words: [{ text, x(左), y(下からの高さ), right }]。
 * 「勤怠/支給/控除/当月支払」の見出しで列を判定し、項目名と同じ行にある金額を対応付ける。
 */
export function parsePaySlip(words, sourceFile = '') {
  const result = { slip: newSlip({ sourceFile }), warnings: [], employer: '' };
  const slip = result.slip;
  if (!words.length) throw new Error('PDFから文字を読み取れませんでした。スキャン画像のPDFには対応していません(手入力してください)。');
  words = words.map(w => ({ ...w, center: (w.x + w.right) / 2 }));

  // 和暦(令和08年 など)は西暦にそろえてから日付を読む
  const allText = toSeireki([...words].sort((a, b) => Math.round(b.y) - Math.round(a.y) || a.x - b.x).map(w => w.text).join(' '));
  const company = allText.match(COMPANY_RE);
  if (company) result.employer = company[0];

  // ---- 支給日・種別 ----
  slip.kind = allText.includes('賞与') ? '賞与' : '給与';
  const date = matchDate(allText.match(PAY_DATE_RE)) ?? matchDate(toSeireki(sourceFile).match(FILE_DATE_RE)) ?? matchDate(allText.match(MONTH_RE));
  if (!date) result.warnings.push('支給日を読み取れませんでした。');
  slip.payDate = date ?? todayYmd();

  // ---- 列の判定 ----
  // 見出しは列の中央、項目名は列の左端にそろっている。見出しの下にある項目名の左端を列の開始位置とする。
  const payHeader = header(words, '支給');
  const deductHeader = header(words, '控除');
  const headers = [header(words, '勤怠'), payHeader, deductHeader, header(words, '当月')].filter(Boolean).sort((a, b) => a.center - b.center);
  const columnStarts = headers.map((hd, i) => {
    const from = i === 0 ? -Infinity : headers[i - 1].center, to = hd.center;
    // 勤怠欄の数値(160:00・20.0 など)は項目名ではないので列の開始位置に使わない
    const inTable = words.filter(w => !isAmount(w.text) && !TIME_RE.test(w.text) && w.y < hd.y - 2 && w.x > from && w.x <= to);
    return inTable.length ? Math.min(...inTable.map(w => w.x)) : (from === -Infinity ? 0 : from);
  });
  const hasColumns = headers.length >= 2;
  const column = x => { let col = 0; columnStarts.forEach((st, i) => { if (x + 8 >= st) col = i; }); return col; };
  const payCol = payHeader ? headers.indexOf(payHeader) : null;
  const deductCol = deductHeader ? headers.indexOf(deductHeader) : null;

  // ---- 金額と項目名の対応付け ----
  const labels = words.filter(w => !isAmount(w.text));
  let payTotal = null, deductTotal = null, netTotal = null;
  for (const value of words.filter(w => isAmount(w.text))) {
    const label = labels
      .filter(l => l.x < value.x && Math.abs(l.y - value.y) <= 8 && (!hasColumns || column(l.x) === column(value.x)))
      .sort((a, b) => Math.abs(a.y - value.y) - Math.abs(b.y - value.y) || b.x - a.x)[0];
    if (!label) continue;
    let name = label.text;
    // 「固定残業超過分手」「当」のように折り返した項目名は、すぐ上の行とつなげる
    if (name.length <= 2 && !['計', '合計'].includes(name.trim())) {
      const above = labels.filter(l => l.y > label.y && l.y - label.y <= 18 && Math.abs(l.x - label.x) <= 4).sort((a, b) => a.y - b.y)[0];
      if (above && !words.some(w => isAmount(w.text) && Math.abs(w.y - above.y) <= 4 && w.x > above.x && (!hasColumns || column(w.x) === column(above.x))))
        name = above.text + name;
    }
    const amount = parseAmount(value.text);

    if (name.includes('差引支給') || name.includes('振込支給')) { netTotal ??= amount; continue; }
    if (name.includes('支給合計') || name.includes('総支給')) { payTotal = amount; continue; }
    if (name.includes('控除合計') || name.includes('控除計')) { deductTotal = amount; continue; }

    const isDeduction = hasColumns && deductCol !== null ? column(value.x) === deductCol : isDeductionName(name);
    // 「合計」だけの行は、その列(支給 or 控除)の合計。明細項目として足すと二重に数えてしまう
    if (['合計', '計', '総額'].includes(name.trim())) {
      if (isDeduction) deductTotal = amount; else payTotal = amount;
      continue;
    }
    const isPay = hasColumns && payCol !== null ? column(value.x) === payCol : !isDeduction;
    if (!isDeduction && !isPay) continue;

    slip.items.push({ name, amount, isDeduction });
    if (isDeduction) addDeduction(slip, name, amount);
    else if (['立替', '経費精算', '立て替え'].some(k => name.includes(k))) slip.expense += amount;
    else if (name.includes('非課') || name.includes('通勤')) slip.nonTaxable += amount;
  }

  // ---- 勤怠欄の時間(「46:09」や「1.62」)。項目名に「時間」が入るものだけ ----
  const timeCol = headers.findIndex(hd => hd.text.startsWith('勤怠'));
  for (const value of words.filter(w => TIME_RE.test(w.text))) {
    if (hasColumns && timeCol >= 0 && column(value.x) !== timeCol) continue;
    const label = labels
      .filter(l => l.x < value.x && Math.abs(l.y - value.y) <= 8 && !TIME_RE.test(l.text) && (!hasColumns || column(l.x) === column(value.x)))
      .sort((a, b) => Math.abs(a.y - value.y) - Math.abs(b.y - value.y) || b.x - a.x)[0];
    if (!label || !label.text.includes('時間')) continue;
    slip.times.push({ name: label.text, hours: parseHours(value.text) });
  }

  const paySum = slip.items.filter(i => !i.isDeduction).reduce((a, i) => a + i.amount, 0);
  slip.payTotal = payTotal ?? paySum;
  if (payTotal !== null && paySum !== payTotal)
    result.warnings.push(`支給項目の合計(${yen(paySum)})が支給合計(${yen(payTotal)})と一致しません。`);
  if (deductTotal !== null && deductTotal !== slipDeduction(slip)) {
    // 読み取れなかった控除はその他控除に寄せて合計を合わせる
    result.warnings.push(`控除項目の合計(${yen(slipDeduction(slip))})が控除合計(${yen(deductTotal)})と一致しないため、差額をその他控除にしました。`);
    slip.otherDeduction += deductTotal - slipDeduction(slip);
  }
  if (netTotal !== null && netTotal !== slipNetPay(slip))
    result.warnings.push(`差引支給額(${yen(netTotal)})と計算上の振込額(${yen(slipNetPay(slip))})が一致しません。`);
  if (slip.payTotal === 0) result.warnings.push('支給額を読み取れませんでした。');
  return result;
}

/** 給与明細らしい文字か(支給と控除の両方がある)。副業の取り込みで領収書と見分けるのに使う。 */
export const looksLikePaySlip = text => text.includes('支給') && text.includes('控除');

// ================= 請求書・領収書 =================

const DATE_RE = /(?<y>\d{4}|\d{2})\s*[/\-.年]\s*(?<m>\d{1,2})\s*[/\-.月]\s*(?<d>\d{1,2})/;
// 金額: カンマ区切り、または ¥/円 付き(日付や電話番号を拾わないため裸の数字は対象外)
const MONEY_RE = /[¥￥\\]?\s*\d{1,3}(,\d{3})+(?!\d)|[¥￥\\]\s*\d+|\d+\s*円/g;
const YEN_RE = /[¥￥\\]\s*[\d,]+|[\d,]+\s*円/g;
const ADDRESSEE_RE = /^\s*(?<name>.+?)\s*御中/;

export function parseDocDate(s) {
  const m = String(s).match(DATE_RE);
  if (!m) return null;
  let y = Number(m.groups.y);
  const mo = Number(m.groups.m), d = Number(m.groups.d);
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}
function parseMoney(s) {
  const t = s.replace(/[,¥￥円\\-]/g, '').trim();
  return /^\d+(\.\d+)?$/.test(t) ? Math.floor(Number(t)) : 0;
}
const moneyIn = (line, re = MONEY_RE) => [...line.matchAll(re)].map(m => parseMoney(m[0]));
const max0 = list => list.length ? Math.max(...list) : 0;
const trim40 = s => s.length > 40 ? s.slice(0, 40) : s;

/** 自分が出した請求書(宛先に「御中」)なら売上、領収書や自分宛て(「様」)の請求書なら経費と推定する */
export function guessKind(lines) {
  const all = lines.join('\n');
  const invoiceWord = /請求書|御請求|ご請求|invoice/i.test(all);
  const receiptWord = /領収|レシート|receipt/i.test(all);
  if (receiptWord && !invoiceWord) return '領収書';
  if (invoiceWord && all.includes('御中')) return '請求書';
  if (invoiceWord && !all.includes('様')) return '請求書';
  return '領収書';
}

/**
 * 副業の請求書(自分が出した売上)・領収書(経費)のテキスト行を読み取る。
 * 書式がまちまちなので推定にとどめ、結果は必ず確認画面で直してもらう。
 */
export function parseSideDocument(rawLines, source = '') {
  // 全角の数字・記号(２６年、￥１，０００－ など)を半角にそろえ、空白を詰める
  const lines = rawLines.map(l => String(l).normalize('NFKC').replace(/\s+/g, ' ').trim()).filter(l => l);
  const r = { kind: guessKind(lines), invoice: { date: '', client: '', revenue: 0, withheldTax: 0, source }, expense: { date: '', description: '', amount: 0, source }, warnings: [] };
  const all = lines.join('\n');

  // ---- 日付 ----
  const labeled = lines.filter(l => /請求日|発行日|領収日|日付|Date/i.test(l)).map(parseDocDate).find(Boolean);
  const date = labeled ?? lines.map(parseDocDate).find(Boolean);
  if (!date) r.warnings.push('日付を読み取れませんでした。');
  r.invoice.date = r.expense.date = date ?? todayYmd();

  // ---- 相手先 ---- 請求書は「〇〇 御中」の宛先、領収書は発行元の会社名
  const addressee = lines.map(l => l.match(ADDRESSEE_RE)).find(Boolean)?.groups.name.trim();
  const company = lines.map(l => l.match(COMPANY_RE)).find(Boolean)?.[0];
  const firstLine = lines.find(l => !/領収|レシート|receipt|invoice|請求書/i.test(l) && l.trim().length > 1) ?? '';
  r.invoice.client = trim40(addressee ?? company ?? '');
  r.expense.description = trim40(company ?? firstLine);
  // 交通系の領収書は内容がわかるよう費目を頭に付ける
  for (const item of ['駐車料金', '駐車場', 'タクシー', '乗車料金', '運賃']) {
    if (lines.some(l => l.includes(item)) && !r.expense.description.includes(item)) {
      r.expense.description = trim40(`${item} ${r.expense.description}`.trim());
      break;
    }
  }

  // ---- 金額 ----
  const labeledMax = (...labels) => max0(lines.filter(l => labels.some(x => l.includes(x)) && !l.includes('源泉')).flatMap(l => moneyIn(l)));
  // 源泉徴収税額(報酬から差し引かれる額)
  const withheld = max0(lines.filter(l => l.includes('源泉')).flatMap(l => moneyIn(l)));
  // 請求金額(振込してもらう額。源泉徴収がある請求書では源泉を引いた後の額)
  const billed = labeledMax('ご請求金額', '御請求金額', '請求金額', 'お支払金額');
  // 源泉前の合計(税込)
  let gross = labeledMax('税込', '合計', '総額', 'Total', 'TOTAL');
  if (gross === 0 && billed === 0) gross = max0(lines.flatMap(l => moneyIn(l, YEN_RE)));

  let revenue = withheld > 0 && billed > 0 && (gross === 0 || gross === billed)
    ? billed + withheld                  // 請求金額が源泉控除後の額
    : Math.max(gross, billed);
  r.invoice.revenue = revenue;
  r.invoice.withheldTax = withheld;
  r.expense.amount = Math.max(gross, billed);

  // ETC利用証明書: 1枚に複数回の通行が並ぶので「通行料金」(割引後)を合計する
  const tolls = lines.filter(l => l.includes('通行料金')).flatMap(l => moneyIn(l));
  if (tolls.length) {
    r.kind = '領収書';
    r.expense.amount = tolls.reduce((a, b) => a + b, 0);
    r.expense.description = `高速道路 通行料金(ETC ${tolls.length}件)`;
    revenue = r.expense.amount;
  }

  if (revenue === 0) r.warnings.push('金額を読み取れませんでした。');
  if (r.kind === '請求書' && withheld === 0 && all.includes('源泉')) r.warnings.push('源泉徴収の記載がありますが金額を読み取れませんでした。');
  return r;
}

/** 文字認識の結果は日本語が1文字ずつ空白で区切られるので、英字どうしの間以外は詰める */
export function joinOcrWords(line) {
  const tokens = String(line).trim().split(/\s+/).filter(Boolean);
  let out = '';
  for (const t of tokens) {
    if (out && /[A-Za-z]$/.test(out) && /^[A-Za-z]/.test(t)) out += ' ';
    out += t;
  }
  return out;
}

/** 領収書らしい語句・金額・日付がいくつ読めたか(画像の向きの判定用) */
export function ocrScore(lines) {
  const all = lines.join('\n').normalize('NFKC');
  return (all.match(/領収|金額|料金|合計|小計|税込|消費税|\d+円|[¥]\s*\d|\d{1,3}(,\d{3})+|\d{2,4}[年/.]\d{1,2}[月/.]\d{1,2}/g) || []).length;
}
