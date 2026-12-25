import {
  APP_VERSION, state, load, save, saveSync, appData, putSlip, putInvoice, putExpense, removeRecords, setProfile, setRates, setYear, yearsList,
  findSlipByKey, findInvoiceByKey, findExpenseByKey, detectJson, importWindowsData, importWindowsRates, exportWindowsData, exportWindowsRates,
  exportBackup, importBackup,
} from './data.js';
import {
  DEFAULT_RATES, SLIP_FIELDS, SIDE_KINDS, THRESHOLD, calculate, forecast, taxReturnEstimate, derivedSideIncomes, sideSocialOf, yearData,
  slipsOf, sideSlipsOf, sideInvoicesOf, sideExpensesOf, newSlip, slipGross, slipTaxable, slipSocial, slipDeduction, slipNetPay, slipTakeHome,
  slipTitle, invoicePayment, mfGross, mfTakeHome, paySocial, payGross, payDeduction, payNet, sideJobReturnFlow, yearEndFlow, eTaxFlow, timeline,
  filingPeriod, mdOf, slashDate, jpDate, yearOf, commuteCompare, commuteMonthly, lifeInsuranceDeduction, lifeIsEmpty, EMPTY_LIFE, overtimePay, overtimePayTotal, pureGross, pureTakeHome, overtimeHours, nightHours, holidayHours, hm,
} from './calc.js';
import { parsePaySlip, parseSideDocument, looksLikePaySlip, todayYmd } from './parse.js';
import { readPdfText, readDocumentLines, isPdf, isImage } from './pdfread.js';
import { syncNow, scheduleSync, flushSync, onSyncChange, syncConfigured } from './sync.js';
import { syncLink, parseSyncLink, qrSvg, readQrFromFile, scanWithCamera, cameraAvailable } from './syncqr.js';
import { helpHtml } from './help.js';
import { deductionWaterfall, basicTiers, deductionTexts, refundText, refundDiagram } from './deduction.js';

const $main = document.getElementById('main');
const $sheet = document.getElementById('sheet');
const ui = { view: 'home', year: new Date().getFullYear(), sideTab: 'slips', bar: -1 };
try { Object.assign(ui, JSON.parse(sessionStorage.getItem('aic.ui') || '{}')); } catch {}
const saveUi = () => { try { sessionStorage.setItem('aic.ui', JSON.stringify({ view: ui.view, year: ui.year, sideTab: ui.sideTab })); } catch {} };

// ---------- 共通 ----------
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name, extra = '') => `<i class="ti ${name}" aria-hidden="true" ${extra}></i>`;
const yen = v => Math.round(v || 0).toLocaleString('ja-JP');
const yenU = v => `${yen(v)} 円`;
const man = v => `${(v / 10000).toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万`;
const signed = v => v >= 0 ? `+${yen(v)}` : yen(v);
function parseYen(s) {
  const t = String(s ?? '').normalize('NFKC').replace(/[,\s円¥]/g, '').replace(/^[△▲]/, '-');
  if (t === '' || t === '-') return 0;
  const v = Number(t);
  return Number.isFinite(v) ? Math.round(v) : NaN;
}

function toast(msg, ms = 2400) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}
function busy(text) {
  let el = document.getElementById('busy');
  if (!text) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'busy'; el.className = 'busy'; document.body.appendChild(el); }
  el.innerHTML = `${icon('ti-loader-2 spin')}<span>${h(text)}</span>`;
}

function go(view) {
  ui.view = view; ui.bar = -1;
  saveUi(); render(); window.scrollTo(0, 0);
}
document.getElementById('nav').addEventListener('click', e => {
  const b = e.target.closest('button[data-view]');
  if (b) go(b.dataset.view);
});
function changed() { render(); scheduleSync(); }

// ---------- シート(ダイアログ) ----------
// html を表示し、setup(el, done) で配線する。done(value) で閉じて Promise が value で解決する
function sheet(html, setup = () => {}) {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-wrap';
    wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    let closed = false;
    const done = v => { if (closed) return; closed = true; wrap.remove(); if (!document.querySelector('.sheet-wrap')) document.body.classList.remove('no-scroll'); resolve(v); };
    wrap.addEventListener('click', e => { if (e.target === wrap) done(undefined); if (e.target.closest('[data-cancel]')) done(undefined); });
    document.body.appendChild(wrap);
    document.body.classList.add('no-scroll');
    setup(wrap.querySelector('.sheet'), done);
  });
}
/** ボタンで選ぶ確認ダイアログ。buttons: [{ label, value, cls }] */
function choose(title, message, buttons) {
  return sheet(`<h2>${h(title)}</h2><div class="msg">${h(message)}</div>
    <div class="btn-col">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${h(b.label)}</button>`).join('')}</div>`,
  (el, done) => el.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => done(buttons[b.dataset.i].value))));
}
const confirmBox = (title, message, ok = 'OK', cls = 'primary') => choose(title, message, [{ label: ok, value: true, cls }, { label: 'キャンセル', value: false }]);
const alertBox = (title, message) => choose(title, message, [{ label: 'OK', value: true, cls: 'primary' }]);

function pickFiles(accept, multiple = true) {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.multiple = multiple;
    inp.style.display = 'none';
    inp.addEventListener('change', () => { resolve([...inp.files]); inp.remove(); });
    document.body.appendChild(inp);
    inp.click();
  });
}
function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ---------- 計算(画面ごとに使う) ----------
function compute() {
  const d = appData();
  const year = ui.year;
  const f = forecast(d, year, d.rates);
  const manual = yearData(d, year).sideIncomes;
  const derived = derivedSideIncomes(d, year);
  const est = taxReturnEstimate(f, [...manual, ...derived], d.profile, d.rates, sideSocialOf(d, year));
  return { d, year, f, manual, derived, est };
}

// ---------- 上部 ----------
function syncPill() {
  const s = state.sync;
  if (!syncConfigured()) return `<button class="sync-pill" data-act="to-settings">${icon('ti-cloud-off')}端末のみ</button>`;
  const map = {
    ok: ['ok', 'ti-cloud-check', '同期済み'], syncing: ['', 'ti-refresh', '同期中…'], pending: ['', 'ti-cloud-upload', '未同期'],
    error: ['error', 'ti-cloud-x', '同期エラー'], off: ['', 'ti-cloud', '同期'],
  };
  const [cls, ic, label] = map[s.status] || map.off;
  return `<button class="sync-pill ${cls}" data-act="sync" title="${h(s.error)}">${icon(ic)}${label}</button>`;
}
function topbar(title, withYear = true) {
  const years = yearsList(ui.year);
  return `<div class="topbar"><h1>${h(title)}</h1><div class="topbar-r">
    ${withYear ? `<label class="year-sel"><span class="sr">対象年</span><select data-year>${years.map(y => `<option value="${y}" ${y === ui.year ? 'selected' : ''}>${y}年</option>`).join('')}</select></label>` : ''}
    ${syncPill()}</div></div>`;
}

// ================= ホーム(ダッシュボード) =================
const SEGS = [
  ['手取り', 'takehome', m => mfTakeHome(m)], ['社会保険', 'social', m => m.social], ['所得税', 'incometax', m => m.incomeTax],
  ['住民税', 'resident', m => m.residentTax], ['その他控除', 'other', m => m.other],
];
function niceStep(raw) {
  if (raw <= 0) return 10000;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const f of [1, 2, 2.5, 5, 10]) if (raw <= f * mag) return f * mag;
  return 10 * mag;
}
function barChart(bars) {
  const W = 420, H = 230, L = 34, R = W - 4, T = 22, B = H - 22;
  const max = Math.max(1, ...bars.map(b => mfGross(b) + b.expense));
  const step = niceStep(max / 4), top = Math.ceil(max / step) * step;
  const Y = v => B - v / top * (B - T);
  const slot = (R - L) / bars.length, bw = Math.min(22, slot * 0.64);
  let s = `<svg class="chart bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="月別の額面と内訳">
    <defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--card)"/><line x1="0" y1="0" x2="0" y2="5" stroke="var(--c-expense)" stroke-width="2"/></pattern></defs>`;
  for (let v = 0; v <= top + 1e-6; v += step) {
    s += `<line x1="${L}" x2="${R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L - 4}" y="${Y(v) + 3}" text-anchor="end">${man(v).replace('.0万', '万')}</text>`;
  }
  bars.forEach((m, i) => {
    const x = L + slot * i + (slot - bw) / 2;
    let acc = 0;
    s += `<g class="bar ${m.isForecast ? 'fc' : ''} ${i === ui.bar ? 'sel' : ''}">`;
    for (const [, c, f] of SEGS) {
      const v = f(m);
      if (v <= 0) continue;
      s += `<rect x="${x}" y="${Y(acc + v)}" width="${bw}" height="${Y(acc) - Y(acc + v)}" fill="var(--c-${c})"/>`;
      acc += v;
    }
    if (m.expense > 0) s += `<rect x="${x}" y="${Y(acc + m.expense)}" width="${bw}" height="${Y(acc) - Y(acc + m.expense)}" fill="url(#hatch)" stroke="var(--c-expense)" stroke-dasharray="3 2"/>`;
    if (m.isForecast && acc > 0) s += `<rect x="${x}" y="${Y(acc)}" width="${bw}" height="${B - Y(acc)}" fill="none" stroke="var(--c-takehome)" stroke-dasharray="3 2" stroke-width="1"/>`;
    const topY = Y(acc + m.expense);
    if (mfGross(m) > 0) s += `<text x="${x + bw / 2}" y="${topY - 3}" text-anchor="middle" class="val">${(mfGross(m) / 10000).toFixed(1)}</text>`;
    const label = m.hasBonus && !m.label.startsWith('賞与') ? m.label.replace('月', '') + '★' : m.label.replace('月', '');
    s += `<text x="${x + bw / 2}" y="${B + 13}" text-anchor="middle" class="${m.isForecast ? 'dim' : 'lbl'}">${h(m.label.startsWith('賞与') ? '賞与' : label)}</text>`;
    s += `<rect class="hit" data-bar="${i}" x="${L + slot * i}" y="${T - 10}" width="${slot}" height="${B - T + 24}" fill="transparent"/></g>`;
  });
  s += `<line x1="${L}" x2="${R}" y1="${B}" y2="${B}" class="axis"/></svg>`;
  return s;
}
function barDetail(f) {
  const m = f.bars[ui.bar];
  if (!m) return `<div class="tiny bar-hint">${icon('ti-hand-finger')}棒をタップすると、その月の内訳を表示します（★=賞与のある月、薄い色=見込み）</div>`;
  const row = (l, v, cls = '') => `<div class="kv ${cls}"><span>${l}</span><b>${yenU(v)}</b></div>`;
  return `<div class="bar-detail"><div class="h-row"><b>${h(m.label)}${m.isForecast ? '（見込み）' : ''}</b><button class="link" data-bar="-1">${icon('ti-x')}閉じる</button></div>
    ${row('額面', mfGross(m), 'strong')}${m.nonTaxable ? row('うち非課税(通勤)', m.nonTaxable, 'sub') : ''}
    ${row('社会保険', m.social)}${row('所得税', m.incomeTax)}${row('住民税', m.residentTax)}${m.other ? row('その他控除', m.other) : ''}
    ${row('手取り', mfTakeHome(m), 'strong take')}${m.expense > 0 ? `<div class="tiny">立替経費 ${yenU(m.expense)} は除外</div>` : ''}</div>`;
}
function donut(segs, title, value) {
  const total = segs.reduce((a, s) => a + Math.max(0, s.value), 0);
  const r = 46, C = 2 * Math.PI * r;
  let off = 0, arcs = '';
  for (const s of segs) {
    if (s.value <= 0 || total <= 0) continue;
    const len = s.value / total * C;
    arcs += `<circle r="${r}" cx="60" cy="60" fill="none" stroke="var(--c-${s.c})" stroke-width="16" stroke-dasharray="${Math.max(0.1, len - 0.8)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"/>`;
    off += len;
  }
  if (!arcs) arcs = `<circle r="${r}" cx="60" cy="60" fill="none" stroke="var(--line)" stroke-width="16"/>`;
  return `<div class="donut-wrap"><svg class="donut" viewBox="0 0 120 120">${arcs}
    <text x="60" y="54" text-anchor="middle" class="d1">${h(title)}</text><text x="60" y="72" text-anchor="middle" class="d2">${h(value)}</text></svg>
    <div class="donut-legend">${segs.map(s => `<div><span class="dot" style="--c:var(--c-${s.c})"></span><span class="nm">${h(s.name)}</span>
      <b>${yen(s.value)}円</b><span class="pct">${total > 0 ? (s.value / total * 100).toFixed(1) : '0.0'}%</span></div>`).join('')}</div></div>`;
}
const legendHtml = () => `<div class="legend">${SEGS.map(([n, c]) => `<span style="--c:var(--c-${c})">${n}</span>`).join('')}<span class="hatch">立替経費(年収外)</span><span class="faded">薄い色=見込み</span></div>`;

/** ホームのカード。押すと data-jump の画面へ移動する */
function kpi(title, value, sub, c, jump, progress) {
  return `<button type="button" class="kpi" data-jump="${jump}" style="--c:var(--c-${c})"><span class="kt">${h(title)}</span><span class="kv2">${h(value)}</span><span class="ks">${h(sub)}</span>
    ${progress !== undefined ? `<span class="kbar"><span style="width:${Math.max(4, Math.min(100, progress * 100))}%"></span></span>` : ''}</button>`;
}

