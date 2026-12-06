// TWIST RUSH：読み込んだ絵・曲・声をスマホに残す（2回目から速く開く）
// v2：読み込みに失敗したときや、ログイン画面などへ飛ばされたときは、その結果を絵として使わない
const CACHE = 'tr-assets-v2';   // 名前を変えると全部取り直しになるので変えない（2026-12-06 のHTML掃除は activate で）
// sw-rev 2026-12-06a
self.addEventListener('install', e => self.skipWaiting());
// 2026-12-06 本人「火力炉がない」：まだ無い絵を読みに行ったとき、サイトはゲームの画面（HTML）を200で返す → それを絵として残していた。
//   残してあるもののうち、絵・曲・声なのに中身がHTMLのものを消す（ほかの残してあるものはそのまま）
const isHtml = r => /text\/html/i.test((r && r.headers.get('content-type')) || '');
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tr-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => caches.open(CACHE)).then(ca => ca.keys().then(rs => Promise.all(rs.map(q => ca.match(q).then(r => isHtml(r) ? ca.delete(q) : 0))))).catch(() => {})
    .then(() => self.clients.claim())));
// ちゃんと読めた（同じサイトの、飛ばされていない、200の）ものだけ
const okRes = r => r && r.ok && r.status === 200 && r.type === 'basic' && !r.redirected;
const okAsset = r => okRes(r) && !isHtml(r);   // 絵・曲・声：HTMLが返ってきたら残さない（まだ無いファイル）
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;            // サーバー（api.twistrush.com）などはそのまま
  if (req.headers.has('range')) return;                                         // 曲や動画の途中読みはそのまま
  if (url.pathname === '/' || url.pathname === '/index.html') {
    // ゲーム本体：いつも新しいものを取りに行く。電波がないときだけ残してあるもの
    e.respondWith(fetch(req).then(r => { if (okRes(r)) { const c = r.clone(); caches.open('tr-page').then(ca => ca.put('/', c)); } return r; })
      .catch(() => caches.open('tr-page').then(ca => ca.match('/')).then(r => r || fetch(req))));
    return;
  }
  if (!/^\/(img|bgm|voice|video)\//.test(url.pathname)) return;
  // 絵・曲・声：残してあればすぐ使い、裏で新しくしておく。残していないときは、ふつうに読む
  // v3：残してあるものはそのまま使う（毎回裏で取り直すと、スマホの通信を食って他の絵が遅れていた）
  e.respondWith(caches.open(CACHE).then(ca => ca.match(req)).then(hit => {
    if (hit && !isHtml(hit)) return hit;
    const net = fetch(req).then(r => { if (okAsset(r)) caches.open(CACHE).then(ca => ca.put(req, r.clone())).catch(() => {}); return r; });
    return net;
  }).catch(() => fetch(req)));
});
