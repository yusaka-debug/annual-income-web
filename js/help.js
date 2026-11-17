// ヘルプ（図解）。のりもの維持費と同じ作り。色は CSS 変数を使うのでダークモードでもそのまま読める
export const box = (x, y, w, h, title, sub = '', cls = '') => `
  <rect class="bx ${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/>
  ${title ? `<text class="t" x="${x + w / 2}" y="${y + (sub ? h / 2 - 4 : h / 2 + 5)}" text-anchor="middle">${title}</text>` : ''}
  ${sub ? `<text class="s" x="${x + w / 2}" y="${y + (title ? h / 2 + 14 : h / 2 + 4)}" text-anchor="middle">${sub}</text>` : ''}`;
export const arrow = (x1, y1, x2, y2, label = '', both = false) => `
  <line class="ar" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" marker-end="url(#ah)" ${both ? 'marker-start="url(#ah)"' : ''}/>
  ${label ? `<text class="s" x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 7}" text-anchor="middle">${label}</text>` : ''}`;
const num = (x, y, n) => `<circle class="num" cx="${x}" cy="${y}" r="11"/><text class="n" x="${x}" y="${y + 4}" text-anchor="middle">${n}</text>`;
export const svg = (w, h, body, label) => `<div class="dg-wrap"><svg class="dg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">
  <defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="ah"/></marker></defs>${body}</svg></div>`;

const TOC = [
  ['h-store', 'データの保存場所', 'ti-database'],
  ['h-setup', '同期のはじめかた', 'ti-plug-connected'],
  ['h-sync', '同期のしくみ', 'ti-refresh'],
  ['h-import', '取り込めるもの', 'ti-file-import'],
  ['h-forecast', '年収見込みの出し方', 'ti-chart-bar'],
  ['h-side', '副業と確定申告', 'ti-briefcase'],
  ['h-words', '用語・表示の意味', 'ti-book'],
  ['h-faq', 'こんなときは', 'ti-help-circle'],
];