function renderHome() {
  const { f, year, d } = compute();
  let body;
  if (!f.hasData) {
    body = `<div class="card empty-card">${icon('ti-file-invoice')}
      <p><b>${year}年の給与明細がありません</b></p>
      <p class="muted">給与明細のPDFを取り込むと、年収・手取り・年末調整の見込みをグラフで表示します。</p>
      <div class="btn-row center"><button class="btn primary" data-act="import-slips">${icon('ti-file-import')}給与明細PDFを取り込む</button>
      <button class="btn" data-act="add-slip">${icon('ti-pencil-plus')}手入力で追加</button></div>
      <p class="tiny">Windows版で取り込んだデータは「設定 → Windows版のデータを取り込む」で移せます。</p></div>`;
  } else {
    // 年末調整が済んだら見込みは出さず、明細に載った実際の精算額を出す
    const adj = f.isSettled ? f.settledAdjustment : f.yearEndAdjustment;
    const adjSub = f.isSettled ? `${Number(f.settledDate.slice(5, 7))}月の明細で${adj >= 0 ? '還付' : '追加徴収'}済み`
      : adj >= 0 ? '還付の見込み(源泉徴収が年税額より多い)' : '追加徴収の見込み';
    body = `<div class="kpis5">
      ${kpi('年収見込み(額面)', man(mfGross(f.total)) + '円', `実績 ${yen(mfGross(f.actual))} 円 + 見込み ${yen(mfGross(f.total) - mfGross(f.actual))} 円`, 'header', 'slips')}
      ${kpi('手取り見込み', man(f.takeHome) + '円', `月平均 ${yen(Math.floor(f.takeHome / 12))} 円 (年税額ベース)`, 'takehome', 'slips')}
      ${kpi(f.isSettled ? '年末調整(精算済み)' : '年末調整の見込み', `${signed(adj)}円`, adjSub, adj >= 0 ? 'good' : 'bad', 'yearend')}
      ${kpi('明細の登録状況', `${f.actualMonths} / 12 か月`, f.actualMonths < 12 ? `残り${12 - f.actualMonths}か月は平均から見込み` : '1年分そろっています', 'takehome', 'slips', f.actualMonths / 12)}
      ${kpi('立替経費(年収から除外)', man(f.total.expense) + '円', '支給合計には含まれるが額面・手取りから除外', 'other', 'slips')}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-t">月別の額面と内訳</div>${barChart(f.bars)}${legendHtml()}<div data-bar-detail>${barDetail(f)}</div></div>
      <div class="card"><div class="card-t">年間見込みの内訳(額面)</div>${donut([
        { name: '手取り', value: f.takeHome, c: 'takehome' }, { name: '社会保険料', value: f.total.social, c: 'social' },
        { name: '所得税(年税額)', value: f.yearTax, c: 'incometax' }, { name: '住民税', value: f.total.residentTax, c: 'resident' },
        { name: 'その他控除', value: f.total.other, c: 'other' }], '額面', man(mfGross(f.total)) + '円')}
        <div class="tiny" style="margin-top:8px">${f.isSettled ? `所得税 ${yen(f.yearTax)} 円(年末調整 精算済み)` : `所得税の年税額 ${yen(f.tax.incomeTax)} 円 / 源泉徴収の見込み ${yen(f.total.incomeTax)} 円`}</div></div>
    </div>`;
  }
  $main.innerHTML = `${topbar('ダッシュボード')}
    <div class="quick"><button class="btn primary" data-act="import-slips">${icon('ti-file-import')}給与明細PDFを取り込む</button>
      <button class="btn" data-act="add-slip">${icon('ti-pencil-plus')}手入力</button></div>
    ${body}
    ${lifeCardHtml(year, yearData(d, year).life)}`;
}

/** 生命保険料(年間の支払額・新制度)の入力カード */
function lifeCardHtml(year, life) {
  const l = life || EMPTY_LIFE;
  const field = (name, label) => `<div class="field"><label>${label}</label>
    <div class="with-unit"><input name="${name}" inputmode="numeric" value="${l[name] ? yen(l[name]) : ''}" placeholder="0"><span>円</span></div></div>`;
  return `<div class="card" data-form="life"><div class="card-t">生命保険料(${year}年・1年間の支払額)</div>
    ${field('general', '一般の生命保険料(定期・終身・共済など)')}${field('medical', '介護医療保険料')}${field('pension', '個人年金保険料')}
    <div class="tiny" data-life-result>${lifeResultText(l)}</div>
    <div class="tiny">控除証明書や保険料控除申告書の「申告額」を入れてください。2012年以降の契約(新制度)として計算します。</div></div>`;
}
const lifeResultText = l => lifeIsEmpty(l) ? '未入力(生命保険料控除なし)'
  : `生命保険料控除: 所得税 ${yen(lifeInsuranceDeduction(l, false))} 円 / 住民税 ${yen(lifeInsuranceDeduction(l, true))} 円`;

