// PDF・写真から文字を取り出す（端末の中で処理。ファイルは外部に送らない）
// 文字入りPDF: pdf.js で文字と座標を取り出す / スキャンPDF・写真: Tesseract.js で文字認識
import { joinOcrWords, ocrScore } from './parse.js';

const PDFJS_BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/';
const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const MAX_PAGES = 4;

const loaders = {};
function loadScript(src, name, what) {
  if (window[name]) return Promise.resolve(window[name]);
  loaders[src] ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve(window[name]);
    s.onerror = () => { delete loaders[src]; reject(new Error(`${what}の部品を取得できません（初回はオンラインが必要です）`)); };
    document.head.appendChild(s);
  });
  return loaders[src];
}

async function loadPdfJs() {
  const lib = await loadScript(PDFJS_BASE + 'build/pdf.min.js', 'pdfjsLib', 'PDF を読む');
  lib.GlobalWorkerOptions.workerSrc = PDFJS_BASE + 'build/pdf.worker.min.js';
  return lib;
}

export const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
export const isImage = f => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name || '');

async function openPdf(file) {
  const lib = await loadPdfJs();
  return lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: PDFJS_BASE + 'cmaps/', cMapPacked: true,
    standardFontDataUrl: PDFJS_BASE + 'standard_fonts/',
  }).promise;
}

const isFull = ch => /[^\x00-ÿ｡-ﾟ]/.test(ch);   // 全角(おおよそ1文字=文字の大きさ)

/**
 * PDF のページから「単語」(空白で区切られ、すき間なく続く文字のかたまり)と座標を取り出す。
 * 太字を「同じ文字を少しずらして2回描く」方式で表しているPDFがあるので、重なった同じ文字は1つにまとめる。
 */
function pageWords(items) {
  const letters = [];
  const kept = [];
  for (const it of items) {
    if (!it.str || !it.transform) continue;
    const [a, b, c, d, x0, y] = it.transform;
    if (Math.abs(b) > Math.abs(a) * 0.1) continue;   // 縦書き・回転した文字は対象外
    const size = Math.hypot(c, d) || Math.abs(a) || 10;
    const chars = [...it.str];
    const weights = chars.map(ch => isFull(ch) ? 1 : 0.5);
    const total = weights.reduce((s, w) => s + w, 0) || 1;
    const width = it.width || total * size;
    // 項目ごとの重ね描き(偽の太字)
    if (kept.slice(-6).some(k => k.str === it.str && Math.abs(k.y - y) < 1 && Math.abs(k.x - x0) < Math.max(width / chars.length, 1) * 0.5)) continue;
    kept.push({ str: it.str, x: x0, y });
    let x = x0;
    chars.forEach((ch, i) => {
      const w = width * weights[i] / total;
      const prev = letters[letters.length - 1];
      // 1文字ずつの重ね描き
      if (!(prev && prev.ch === ch && Math.abs(prev.y - y) < 1 && Math.abs(prev.x - x) < Math.max(prev.w, 1) * 0.5))
        letters.push({ ch, x, y, w, size });
      x += w;
    });
  }
  // 行(ベースライン)ごとに並べて、空白かすき間で単語に分ける
  letters.sort((p, q) => q.y - p.y);
  const rows = [];
  for (const l of letters) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - l.y) < Math.min(row.size, l.size) * 0.3) row.items.push(l);
    else rows.push({ y: l.y, size: l.size, items: [l] });
  }
  const words = [];
  for (const row of rows) {
    let cur = null;
    for (const l of row.items.sort((p, q) => p.x - q.x)) {
      const blank = /\s/.test(l.ch);
      if (cur && !blank && l.x - cur.right < Math.max(l.size, cur.size) * 0.2) { cur.text += l.ch; cur.right = Math.max(cur.right, l.x + l.w); continue; }
      if (cur) words.push(cur);
      cur = blank ? null : { text: l.ch, x: l.x, y: l.y, right: l.x + l.w, size: l.size };
    }
    if (cur) words.push(cur);
  }
  return words;
}