export function helpHtml() {
  const store = svg(640, 290, `
    ${box(10, 40, 160, 70, 'iPhone のアプリ', '端末の中に保存')}
    ${box(10, 150, 160, 70, 'PC のブラウザ', '端末の中に保存')}
    ${box(470, 95, 160, 70, 'Windows版（exe）', 'income_data.json')}
    ${box(225, 85, 190, 90, 'スプレッドシート', '自分の Google アカウント', 'acc')}
    ${arrow(172, 75, 223, 112, '', true)}
    ${arrow(172, 185, 223, 150, '', true)}
    ${arrow(468, 130, 417, 130, '', true)}
    <text class="s" x="320" y="232" text-anchor="middle">端末・ブラウザ・exe ごとに保存場所は別。同期を設定するとスプレッドシートで全部が揃う</text>
    <text class="s" x="320" y="256" text-anchor="middle">同期なし ＝ その端末だけ（右上に「端末のみ」と表示）</text>
    <text class="s" x="320" y="278" text-anchor="middle">給与の金額はあなたのスプレッドシートにだけ保存。アプリの公開ページには入りません</text>`, 'データの保存場所の図');

  const setup = svg(640, 330, `
    <text class="t" x="10" y="20">① Google 側（個人の Google アカウントで、最初に1回だけ）</text>
    ${box(10, 34, 140, 64, 'スプレッドシート', '新しく作る・共有しない')}
    ${arrow(152, 66, 168, 66)}
    ${box(170, 34, 140, 64, 'Apps Script', 'Code.gs を貼って保存')}
    ${arrow(312, 66, 328, 66)}
    ${box(330, 34, 140, 64, '合言葉を登録', 'プロパティ TOKEN')}
    ${arrow(472, 66, 488, 66)}
    ${box(490, 34, 140, 64, 'ウェブアプリで公開', '実行:自分／アクセス:全員', 'acc')}
    <text class="s" x="560" y="118" text-anchor="middle">→ URL（…/exec）が出る</text>
    <text class="t" x="10" y="156">② PC（Windows版）に URL と合言葉を入れる</text>
    ${box(10, 170, 300, 64, '📱 スマホ同期 → 保存して今すぐ同期', '合言葉は「🎲 ランダムに作る」で作れる')}
    ${arrow(312, 202, 368, 202, '同期できたら')}
    ${box(370, 170, 260, 64, 'QR コードが表示される', '合言葉入り：人に見せない', 'acc')}
    <text class="t" x="10" y="270">③ iPhone で QR を読む</text>
    ${box(10, 284, 300, 40, '', 'ホーム画面のアイコンから開く → 設定')}
    ${arrow(312, 304, 368, 304)}
    ${box(370, 284, 260, 40, '', '「QRコードを読み取って設定」→ 自動で同期')}`, '同期のはじめかたの図');

  const sync = svg(640, 210, `
    ${box(10, 20, 130, 60, '保存・削除', '端末にすぐ保存')}
    ${arrow(142, 50, 178, 50, '数秒後')}
    ${box(180, 20, 130, 60, '変更分を送る', '前回の同期以降')}
    ${arrow(312, 50, 348, 50)}
    ${box(350, 20, 130, 60, 'シートで比較', '新しい方を残す', 'acc')}
    ${arrow(482, 50, 508, 50)}
    ${box(510, 20, 120, 60, '全件を受け取る', '端末も新しい方')}
    <text class="t" x="10" y="122">同期するタイミング</text>
    ${['アプリを開いたとき', '画面に戻ったとき', '保存・削除の数秒後', '同期ボタンを押したとき'].map((t, i) => `
      <rect class="bx chip" x="${10 + i * 157}" y="134" width="148" height="34" rx="17"/><text class="s" x="${84 + i * 157}" y="156" text-anchor="middle">${t}</text>`).join('')}
    <text class="s" x="10" y="196">同じ明細を2台で直したときは、後から保存した方が残ります。削除もほかの端末に伝わります。</text>`, '同期の流れの図');

  const forecastDg = svg(640, 200, `
    ${Array.from({ length: 12 }, (_, i) => {
      const actual = i < 9;
      const hgt = actual ? [62, 60, 64, 61, 63, 62, 60, 66, 62][i] : 62;
      return `<rect class="bar ${actual ? 'act' : 'est'}" x="${20 + i * 40}" y="${130 - hgt}" width="30" height="${hgt}" rx="3"/>
        <text class="s" x="${35 + i * 40}" y="148" text-anchor="middle">${i + 1}月</text>`;
    }).join('')}
    <rect class="bar bonus" x="500" y="40" width="30" height="90" rx="3"/><text class="s" x="515" y="148" text-anchor="middle">賞与</text>
    <rect class="bar act" x="560" y="20" width="14" height="14" rx="3"/><text class="s" x="580" y="31">実績</text>
    <rect class="bar est" x="560" y="42" width="14" height="14" rx="3"/><text class="s" x="580" y="53">平均で予想</text>
    <rect class="bar bonus" x="560" y="64" width="14" height="14" rx="3"/><text class="s" x="580" y="75">賞与見込み</text>
    <text class="t" x="10" y="178">年収見込み ＝ 取り込んだ明細 ＋ まだの月（取り込んだ月の平均）＋ 今後の賞与見込み</text>
    <text class="s" x="10" y="196">立替経費は年収に入れません。額面＝支給合計−立替経費、手取り＝額面−社会保険料・税金</text>`, '年収見込みの図');

  const side = svg(640, 200, `
    ${box(10, 20, 190, 64, '副業の所得', '売上 − 経費（＋副業給与）')}
    ${arrow(202, 52, 248, 52)}
    <polygon class="bx dec" points="350,14 450,52 350,90 250,52"/>
    <text class="t" x="350" y="49" text-anchor="middle">20万円を</text><text class="t" x="350" y="67" text-anchor="middle">超える？</text>
    ${arrow(452, 52, 488, 52, 'はい')}
    ${box(490, 20, 140, 64, '確定申告', '翌年2/16〜3/15', 'acc')}
    ${arrow(350, 92, 350, 128)}<text class="s" x="360" y="114">いいえ</text>
    ${box(250, 130, 200, 56, '住民税の申告だけ', '市区町村へ（所得税は不要）')}
    <text class="s" x="490" y="112">会社に知られにくくするには</text>
    <text class="s" x="490" y="130">住民税を「自分で納付」に</text>
    <text class="s" x="490" y="148">（詳しくは「ガイド」タブ）</text>`, '副業の確定申告の判断の図');

  const docs = [
    ['ti-receipt', '本業の給与明細', '文字が選べる PDF（会社の給与ソフトが出すもの）。賞与明細も同じ。旧書式（和暦）も読めます。'],
    ['ti-briefcase', '副業先の給与明細', '副業タブから取り込み、副業先の名前を付けます。'],
    ['ti-file-invoice', '請求書（売上）', '自分が出した請求書。「御中」がある書類は売上として読み、源泉徴収も読み取ります。'],
    ['ti-receipt-2', '領収書（経費）', 'ETC 利用証明書・駐車場・交通費など。「様」がある書類は経費として読みます。'],
    ['ti-camera', '写真・スキャン PDF', '請求書・領収書はスマホで撮った写真も可。文字認識なので、保存前に必ず数字を確認してください。'],
    ['ti-device-desktop', 'Windows版のデータ', '設定 →「Windows版のデータを取り込む」で income_data.json を選ぶ（同期していれば不要）。'],
  ];
  const words = [
    ['額面', '支給合計から立替経費を引いたもの。年収（給与収入）はこれの合計'],
    ['手取り', '額面から社会保険料・所得税・住民税などを引いたもの（立替経費は含めない）'],
    ['振込額', '実際に口座に入る額。立替経費の精算分も入っている'],
    ['立替経費', '会社の経費を立て替えて精算されたお金。収入ではないので年収から外す'],
    ['課税支給額', '額面から通勤手当など非課税の分を引いたもの。所得税の計算に使う'],
    ['年末調整の見込み', '1年分の所得税を計算し直したとき、戻る（＋）か追加で引かれる（−）かの予想'],
    ['20万円ライン', '会社員の副業所得が年20万円を超えると確定申告が必要'],
  ];
  const pills = [
    ['ti-cloud-off', '端末のみ', '同期していない。データはこの端末（このブラウザ）だけにある'],
    ['ti-cloud-check', '同期済み', 'スプレッドシートと揃っている'],
    ['ti-cloud-upload', '未同期', 'まだ送っていない変更がある（数秒で自動送信）'],
    ['ti-cloud-x', '同期エラー', '通信できない・合言葉が違うなど。押すと再試行し、理由を表示'],
  ];
  const faq = [
    ['合言葉と URL はどこで分かる？', 'どちらも自分で作るものです。URL は Apps Script で「デプロイ → 新しいデプロイ（ウェブアプリ）」をしたときに表示される https://script.google.com/macros/s/…/exec です（あとからは「デプロイを管理」で確認）。合言葉は Apps Script の「プロジェクトの設定 → スクリプト プロパティ」の TOKEN の値です。一度設定すれば、PC の「📱 スマホ同期」画面やこのアプリの設定画面に入っています。'],
    ['入れたはずのデータが無い', '別の端末・別のブラウザで入れたデータは、同期していないと見えません。iPhone は Safari のタブとホーム画面のアイコンでも保存場所が別なので、いつもホーム画面のアイコンから開いてください。'],
    ['「合言葉が一致しません」と出る', 'アプリに入れた合言葉と、Apps Script のスクリプトプロパティ TOKEN が同じか確認してください（前後の空白にも注意）。'],
    ['「サーバーの応答を読めません」と出る', 'URL が …/exec で終わっているか、デプロイの「アクセスできるユーザー」が「全員」になっているか確認してください。Code.gs を直したときは「デプロイを管理 → 編集 → 新バージョン」で更新が必要です。'],
    ['のりもの維持費の URL を入れてしまった', 'このアプリは別アプリの URL を自動ではじくので、データは混ざりません。年収計算表用のスプレッドシートを別に作ってください。'],
    ['読み取った数字が違う', '給与明細は PDF をそのまま使うと正確です。写真の読み取りは間違えることがあるので、確認画面で直してから保存してください。'],
    ['新しい版が出たのに画面が古い', 'アプリを一度閉じて開き直すか、ブラウザで再読み込みしてください。'],
  ];

  return `
  <div class="help">
    <div class="card help-toc">${TOC.map(([id, t, ic]) => `<button class="chip-btn" data-act="help-to" data-to="${id}"><i class="ti ${ic}" aria-hidden="true"></i>${t}</button>`).join('')}</div>

    <h2 id="h-store">データの保存場所</h2>
    <div class="card">${store}
      <p>データはまず<b>今使っている端末（ブラウザ）の中</b>に保存されます。iPhone のアプリ・PC のブラウザ・Windows版（exe）は<b>それぞれ別の保存場所</b>です。
      同期をつなぐと、どこで取り込んだ明細も<b>あなたの Google スプレッドシート</b>に集まり、全部で同じ内容になります。端末のデータが消えても、同期していればスプレッドシートから戻ります。</p></div>

    <h2 id="h-setup">同期のはじめかた</h2>
    <div class="card">${setup}
      <p>副業の情報も入るので、スプレッドシートは<b>会社のアカウントではなく個人の Google アカウント</b>で作り、誰とも共有しないでください。
      Code.gs は Windows版の「📱 スマホ同期 → Code.gs を開く」で表示できます。URL と合言葉は自分で作るもので、アプリの作者を含めほかの人は知りません。</p>
      <p>iPhone は Safari でアプリのページを開き、共有ボタン →「ホーム画面に追加」してから、<b>ホーム画面のアイコン</b>で開いて QR を読み取ります。</p></div>

    <h2 id="h-sync">同期のしくみ</h2>
    <div class="card">${sync}
      <p>スプレッドシートの窓口は Apps Script（Google の無料の仕組み）です。URL と合言葉を知っている端末だけが読み書きできます。</p></div>

    <h2 id="h-import">取り込めるもの</h2>
    <div class="card"><dl class="words">${docs.map(([ic, t, d]) => `<dt><i class="ti ${ic}"></i> ${t}</dt><dd>${d}</dd>`).join('')}</dl>
      <p class="tiny">読み取りは端末の中で行います（外部に送らない・無料）。初回だけ部品をダウンロードします。PC は画面にファイルをドロップしても取り込めます。同じ支給日・種別の明細は上書きするか確認します。</p></div>

    <h2 id="h-forecast">年収見込みの出し方</h2>
    <div class="card">${forecastDg}
      <p>まだ届いていない月は、取り込んだ月の平均で埋めて1年分を予想します。賞与はホームの「今後支給される賞与の見込み」に入れると足されます（賞与の明細を取り込んだら 0 に戻す）。</p></div>

    <h2 id="h-side">副業と確定申告</h2>
    <div class="card">${side}
      <p>副業タブで、申告が必要かどうか・納める税額の目安・申告書に書く内容を表示します。手続きの流れ・年末調整・会社に知られにくくする方法は<b>「ガイド」タブ</b>に図解があります。</p></div>

    <h2 id="h-words">用語・表示の意味</h2>
    <div class="card"><dl class="words">${words.map(([t, d]) => `<dt>${t}</dt><dd>${d}</dd>`).join('')}</dl>
      <h3 style="margin-top:14px">右上の同期の表示</h3>
      <dl class="words">${pills.map(([ic, t, d]) => `<dt><i class="ti ${ic}"></i> ${t}</dt><dd>${d}</dd>`).join('')}</dl></div>

    <h2 id="h-faq">こんなときは</h2>
    <div class="card">${faq.map(([q, a]) => `<details class="faq"><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </div>`;
}