// ================= 給与明細 =================
function slipCard(s, side = false) {
  return `<button class="slip ${s.kind === '賞与' ? 'bonus' : ''}" data-edit-slip="${h(s.id)}" data-side="${side ? 1 : ''}">
    <div class="slip-top"><span>${h(slashDate(s.payDate))} <span class="badge ${s.kind === '賞与' ? 'b-bonus' : ''}">${h(s.kind)}</span>${side ? ` <span class="badge">${h(s.employer)}</span>` : ''}</span>
      <b class="take">${side ? '課税 ' + yen(slipTaxable(s)) : '手取り ' + yen(slipTakeHome(s))}円</b></div>
    <div class="slip-sub">額面 ${yen(slipGross(s))} ・ 社保 ${yen(slipSocial(s))} ・ 所得税 ${yen(s.incomeTax)}${side ? '' : ` ・ 住民税 ${yen(s.residentTax)}`}${s.otherDeduction ? ` ・ 他 ${yen(s.otherDeduction)}` : ''}${s.expense ? ` ・ 立替 ${yen(s.expense)}(除外)` : ''}</div>
    ${s.sourceFile ? `<div class="slip-file">${icon('ti-file')}${h(s.sourceFile)}</div>` : ''}</button>`;
}
function renderSlips() {
  const { d, year } = compute();
  const list = slipsOf(d, year);
  const sum = f => list.reduce((a, s) => a + f(s), 0);
  $main.innerHTML = `${topbar('給与明細')}
    <div class="quick"><button class="btn primary" data-act="import-slips">${icon('ti-file-import')}PDFを取り込む</button>
      <button class="btn" data-act="add-slip">${icon('ti-pencil-plus')}手入力で追加</button></div>
    <div class="tiny" style="margin:-4px 2px 10px">文字が選べるPDFの明細に対応（iPhone は「ファイル」アプリから選択）。同じ支給日・種別の明細は上書きの確認が出ます。明細をタップすると確認・修正できます。</div>
    ${list.length ? `<div class="total-line">${year}年 実績合計　額面 <b>${yen(sum(slipGross))}</b> 円 ／ 手取り <b class="take">${yen(sum(slipTakeHome))}</b> 円${sum(s => s.expense) ? ` ／ 立替経費(除外) ${yen(sum(s => s.expense))} 円` : ''}（${list.length}件）</div>
      <div class="slip-list">${list.map(s => slipCard(s)).join('')}</div>
      ${overtimeHtml(year, list)}${commuteHtml(year, list, d.profile.commutes || [])}`
    : `<div class="empty">${icon('ti-receipt-off')}<p>${year}年の明細はまだありません</p></div>`}`;
}
/** 通勤手当の根拠(申請書)と、その年の明細との照合 */
function commuteHtml(year, list, commutes) {
  const signed = v => (v > 0 ? '+' : '') + yen(v);
  const recs = [...commutes].sort((a, b) => (a.since < b.since ? 1 : -1)).map(c => {
    const m = commuteMonthly(c);
    return `<div class="cm-rec"><div><b>申請 ${h(jpDate(c.since))}〜</b>　合計 <b>${yen(m)}</b> 円/月${c.previous ? `<span class="sub">(変更前 ${yen(c.previous)} 円から ${signed(m - c.previous)} 円)</span>` : ''}</div>
      <table class="t cm-t"><tbody>${(c.legs || []).map(l => `<tr><td>${h(l.mode)}</td><td class="l">${h(l.from)} ～ ${h(l.to)}</td><td>${yen(l.monthly)} 円</td></tr>`).join('')}</tbody></table>
      ${c.source ? `<div class="tiny">根拠書類: ${h(c.source)}</div>` : ''}</div>`;
  }).join('');
  const cmp = commuteCompare(list, commutes);
  const rows = cmp.map(r => `<li>${h(r.months)}　明細 <b>${yen(r.paid)}</b> 円　${r.applied === null ? '<span class="sub">(この時期の申請書なし)</span>'
    : r.paid === r.applied ? '<span class="ok">＝ 申請額と一致</span>' : `<span class="ng">申請額 ${yen(r.applied)} 円と ${signed(r.paid - r.applied)} 円の差</span>`}</li>`).join('');
  const diff = cmp.some(r => r.applied !== null && r.paid !== r.applied);
  return `<div class="card cm"><div class="card-t">通勤手当の根拠(申請書)</div>
    ${recs || '<p class="muted">通勤手当の申請書はまだ登録されていません。</p>'}
    ${rows ? `<div class="cm-cmp"><b>${year}年の明細との照合</b><ul>${rows}</ul>${diff ? '<div class="tiny">差がある月は、運賃改定や経路変更の可能性があります。新しい申請書があれば登録してください。</div>' : ''}</div>` : ''}
    <div class="tiny">電車・バスの通勤手当は月15万円まで非課税(所得税がかからない)。社会保険料と雇用保険料の計算には含まれます。</div></div>`;
}
/** 月別の残業代(超過・深夜・休日の積み上げ棒)と残業時間(折れ線・右目盛り)。Windows版 OvertimeChart と同じ */
function overtimeChart(list) {
  const W = 360, H = 240, L = 34, R = W - 28, T = 24, B = H - 38;
  const parts = [['超過残業代', 'extra', 'social'], ['深夜残業代', 'night', 'resident'], ['休日手当', 'holiday', 'incometax']];
  const maxPay = Math.max(0, ...list.map(overtimePayTotal));
  const payStep = niceStep(Math.max(maxPay, 10000) / 4), ticks = Math.max(1, Math.ceil(Math.max(maxPay, 1) / payStep));
  const payTop = payStep * ticks;
  const maxH = Math.max(0, ...list.map(overtimeHours));
  let hStep = maxH <= 20 ? 5 : maxH <= 40 ? 10 : maxH <= 80 ? 20 : 40;
  const hTop = Math.max(hStep * ticks, Math.ceil(maxH / hStep) * hStep); hStep = hTop / ticks;
  const Y = v => B - v / payTop * (B - T), YH = v => B - v / hTop * (B - T);
  const slot = (R - L) / Math.max(1, list.length), bw = Math.min(20, slot * 0.55);
  let x0 = 2, legend = '';
  for (const [name, , c] of parts) { legend += `<rect x="${x0}" y="4" width="8" height="8" fill="var(--c-${c})"/><text x="${x0 + 11}" y="11.5">${name}</text>`; x0 += 14 + name.length * 9 + 6; }
  legend += `<line x1="${x0}" x2="${x0 + 14}" y1="8" y2="8" stroke="var(--c-header)" stroke-width="2"/><circle cx="${x0 + 7}" cy="8" r="3" fill="var(--c-header)"/><text x="${x0 + 18}" y="11.5">残業時間(右の目盛り)</text>`;
  let g = '';
  for (let i = 0; i <= ticks; i++) {
    const y = Y(payStep * i);
    g += `<line x1="${L}" x2="${R}" y1="${y}" y2="${y}" class="grid"/><text x="${L - 4}" y="${y + 3}" text-anchor="end">${man(payStep * i)}</text>
      <text x="${R + 4}" y="${y + 3}" class="hr">${+(hStep * i).toFixed(1)}h</text>`;
  }
  let bars = '', labels = '', months = '';
  const pts = [];
  list.forEach((s, i) => {
    const cx = L + slot * i + slot / 2;
    let acc = 0;
    for (const [, kind, c] of parts) {
      const v = overtimePay(s, kind);
      if (v <= 0) continue;
      bars += `<rect x="${cx - bw / 2}" y="${Y(acc + v)}" width="${bw}" height="${Y(acc) - Y(acc + v)}" fill="var(--c-${c})"/>`;
      acc += v;
    }
    const pt = s.times?.length ? [cx, YH(overtimeHours(s))] : null;
    if (pt) pts.push(pt);
    if (acc > 0) {
      let y = Y(acc) - 4;
      if (pt && pt[1] > y - 12 && pt[1] < y + 8) y = pt[1] - 8;
      labels += `<text x="${cx}" y="${y}" text-anchor="middle" class="val ot-val">${man(acc)}</text>`;
    }
    months += `<text x="${cx}" y="${B + 12}" text-anchor="middle" class="lbl">${Number(s.payDate.slice(5, 7))}月</text>` +
      (s.times?.length ? `<text x="${cx}" y="${B + 25}" text-anchor="middle" class="hr hb">${hm(overtimeHours(s))}</text>` : '');
  });
  const line = pts.length > 1 ? `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--c-header)" stroke-width="2" stroke-linejoin="round"/>` : '';
  const dots = pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="var(--c-header)" stroke="var(--card)" stroke-width="1.5"/>`).join('');
  return `<svg class="chart ot-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="月別の残業代と残業時間">${legend}${g}${bars}
    <line x1="${L}" x2="${R}" y1="${B}" y2="${B}" class="axis"/>${line}${dots}${labels}${months}</svg>`;
}
/** 給与明細の下: 残業時間・残業代・純粋な額面(額面 − 残業代) */
function overtimeHtml(year, list) {
  const t = (s, f) => s.times?.length ? hm(f(s)) : '－';
  const monthly = list.filter(s => s.kind === '給与'), timed = monthly.filter(s => s.times?.length);
  const sum = (l, f) => l.reduce((a, s) => a + f(s), 0);
  const hours = sum(timed, overtimeHours), avg = (l, f) => l.length ? Math.round(sum(l, f) / l.length) : 0;
  const rows = list.map(s => `<tr class="${s.kind === '賞与' ? 'bonus' : ''}" data-edit-slip="${h(s.id)}" data-side="">
      <td>${h(slashDate(s.payDate).slice(5))}${s.kind === '賞与' ? ' 賞与' : ''}</td><td class="hr">${t(s, overtimeHours)}</td>
      <td><b>${yen(overtimePayTotal(s))}</b></td><td><b class="take">${yen(pureGross(s))}</b></td><td><b class="take">${yen(pureTakeHome(s))}</b></td><td class="sub">${yen(overtimePay(s, 'fixed'))}</td><td>${yen(slipGross(s))}</td>
      <td class="hr">${t(s, nightHours)}</td><td class="hr">${t(s, holidayHours)}</td>
      <td>${yen(overtimePay(s, 'extra'))}</td><td>${yen(overtimePay(s, 'night'))}</td><td>${yen(overtimePay(s, 'holiday'))}</td></tr>`).join('');
  return `<div class="card ot"><div class="card-t">残業と純粋な額面・手取り</div>
    <div class="ot-sum">
      <div><span>残業時間</span><b>${hm(hours)}</b><small>${timed.length ? `月平均 ${hm(hours / timed.length)}` : '勤怠の読み取りなし'}</small></div>
      <div><span>残業代</span><b>${yen(sum(list, overtimePayTotal))}円</b><small>月平均 ${yen(avg(monthly, overtimePayTotal))}円</small></div>
      <div><span>純粋な額面</span><b class="take">${yen(sum(list, pureGross))}円</b><small>給与の月平均 ${yen(avg(monthly, pureGross))}円(みなし残業込み)</small></div>
      <div><span>純粋な手取り</span><b class="take">${yen(sum(list, pureTakeHome))}円</b><small>給与の月平均 ${yen(avg(monthly, pureTakeHome))}円</small></div>
    </div>
    <div class="ot-wrap"><table class="t ot-t"><thead><tr><th>支給</th><th>残業<br>時間</th><th>残業代<br>合計</th><th>純粋な<br>額面</th><th>純粋な<br>手取り</th><th>うち<br>みなし残業</th><th>額面</th><th>うち<br>深夜</th><th>休日<br>出勤</th><th>超過<br>残業代</th><th>深夜<br>残業代</th><th>休日<br>手当</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div class="tiny">純粋な手取り ＝ 手取り − 残業代の手取り分。残業代にかかる雇用保険料と所得税は、その月の割合で概算します。12月の年末調整の還付・追加徴収は含めません。<br>純粋な額面 ＝ 額面 − 残業代(超過・深夜・休日手当)。みなし残業(固定残業代)は毎月決まって出るので額面として含め、残業代とは別に表示します。残業時間は「法定外時間」と「深夜法定外時間」の合計で、PDFの勤怠欄から読み取ります。時間が「－」の明細は勤怠を読み取っていません(同じPDFをもう一度取り込むと表示されます)。表は横にスクロールできます。</div>
  </div>
  <div class="card"><div class="card-t">残業時間と残業代の推移(給与)</div>${monthly.length ? overtimeChart([...monthly].sort((a, b) => a.payDate.localeCompare(b.payDate))) : '<div class="tiny">この年の給与明細はまだありません</div>'}</div>`;
}

// ================= 副業・確定申告 =================
function verdictHtml(e) {
  if (e.judgedAmount === 0 && e.miscRevenue === 0 && e.miscExpenses === 0) return ['other', '別収入を入力すると確定申告の要否を判定します'];
  if (e.required) return ['bad', e.payable >= 0 ? `確定申告が必要です　納付見込み ${yen(e.payable)} 円` : `確定申告が必要です　還付見込み ${yen(-e.payable)} 円`];
  if (e.residentFilingOnly) return ['warn', '確定申告は不要（住民税の申告は必要）'];
  return ['good', '確定申告は不要です'];
}
function gauge(value, limit) {
  const scaleMax = Math.max(limit * 2, value * 1.15);
  const pct = v => Math.min(100, v / scaleMax * 100);
  const c = value > limit ? 'bad' : value > 0 ? 'warn' : 'good';
  return `<div class="gauge"><div class="g-th" style="left:${pct(limit)}%"><span>基準 ${limit / 10000}万円</span></div>
    <div class="g-track"><span style="width:${value > 0 ? Math.max(4, pct(value)) : 0}%;background:var(--c-${c})"></span><i style="left:${pct(limit)}%"></i></div>
    <div class="g-val" style="color:var(--c-${c})">判定対象 ${yen(value)} 円</div></div>`;
}
function hstack(rows) {
  const max = Math.max(1, ...rows.map(r => r.segs.reduce((a, s) => a + s.value, 0)));
  return `<div class="legend" style="margin:0 0 8px">${rows[0].segs.map(s => `<span style="--c:var(--c-${s.c})">${s.name}</span>`).join('')}</div>
    ${rows.map(r => { const tot = r.segs.reduce((a, s) => a + s.value, 0); return `<div class="hs-row"><span class="hs-l">${h(r.label)}</span>
      <div class="hs-bar">${r.segs.map(s => s.value > 0 ? `<span style="width:${s.value / max * 100}%;background:var(--c-${s.c})">${s.value / max > 0.22 ? man(s.value) : ''}</span>` : '').join('')}</div>
      <b class="hs-v">${yen(tot)} 円</b></div>`; }).join('')}`;
}
function returnRows(e) {
  const c = e.combined;
  const rows = [
    ['【収入金額等】'], ['給与(本業+副業)', c.salaryRevenue], ['雑所得(業務)の収入', e.miscRevenue],
    ['【所得金額】'], ['給与所得', c.salaryIncome], [`雑所得(収入−経費 ${yen(e.miscExpenses)})`, c.otherIncome], ['合計所得金額', c.totalIncome],
    ['【所得から差し引かれる金額】'], [`社会保険料控除${e.sideSocial > 0 ? `(うち副業先 ${yen(e.sideSocial)})` : ''}`, c.socialDeduction], ['基礎控除', c.basicDeduction],
  ];
  if (c.spouseDeduction > 0) rows.push(['配偶者控除', c.spouseDeduction]);
  if (c.dependentDeduction > 0) rows.push(['扶養控除', c.dependentDeduction]);
  if (c.lifeDeduction > 0) rows.push(['生命保険料控除', c.lifeDeduction]);
  rows.push(['合計', c.deductionTotal], ['【税金の計算】'], ['課税される所得金額', c.taxableIncome], ['所得税(基準所得税額)', c.incomeTaxBase],
    ['復興特別所得税', c.reconstruction], ['所得税及び復興特別所得税', c.incomeTax], ['源泉徴収税額(本業の年税額)', e.mainWithheld], ['源泉徴収税額(副業分)', e.sideWithheld],
    [e.payable >= 0 ? '▶ 申告納税額(納める税金)' : '▶ 還付される税金', Math.abs(e.payable), 'hl'], ['【翌年度の住民税】'], ['住民税(副業込み)', c.residentTax],
    ['▶ 副業による住民税の増加', e.residentIncrease, 'hl', '+'], ['▶ 副業で増える税金の合計(所得税+住民税)', e.totalBurden, 'hl', '+']);
  return `<table class="t ret">${rows.map(([l, v, cls, pre]) => v === undefined
    ? `<tr class="sec"><td colspan="2">${h(l)}</td></tr>` : `<tr class="${cls || ''}"><td>${h(l)}</td><td>${pre || ''}${yen(v)} 円</td></tr>`).join('')}</table>`;
}
function flowHtml(nodes) {
  return `<div class="flow">${nodes.map((n, i) => {
    const next = nodes[i + 1];
    const active = next && n.state !== 'dim' && next.state !== 'dim' && (n.kind !== 'decision' || n.yesIsActive);
    const box = `<div class="fnode ${n.kind} ${n.state}">${n.badge ? `<span class="fbadge">${h(n.badge)}</span>` : ''}
      <div class="ft">${n.kind === 'note' ? '⚠ ' : ''}${h(n.title)}</div>${n.detail ? `<div class="fd">${h(n.detail)}</div>` : ''}</div>`;
    let s = box;
    if (n.kind === 'decision' && n.branch) {
      const noActive = n.state !== 'dim' && !n.yesIsActive;
      s = `<div class="fdec">${box}<div class="fbranch ${noActive ? 'active' : ''}"><span class="fno">いいえ →</span>${h(n.branch)}</div></div>`;
    }
    if (next) s += `<div class="farrow ${active ? 'active' : ''}">${n.kind === 'decision' ? '<span>はい</span>' : ''}</div>`;
    return s;
  }).join('')}</div>`;
}
function sideRow(s, i) {
  return `<button class="side-row ${s.derived ? 'derived' : ''}" ${s.derived ? 'data-act="derived-info"' : `data-edit-side="${i}"`}>
    <div class="slip-top"><span>${h(s.name || '(名称なし)')} <span class="badge">${h(s.kind)}</span></span><b>${yen(s.revenue)}円</b></div>
    <div class="slip-sub">${s.kind === '業務委託報酬' ? `経費 ${yen(s.expenses)} ・ ` : ''}源泉徴収 ${yen(s.withheldTax)}${s.derived ? ' ・ 取り込んだファイルから自動集計' : ''}</div></button>`;
}
function renderSide() {
  const { d, year, f, manual, derived, est: e } = compute();
  const [vc, vt] = verdictHtml(e);
  const slips = sideSlipsOf(d, year), invoices = sideInvoicesOf(d, year), expenses = sideExpensesOf(d, year);
  const sum = (l, fn) => l.reduce((a, x) => a + fn(x), 0);
  const tabs = [['slips', `給与明細 ${slips.length}`], ['invoices', `請求書 ${invoices.length}`], ['expenses', `経費 ${expenses.length}`]];
  let files;
  if (ui.sideTab === 'invoices') {
    files = `<div class="btn-row" style="margin-bottom:8px"><button class="btn sm" data-act="add-invoice">${icon('ti-plus')}請求書を手入力</button></div>
      ${invoices.length ? `<div class="total-line">${invoices.length}件　報酬 <b>${yen(sum(invoices, i => i.revenue))}</b> 円 / 源泉徴収 ${yen(sum(invoices, i => i.withheldTax))} 円</div>
      ${invoices.map(i => `<button class="side-row" data-edit-invoice="${h(i.id)}"><div class="slip-top"><span>${h(slashDate(i.date))} ${h(i.client || '(取引先なし)')}</span><b>${yen(i.revenue)}円</b></div>
        <div class="slip-sub">源泉徴収 ${yen(i.withheldTax)} ・ 振込額 ${yen(invoicePayment(i))}${i.source ? ` ・ ${h(i.source)}` : ''}</div></button>`).join('')}`
      : '<div class="tiny">自分が出した請求書のPDFを上のボタンから取り込むと追加されます</div>'}`;
  } else if (ui.sideTab === 'expenses') {
    files = `<div class="btn-row" style="margin-bottom:8px"><button class="btn sm" data-act="add-expense">${icon('ti-plus')}経費を手入力</button></div>
      ${expenses.length ? `<div class="total-line">${expenses.length}件　経費合計 <b>${yen(sum(expenses, x => x.amount))}</b> 円</div>
      ${expenses.map(x => `<button class="side-row" data-edit-expense="${h(x.id)}"><div class="slip-top"><span>${h(slashDate(x.date))} ${h(x.description || '(内容なし)')}</span><b>${yen(x.amount)}円</b></div>
        ${x.source ? `<div class="slip-sub">${h(x.source)}</div>` : ''}</button>`).join('')}`
      : '<div class="tiny">領収書のPDF・写真を上のボタンから取り込むと追加されます(写真・スキャンは文字認識で読みます)</div>'}`;
  } else {
    files = slips.length ? `<div class="total-line">${slips.length}件　課税支給 <b>${yen(sum(slips, slipTaxable))}</b> 円 / 所得税 ${yen(sum(slips, s => s.incomeTax))} 円 / 社会保険 ${yen(sum(slips, slipSocial))} 円</div>
      <div class="slip-list">${slips.map(s => slipCard(s, true)).join('')}</div>` : '<div class="tiny">副業先の給与明細PDFを上のボタンから取り込むと追加されます</div>';
  }
  $main.innerHTML = `${topbar('副業・確定申告')}
    <div class="verdict" style="--c:var(--c-${vc})">${h(vt)}</div>
    <div class="quick"><button class="btn primary" data-act="import-side">${icon('ti-file-import')}PDF・写真を取り込む</button>
      <button class="btn" data-act="add-side">${icon('ti-pencil-plus')}年額を手入力</button></div>
    <div class="tiny" style="margin:-4px 2px 10px">副業の給与明細・自分が出した請求書・領収書(経費)をまとめて選べます。種類は自動で判定し、確認画面で直せます。</div>
    <div class="grid-2">
      <div>
        <div class="card"><div class="card-t">確定申告が必要か(20万円基準)</div>${gauge(e.judgedAmount, THRESHOLD)}
          <div class="tiny">判定対象 = 副業給与の収入 ${yen(e.sideSalaryRevenue)} 円 + 報酬の所得(収入−経費) ${yen(e.miscIncome)} 円<br>
          ${e.expensesWithoutRevenue ? '<span class="warn-text">⚠ 経費はありますが業務委託報酬が未入力です(経費は報酬からしか引けません)。</span>'
            : f.hasData ? '本業は給与明細からの年収見込みで計算しています。' : '<span class="warn-text">⚠ 本業の給与明細が未登録のため、本業分は0円で計算しています。</span>'}</div></div>
        <div class="card"><div class="card-t">税金の比較(1年分)</div>${hstack([
          { label: '本業のみ', segs: [{ name: '所得税', value: e.mainOnly.incomeTax, c: 'incometax' }, { name: '住民税', value: e.mainOnly.residentTax, c: 'resident' }] },
          { label: '副業込み', segs: [{ name: '所得税', value: e.combined.incomeTax, c: 'incometax' }, { name: '住民税', value: e.combined.residentTax, c: 'resident' }] }])}</div>
        <div class="card"><div class="card-t">${year}年の別収入(副業)</div>
          ${[...derived, ...manual].length ? [...derived.map(s => sideRow(s)), ...manual.map((s, i) => sideRow(s, i))].join('') : '<div class="tiny">まだありません</div>'}
          <div class="tiny" style="margin-top:6px">灰色は取り込んだファイルの自動集計（削除は下の「取り込んだファイル」で）。PDFがない収入は「年額を手入力」で源泉徴収票の支払金額などを入れます。</div></div>
        <div class="card"><div class="card-t">取り込んだファイル</div>
          <div class="tabs in-card">${tabs.map(([k, l]) => `<button class="tab ${ui.sideTab === k ? 'active' : ''}" data-side-tab="${k}">${l}</button>`).join('')}</div>
          ${files}</div>
      </div>
      <div>
        <div class="card"><div class="card-t">確定申告書の主な内容(見込み)</div>${returnRows(e)}</div>
        <div class="card"><div class="card-t">確定申告の流れ(あなたの場合)</div>${flowHtml(sideJobReturnFlow(e, year))}
          <div class="tiny" style="margin-top:8px">青い線があなたの通る手順。詳しい解説は「ガイド」へ</div></div>
      </div>
    </div>`;
}

// ================= 手続きガイド =================
function timelineHtml(year) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const evs = timeline(year);
  let placed = false, s = '<div class="tl">';
  for (const ev of evs) {
    if (!placed && today < ev.date && today >= new Date(year, 9, 1)) { s += `<div class="tl-today">${icon('ti-caret-right-filled')}今日 ${today.getMonth() + 1}/${today.getDate()}</div>`; placed = true; }
    const past = ev.date < today;
    s += `<div class="tl-ev ${past ? 'past' : ''}" style="--c:var(--c-${ev.color})"><div class="tl-d">${ev.date.getFullYear() !== year ? `<small>${ev.date.getFullYear()}年</small>` : ''}${mdOf(ev.date)}</div>
      <div class="tl-b"><b>${h(ev.title)}</b><div class="tiny">${h(ev.detail)}</div></div></div>`;
  }
  if (!placed && today <= new Date(year + 1, 5, 30) && today >= new Date(year, 9, 1)) s += `<div class="tl-today">${icon('ti-caret-right-filled')}今日 ${today.getMonth() + 1}/${today.getDate()}</div>`;
  return s + '</div>';
}
function residentDiagram() {
  const box = (t, d, c, strong) => `<div class="rd-box ${strong ? 'strong' : ''}" style="--c:var(--c-${c})"><b>${h(t)}</b><span>${h(d)}</span></div>`;
  return `<div class="rd"><div class="rd-h" style="color:var(--c-bad)">何もしないと…(住民税はすべて会社経由)</div>
    <div class="rd-flow"><div class="rd-col">${box('本業の給与', '会社が市区町村へ給与支払報告', 'header')}${box('副業の報酬', '確定申告で税務署→市区町村へ', 'other')}</div>
      <div class="rd-ar">→</div>${box('市区町村', '全部の所得を合算して住民税を計算', 'resident')}<div class="rd-ar">→</div>
      ${box('会社(特別徴収)', '副業分も入った住民税額が通知される', 'bad', true)}<div class="rd-ar">→</div>${box('⚠ 気づかれる原因', '給与の割に住民税が高いと副業が推測される', 'bad')}</div>
    <div class="rd-h" style="color:var(--c-good)">第二表で「自分で納付」を選ぶと…(副業分は自宅へ)</div>
    <div class="rd-flow"><div class="rd-col">${box('本業の給与', 'これまで通り', 'header')}${box('副業の報酬', '確定申告書 第二表で「自分で納付」に○', 'good', true)}</div>
      <div class="rd-ar">→</div>${box('市区町村', '所得の種類ごとに徴収方法を分ける', 'resident')}<div class="rd-ar">→</div>
      <div class="rd-col">${box('会社(特別徴収)', '本業の給与分だけが通知・天引き', 'header')}${box('自宅(普通徴収)', '副業分は6月頃に納付書が届く→自分で払う', 'good', true)}</div>
      <div class="rd-ar">→</div>${box('✓ 会社の住民税額は本業分のみ', '年4回(または一括)でコンビニ・スマホ決済などで納付', 'good')}</div></div>`;
}
const textBlocks = s => s.split('\n\n').map(b => {
  const [head, ...rest] = b.split('\n');
  return head.startsWith('■') ? `<h3>${h(head.slice(1).trim())}</h3><p>${rest.map(h).join('<br>')}</p>` : `<p>${b.split('\n').map(h).join('<br>')}</p>`;
}).join('');
function renderGuide() {
  const { year, f, est } = compute();
  const { start, end } = filingPeriod(year);
  const dtx = deductionTexts(f.tax, f.hasData, year);
  const md = d => `${d.getMonth() + 1}/${d.getDate()}`;
  const adj = f.isSettled ? `${Number(f.settledDate.slice(5, 7))}月${Number(f.settledDate.slice(8, 10))}日の明細で ${yen(Math.abs(f.settledAdjustment))} 円 ${f.settledAdjustment >= 0 ? '還付' : '追加徴収'}済み(精算は終わっています)`
    : f.hasData ? (f.yearEndAdjustment >= 0 ? `約 ${yen(f.yearEndAdjustment)} 円 戻ってくる見込み` : `約 ${yen(-f.yearEndAdjustment)} 円 追加で引かれる見込み`) : '給与明細を取り込むと見込み額を表示します';
  const yearEndText = `■ 年末調整とは\n毎月の給与から引かれている所得税は「概算」です。12月に会社が1年分の正しい税額を計算し直し、払い過ぎた分を返して(還付)、足りない分を追加で引きます。自分で計算する必要はなく、書類を出すだけです。\n\n` +
    `■ あなたの${year}年の年末調整\n${adj}(ダッシュボードの「年末調整」と同じ)\n\n${refundText(f)}\n\n` +
    '■ 提出する書類(本業の会社に)\n① 扶養控除等(異動)申告書 … 全員\n② 基礎控除・配偶者控除等申告書 … 全員\n③ 保険料控除申告書 … 生命保険・地震保険・iDeCoなどを払っている人\n④ 住宅ローン控除申告書 … 住宅ローン控除2年目以降の人\n\n' +
    '■ 年末調整ではできないこと(→ 確定申告で)\n・副業の所得(業務委託の報酬、2か所目の給与)\n・医療費控除(年10万円超など)\n・住宅ローン控除の1年目\n・ふるさと納税 … 確定申告をする人はワンストップ特例が使えなくなる(無効になる)ので、確定申告書に寄附金控除として必ず入れる\n\n' +
    '■ 注意\n副業先(アルバイト等)には扶養控除等申告書を出さない(出すのは本業の会社だけ)。副業先の給与は「乙欄」で多めに源泉徴収され、確定申告で精算されます。';
  const secretText = '■ なぜ会社に副業がわかるのか\n会社が副業を知るきっかけのほとんどは住民税です。住民税は市区町村が「すべての所得」を合算して計算し、何もしないと会社の給与天引き(特別徴収)の額に副業分も上乗せされて会社に通知されます。所得税の確定申告やマイナンバーから、税務署が会社に連絡することはありません。\n\n' +
    `■ やること(業務委託=雑所得の場合)\n1. 確定申告(${md(start)}〜${md(end)})の第二表「住民税・事業税に関する事項」で、「給与、公的年金等以外の所得に係る住民税の徴収方法」の『自分で納付』に○(e-Taxなら住民税の入力画面で選択)\n` +
    `2. 6月頃、副業分の住民税の納付書が自宅に届く → 自分で納付(あなたの場合 約 ${yen(est.residentIncrease)} 円)\n3. 6月に自分用の「住民税決定通知書」が届いたら、会社の天引き額が本業分だけになっているか確認。入っていたらすぐ市区町村の住民税課に連絡\n\n` +
    '■ 副業が「給与」(アルバイト・パート)の場合は要注意\n『自分で納付』は給与以外の所得が対象のため、副業の給与分は本業の会社の天引きに合算されるのが原則です。副業先に給与支払報告書を「普通徴収(切替理由 普B:乙欄適用)」で提出してもらうよう依頼し、住んでいる市区町村の住民税課に「副業の給与分を普通徴収にできるか」を電話で確認してください(対応は市区町村によって違います)。\n\n' +
    `■ 副業の所得が20万円以下の場合\n所得税の確定申告は不要ですが、住民税の申告は必要です。市区町村の窓口(またはWeb)で${md(end)}までに申告し、そのときに「普通徴収」を希望します。\n\n` +
    '■ 正直に知っておくこと\n・上の方法で住民税から知られる可能性は大きく下げられますが、同僚に話す・SNS・副業先の社会保険加入(週20時間以上など)から知られることはあります。\n・就業規則で副業の届出や許可が必要とされている会社もあります。税金の手続きとは別に、就業規則は確認しておいてください。';
  const eTaxText = `■ いつ・どこで\n${year}年分は ${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日 〜 ${end.getMonth() + 1}月${end.getDate()}日。国税庁の「確定申告書等作成コーナー」で作って、そのままe-Taxで送信できます(税務署に行く必要なし)。還付だけの場合は1月から提出できます。\n\n` +
    '■ 必要なもの\n・マイナンバーカードと、読み取りできるスマホ(マイナポータルアプリ)\n・源泉徴収票(本業の会社/給与をもらった副業先)\n・業務委託の報酬と経費の合計 … このアプリの「副業」画面の『確定申告書の主な内容』に集計済み\n・(該当者)医療費の明細、ふるさと納税の受領証明書\n\n' +
    '■ 入力のコツ\n・業務委託の報酬は「雑所得 → 業務」に入力(収入金額=請求書の報酬合計、必要経費=領収書の合計)\n・報酬から源泉徴収(10.21%)されている場合は、その金額も入力すると差し引かれる\n・取引先に再請求した交通費(高速代・駐車場代)は、報酬に含めたうえで経費にも入れる\n\n' +
    `■ 提出のあと\n・納付: ${md(end)}まで(ダイレクト納付・振替納税・スマホ決済・コンビニ)\n・還付: 約1か月で口座に振込\n・申告書の控え(PDF)と、領収書・請求書は5年間保存`;
  $main.innerHTML = `${topbar('手続きガイド')}
    <div class="guide">
      <div class="card"><div class="card-t">${icon('ti-calendar')}1年の流れ(いつ何をするか)</div>${timelineHtml(year)}</div>
      <div class="card"><div class="card-t">${icon('ti-math-minus')}控除とは(税金がかかる金額の決まり方)</div>
        <div class="guide-2"><div>${deductionWaterfall(f.tax, f.hasData)}</div><div class="gtext">${textBlocks(dtx.what)}</div></div></div>
      <div class="card"><div class="card-t">${icon('ti-arrow-big-up-lines')}基礎控除の上乗せ(令和8・9年分)と年末調整の還付</div>
        <div class="guide-2"><div>${basicTiers(f.tax, f.hasData)}</div><div class="gtext">${textBlocks(dtx.boost)}</div></div></div>
      <div class="card" id="guide-yearend"><div class="card-t">${icon('ti-receipt-tax')}年末調整でやること(本業の会社に書類を出すだけ)</div>
        <p class="ya-result">${year}年: ${h(adj)}</p>
        <div class="guide-2">${flowHtml(yearEndFlow(year))}<div class="gtext">${textBlocks(yearEndText)}</div></div></div>
      <div class="card"><div class="card-t">${icon('ti-lock')}会社に知られずに副業の確定申告をするには</div>${residentDiagram()}<div class="gtext">${textBlocks(secretText)}</div></div>
      <div class="card"><div class="card-t">${icon('ti-device-mobile')}確定申告のやり方(e-Tax・スマホ)</div>
        <div class="guide-2">${flowHtml(eTaxFlow(year))}<div class="gtext">${textBlocks(eTaxText)}</div></div></div>
    </div>`;
}

// ================= シミュレーター =================
const SIM_KEY = 'aic.sim';
function simInput() {
  const def = { monthlyBase: 250000, monthlyOvertime: 0, monthlyCommute: 0, bonuses: [0, 0, 0], isCareTarget: false, hasSpouse: false, generalDependents: 0, specificDependents: 0, elderlyDependents: 0 };
  try { return { ...def, ...JSON.parse(localStorage.getItem(SIM_KEY) || '{}') }; } catch { return def; }
}
const SIM_ROWS = [
  ['課税支給額', p => p.taxable], ['通勤手当(非課税)', p => p.nonTaxable], ['総支給額(額面)', payGross, 'b gross'],
  ['健康保険料', p => p.health], ['介護保険料', p => p.care], ['子ども・子育て支援金', p => p.childSupport], ['厚生年金保険料', p => p.pension],
  ['雇用保険料', p => p.employment], ['社会保険料 計', paySocial, 'b'], ['所得税', p => p.incomeTax], ['住民税', p => p.residentTax],
  ['控除 合計', payDeduction, 'b'], ['手取り', payNet, 'b take'],
];
function simColumns(r) {
  return [['毎月', r.monthly], ...r.bonusPays.map((b, i) => [`賞与${i + 1}`, b]), ['年額', r.annual]];
}
function simDetail(r) {
  const t = r.tax;
  const L = (l, v) => `<div class="kv"><span>${h(l)}</span><b>${yenU(v)}</b></div>`;
  return `<div class="sim-detail"><div><h3>社会保険</h3>${L('標準報酬月額(健保)', r.healthStandardMonthly)}${L('標準報酬月額(厚年)', r.pensionStandardMonthly)}</div>
    <div><h3>所得税 令和8年分・年末調整ベース</h3>${L('給与収入', r.annual.taxable)}${L('給与所得', t.salaryIncome)}${L('社会保険料控除', t.socialDeduction)}${L('基礎控除', t.basicDeduction)}
      ${t.spouseDeduction > 0 ? L('配偶者控除', t.spouseDeduction) : ''}${t.dependentDeduction > 0 ? L('扶養控除', t.dependentDeduction) : ''}${t.lifeDeduction > 0 ? L('生命保険料控除', t.lifeDeduction) : ''}${L('課税所得', t.taxableIncome)}${L('所得税(復興税込)', t.incomeTax)}</div>
    <div><h3>住民税 翌年度課税分</h3>${L('課税所得', t.residentTaxableIncome)}${L('所得割', t.residentIncomeLevy)}${L('均等割', t.residentPerCapita)}${L('住民税 年額', t.residentTax)}</div></div>`;
}
function simResultHtml(input) {
  const rates = appData().rates;
  const r = calculate(input, rates);
  const cols = simColumns(r);
  return `<div class="sim-kpis"><div><span>年収(額面)</span><b>${man(payGross(r.annual))}円</b></div><div><span>手取り(年)</span><b class="take">${man(payNet(r.annual))}円</b></div><div><span>手取り(月)</span><b class="take">${yen(payNet(r.monthly))}円</b></div></div>
    <div class="scroll-x"><table class="t sim"><thead><tr><th>項目</th>${cols.map(([c]) => `<th>${h(c)}</th>`).join('')}</tr></thead>
    <tbody>${SIM_ROWS.map(([l, f, cls]) => `<tr class="${cls || ''}"><td>${h(l)}</td>${cols.map(([, p]) => `<td>${yen(f(p))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="tiny" style="margin:6px 0 10px">※所得税は年末調整後の年税額を按分、住民税はこの年収に対して翌年度に課される額の1/12です。</div>
    ${simDetail(r)}`;
}
function renderSim() {
  const s = simInput();
  const rates = appData().rates;
  const money = (name, label, v) => `<div class="field"><label>${label}</label><div class="with-unit"><input name="${name}" inputmode="numeric" value="${v ? yen(v) : ''}" placeholder="0"><span>円</span></div></div>`;
  const count = (name, label, v) => `<div class="field"><label>${label}</label><select name="${name}">${Array.from({ length: 11 }, (_, i) => `<option ${i === v ? 'selected' : ''}>${i}</option>`).join('')}</select></div>`;
  $main.innerHTML = `${topbar('手取りシミュレーター', false)}
    <div class="grid-sim">
      <form class="card" data-form="sim" onsubmit="return false">
        <div class="card-t">毎月の給与</div>
        ${money('monthlyBase', '基本給+課税手当', s.monthlyBase)}${money('monthlyOvertime', '残業代(月平均)', s.monthlyOvertime)}${money('monthlyCommute', '通勤手当(非課税)', s.monthlyCommute)}
        <div class="card-t">賞与(1回あたり)</div>
        <div class="two3">${[0, 1, 2].map(i => money(`bonus${i}`, `賞与${i + 1}`, s.bonuses[i])).join('')}</div>
        <div class="card-t">本人・家族</div>
        <label class="check"><input type="checkbox" name="isCareTarget" ${s.isCareTarget ? 'checked' : ''}>40〜64歳(介護保険あり)</label>
        <label class="check"><input type="checkbox" name="hasSpouse" ${s.hasSpouse ? 'checked' : ''}>配偶者控除の対象あり</label>
        <div class="two3">${count('generalDependents', '一般扶養', s.generalDependents)}${count('specificDependents', '特定扶養 19-22歳', s.specificDependents)}${count('elderlyDependents', '老人扶養 70歳~', s.elderlyDependents)}</div>
        <div class="tiny">料率: 健保 ${rates.healthRate}% / 介護 ${rates.careRate}% / 子育て支援金 ${rates.childSupportRate}% / 厚年 ${rates.pensionRate}% / 雇用 ${rates.employmentRate}‰(本人) / 均等割 ${yen(rates.residentPerCapita)}円（設定で変更）</div>
      </form>
      <div class="card"><div class="h-row"><div class="card-t" style="margin:0">試算結果</div><button class="btn sm" data-act="sim-copy">${icon('ti-copy')}表をコピー</button></div>
        <div data-sim-result>${simResultHtml(s)}</div></div>
    </div>`;
}
function readSimForm(f) {
  const v = n => Math.max(0, parseYen(f.elements[n].value) || 0);
  return {
    monthlyBase: v('monthlyBase'), monthlyOvertime: v('monthlyOvertime'), monthlyCommute: v('monthlyCommute'),
    bonuses: [v('bonus0'), v('bonus1'), v('bonus2')],
    isCareTarget: f.elements.isCareTarget.checked, hasSpouse: f.elements.hasSpouse.checked,
    generalDependents: Number(f.elements.generalDependents.value), specificDependents: Number(f.elements.specificDependents.value), elderlyDependents: Number(f.elements.elderlyDependents.value),
  };
}
async function copySim() {
  const input = simInput();
  const r = calculate(input, appData().rates);
  const cols = simColumns(r);
  const lines = ['項目\t' + cols.map(c => c[0]).join('\t'), ...SIM_ROWS.map(([l, f]) => l + '\t' + cols.map(([, p]) => f(p)).join('\t'))];
  const t = r.tax;
  lines.push('', '標準報酬月額(健保)\t' + r.healthStandardMonthly, '標準報酬月額(厚年)\t' + r.pensionStandardMonthly, '給与所得\t' + t.salaryIncome,
    '課税所得(所得税)\t' + t.taxableIncome, '所得税(復興税込)\t' + t.incomeTax, '課税所得(住民税)\t' + t.residentTaxableIncome, '住民税 年額\t' + t.residentTax);
  try { await navigator.clipboard.writeText(lines.join('\n')); toast('コピーしました。Excel・Numbers に貼り付けできます'); }
  catch { toast('コピーできませんでした'); }
}

// ================= 設定 =================
function syncMsgHtml() {
  const m = ui.syncMsg;
  if (!m) return '<div class="sync-msg" data-sync-msg hidden></div>';
  const ic = { ok: 'ti-circle-check', error: 'ti-alert-triangle', busy: 'ti-loader-2 spin' }[m.kind];
  return `<div class="sync-msg ${m.kind}" data-sync-msg role="status">${icon(ic)}<span>${h(m.text)}</span></div>`;
}
function setSyncMsg(kind, text) {
  ui.syncMsg = kind ? { kind, text } : null;
  const el = $main.querySelector('[data-sync-msg]');
  if (el) el.outerHTML = syncMsgHtml();
}
function applySyncForm(sf) {
  const url = sf.querySelector('[name=url]').value.trim();
  const token = sf.querySelector('[name=token]').value.trim();
  const changedConf = url !== state.sync.url || token !== state.sync.token;
  state.sync.url = url; state.sync.token = token;
  if (changedConf) state.sync.lastPush = 0;   // 接続先が変わったら全件送り直す
  saveSync();
  if (!url && !token) return { msg: 'URL と合言葉が入っていません。両方を入れてから「今すぐ同期」を押してください', field: 'url' };
  if (!url) return { msg: 'Apps Script の Web アプリ URL が入っていません', field: 'url' };
  if (!/^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/.test(url)) return { msg: 'URL の形が違います。https://script.google.com/macros/s/…/exec の形の URL を貼り付けてください', field: 'url' };
  if (!token) return { msg: '合言葉（トークン）が入っていません', field: 'token' };
  return null;
}
async function showSyncQr() {
  const sf = $main.querySelector('[data-form="sync"]');
  const bad = sf ? applySyncForm(sf) : null;
  if (bad) { setSyncMsg('error', 'QR コードを作るには、先に ' + bad.msg); toast(bad.msg, 4000); return; }
  const ov = document.createElement('div');
  ov.className = 'viewer qr-view';
  ov.innerHTML = `<div class="qr-card" role="dialog" aria-label="同期設定の QR コード">
    <div class="h-row"><b>同期設定の QR コード</b><button class="btn" data-close>${icon('ti-x')}閉じる</button></div>
    <div class="qr-box">${icon('ti-loader-2 spin')}</div>
    <ol class="tiny qr-steps"><li>iPhone で、<b>ホーム画面のアイコン</b>からこのアプリを開く</li>
      <li>設定 →「QRコードを読み取って設定」を押し、カメラをこの QR コードに向ける</li><li>確認が出たら OK。自動で同期が始まります</li></ol>
    <div class="tiny qr-warn">${icon('ti-lock')}合言葉が入っています。人に見せたり、写真を共有したりしないでください。</div></div>`;
  ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) ov.remove(); });
  document.body.appendChild(ov);
  try { ov.querySelector('.qr-box').innerHTML = await qrSvg(syncLink(state.sync.url, state.sync.token)); }
  catch (err) { ov.querySelector('.qr-box').innerHTML = `<div class="err">${h(err.message)}</div>`; }
}
async function acceptSyncConfig(cfg, from) {
  const same = cfg.url === state.sync.url && cfg.token === state.sync.token;
  if (!same && !await confirmBox('同期の設定', `${from}から同期の設定を読み取りました。\n\nURL: ${cfg.url.slice(0, 48)}…\n\nこの端末に設定して同期しますか？${syncConfigured() ? '\n（今の同期設定は置き換わります）' : ''}`, '設定して同期')) return;
  state.sync.url = cfg.url; state.sync.token = cfg.token;
  if (!same) state.sync.lastPush = 0;
  saveSync();
  go('settings');
  $main.querySelector('[data-form="sync"]')?.scrollIntoView({ block: 'center' });
  $main.querySelector('[data-form="sync"] [data-act="sync"]')?.click();
}
async function openSyncScanner() {
  const ov = document.createElement('div');
  ov.className = 'viewer qr-view';
  ov.innerHTML = `<div class="qr-card qr-scan" role="dialog" aria-label="QR コードの読み取り">
    <div class="h-row"><b>QR コードを読み取る</b><button class="btn" data-close>${icon('ti-x')}閉じる</button></div>
    <div class="scan-box"><video playsinline muted></video><span class="scan-frame"></span><div class="scan-note tiny">カメラを準備しています…</div></div>
    <div class="tiny">PC に表示した QR コードを、枠の中に大きく映してください。読み取れると自動で進みます。</div>
    <label class="btn scan-photo">${icon('ti-photo')}写真から読み取る<input type="file" accept="image/*" hidden></label>
    <div class="err" data-scan-err></div></div>`;
  document.body.appendChild(ov);
  let stop = null, done = false;
  const close = () => { done = true; stop?.(); ov.remove(); };
  const errEl = ov.querySelector('[data-scan-err]');
  const found = text => {
    if (done) return;
    const cfg = parseSyncLink(text);
    if (!cfg) { errEl.textContent = 'このアプリの同期設定の QR コードではありません'; return false; }
    close(); acceptSyncConfig(cfg, 'QR コード');
    return true;
  };
  ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) close(); });
  ov.querySelector('.scan-photo input').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    errEl.textContent = ''; ov.querySelector('.scan-note').textContent = '写真を読み取っています…';
    try { found(await readQrFromFile(f)); } catch (err) { errEl.textContent = err.message; ov.querySelector('.scan-note').textContent = ''; }
  });
  if (!cameraAvailable()) { ov.querySelector('.scan-note').textContent = 'カメラを直接使えません。下の「写真から読み取る」で QR を撮ってください'; return; }
  try {
    stop = await scanWithCamera(ov.querySelector('video'), found);
    if (done) stop(); else ov.querySelector('.scan-note').textContent = '';
  } catch (err) {
    ov.querySelector('.scan-note').textContent = err.name === 'NotAllowedError'
      ? 'カメラの使用が許可されていません。下の「写真から読み取る」で QR を撮ってください'
      : `カメラを起動できませんでした（${err.name || ''} ${err.message || ''}）。下の「写真から読み取る」を使ってください`;
  }
}

// ================= ヘルプ =================
function renderHelp() {
  const { f } = compute();
  $main.innerHTML = `${topbar('ヘルプ', false)}${helpHtml(`${refundDiagram(f)}<div class="gtext">${textBlocks(refundText(f))}</div>`)}<div class="tiny" style="text-align:center;margin:8px 0 20px">年収計算表 v${APP_VERSION}</div>`;
}

function renderSettings() {
  const d = appData();
  const p = d.profile, r = d.rates, sy = state.sync;
  const last = sy.lastSyncAt ? new Date(sy.lastSyncAt).toLocaleString('ja-JP') : '未同期';
  const cnt = (name, label, v) => `<div class="field"><label>${label}</label><select name="${name}">${Array.from({ length: 11 }, (_, i) => `<option ${i === v ? 'selected' : ''}>${i}</option>`).join('')}</select></div>`;
  const rate = (name, label, v) => `<div class="field"><label>${label}</label><input name="${name}" inputmode="decimal" value="${h(v)}"></div>`;
  $main.innerHTML = `${topbar('設定', false)}
    <div class="sec-title">本人・家族（年収見込み・確定申告の税額計算に使います）</div>
    <form class="card" data-form="profile" onsubmit="return false">
      <label class="check"><input type="checkbox" name="isCareTarget" ${p.isCareTarget ? 'checked' : ''}>40〜64歳(介護保険あり)</label>
      <label class="check"><input type="checkbox" name="hasSpouse" ${p.hasSpouse ? 'checked' : ''}>配偶者控除の対象となる配偶者あり</label>
      <div class="two3">${cnt('generalDependents', '一般扶養(16〜18歳、23〜69歳)', p.generalDependents)}${cnt('specificDependents', '特定扶養(19〜22歳)', p.specificDependents)}${cnt('elderlyDependents', '老人扶養(70歳以上)', p.elderlyDependents)}</div>
      <div class="tiny">変更するとすぐに保存されます。</div>
    </form>

    <div class="sec-title">料率設定（年度替わりや都道府県が違う場合はここで直す）</div>
    <form class="card" data-form="rates" onsubmit="return false">
      <div class="two">${rate('healthRate', '健康保険料率(%・労使合計)', r.healthRate)}${rate('careRate', '介護保険料率(%・労使合計)', r.careRate)}
      ${rate('childSupportRate', '子ども・子育て支援金率(%・労使合計)', r.childSupportRate)}${rate('pensionRate', '厚生年金保険料率(%・労使合計)', r.pensionRate)}
      ${rate('employmentRate', '雇用保険料率(‰・本人負担)', r.employmentRate)}${rate('residentPerCapita', '住民税 均等割(円)', r.residentPerCapita)}</div>
      <div class="err" data-err="rates"></div>
      <div class="h-row"><span class="tiny">既定値: 令和8年度 協会けんぽ福島支部 / 雇用保険 一般の事業</span>
        <div class="btn-row"><button class="btn" data-act="rates-reset">既定値に戻す</button><button class="btn primary" data-act="rates-save">保存</button></div></div>
    </form>

    <div class="sec-title">クラウド同期（Google スプレッドシート）</div>
    <div class="card" data-form="sync">
      <div class="field"><label>Apps Script の Web アプリ URL</label><input name="url" placeholder="https://script.google.com/macros/s/…/exec" value="${h(sy.url)}" autocomplete="off"></div>
      <div class="field"><label>合言葉（トークン）</label><div class="with-btn"><input name="token" value="${h(sy.token)}" autocomplete="off"><button data-act="gen-token" title="ランダム生成" aria-label="ランダム生成">${icon('ti-dice-5')}</button></div></div>
      <div class="h-row"><span class="tiny">最終同期: ${h(last)}</span><button class="btn primary" data-act="sync">${icon('ti-refresh')}今すぐ同期</button></div>
      ${syncMsgHtml()}
      <div class="qr-row"><button class="btn" data-act="sync-qr">${icon('ti-qrcode')}QRコードを表示（ほかの端末へ設定を渡す）</button>
        <button class="btn" data-act="sync-scan">${icon('ti-scan')}QRコードを読み取って設定</button></div>
      <div class="tiny" style="margin-top:8px">のりもの維持費とは<b>別の</b>スプレッドシート・Apps Script を使います（手順はリポジトリの web/SETUP.md）。PC で設定して QR コードを表示し、iPhone のホーム画面のアイコンから開いたアプリで読み取ると設定が入ります。</div>
    </div>

    <div class="sec-title">Windows版とのデータの受け渡し</div>
    <div class="card">
      <div class="btn-row">
        <button class="btn" data-act="import-win">${icon('ti-file-import')}Windows版のデータを取り込む</button>
        <button class="btn" data-act="export-win">${icon('ti-file-export')}Windows版用に書き出す</button>
      </div>
      <div class="tiny" style="margin-top:8px">Windows版の exe と同じフォルダにある <b>income_data.json</b>（明細・副業・本人家族）と <b>income_calc_settings.json</b>（料率）を選ぶと取り込みます（PCではドラッグ＆ドロップでも可）。同じ支給日・種別の明細は上書きします。書き出した income_data.json を exe と同じフォルダに置くと、Windows版でも同じデータを見られます。</div>
    </div>

    <div class="sec-title">バックアップ</div>
    <div class="card">
      <div class="btn-row"><button class="btn" data-act="export-backup">${icon('ti-download')}バックアップ</button>
        <button class="btn" data-act="import-backup">${icon('ti-upload')}バックアップから復元</button></div>
      <div class="tiny" style="margin-top:8px">給与明細 ${d.slips.length}件 / 副業の明細 ${d.sideSlips.length}件 / 請求書 ${d.sideInvoices.length}件 / 経費 ${d.sideExpenses.length}件 · v${APP_VERSION}</div>
      <div class="tiny" style="margin-top:4px">データはこの端末（と設定した場合はあなたのスプレッドシート）にだけ保存されます。PDF は端末の中で読み取り、外部には送りません。</div>
    </div>`;
}

// ================= 入力シート =================
const SLIP_LABELS = {
  payTotal: ['支給合計', '明細上の合計(立替経費・通勤手当を含む)'], expense: ['立替経費', '年収には含めません'], nonTaxable: ['非課税(通勤手当)', ''],
  health: ['健康保険料', ''], care: ['介護保険料', ''], childSupport: ['子ども・子育て支援金', ''], pension: ['厚生年金保険料', ''], employment: ['雇用保険料', ''],
  incomeTax: ['所得税', '年末調整の還付はマイナス'], residentTax: ['住民税', ''], otherDeduction: ['その他控除', ''],
};
const warnBox = warnings => warnings?.length ? `<div class="warn-box">${icon('ti-alert-triangle')}<div><b>読み取り結果を確認してください</b><ul>${warnings.map(w => `<li>${h(w)}</li>`).join('')}</ul></div></div>` : '';
const moneyInput = (name, v, neg = false) => `<div class="with-unit"><input name="${name}" inputmode="${neg ? 'text' : 'numeric'}" value="${v ? yen(v) : (v === 0 ? '0' : '')}"><span>円</span>${neg ? `<button type="button" class="neg" data-neg="${name}" aria-label="プラスとマイナスを切り替え">±</button>` : ''}</div>`;

/** 給与明細の確認・修正・手入力。戻り値: 保存する明細 / 'delete' / undefined(キャンセル) */
function editSlipForm(slip, { warnings = [], title, canDelete = false, side = false } = {}) {
  const s = { ...slip };
  return sheet(`<h2>${h(title || (s.sourceFile ? '給与明細の確認' : '給与明細の手入力'))}</h2>
    ${s.sourceFile ? `<div class="tiny center">${icon('ti-file')}${h(s.sourceFile)}</div>` : ''}
    ${warnBox(warnings)}
    <form onsubmit="return false">
      <div class="two"><div class="field"><label>支給日</label><input name="payDate" type="date" value="${h(s.payDate)}"></div>
        <div class="field"><label>種別</label><select name="kind"><option ${s.kind === '給与' ? 'selected' : ''}>給与</option><option ${s.kind === '賞与' ? 'selected' : ''}>賞与</option></select></div></div>
      ${side ? `<div class="field"><label>副業先</label><input name="employer" value="${h(s.employer)}" list="employers"><datalist id="employers">${[...new Set(appData().sideSlips.map(x => x.employer))].map(e => `<option value="${h(e)}">`).join('')}</datalist></div>` : ''}
      <div class="slip-fields">${SLIP_FIELDS.map(k => `<div class="field"><label>${SLIP_LABELS[k][0]}${SLIP_LABELS[k][1] ? `<span class="hint">${SLIP_LABELS[k][1]}</span>` : ''}</label>
        ${moneyInput(k, s[k], ['incomeTax', 'otherDeduction', 'residentTax', 'payTotal'].includes(k))}</div>`).join('')}</div>
      <div class="calc-preview" data-summary></div>
      <div class="err" data-err></div>
      ${s.items?.length ? `<details class="items"><summary>読み取った明細項目(${s.items.length})</summary><table class="t">${s.items.map(i => `<tr><td>${i.isDeduction ? '控除' : '支給'}</td><td>${h(i.name)}</td><td>${yen(i.amount)}</td></tr>`).join('')}</table></details>` : ''}
      <div class="btn-row end">${canDelete ? `<button type="button" class="btn danger" data-delete>${icon('ti-trash')}削除</button><span class="grow"></span>` : ''}
        <button type="button" class="btn" data-cancel>キャンセル</button><button class="btn primary" data-ok>${s.id ? '保存' : '登録'}</button></div>
    </form>`, (el, done) => {
    const f = el.querySelector('form');
    const read = () => {
      const t = newSlip({ ...s, payDate: f.elements.payDate.value, kind: f.elements.kind.value, employer: side ? f.elements.employer.value.trim() : s.employer });
      for (const k of SLIP_FIELDS) t[k] = parseYen(f.elements[k].value);
      return t;
    };
    const update = () => {
      const t = read();
      if (SLIP_FIELDS.some(k => Number.isNaN(t[k]))) { el.querySelector('[data-summary]').textContent = '数字を入力してください'; return; }
      el.querySelector('[data-summary]').innerHTML = `額面 <b>${yen(slipGross(t))}</b> 円 ／ 控除計 ${yen(slipDeduction(t))} 円 ／ 手取り <b>${yen(slipTakeHome(t))}</b> 円<br><span class="tiny">振込額 ${yen(slipNetPay(t))} 円${side ? ` ／ 課税支給 ${yen(slipTaxable(t))} 円` : ''}</span>`;
    };
    f.addEventListener('input', update);
    f.addEventListener('click', e => {
      const b = e.target.closest('[data-neg]');
      if (b) { const inp = f.elements[b.dataset.neg]; const v = parseYen(inp.value) || 0; inp.value = yen(-v); update(); }
    });
    f.querySelectorAll('.with-unit input').forEach(inp => inp.addEventListener('blur', () => { const v = parseYen(inp.value); if (!Number.isNaN(v) && inp.value !== '') inp.value = yen(v); }));
    update();
    el.querySelector('[data-delete]')?.addEventListener('click', () => done('delete'));
    el.querySelector('[data-ok]').addEventListener('click', () => {
      const t = read();
      const err = !t.payDate ? '支給日を入力してください' : SLIP_FIELDS.some(k => Number.isNaN(t[k])) ? '金額は数字で入力してください' : side && !t.employer ? '副業先の名前を入力してください' : '';
      if (err) { el.querySelector('[data-err]').textContent = err; return; }
      done(t);
    });
  });
}

/** 副業先の名前を決める(明細ファイルごと) */
function employerForm(fileName, suggested) {
  const known = [...new Set(appData().sideSlips.map(s => s.employer))];
  return sheet(`<h2>副業先の給与明細</h2>
    <p class="msg">「${h(fileName)}」を副業先の給与明細として取り込みます。副業先(勤務先)の名前を入力・選択してください。</p>
    <form onsubmit="return false"><div class="field"><input name="employer" value="${h(suggested)}" list="emp-list" autocomplete="off"><datalist id="emp-list">${known.map(e => `<option value="${h(e)}">`).join('')}</datalist></div>
    <div class="tiny">同じ名前の明細は1つの副業先としてまとめて計算します。</div><div class="err" data-err></div>
    <div class="btn-row end"><button type="button" class="btn" data-cancel>スキップ</button><button class="btn primary" data-ok>OK</button></div></form>`, (el, done) => {
    el.querySelector('[data-ok]').addEventListener('click', () => {
      const v = el.querySelector('[name=employer]').value.trim();
      if (!v) { el.querySelector('[data-err]').textContent = '副業先の名前を入力してください'; return; }
      done(v);
    });
  });
}

/** 請求書(売上)・領収書(経費)1件の確認・修正・手入力。戻り値 { kind, invoice, expense } / 'delete' / undefined */
function sideDocForm(kind, invoice, expense, { warnings = null, allowKindChange = true, canDelete = false } = {}) {
  const source = kind === '請求書' ? invoice.source : expense.source;
  return sheet(`<h2>${source && source !== '手入力' ? '内容の確認' : '副業の請求書・経費'}</h2>
    ${source && source !== '手入力' ? `<div class="tiny center">${icon('ti-file')}${h(source)}</div>` : ''}
    ${warnings ? (warnings.length ? warnBox(warnings) : '<div class="tiny note-box">読み取った内容を確認してください(請求書・領収書は書式がまちまちなため、必ず確認が必要です)。</div>') : ''}
    <form onsubmit="return false">
      <div class="seg2 ${allowKindChange ? '' : 'locked'}">
        <label><input type="radio" name="kind" value="請求書" ${kind === '請求書' ? 'checked' : ''} ${allowKindChange ? '' : 'disabled'}><span>${icon('ti-file-invoice')}請求書<small>自分が出した副業の売上</small></span></label>
        <label><input type="radio" name="kind" value="領収書" ${kind !== '請求書' ? 'checked' : ''} ${allowKindChange ? '' : 'disabled'}><span>${icon('ti-receipt')}領収書・経費<small>支払った領収書・請求書</small></span></label></div>
      <div class="field"><label>日付</label><input name="date" type="date"></div>
      <div class="field"><label data-name-label></label><input name="name" autocomplete="off"></div>
      <div class="field"><label data-amount-label></label>${moneyInput('amount', 0)}</div>
      <div class="field" data-withheld><label>源泉徴収税額</label>${moneyInput('withheld', 0)}</div>
      <div class="calc-preview" data-summary></div><div class="err" data-err></div>
      <div class="btn-row end">${canDelete ? `<button type="button" class="btn danger" data-delete>${icon('ti-trash')}削除</button><span class="grow"></span>` : ''}
        <button type="button" class="btn" data-cancel>${warnings ? 'スキップ' : 'キャンセル'}</button><button class="btn primary" data-ok>登録</button></div>
    </form>`, (el, done) => {
    const f = el.querySelector('form');
    const cur = () => f.querySelector('[name=kind]:checked').value;
    const show = () => {
      const inv = cur() === '請求書';
      el.querySelector('[data-name-label]').textContent = inv ? '取引先(請求先)' : '内容・支払先';
      el.querySelector('[data-amount-label]').textContent = inv ? '報酬(税込・源泉徴収前)' : '金額(税込)';
      el.querySelector('[data-withheld]').hidden = !inv;
      f.elements.date.value = (inv ? invoice.date : expense.date) || todayYmd();
      f.elements.name.value = inv ? invoice.client : expense.description;
      f.elements.amount.value = yen(inv ? invoice.revenue : expense.amount);
      f.elements.withheld.value = yen(invoice.withheldTax);
      summary();
    };
    const summary = () => {
      el.querySelector('[data-summary]').textContent = cur() === '請求書'
        ? `振込される額 ${yen((parseYen(f.elements.amount.value) || 0) - (parseYen(f.elements.withheld.value) || 0))} 円(報酬 − 源泉徴収)`
        : '副業の必要経費として、業務委託の報酬から差し引きます';
    };
    f.querySelectorAll('[name=kind]').forEach(r => r.addEventListener('change', show));
    f.addEventListener('input', summary);
    show();
    el.querySelector('[data-delete]')?.addEventListener('click', () => done('delete'));
    el.querySelector('[data-ok]').addEventListener('click', () => {
      const amount = parseYen(f.elements.amount.value), withheld = parseYen(f.elements.withheld.value) || 0;
      if (!(amount > 0)) { el.querySelector('[data-err]').textContent = '金額を入力してください'; return; }
      if (!f.elements.date.value) { el.querySelector('[data-err]').textContent = '日付を入力してください'; return; }
      const k = cur();
      if (k === '請求書') done({ kind: k, invoice: { ...invoice, date: f.elements.date.value, client: f.elements.name.value.trim(), revenue: amount, withheldTax: Math.max(0, withheld) } });
      else done({ kind: k, expense: { ...expense, date: f.elements.date.value, description: f.elements.name.value.trim(), amount } });
    });
  });
}

/** 別収入(年額)の手入力 */
function sideIncomeForm(s, canDelete) {
  return sheet(`<h2>別収入(副業)の年額</h2><form onsubmit="return false">
    <div class="field"><label>名称(勤務先・取引先)</label><input name="name" value="${h(s.name)}"></div>
    <div class="field"><label>種類</label><select name="kind">${SIDE_KINDS.map(k => `<option ${k === s.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
    <div class="field"><label>収入金額(年)</label>${moneyInput('revenue', s.revenue)}</div>
    <div class="field" data-exp><label>必要経費</label>${moneyInput('expenses', s.expenses)}</div>
    <div class="field"><label>源泉徴収税額</label>${moneyInput('withheldTax', s.withheldTax)}</div>
    <div class="tiny">源泉徴収票がある場合は「支払金額」と「源泉徴収税額」を入れます。</div>
    <div class="btn-row end">${canDelete ? `<button type="button" class="btn danger" data-delete>${icon('ti-trash')}削除</button><span class="grow"></span>` : ''}
      <button type="button" class="btn" data-cancel>キャンセル</button><button class="btn primary" data-ok>保存</button></div></form>`, (el, done) => {
    const f = el.querySelector('form');
    const sync = () => { el.querySelector('[data-exp]').hidden = f.elements.kind.value === '副業給与'; };
    f.elements.kind.addEventListener('change', sync); sync();
    el.querySelector('[data-delete]')?.addEventListener('click', () => done('delete'));
    el.querySelector('[data-ok]').addEventListener('click', () => done({
      name: f.elements.name.value.trim(), kind: f.elements.kind.value, revenue: parseYen(f.elements.revenue.value) || 0,
      expenses: f.elements.kind.value === '副業給与' ? 0 : parseYen(f.elements.expenses.value) || 0, withheldTax: parseYen(f.elements.withheldTax.value) || 0,
    }));
  });
}

// ================= 取り込み・編集の流れ =================
const DUP_BUTTONS = [{ label: '上書きする', value: 'yes', cls: 'primary' }, { label: 'この明細はスキップ', value: 'no' }, { label: '取り込みを中止', value: 'cancel', cls: 'danger' }];

async function importPaySlips(files) {
  let added = 0, replaced = 0, skipped = 0, lastYear = null;
  const errors = [];
  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name, 'ja'))) {
    if (!isPdf(file)) { errors.push(`${file.name}: PDF以外は取り込めません`); continue; }
    let parsed;
    try {
      busy(`${file.name} を読み取っています…`);
      const { words } = await readPdfText(file);
      parsed = parsePaySlip(words, file.name);
    } catch (e) { errors.push(`${file.name}: ${e.message}`); continue; }
    finally { busy(null); }
    let slip = parsed.slip;
    if (parsed.warnings.length) {
      // 読み取りに不安がある明細は内容を確認してもらってから登録する
      slip = await editSlipForm(slip, { warnings: parsed.warnings });
      if (!slip) { skipped++; continue; }
    }
    const existing = findSlipByKey(slip, false);
    if (existing) {
      const a = await choose('明細の重複', `${slipTitle(slip)} の明細はすでに登録されています。上書きしますか？\n\n登録済み: 支給合計 ${yen(existing.payTotal)} 円 / 手取り ${yen(slipTakeHome(existing))} 円 (${existing.sourceFile})\n取り込み: 支給合計 ${yen(slip.payTotal)} 円 / 手取り ${yen(slipTakeHome(slip))} 円 (${slip.sourceFile})`, DUP_BUTTONS);
      if (a === 'cancel' || a === undefined) break;
      if (a === 'no') { skipped++; continue; }
      slip.id = existing.id; replaced++;
    } else added++;
    putSlip(slip);
    lastYear = yearOf(slip.payDate);
  }
  finishImport(lastYear, `新規 ${added} 件 / 上書き ${replaced} 件 / スキップ ${skipped} 件`, errors, '給与明細の取り込み');
}

async function finishImport(lastYear, summary, errors, title) {
  if (lastYear) { ui.year = lastYear; saveUi(); }
  changed();
  if (errors.length) await alertBox(title, `${summary}\n\n読み込めなかったファイル:\n${errors.join('\n')}`);
  else toast(`取り込み結果: ${summary}`, 3500);
}

/**
 * 副業のファイル(PDF・写真)。給与明細なら副業先の明細、
 * それ以外は請求書(売上)か領収書(経費)として読み、確認画面で種類と内容を確定する。
 */
async function importSideFiles(files) {
  let slips = 0, invoices = 0, expenses = 0, replaced = 0, skipped = 0, lastYear = null;
  const errors = [];
  let lastEmployer = appData().sideSlips.at(-1)?.employer || '';
  const askOverwrite = (what, existing, incoming) => choose('重複の確認', `${what} はすでに登録されています。上書きしますか？\n\n登録済み: ${existing}\n取り込み: ${incoming}`, DUP_BUTTONS);
  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name, 'ja'))) {
    const name = file.name;
    if (!isPdf(file) && !isImage(file)) { errors.push(`${name}: PDF か写真を選んでください`); continue; }
    try {
      let lines = null, ocr = false;
      if (isPdf(file)) {
        busy(`${name} を読み取っています…`);
        const r = await readPdfText(file).finally(() => busy(null));
        if (looksLikePaySlip(r.text)) {
          const parsed = parsePaySlip(r.words, name);
          let slip = parsed.slip;
          const known = appData().sideSlips.map(s => s.employer);
          const suggested = known.includes(parsed.employer) || !lastEmployer ? parsed.employer : lastEmployer;
          const who = await employerForm(name, suggested || parsed.employer);
          if (!who) { skipped++; continue; }
          slip.employer = lastEmployer = who;
          if (parsed.warnings.length) {
            slip = await editSlipForm(slip, { warnings: parsed.warnings, side: true });
            if (!slip) { skipped++; continue; }
          }
          const existing = findSlipByKey(slip, true);
          if (existing) {
            const a = await askOverwrite(`${slip.employer} の ${slipTitle(slip)}`, `課税支給 ${yen(slipTaxable(existing))} 円 (${existing.sourceFile})`, `課税支給 ${yen(slipTaxable(slip))} 円 (${slip.sourceFile})`);
            if (a === 'cancel' || a === undefined) break;
            if (a === 'no') { skipped++; continue; }
            slip.id = existing.id; replaced++;
          } else slips++;
          putSlip(slip, true);
          lastYear = yearOf(slip.payDate);
          continue;
        }
      }
      busy(`${name} を読み取っています…`);
      ({ lines, ocr } = await readDocumentLines(file, (pct, msg) => busy(`${name}: ${msg || '文字を読み取っています'} ${pct ? pct + '%' : ''}`)).finally(() => busy(null)));
      if (!lines.some(l => l.trim())) throw new Error('文字を認識できませんでした。手入力してください');
      const doc = parseSideDocument(lines, name);
      if (ocr) doc.warnings.unshift('画像を文字認識で読みました。読み間違いがあるので金額・日付を必ず確認してください。');
      const res = await sideDocForm(doc.kind, doc.invoice, doc.expense, { warnings: doc.warnings });
      if (!res || res === 'delete') { skipped++; continue; }
      if (res.kind === '請求書') {
        const inv = res.invoice;
        const existing = findInvoiceByKey(inv);
        if (existing) {
          const a = await askOverwrite(`${slashDate(inv.date)} ${inv.client} ${yen(inv.revenue)}円 の請求書`, existing.source, inv.source);
          if (a === 'cancel' || a === undefined) break;
          if (a === 'no') { skipped++; continue; }
          inv.id = existing.id; replaced++;
        } else invoices++;
        putInvoice(inv);
        lastYear = yearOf(inv.date);
      } else {
        const exp = res.expense;
        const existing = findExpenseByKey(exp);
        if (existing) {
          const a = await askOverwrite(`${slashDate(exp.date)} ${exp.description} ${yen(exp.amount)}円 の経費`, existing.source, exp.source);
          if (a === 'cancel' || a === undefined) break;
          if (a === 'no') { skipped++; continue; }
          exp.id = existing.id; replaced++;
        } else expenses++;
        putExpense(exp);
        lastYear = yearOf(exp.date);
      }
    } catch (e) {
      busy(null);
      errors.push(`${name}: ${e.message}`);
    }
  }
  finishImport(lastYear, `給与明細 ${slips} 件 / 請求書 ${invoices} 件 / 経費 ${expenses} 件 / 上書き ${replaced} 件 / スキップ ${skipped} 件`, errors, '副業ファイルの取り込み');
}