/** 同じ高さの単語を1行にまとめたテキスト行(上から順) */
function wordsToLines(words) {
  const groups = new Map();
  for (const w of words) {
    const k = Math.round(w.y / 4);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(w);
  }
  return [...groups].sort((a, b) => b[0] - a[0]).map(([, g]) => g.sort((a, b) => a.x - b.x).map(w => w.text).join(' '));
}

/** PDF の文字。{ words: ページごとの単語(座標付き)の配列, lines, text } */
export async function readPdfText(file) {
  const doc = await openPdf(file);
  const pages = [];
  for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGES); p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    pages.push(pageWords(tc.items));
  }
  const words = pages.flat();
  const lines = pages.flatMap(wordsToLines);
  return { doc, words, lines, text: words.map(w => w.text).join('') };
}

// ---------- 文字認識（Tesseract.js） ----------
let workerPromise = null;
let progressCb = () => {};
async function getWorker() {
  workerPromise ??= (async () => {
    const T = await loadScript(TESSERACT_URL, 'Tesseract', '文字認識');
    const w = await T.createWorker(['jpn', 'eng'], 1, {
      logger: m => { if (m.status === 'recognizing text') progressCb(Math.round(m.progress * 100)); },
    });
    await w.setParameters({ tessedit_pageseg_mode: '4' });   // 表・領収書に向く
    return w;
  })().catch(e => { workerPromise = null; throw e; });
  return workerPromise;
}

function rotate(src, deg) {
  if (!deg) return src;
  const c = document.createElement('canvas');
  const swap = deg % 180 !== 0;
  c.width = swap ? src.height : src.width;
  c.height = swap ? src.width : src.height;
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate(deg * Math.PI / 180);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

async function ocrCanvas(canvas, onProgress) {
  const worker = await getWorker();
  // 横向きにスキャンされた領収書もあるので、読めなければ90°ずつ回して一番よく読めた向きを使う
  let best = [], bestScore = -1;
  for (const deg of [0, 270, 90, 180]) {
    progressCb = pct => onProgress(pct, deg ? '向きを変えて読み直しています' : '文字を読み取っています');
    const { data } = await worker.recognize(rotate(canvas, deg));
    const lines = data.text.split('\n').map(joinOcrWords).filter(Boolean);
    const score = ocrScore(lines);
    if (score > bestScore) { best = lines; bestScore = score; }
    if (score >= 6) break;   // 十分読めていれば残りの向きは試さない
  }
  return best;
}

async function imageToCanvas(file, maxSide = 2200) {
  const bmp = await createImageBitmap(file).catch(() => null);
  let img = bmp;
  if (!img) {
    img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('画像を開けません（HEICの場合は「互換性優先」で撮影するかPDFにしてください）'));
      el.src = URL.createObjectURL(file);
    });
  }
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/**
 * 請求書・領収書の文字行。文字入りPDFはそのまま、スキャンPDF・写真は文字認識。
 * 戻り値 { lines, ocr: 文字認識を使ったか, text: 文字入りPDFの全文 }
 */
export async function readDocumentLines(file, onProgress = () => {}) {
  if (isPdf(file)) {
    onProgress(0, 'PDF を開いています');
    const r = await readPdfText(file);
    if (r.text.replace(/\s/g, '').length >= 10) return { lines: r.lines, ocr: false, text: r.text };
    // 文字情報がない(スキャン・写真の)PDFはページを画像にして文字認識する
    const lines = [];
    const n = Math.min(r.doc.numPages, 3);
    for (let p = 1; p <= n; p++) {
      const page = await r.doc.getPage(p);
      const vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, 2200 / Math.max(vp0.width, vp0.height)) });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      // intent:'print' は画面描画の待ち合わせを使わないので、裏に回っても止まらない
      await page.render({ canvasContext: c.getContext('2d', { willReadFrequently: true }), viewport: vp, intent: 'print' }).promise;
      lines.push(...await ocrCanvas(c, (pct, msg) => onProgress(Math.round(((p - 1) + pct / 100) / n * 100), msg)));
    }
    return { lines, ocr: true, text: '' };
  }
  if (isImage(file)) {
    onProgress(0, '画像を準備しています');
    return { lines: await ocrCanvas(await imageToCanvas(file), onProgress), ocr: true, text: '' };
  }
  throw new Error('PDF か写真（画像）を選んでください');
}