async function addSlipManual() {
  const now = new Date();
  const slip = await editSlipForm(newSlip({ payDate: `${ui.year}-${String(Math.min(12, now.getMonth() + 1)).padStart(2, '0')}-25` }));
  if (!slip) return;
  const existing = findSlipByKey(slip, false);
  if (existing) {
    if (!await confirmBox('明細の重複', `${slipTitle(slip)} の明細はすでに登録されています。上書きしますか？`, '上書きする')) return;
    slip.id = existing.id;
  }
  putSlip(slip);
  ui.year = yearOf(slip.payDate); saveUi();
  changed();
}
async function editSlip(id, side) {
  const slip = (side ? appData().sideSlips : appData().slips).find(s => s.id === id);
  if (!slip) return;
  const res = await editSlipForm(slip, { canDelete: true, side, title: side ? `${slip.employer} の給与明細` : undefined });
  if (!res) return;
  if (res === 'delete') {
    if (!await confirmBox('明細の削除', `${side ? slip.employer + ' ' : ''}${slipTitle(slip)} を削除しますか？`, '削除', 'danger')) return;
    removeRecords([id]); changed(); toast('削除しました'); return;
  }
  const conflict = findSlipByKey(res, side);
  if (conflict) {
    if (!await confirmBox('明細の重複', `${slipTitle(res)} の明細が別にあります。上書きしますか？`, '上書きする')) return;
    removeRecords([conflict.id], false);
  }
  putSlip(res, side);
  ui.year = yearOf(res.payDate); saveUi();
  changed();
}
async function editSideDocument(kind, target) {
  const defDate = `${ui.year}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(Math.min(28, new Date().getDate())).padStart(2, '0')}`;
  const inv = kind === '請求書' && target ? { ...target } : { date: defDate, client: '', revenue: 0, withheldTax: 0, source: '' };
  const exp = kind === '領収書' && target ? { ...target } : { date: defDate, description: '', amount: 0, source: '' };
  const res = await sideDocForm(kind, inv, exp, { allowKindChange: !target, canDelete: !!target });
  if (!res) return;
  if (res === 'delete') {
    const what = kind === '請求書' ? `${slashDate(target.date)} ${target.client} の請求書(報酬 ${yen(target.revenue)} 円)` : `${slashDate(target.date)} ${target.description} の経費(${yen(target.amount)} 円)`;
    if (!await confirmBox('削除', `${what}を削除しますか？`, '削除', 'danger')) return;
    removeRecords([target.id]); changed(); toast('削除しました'); return;
  }
  const item = res.kind === '請求書' ? res.invoice : res.expense;
  if (!item.source) item.source = '手入力';
  const conflict = res.kind === '請求書' ? findInvoiceByKey(item) : findExpenseByKey(item);
  if (conflict) {
    if (!await confirmBox('重複の確認', '同じ日付・相手・金額のものがすでにあります。上書きしますか？', '上書きする')) return;
    removeRecords([conflict.id], false);
  }
  if (res.kind === '請求書') putInvoice(item); else putExpense(item);
  ui.year = yearOf(item.date); saveUi();
  changed();
}
async function editSideIncome(index) {
  const list = [...yearData(appData(), ui.year).sideIncomes];
  const cur = index === undefined ? { name: '', kind: '業務委託報酬', revenue: 0, expenses: 0, withheldTax: 0 } : list[index];
  const res = await sideIncomeForm(cur, index !== undefined);
  if (!res) return;
  if (res === 'delete') list.splice(index, 1);
  else if (index === undefined) list.push(res);
  else list[index] = res;
  setYear(ui.year, { sideIncomes: list });
  changed();
}

async function importJsonFile(file) {
  let obj;
  try { obj = JSON.parse(await file.text()); } catch { await alertBox('取り込み', `${file.name} を読めませんでした(JSON ではありません)`); return; }
  const kind = detectJson(obj);
  if (kind === 'data') {
    if (!await confirmBox('Windows版のデータを取り込む', `「${file.name}」の給与明細・副業・本人家族の設定を取り込みます。同じ支給日・種別の明細などは上書きします。`, '取り込む')) return;
    const c = importWindowsData(obj);
    const years = yearsList(ui.year);
    if (!appData().slips.some(s => yearOf(s.payDate) === ui.year) && years.length) ui.year = years.find(y => appData().slips.some(s => yearOf(s.payDate) === y)) || ui.year;
    saveUi(); changed();
    await alertBox('取り込み完了', `給与明細 ${c.slips} 件 / 副業の明細 ${c.sideSlips} 件 / 請求書 ${c.invoices} 件 / 経費 ${c.expenses} 件 / 年の設定 ${c.years} 件\n（うち上書き ${c.replaced} 件）${syncConfigured() ? '\n\n同期すると iPhone などほかの端末にも反映されます。' : ''}`);
  } else if (kind === 'rates') {
    if (!await confirmBox('料率を取り込む', `「${file.name}」の料率(健保・厚年など)で、今の料率設定を置き換えますか？`, '取り込む')) return;
    importWindowsRates(obj); changed(); toast('料率を取り込みました');
  } else if (kind === 'backup') {
    if (!await confirmBox('バックアップから復元', `「${file.name}」の内容で、今のデータをすべて置き換えますか？${syncConfigured() ? '\n（同期しているほかの端末も置き換わります）' : ''}`, '復元する', 'danger')) return;
    importBackup(obj); changed(); toast('復元しました');
  } else {
    await alertBox('取り込み', `${file.name} は対応していないファイルです。Windows版の income_data.json / income_calc_settings.json、またはこのアプリのバックアップを選んでください。`);
  }
}

// ================= イベント =================
$main.addEventListener('change', e => {
  const t = e.target;
  if (t.matches('[data-year]')) { ui.year = Number(t.value); ui.bar = -1; saveUi(); render(); return; }
  const form = t.closest('form[data-form]');
  if (form?.dataset.form === 'profile') {
    const f = form.elements;
    setProfile({ isCareTarget: f.isCareTarget.checked, hasSpouse: f.hasSpouse.checked, generalDependents: Number(f.generalDependents.value),
      specificDependents: Number(f.specificDependents.value), elderlyDependents: Number(f.elderlyDependents.value) });
    scheduleSync(); toast('保存しました');
  }
  if (t.closest('[data-form="life"]')) {
    const v = t.value === '' ? 0 : parseYen(t.value);
    if (Number.isNaN(v) || v < 0) { toast('数字を入力してください'); return; }
    const cur = { ...EMPTY_LIFE, ...(yearData(appData(), ui.year).life || {}) };
    cur[t.name] = v;
    setYear(ui.year, { life: cur });
    changed();
    return;
  }
});
$main.addEventListener('input', e => {
  const form = e.target.closest('form[data-form="sim"]');
  if (form) {
    const input = readSimForm(form);
    try { localStorage.setItem(SIM_KEY, JSON.stringify(input)); } catch {}
    $main.querySelector('[data-sim-result]').innerHTML = simResultHtml(input);
  }
});
$main.addEventListener('focusout', e => {
  const t = e.target;
  if (t.matches('.with-unit input') && t.value !== '') { const v = parseYen(t.value); if (!Number.isNaN(v)) t.value = yen(v); }
});
$main.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.closest('[data-form="life"]')) e.target.blur();
});

/** ホームのカードから関係する画面へ */
function jump(to) {
  if (to !== 'yearend') { go(to); return; }
  go('guide');
  document.getElementById('guide-yearend')?.scrollIntoView({ block: 'start' });
}
$main.addEventListener('click', async e => {
  const card = e.target.closest('[data-jump]');
  if (card) { jump(card.dataset.jump); return; }
  const bar = e.target.closest('[data-bar]');
  if (bar) {
    const i = Number(bar.dataset.bar);
    ui.bar = ui.bar === i ? -1 : i;
    const { f } = compute();
    $main.querySelectorAll('.bars g.bar').forEach((g, j) => g.classList.toggle('sel', j === ui.bar));
    $main.querySelector('[data-bar-detail]').innerHTML = barDetail(f);
    return;
  }
  const slipBtn = e.target.closest('[data-edit-slip]');
  if (slipBtn) return editSlip(slipBtn.dataset.editSlip, !!slipBtn.dataset.side);
  const invBtn = e.target.closest('[data-edit-invoice]');
  if (invBtn) return editSideDocument('請求書', appData().sideInvoices.find(i => i.id === invBtn.dataset.editInvoice));
  const expBtn = e.target.closest('[data-edit-expense]');
  if (expBtn) return editSideDocument('領収書', appData().sideExpenses.find(i => i.id === expBtn.dataset.editExpense));
  const sideBtn = e.target.closest('[data-edit-side]');
  if (sideBtn) return editSideIncome(Number(sideBtn.dataset.editSide));
  const tab = e.target.closest('[data-side-tab]');
  if (tab) { ui.sideTab = tab.dataset.sideTab; saveUi(); render(); return; }

  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'import-slips') { const files = await pickFiles('application/pdf,.pdf'); if (files.length) importPaySlips(files); }
  else if (act === 'add-slip') addSlipManual();
  else if (act === 'import-side') { const files = await pickFiles('application/pdf,.pdf,image/*'); if (files.length) importSideFiles(files); }
  else if (act === 'add-side') editSideIncome();
  else if (act === 'add-invoice') editSideDocument('請求書', null);
  else if (act === 'add-expense') editSideDocument('領収書', null);
  else if (act === 'derived-info') {
    ui.sideTab = /業務委託/.test(b.textContent) ? 'invoices' : 'slips'; saveUi(); render();
    $main.querySelector('.tabs.in-card')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    toast('取り込んだファイルから集計した行です。修正・削除は「取り込んだファイル」で');
  }
  else if (act === 'sim-copy') copySim();
  else if (act === 'to-settings') go('settings');
  else if (act === 'help-to') { $main.querySelector('#' + b.dataset.to)?.scrollIntoView({ behavior: 'smooth' }); }
  else if (act === 'rates-reset') {
    const f = b.closest('form');
    for (const [k, v] of Object.entries(DEFAULT_RATES)) f.elements[k].value = v;
  }
  else if (act === 'rates-save') {
    const f = b.closest('form');
    const r = {};
    for (const k of Object.keys(DEFAULT_RATES)) {
      const v = Number(String(f.elements[k].value).normalize('NFKC').replace(/,/g, ''));
      if (!Number.isFinite(v) || v < 0 || (k !== 'residentPerCapita' && v > 100)) { f.querySelector('[data-err="rates"]').textContent = '料率は 0〜100 の数字で入力してください'; return; }
      r[k] = k === 'residentPerCapita' ? Math.round(v) : v;
    }
    setRates(r); changed(); toast('料率を保存しました');
  }
  else if (act === 'gen-token') {
    const a = new Uint8Array(18); crypto.getRandomValues(a);
    $main.querySelector('[name=token]').value = btoa(String.fromCharCode(...a)).replace(/[+/=]/g, '').slice(0, 24);
  }
  else if (act === 'sync') {
    const sf = $main.querySelector('[data-form="sync"]');
    if (sf && sf.contains(b)) {
      const bad = applySyncForm(sf);
      if (bad) { setSyncMsg('error', bad.msg); sf.querySelector(`[name=${bad.field}]`)?.focus(); return; }
    } else if (!syncConfigured()) { go('settings'); return; }
    setSyncMsg('busy', '同期しています…');
    try {
      const r = await syncNow();
      const msg = `同期しました（送信 ${r.pushed}件・受信 ${r.pulled}件）`;
      ui.syncMsg = { kind: 'ok', text: msg }; render(); toast(msg);
    } catch (err) { ui.syncMsg = { kind: 'error', text: err.message }; render(); }
  }
  else if (act === 'sync-qr') showSyncQr();
  else if (act === 'sync-scan') openSyncScanner();
  else if (act === 'import-win' || act === 'import-backup') {
    const files = await pickFiles('application/json,.json');
    for (const f of files) await importJsonFile(f);
  }
  else if (act === 'export-win') {
    download('income_data.json', exportWindowsData());
    setTimeout(() => download('income_calc_settings.json', exportWindowsRates()), 600);
    toast('income_data.json と income_calc_settings.json を書き出しました');
  }
  else if (act === 'export-backup') {
    const d = new Date();
    download(`年収計算表_バックアップ_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`, exportBackup());
  }
});

// ---------- ドラッグ＆ドロップ(PC) ----------
const $drop = document.getElementById('drop');
let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; $drop.hidden = false; $drop.querySelector('p').textContent = ui.view === 'side' ? '副業のファイルとして取り込む' : '給与明細として取り込む'; });
window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('dragleave', e => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $drop.hidden = true; });
window.addEventListener('drop', async e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; $drop.hidden = true;
  if (document.querySelector('.sheet-wrap')) return;
  const files = [...e.dataTransfer.files];
  const json = files.filter(f => /\.json$/i.test(f.name));
  for (const f of json) await importJsonFile(f);
  const rest = files.filter(f => !/\.json$/i.test(f.name));
  if (!rest.length) return;
  if (ui.view === 'side') importSideFiles(rest); else importPaySlips(rest);
});

// ---------- 描画 ----------
function render() {
  document.querySelectorAll('#nav button[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === ui.view));
  $main.className = 'view-' + ui.view;
  ({ home: renderHome, slips: renderSlips, side: renderSide, guide: renderGuide, sim: renderSim, settings: renderSettings, help: renderHelp }[ui.view] || renderHome)();
}
onSyncChange(() => {
  const pill = $main.querySelector('.sync-pill');
  if (pill) pill.outerHTML = syncPill();
});

// ---------- 起動 ----------
load();
render();
const linkCfg = parseSyncLink(location.hash);
if (linkCfg) {
  history.replaceState(null, '', location.pathname + location.search);   // 合言葉をアドレス欄・履歴に残さない
  setTimeout(() => acceptSyncConfig(linkCfg, 'リンク'), 300);
} else if (syncConfigured()) syncNow().then(r => { if (r?.pulled) render(); }).catch(() => {});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushSync();
  else if (syncConfigured()) syncNow().then(r => { if (r?.pulled && !document.querySelector('.sheet-wrap')) render(); }).catch(() => {});
});
window.addEventListener('pagehide', () => flushSync());
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW', err));
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
window.__aic = { state, appData, render, syncNow };
