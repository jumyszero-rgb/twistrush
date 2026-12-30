import { arenaHome, arenaSetDefense, arenaFight } from './arena.js';
import { RENT_SCHEMA, rentHome, rentAct } from './rent.js';
import { CASINO_SCHEMA, casinoLuck, casinoLog, casinoTopPost } from './casino.js';
import { FRIEND_SCHEMA, friendHome, friendAct, friendForget, friendPoll, friendAnswer, friendInviteCancel } from './friends.js';
import { Lobby, Room, MEDAL, MEDAL_SHOP, VS_KINDS, medalOf, medalDaily, medalTake, medalMonthLeft, medalGive, vsTop, vsRewards, vsClaim, vsCpuDone } from './vs.js';
export { Lobby, Room };
// TWIST RUSH サーバー（Cloudflare Workers + D1）
//   ・ログイン（Google／LINE／Microsoft）  ・セーブの保存と読み込み
//   ・ゴールドコインの残高（Web・Android・iOSで共通）  ・ランキング（ゲスト登録でも載る）
// テーブルは最初のアクセスで自動で作る。SESSION_SECRET を入れていなければ、署名用の秘密もデータベースに自動で作る
// 時刻はすべて UNIX秒（UTC）。

const enc = new TextEncoder(), dec = new TextDecoder();
const nowSec = () => Math.floor(Date.now() / 1000);
const SESSION_DAYS = 90;                    // ログイン状態が続く日数
const SAVE_MAX_BYTES = 400 * 1024;          // セーブ1件の上限（ベータ版の引き継ぎ）
// 2026-12-07 セーブが大きくなって保存できず、3日分消えた → 圧縮して送る・保存する。上限も上げる
const SAVE_BODY_MAX = 1536 * 1024;          // 送られてくる中身（圧縮したもの）の上限
const SAVE_RAW_MAX = 8 * 1024 * 1024;       // ほどいた中身の上限
const SAVE_STORE_MAX = 1900 * 1000;         // データベース1行の上限（D1は2MB）
const SV_OWNER = '6DruEp95pgKGchmj';         // 運営（ほかの人のデータを戻せる）
const GOLD_SOURCES = ['free', 'web', 'google', 'apple'];   // どこで手に入れたか
const PAID_SOURCES = ['web', 'google', 'apple'];           // 買ったゴールド（購入ごとに期限つきで持つ）
const GOLD_DAYS = 180;                                     // 買ったゴールドの有効期間（購入から180日）
const GUEST_PER_IP_DAY = 20;                // 同じ場所から1日に作れるゲストの数
// テーブル（schema.sql と同じ。何度流しても大丈夫）
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS accounts ( id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, last_login INTEGER NOT NULL, banned INTEGER NOT NULL DEFAULT 0 )",
  "CREATE TABLE IF NOT EXISTS identities ( provider TEXT NOT NULL, sub TEXT NOT NULL, account_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (provider, sub) )",
  "CREATE INDEX IF NOT EXISTS idx_ident_account ON identities(account_id)",
  "CREATE TABLE IF NOT EXISTS saves ( account_id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL, device TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL )",
  // 2026-12-07 本人のデータが古い端末の保存で3日前に戻った → 上書きする前の保存を残す（1人10件まで）。設定からえらんで戻せる
  "CREATE TABLE IF NOT EXISTS save_hist ( id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, rev INTEGER NOT NULL, data TEXT NOT NULL, device TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL, saved_at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_save_hist ON save_hist(account_id, id)",
  // 2026-12-07 引っ越し方式：1つのアカウントを使えるのは1台（端末ごとの印 did）だけ。ほかの端末は「この端末で遊ぶ」を押して引っ越す
  "CREATE TABLE IF NOT EXISTS active_dev ( account_id TEXT PRIMARY KEY, did TEXT NOT NULL, device TEXT NOT NULL DEFAULT '', since INTEGER NOT NULL )",
  "CREATE TABLE IF NOT EXISTS wallet ( account_id TEXT NOT NULL, source TEXT NOT NULL, balance INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account_id, source) )",
  "CREATE TABLE IF NOT EXISTS ledger ( id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, source TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT NOT NULL, created_at INTEGER NOT NULL )",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_ref ON ledger(account_id, ref, source)",
  "CREATE INDEX IF NOT EXISTS idx_ledger_time ON ledger(created_at)",
  "CREATE TABLE IF NOT EXISTS scores ( id INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT NOT NULL, name TEXT NOT NULL, mode TEXT NOT NULL, score INTEGER NOT NULL, blocks INTEGER NOT NULL DEFAULT 0, dur INTEGER NOT NULL DEFAULT 0, ver TEXT NOT NULL DEFAULT '', log TEXT, created_at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_scores_mode_time ON scores(mode, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_scores_mode_score ON scores(mode, score DESC)",
  "CREATE INDEX IF NOT EXISTS idx_scores_player ON scores(player, created_at)",
  "CREATE TABLE IF NOT EXISTS meta ( k TEXT PRIMARY KEY, v TEXT NOT NULL )",
  "CREATE TABLE IF NOT EXISTS daily_active ( day TEXT NOT NULL, did TEXT NOT NULL, PRIMARY KEY (day, did) )",
  "CREATE TABLE IF NOT EXISTS purchases ( id TEXT PRIMARY KEY, account_id TEXT NOT NULL, sku TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0, claimed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_purchases_acc ON purchases(account_id, claimed)",
  "CREATE TABLE IF NOT EXISTS ents ( account_id TEXT PRIMARY KEY, pass_until INTEGER NOT NULL DEFAULT 0, pass_sub TEXT NOT NULL DEFAULT '', pass_auto INTEGER NOT NULL DEFAULT 0, noads INTEGER NOT NULL DEFAULT 0, first INTEGER NOT NULL DEFAULT 0, customer TEXT NOT NULL DEFAULT '' )",
  "CREATE TABLE IF NOT EXISTS pay_birth ( account_id TEXT PRIMARY KEY, birth TEXT NOT NULL, created_at INTEGER NOT NULL )",
  "CREATE TABLE IF NOT EXISTS votes ( month TEXT NOT NULL, account_id TEXT NOT NULL, cid TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (month, account_id, cid) )",
  "CREATE INDEX IF NOT EXISTS idx_votes_month ON votes(month, cid)",
  "CREATE TABLE IF NOT EXISTS vote_free ( account_id TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (account_id, day) )",
  "CREATE TABLE IF NOT EXISTS vote_refs ( ref TEXT PRIMARY KEY, account_id TEXT NOT NULL, n INTEGER NOT NULL, created_at INTEGER NOT NULL )",
  "CREATE TABLE IF NOT EXISTS guest_log ( ip TEXT NOT NULL, t INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_guest_log ON guest_log(ip, t)",
  "CREATE TABLE IF NOT EXISTS reward_claims ( account_id TEXT NOT NULL, month TEXT NOT NULL, mode TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (account_id, month, mode) )",
  "CREATE TABLE IF NOT EXISTS medals ( account_id TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0, daily TEXT NOT NULL DEFAULT '' )",
  "CREATE TABLE IF NOT EXISTS medal_log ( id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_medal_log ON medal_log(account_id, created_at)",
  "CREATE TABLE IF NOT EXISTS ratings ( account_id TEXT NOT NULL, kind TEXT NOT NULL, rate INTEGER NOT NULL, win INTEGER NOT NULL DEFAULT 0, lose INTEGER NOT NULL DEFAULT 0, draw INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (account_id, kind) )",
  "CREATE INDEX IF NOT EXISTS idx_ratings ON ratings(kind, rate DESC)",
  "CREATE TABLE IF NOT EXISTS ratings_month ( account_id TEXT NOT NULL, kind TEXT NOT NULL, month TEXT NOT NULL, rate INTEGER NOT NULL, games INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account_id, kind, month) )",
  "CREATE INDEX IF NOT EXISTS idx_ratings_month ON ratings_month(kind, month, rate DESC)",
  "CREATE TABLE IF NOT EXISTS defense ( account_id TEXT PRIMARY KEY, team TEXT NOT NULL, power INTEGER NOT NULL, updated_at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_defense_power ON defense(power)",
  "CREATE TABLE IF NOT EXISTS arena ( account_id TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0, points INTEGER NOT NULL DEFAULT 1000, win INTEGER NOT NULL DEFAULT 0, lose INTEGER NOT NULL DEFAULT 0, day TEXT NOT NULL DEFAULT '', tries INTEGER NOT NULL DEFAULT 0 )",
  "CREATE TABLE IF NOT EXISTS arena_log ( id INTEGER PRIMARY KEY AUTOINCREMENT, defender TEXT NOT NULL, attacker TEXT NOT NULL, attacker_name TEXT NOT NULL, attacker_cc TEXT NOT NULL DEFAULT '', win INTEGER NOT NULL, created_at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_arena_log ON arena_log(defender, created_at)",
  "CREATE TABLE IF NOT EXISTS gold_lots ( id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, source TEXT NOT NULL, amount INTEGER NOT NULL, left_n INTEGER NOT NULL, bought_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, ref TEXT NOT NULL DEFAULT '' )",
  "CREATE INDEX IF NOT EXISTS idx_gold_lots ON gold_lots(account_id, expires_at)",
  // ミケの店（プレイヤーどうしの預け販売）2026-11-17
  "CREATE TABLE IF NOT EXISTS market ( id TEXT PRIMARY KEY, seller TEXT NOT NULL, item TEXT NOT NULL, plus INTEGER NOT NULL DEFAULT 0, qty INTEGER NOT NULL DEFAULT 1, price INTEGER NOT NULL, created_at INTEGER NOT NULL, show_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'on', buyer TEXT, sold_at INTEGER )",
  "CREATE INDEX IF NOT EXISTS idx_market_shelf ON market(status, show_at)",
  "CREATE INDEX IF NOT EXISTS idx_market_seller ON market(seller, created_at)",
  // ニャンコイン（ミケの店だけのお金・お金では買えない）2026-11-17
  "CREATE TABLE IF NOT EXISTS nyan ( account_id TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0 )",
  // 不具合報告・お問い合わせ（ゲームの中のフォームから）2026-11-19。見るときは Cloudflare の D1 で SELECT * FROM reports ORDER BY created_at DESC
  "CREATE TABLE IF NOT EXISTS reports ( id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', cat TEXT NOT NULL, body TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', meta TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new', created_at INTEGER NOT NULL )",
  "CREATE INDEX IF NOT EXISTS idx_reports ON reports(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_reports_ip ON reports(ip, created_at)",
  // ベータ版からの引き継ぎ（2026-11-26）：本番のアカウントごとに1回。src はテスト版のログイン（provider:sub）で、同じベータのデータは1つのアカウントにしか入らない
  "CREATE TABLE IF NOT EXISTS beta_claims ( account_id TEXT PRIMARY KEY, src TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL )",
  // 2026-12-06 本人「SNSごとにどこから来たか数えたい」：はじめて来たときのリンクの ?ref=（tt・yt・x・ig など）を端末ごとに1回だけ
  "CREATE TABLE IF NOT EXISTS visit_ref ( did TEXT PRIMARY KEY, ref TEXT NOT NULL, day TEXT NOT NULL, created_at INTEGER NOT NULL )"
  ];

// ---------- 小さな道具 ----------
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const randId = (n = 16) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const listOf = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);

function corsHeaders(env, req) {
  const origin = req.headers.get('Origin') || '';
  const allow = listOf(env.ALLOW_ORIGINS);
  const ok = allow.includes('*') || allow.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? (origin || '*') : (allow[0] || ''),
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Did',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
const json = (env, req, obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(env, req) },
});
const fail = (env, req, msg, status = 400) => json(env, req, { error: msg }, status);

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function aesKey(secret) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode('state:' + secret));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
// ログイン状態の札（署名つき）
async function makeSession(env, accountId) {
  const body = b64u(enc.encode(JSON.stringify({ a: accountId, e: nowSec() + SESSION_DAYS * 86400, v: 1 })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env.SESSION_SECRET), enc.encode(body));
  return body + '.' + b64u(sig);
}
async function readSession(env, token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.SESSION_SECRET), unb64u(sig), enc.encode(body));
  if (!ok) return null;
  try { const p = JSON.parse(dec.decode(unb64u(body))); return p.e > nowSec() ? p : null; } catch (e) { return null; }
}
// ログインの途中で持ち回る情報（暗号化して外に出す）
async function sealState(env, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env.SESSION_SECRET), enc.encode(JSON.stringify(obj)));
  return b64u(iv) + '.' + b64u(ct);
}
async function openState(env, s) {
  try {
    const [iv, ct] = String(s || '').split('.');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, await aesKey(env.SESSION_SECRET), unb64u(ct));
    const o = JSON.parse(dec.decode(pt));
    return o.exp > nowSec() ? o : null;
  } catch (e) { return null; }
}
const jwtPayload = t => { try { return JSON.parse(dec.decode(unb64u(String(t).split('.')[1]))); } catch (e) { return null; } };
function cleanName(s) {
  const t = String(s || '').replace(/[\r\n\t<>]/g, ' ').trim().slice(0, 12);
  return t || 'ななし';
}

// ---------- ログインのサービス ----------
const PROVIDERS = {
  google: {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid profile',
    id: env => env.GOOGLE_CLIENT_ID, secret: env => env.GOOGLE_CLIENT_SECRET,
    iss: iss => iss === 'https://accounts.google.com' || iss === 'accounts.google.com',
  },
  line: {
    auth: 'https://access.line.me/oauth2/v2.1/authorize',
    token: 'https://api.line.me/oauth2/v2.1/token',
    scope: 'openid profile',
    id: env => env.LINE_CHANNEL_ID, secret: env => env.LINE_CHANNEL_SECRET,
    iss: iss => iss === 'https://access.line.me',
  },
  microsoft: {
    auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'openid profile',
    id: env => env.MS_CLIENT_ID, secret: env => env.MS_CLIENT_SECRET,
    iss: iss => /^https:\/\/login\.microsoftonline\.com\/[0-9a-f-]+\/v2\.0$/.test(iss),
  },
};

function returnOk(env, ret) {
  try { const u = new URL(ret); return listOf(env.RETURN_ORIGINS).includes(u.origin); } catch (e) { return false; }
}
const callbackUrl = (req, p) => new URL('/auth/' + p + '/callback', req.url).toString();
const backTo = (ret, params) => Response.redirect(ret.split('#')[0] + '#' + new URLSearchParams(params).toString(), 302);

async function authStart(env, req, p) {
  const url = new URL(req.url), ret = url.searchParams.get('ret') || '';
  if (!returnOk(env, ret)) return new Response('戻り先が許可されていません', { status: 400 });
  const link = url.searchParams.get('link') || '';           // 今のアカウントに、別のログイン方法をつなげるとき
  if (p === 'dev') {
    if (env.DEV_LOGIN !== '1') return new Response('not found', { status: 404 });
    const sub = (url.searchParams.get('sub') || 'tester').slice(0, 40);
    return finishLogin(env, req, 'dev', sub, 'テスト' + sub.slice(0, 6), ret, link);
  }
  const P = PROVIDERS[p]; if (!P || !P.id(env)) return new Response('このログインはまだ使えません', { status: 404 });
  const verifier = randId(32), nonce = randId(16);
  const challenge = b64u(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
  const state = await sealState(env, { p, ret, v: verifier, n: nonce, link, exp: nowSec() + 600 });
  const q = new URLSearchParams({
    response_type: 'code', client_id: P.id(env), redirect_uri: callbackUrl(req, p), scope: P.scope,
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
  });
  if (p === 'google') q.set('prompt', 'select_account');
  return Response.redirect(P.auth + '?' + q.toString(), 302);
}

async function authCallback(env, req, p) {
  const url = new URL(req.url);
  const st = await openState(env, url.searchParams.get('state'));
  if (!st || st.p !== p) return new Response('ログインの有効期限が切れました。もう一度やり直してください', { status: 400 });
  if (url.searchParams.get('error')) return backTo(st.ret, { tr_error: 'cancel' });
  const P = PROVIDERS[p];
  const body = new URLSearchParams({
    grant_type: 'authorization_code', code: url.searchParams.get('code') || '', redirect_uri: callbackUrl(req, p),
    client_id: P.id(env), client_secret: P.secret(env), code_verifier: st.v,
  });
  const r = await fetch(P.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const tok = await r.json().catch(() => ({}));
  // 受け取りはこのサーバーから相手のサーバーへ直接（TLS）なので、中身の確認は期限・宛先・発行元・nonce で行う
  const idt = tok.id_token && jwtPayload(tok.id_token);
  if (!r.ok || !idt) return backTo(st.ret, { tr_error: 'token' });
  const aud = Array.isArray(idt.aud) ? idt.aud : [idt.aud];
  if (!aud.includes(P.id(env)) || !P.iss(idt.iss) || idt.exp < nowSec() || (idt.nonce && idt.nonce !== st.n) || !idt.sub)
    return backTo(st.ret, { tr_error: 'verify' });
  return finishLogin(env, req, p, String(idt.sub), idt.name || '', st.ret, st.link);
}

async function finishLogin(env, req, p, sub, name, ret, link) {
  const t = nowSec();
  const found = await env.DB.prepare('SELECT account_id FROM identities WHERE provider = ? AND sub = ?').bind(p, sub).first();
  let accountId = found && found.account_id, isNew = false;
  if (link) {                                                 // つなげる：今のアカウントに追加
    const s = await readSession(env, link);
    if (!s) return backTo(ret, { tr_error: 'link' });
    if (accountId && accountId !== s.a) return backTo(ret, { tr_error: 'used' });   // ほかのアカウントで使われている
    if (!accountId) await env.DB.prepare('INSERT INTO identities (provider, sub, account_id, created_at) VALUES (?, ?, ?, ?)').bind(p, sub, s.a, t).run();
    accountId = s.a;
  } else if (!accountId) {                                    // はじめて：アカウントを作る
    accountId = randId(12); isNew = true;
    await env.DB.batch([
      env.DB.prepare('INSERT INTO accounts (id, name, created_at, last_login) VALUES (?, ?, ?, ?)').bind(accountId, cleanName(''), t, t),   // Googleなどの本名はランキングに出さない
      env.DB.prepare('INSERT INTO identities (provider, sub, account_id, created_at) VALUES (?, ?, ?, ?)').bind(p, sub, accountId, t),
    ]);
  }
  const acc = await env.DB.prepare('SELECT banned FROM accounts WHERE id = ?').bind(accountId).first();
  if (!acc || acc.banned) return backTo(ret, { tr_error: 'banned' });
  await env.DB.prepare('UPDATE accounts SET last_login = ? WHERE id = ?').bind(t, accountId).run();
  return backTo(ret, { tr_token: await makeSession(env, accountId), tr_new: isNew ? '1' : '0', tr_p: p });
}

// ---------- ベータ版からの引き継ぎ（2026-11-26） ----------
// テスト版（staging）で遊んだ人が、本番で同じGoogleなどでログインすると、進み具合（キャラ・装備・素材・ストーリー・シルバーなど）をそのまま使える
// 引き継がないもの：ゴールド（テスト版の課金はテスト用のお金）・パス・ランキング・アリーナ（これらはサーバー側の別の表なので、セーブには入っていない）
// お礼：称号「ベータテスター」と無償ゴールド BETA_GIFT 枚（1回だけ）
const BETA_GIFT = 500;
const sameKey = (a, b) => { a = String(a || ''); b = String(b || ''); if (!a || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
async function betaExport(env, req) {
  if (env.BETA_EXPORT !== '1' || !env.BETA_KEY) return new Response('not found', { status: 404 });
  if (!sameKey(req.headers.get('X-Beta-Key'), env.BETA_KEY)) return new Response('forbidden', { status: 403 });
  const b = await req.json().catch(() => ({}));
  const until = Number(env.BETA_UNTIL) || 0;   // 入れておくと、その時刻より後に作ったテスト版のアカウントは対象外
  for (const it of (Array.isArray(b.ids) ? b.ids : []).slice(0, 6)) {
    const pv = String(it && it.p || ''), sub = String(it && it.sub || '');
    if (!pv || !sub || pv === 'guest' || pv === 'dev') continue;
    const r = await env.DB.prepare('SELECT a.id, a.name, a.created_at, a.banned, s.rev, s.data, s.updated_at FROM identities i JOIN accounts a ON a.id = i.account_id LEFT JOIN saves s ON s.account_id = a.id WHERE i.provider = ? AND i.sub = ?').bind(pv, sub).first();
    if (!r || r.banned || !r.data) continue;
    if (until && r.created_at > until) continue;
    return Response.json({ found: true, src: pv + ':' + sub, name: r.name, since: r.created_at, updated: r.updated_at, data: JSON.parse(r.data) });
  }
  return Response.json({ found: false });
}
async function betaFetch(env, me) {
  if (!env.BETA_SRC || !env.BETA_KEY) return null;
  const { results } = await env.DB.prepare("SELECT provider, sub FROM identities WHERE account_id = ? AND provider NOT IN ('guest', 'dev')").bind(me.id).all();
  if (!results || !results.length) return null;
  const r = await fetch(env.BETA_SRC.replace(/\/+$/, '') + '/api/beta/export', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Beta-Key': env.BETA_KEY }, body: JSON.stringify({ ids: results.map(x => ({ p: x.provider, sub: x.sub })) }) });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return j && j.found ? j : null;
}
async function betaCheck(env, me) {
  if (await env.DB.prepare('SELECT 1 FROM beta_claims WHERE account_id = ?').bind(me.id).first()) return { claimed: true };
  const j = await betaFetch(env, me).catch(() => null);
  if (!j) return { found: false };
  if (await env.DB.prepare('SELECT 1 FROM beta_claims WHERE src = ?').bind(j.src).first()) return { found: false, used: true };
  const sv = await env.DB.prepare('SELECT rev FROM saves WHERE account_id = ?').bind(me.id).first();
  return { found: true, name: j.name, updated: j.updated, hasSave: !!sv, gift: BETA_GIFT };
}
async function betaClaim(env, me) {
  if (await env.DB.prepare('SELECT 1 FROM beta_claims WHERE account_id = ?').bind(me.id).first()) return { error: 'もう引き継ぎました', status: 409 };
  const j = await betaFetch(env, me).catch(() => null);
  if (!j) return { error: 'ベータ版のデータが見つかりませんでした', status: 404 };
  const t = nowSec();
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO beta_claims (account_id, src, created_at) VALUES (?, ?, ?)').bind(me.id, j.src, t).run();
  if (!ins.meta.changes) return { error: 'このベータ版のデータは、ほかのアカウントに引き継ぎ済みです', status: 409 };
  const cur = await env.DB.prepare('SELECT rev FROM saves WHERE account_id = ?').bind(me.id).first();
  const rev = (cur ? cur.rev : 0) + 1, data = JSON.stringify(j.data || {});
  if (data.length > SAVE_MAX_BYTES) return { error: 'セーブが大きすぎます', status: 413 };
  const q = [env.DB.prepare("INSERT INTO saves (account_id, rev, data, device, updated_at) VALUES (?, ?, ?, 'beta', ?) ON CONFLICT(account_id) DO UPDATE SET rev = excluded.rev, data = excluded.data, device = excluded.device, updated_at = excluded.updated_at").bind(me.id, rev, data, t)];
  if (me.name === 'ななし' && j.name && j.name !== 'ななし') q.push(env.DB.prepare('UPDATE accounts SET name = ? WHERE id = ?').bind(cleanName(j.name), me.id));
  await env.DB.batch(q);
  await addGold(env, me.id, 'free', BETA_GIFT, 'beta:thanks', 'beta-thanks');
  return { ok: true, rev, updated: t, data: j.data, gift: BETA_GIFT, gold: await walletOf(env, me.id) };
}

// ---------- ログインが必要なAPI ----------
async function who(env, req) {
  const m = /^Bearer\s+(.+)$/.exec(req.headers.get('Authorization') || '');
  const s = m && await readSession(env, m[1]);
  if (!s) return null;
  const acc = await env.DB.prepare('SELECT id, name, banned, created_at FROM accounts WHERE id = ?').bind(s.a).first();
  return acc && !acc.banned ? acc : null;
}
// ゴールドコインの残高：配ったゴールド（free・期限なし）と、買ったゴールド（購入ごと・購入から180日）を分けて持つ
// 使うときは合わせて使えるが、買ったゴールドの期限が近いものから先に減る
async function expireGold(env, id) {
  const t = nowSec();
  const { results } = await env.DB.prepare('SELECT id, source, left_n FROM gold_lots WHERE account_id = ? AND left_n > 0 AND expires_at <= ?').bind(id, t).all();
  if (!results || !results.length) return;
  const st = [];
  for (const r of results) {
    st.push(env.DB.prepare('UPDATE gold_lots SET left_n = 0 WHERE id = ?').bind(r.id));
    st.push(env.DB.prepare('INSERT INTO ledger (account_id, source, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, r.source, -r.left_n, 'expire', 'lot-' + r.id, t));
  }
  await env.DB.batch(st);
}
async function walletOf(env, id) {
  await expireGold(env, id);
  const t = nowSec();
  const fr = await env.DB.prepare("SELECT balance FROM wallet WHERE account_id = ? AND source = 'free'").bind(id).first();
  const { results } = await env.DB.prepare('SELECT source, SUM(left_n) AS n FROM gold_lots WHERE account_id = ? AND left_n > 0 AND expires_at > ? GROUP BY source').bind(id, t).all();
  const by = {}; GOLD_SOURCES.forEach(k => by[k] = 0);
  by.free = Math.max(0, fr ? fr.balance : 0);
  (results || []).forEach(r => by[r.source] = r.n || 0);
  const paid = PAID_SOURCES.reduce((a, k) => a + by[k], 0);
  const soon = (await env.DB.prepare('SELECT left_n AS n, expires_at AS at FROM gold_lots WHERE account_id = ? AND left_n > 0 AND expires_at > ? ORDER BY expires_at ASC LIMIT 3').bind(id, t).all()).results || [];
  return { total: by.free + paid, free: by.free, paid, by, expiring: soon, days: GOLD_DAYS };
}
// ゴールドコインを増やす（購入・配布）。同じ ref は2回足さない。買ったゴールドは購入ごとに期限つきで持つ
async function addGold(env, id, source, amount, reason, ref) {
  const t = nowSec();
  const res = await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO ledger (account_id, source, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, source, amount, reason, ref, t),
  ]);
  if (!res[0].meta.changes) return false;                     // もう処理済み
  if (PAID_SOURCES.includes(source))
    await env.DB.prepare('INSERT INTO gold_lots (account_id, source, amount, left_n, bought_at, expires_at, ref) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, source, amount, amount, t, t + GOLD_DAYS * 86400, ref).run();
  else
    await env.DB.prepare('INSERT INTO wallet (account_id, source, balance) VALUES (?, ?, ?) ON CONFLICT(account_id, source) DO UPDATE SET balance = balance + excluded.balance').bind(id, 'free', amount).run();
  return true;
}

// ===== ミケの店：プレイヤーどうしの預け販売（2026-11-17 本人の仕様）=====
//   ・値段はレア度と強化度（素材は種類と数）で自動。出す人は決められない（ゲームと同じ式）
//   ・誰が買うかは決められない。並ぶのは預けてから1分〜1時間のどこか（店主の気まぐれ。2026-11-18 本人：24時間から変更）。並んでから7日で売れ残りは返す
//   ・お金はニャンコイン（2026-11-17 本人：無償ゴールドでガチャが回せると課金しなくなるので、店だけのお金に分ける）
//     ミケに売る＝預けたときの値段の半分のニャンコインが入る／預けた品が売れる＝手数料10%を引いた分が入る／買う＝ニャンコインで払う
//     ニャンコインはお金では買えず、ガチャ・強化・鍛冶屋には使えない
//   ・1日に預けられるのは5個まで（取り消しても数える）。有料のもの・レベル20未満はゲームの側で止める
const MK_PER_DAY = 5, MK_FEE = 0.1, MK_SHELF_DAYS = 7, MK_ACTIVE_MAX = 30, MK_SELL_DAY = 100;
const MK_NYAN_T = 1794912351;
// 2026-12-06 本人「ニャンコインをマチコイン（街コイン）に。通貨価値は計算して反映」：1ニャンコイン＝50街コイン。これより前に預けた品は売れ残りとして戻す
//   サーバーの残高（nyan 表）は「ミケの店に預けている街コイン」。ゲームの街コインとは deposit / withdraw で行き来する
const MK_TC_T = 1796515910, MK_TC_X = 50;   // ニャンコインに変えた時刻：これより前に預けたもの（ゴールドの値段）は売れ残りとして戻す
const MK_WPN_G = n => n <= 12 ? 0 : n <= 24 ? 1 : n <= 36 ? 2 : n <= 44 ? 3 : 4;   // W01〜W50 のグレード（N・R・SR・MR・LR）
const MK_ARM_G = n => n <= 5 ? 0 : n <= 10 ? 1 : n <= 15 ? 2 : n <= 18 ? 3 : 4;   // 防具 A01〜A20・アクセ X01〜X20（2026-11-18）
// 2026-12-04：あとから足した武器（W51〜W64）も預けられるように。グレードはゲームの装備表と同じ（0=N〜4=LR）。装備を足したらここにも足す
const MK_EQ_X = {W51: 0, W52: 0, W53: 0, W54: 0, W55: 0, W56: 0, W57: 1, W58: 1, W59: 1, W60: 1, W61: 2, W62: 2, W63: 2, W64: 2};
const MK_EQ_G = (t, n) => { const x = MK_EQ_X[t + String(n).padStart(2, '0')]; if (x != null) return x; return t === 'W' ? (n >= 1 && n <= 50 ? MK_WPN_G(n) : -1) : (n >= 1 && n <= 20 ? MK_ARM_G(n) : -1); };
const MK_LG_OK = k => /^lg_W(3[7-9]|4\d|50)$/.test(k) || /^lg_[AX](19|20)$/.test(k);
const MK_W_BASE = [15, 40, 150, 500, 1500];
const MK_FAM = ['metal', 'wood', 'beast', 'mech', 'polish', 'hide', 'cloth', 'gem', 'craft'];
const MK_ATTR = ['fire', 'water', 'earth', 'wind', 'thunder', 'none', 'dark', 'light'];
// 2026-12-06 強化の値段：+1〜2＝100%・+3〜20＝80%・失敗で+0（ゲームと同じ）。平均でかかる強化石と街コインの1.5倍を足す
const MK_WC = [100, 300, 1000, 3000, 8000], MK_ENH_ST = [7, 14, 28, 70, 175];
function mkEnhCost(g, p) { let t = 0; for (let k = 0; k < Math.min(20, p); k++) { const r = k + 1 <= 2 ? 1 : 0.8, fee = Math.round(MK_WC[g] * 0.3 * (k + 1) / 10) * 10 * 10; t = (t + MK_ENH_ST[g] * MK_TC_X + fee) / r; } return t; }
function mkPrice(item, plus, qty) {   // 預けたときの値段（街コイン）。ゲームと同じ式
  let m;
  if ((m = /^w:([WAX])(\d{2,3})$/.exec(item))) { const g = MK_EQ_G(m[1], +m[2]); if (g < 0 || qty !== 1) return 0; return Math.round(MK_W_BASE[g] * MK_TC_X + 1.5 * mkEnhCost(g, plus)); }
  if (plus) return 0;
  let u = 0;
  if ((m = /^m_([a-z]+)_([0-4])$/.exec(item)) && MK_FAM.includes(m[1])) u = [4, 10, 30, 100, 300][+m[2]];
  else if ((m = /^st_([a-z]+)_([0-2])$/.exec(item)) && MK_ATTR.includes(m[1])) u = [7, 20, 70][+m[2]];
  else if ((m = /^enh_n_([0-4])$/.exec(item))) u = [7, 14, 28, 70, 175][+m[1]];
  else if ((m = /^enh_b_([0-4])$/.exec(item))) u = [70, 140, 280, 700, 1750][+m[1]];
  else if (MK_LG_OK(item)) u = 400;
  return u * MK_TC_X * qty;
}
const mkSellOf = (item, plus, qty) => { const u = mkPrice(item, plus, 1); return u ? Math.max(1, Math.floor(u / 2)) * qty : 0; };   // ミケに売る：半分（1個あたり最低1）
async function mkConv(env, id) {   // 前のニャンコインの残高を、1回だけ50倍（街コイン）にする
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO ledger (account_id, source, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, 'nyan', 0, 'tc:conv', 'tcconv-' + id, nowSec()).run();
  if (ins.meta.changes) await env.DB.prepare('UPDATE nyan SET balance = balance * ? WHERE account_id = ?').bind(MK_TC_X, id).run();
}
async function nyanOf(env, id) { const r = await env.DB.prepare('SELECT balance FROM nyan WHERE account_id = ?').bind(id).first(); return r ? r.balance : 0; }
async function nyanAdd(env, id, n, reason, ref) {   // 同じ ref は1回だけ
  await mkConv(env, id);
  const t = nowSec();
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO ledger (account_id, source, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, 'nyan', n, reason, ref, t).run();
  if (!ins.meta.changes) return false;
  await env.DB.prepare('INSERT INTO nyan (account_id, balance) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET balance = balance + excluded.balance').bind(id, n).run();
  return true;
}
const mkDayStart = t => Math.floor((t + TZ) / 86400) * 86400 - TZ;
const mkPhase = (r, t, test) => r.status === 'sold' ? 'sold' : r.status !== 'on' ? r.status : (r.expires_at <= t || r.created_at < MK_NYAN_T || r.created_at < MK_TC_T) ? 'back' : (r.show_at > t && !test) ? 'wait' : 'on';
async function market(env, req, url, me) {
  const p = url.pathname, M = req.method, t = nowSec();
  await mkConv(env, me.id);
  if (p === '/api/market/list' && M === 'GET') {   // 棚：並んでいるものを、ばらばらの順で
    const cat = url.searchParams.get('cat') === 'm' ? 'm' : 'w', g = url.searchParams.get('g');
    const { results } = await env.DB.prepare("SELECT id, item, plus, qty, price FROM market WHERE status = 'on' AND show_at <= ? AND expires_at > ? AND created_at >= ? AND seller <> ? AND item " + (cat === 'w' ? "LIKE 'w:%'" : "NOT LIKE 'w:%'") + " ORDER BY RANDOM() LIMIT 300").bind(t, t, MK_TC_T, me.id).all();
    let rows = results || [];
    if (g != null && /^[0-4]$/.test(g)) rows = rows.filter(r => mkGrade(r.item) === +g);
    // 2026-12-14 区分（武器・防具・アクセ・鍛冶素材・属性石・強化石・伝説の素材）で分ける。40個にしぼる前にしぼる
    const SUB = {w: /^w:W/, a: /^w:A/, x: /^w:X/, m: /^m_/, st: /^st_/, enh: /^enh_/, lg: /^lg_/}, sub = SUB[url.searchParams.get('sub') || ''];
    if (sub) rows = rows.filter(r => sub.test(r.item));
    return json(env, req, { items: rows.slice(0, 40), nyan: await nyanOf(env, me.id) });
  }
  if (p === '/api/market/mine' && M === 'GET') {
    const { results } = await env.DB.prepare("SELECT id, item, plus, qty, price, status, show_at, expires_at, sold_at, created_at FROM market WHERE seller = ? AND status IN ('on', 'sold') ORDER BY created_at DESC LIMIT 60").bind(me.id).all();
    const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM market WHERE seller = ? AND created_at >= ?').bind(me.id, mkDayStart(t)).first();
    return json(env, req, { items: (results || []).map(r => { const x = r.created_at < MK_TC_T ? MK_TC_X : 1; return { id: r.id, item: r.item, plus: r.plus, qty: r.qty, price: r.price * x, get: Math.floor(r.price * (1 - MK_FEE)) * x, phase: mkPhase(r, t) }; }), today: c ? c.c : 0, perDay: MK_PER_DAY, nyan: await nyanOf(env, me.id) });
  }
  const b = await req.json().catch(() => ({}));
  if (p === '/api/market/deposit' && M === 'POST') {   // 街コインを店に預ける（買う前に足りない分）
    const n = Math.floor(Number(b.n) || 0), ref = String(b.ref || '');
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(ref)) return fail(env, req, 'ref が不正です');
    if (!(n >= 1 && n <= 50000000)) return fail(env, req, '数が不正です');
    await nyanAdd(env, me.id, n, 'tc:deposit', 'dp-' + ref);
    return json(env, req, { ok: true, nyan: await nyanOf(env, me.id) });
  }
  if (p === '/api/market/withdraw' && M === 'POST') {   // 店にある街コインを全部ゲームにもどす
    const ref = String(b.ref || '');
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(ref)) return fail(env, req, 'ref が不正です');
    const old = await env.DB.prepare("SELECT delta FROM ledger WHERE account_id = ? AND ref = ? AND source = 'nyan'").bind(me.id, 'wd-' + ref).first();
    if (old) return json(env, req, { ok: true, again: true, n: -old.delta, nyan: await nyanOf(env, me.id) });
    const n = await nyanOf(env, me.id);
    if (n <= 0) return json(env, req, { ok: true, n: 0, nyan: n });
    const up = await env.DB.prepare('UPDATE nyan SET balance = balance - ? WHERE account_id = ? AND balance >= ?').bind(n, me.id, n).run();
    if (!up.meta.changes) return json(env, req, { ok: true, n: 0, nyan: await nyanOf(env, me.id) });
    await env.DB.prepare('INSERT OR IGNORE INTO ledger (account_id, source, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(me.id, 'nyan', -n, 'tc:withdraw', 'wd-' + ref, t).run();
    return json(env, req, { ok: true, n, nyan: await nyanOf(env, me.id) });
  }
  if (p === '/api/market/sell' && M === 'POST') {   // ミケに売る（その場で街コイン）
    const item = String(b.item || ''), plus = Math.floor(Number(b.plus) || 0), qty = Math.floor(Number(b.qty) || 1), ref = String(b.ref || '');
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(ref)) return fail(env, req, 'ref が不正です');
    if (!(plus >= 0 && plus <= 999 && qty >= 1 && qty <= 99)) return fail(env, req, '数が不正です');
    const n = mkSellOf(item, plus, qty);
    if (!n) return fail(env, req, 'この品は売れません');
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM ledger WHERE account_id = ? AND source = 'nyan' AND reason = 'mike:sell' AND created_at >= ?").bind(me.id, mkDayStart(t)).first();
    if (c && c.c >= MK_SELL_DAY) return json(env, req, { error: '今日はもう売れません', need: 'limit' }, 429);
    const ok = await nyanAdd(env, me.id, n, 'mike:sell', 'sell-' + ref);
    return json(env, req, { ok: true, again: !ok, got: n, nyan: await nyanOf(env, me.id) });
  }
  if (p === '/api/market/put' && M === 'POST') {   // 預ける
    const item = String(b.item || ''), plus = Math.floor(Number(b.plus) || 0), qty = Math.floor(Number(b.qty) || 1), ref = String(b.ref || '');
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(ref)) return fail(env, req, 'ref が不正です');
    const id = 'mk' + ref;
    const old = await env.DB.prepare('SELECT id FROM market WHERE id = ? AND seller = ?').bind(id, me.id).first();
    if (old) return json(env, req, { ok: true, id, again: true });
    if (!(plus >= 0 && plus <= 999 && qty >= 1 && qty <= 99)) return fail(env, req, '数が不正です');
    const price = mkPrice(item, plus, qty);
    if (!price) return fail(env, req, 'この品は預けられません');
    const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM market WHERE seller = ? AND created_at >= ?').bind(me.id, mkDayStart(t)).first();
    if (c && c.c >= MK_PER_DAY) return json(env, req, { error: '今日はもう預けられません', need: 'limit' }, 429);
    const a = await env.DB.prepare("SELECT COUNT(*) AS c FROM market WHERE seller = ? AND status = 'on'").bind(me.id).first();
    if (a && a.c >= MK_ACTIVE_MAX) return json(env, req, { error: '預けている品が多すぎます', need: 'full' }, 429);
    const show = t + 60 + Math.floor(Math.random() * 3541);   // 1分〜1時間のどこか
    await env.DB.prepare('INSERT INTO market (id, seller, item, plus, qty, price, created_at, show_at, expires_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, me.id, item, plus, qty, price, t, show, show + MK_SHELF_DAYS * 86400, 'on').run();
    return json(env, req, { ok: true, id, price, get: Math.floor(price * (1 - MK_FEE)) });
  }
  if (p === '/api/market/buy' && M === 'POST') {   // 買う（ニャンコイン）
    const id = String(b.id || '');
    const r = await env.DB.prepare('SELECT * FROM market WHERE id = ?').bind(id).first();
    if (r && r.buyer === me.id && (r.status === 'sold' || r.status === 'done')) return json(env, req, { ok: true, again: true, item: r.item, plus: r.plus, qty: r.qty, price: r.price, nyan: await nyanOf(env, me.id) });   // 返事が届かなかった買い物のやり直し
    if (!r || mkPhase(r, t) !== 'on' || r.seller === me.id) return json(env, req, { error: 'もう売れてしまいました', gone: true }, 409);
    if ((await nyanOf(env, me.id)) < r.price) return json(env, req, { error: '街コインが足りません', nyan: await nyanOf(env, me.id) }, 402);
    const up = await env.DB.prepare("UPDATE market SET status = 'sold', buyer = ?, sold_at = ? WHERE id = ? AND status = 'on' AND seller <> ?").bind(me.id, t, id, me.id).run();
    if (!up.meta.changes) return json(env, req, { error: 'もう売れてしまいました', gone: true }, 409);
    const pay = await env.DB.prepare('UPDATE nyan SET balance = balance - ? WHERE account_id = ? AND balance >= ?').bind(r.price, me.id, r.price).run();
    if (!pay.meta.changes) {
      await env.DB.prepare("UPDATE market SET status = 'on', buyer = NULL, sold_at = NULL WHERE id = ?").bind(id).run();
      return json(env, req, { error: '街コインが足りません', nyan: await nyanOf(env, me.id) }, 402);
    }
    await env.DB.prepare('INSERT OR IGNORE INTO ledger (account_id, source, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(me.id, 'nyan', -r.price, 'market:buy', 'mkb-' + id, t).run();
    await nyanAdd(env, r.seller, Math.floor(r.price * (1 - MK_FEE)), 'market:sold', 'mks-' + id);
    return json(env, req, { ok: true, item: r.item, plus: r.plus, qty: r.qty, price: r.price, nyan: await nyanOf(env, me.id) });
  }
  if (p === '/api/market/take' && M === 'POST') {   // 自分の預けた品：売れた知らせを受け取る／売れ残り・取り消しで品を戻す
    const id = String(b.id || '');
    const r = await env.DB.prepare('SELECT * FROM market WHERE id = ? AND seller = ?').bind(id, me.id).first();
    if (!r) return fail(env, req, '見つかりません', 404);
    const ph = mkPhase(r, t);
    if (r.status === 'back' || r.status === 'done') return json(env, req, { error: '受け取り済みです', gone: true }, 409);
    if (ph === 'sold') { await env.DB.prepare("UPDATE market SET status = 'done' WHERE id = ? AND status = 'sold'").bind(id).run(); return json(env, req, { ok: true, sold: true, get: r.created_at < MK_NYAN_T ? 0 : Math.floor(r.price * (1 - MK_FEE)) * (r.created_at < MK_TC_T ? MK_TC_X : 1), item: r.item, plus: r.plus, qty: r.qty, nyan: await nyanOf(env, me.id) }); }
    if (ph === 'back' || (b.cancel && (ph === 'wait' || ph === 'on'))) {
      const up = await env.DB.prepare("UPDATE market SET status = 'back' WHERE id = ? AND status = 'on'").bind(id).run();
      if (!up.meta.changes) return json(env, req, { error: 'もう売れてしまいました', gone: true }, 409);
      return json(env, req, { ok: true, back: true, item: r.item, plus: r.plus, qty: r.qty });
    }
    return fail(env, req, 'まだ受け取れません');
  }
  return null;
}
function mkGrade(item) {
  let m;
  if ((m = /^w:([WAX])(\d{2,3})$/.exec(item))) return Math.max(0, MK_EQ_G(m[1], +m[2]));
  if ((m = /_([0-4])$/.exec(item)) && !/^st_/.test(item)) return +m[1];
  if ((m = /^st_[a-z]+_([0-2])$/.exec(item))) return [1, 2, 4][+m[1]];
  if (/^lg_/.test(item)) return 4;
  return 0;
}

async function api(env, req, url) {
  const p = url.pathname, M = req.method;
  // Stripe の通知（署名を確かめてから、買ったものを渡す）。ログインなしで届く
  if (p === '/api/pay/webhook' && M === 'POST') return payWebhook(env, req);
  if (p === '/api/sv/rate' && M === 'POST') { const b = await req.json().catch(() => ({})); const r = svRate(b.st); return r ? json(env, req, r) : fail(env, req, '記録の値が不正です'); }
  // ベータ版のデータを本番のサーバーにだけ渡す（テスト用サーバーだけで動く・合い言葉 BETA_KEY はCloudflareのシークレット）
  if (p === '/api/beta/export' && M === 'POST') return betaExport(env, req);
  if (p === '/api/ping') return json(env, req, { ok: true, now: nowSec(), pay: !!env.STRIPE_SECRET_KEY, logins: Object.keys(PROVIDERS).filter(k => PROVIDERS[k].id(env)).concat(env.DEV_LOGIN === '1' ? ['dev'] : []) });

  // 毎日の利用者（端末ごとの乱数ID。名前やアカウントとはつながない）＋ 機能のオン・オフ
  if (p === '/api/hello' && M === 'POST') {
    const b = await req.json().catch(() => ({})), did = String(b.did || '');
    if (/^[A-Za-z0-9_-]{8,40}$/.test(did)) await env.DB.prepare('INSERT OR IGNORE INTO daily_active (day, did) VALUES (?, ?)').bind(jstDay(nowSec()), did).run();
    const ref = String(b.ref || '');
    if (/^[A-Za-z0-9_-]{8,40}$/.test(did) && /^[a-z0-9_-]{1,16}$/.test(ref)) await env.DB.prepare('INSERT OR IGNORE INTO visit_ref (did, ref, day, created_at) VALUES (?, ?, ?, ?)').bind(did, ref, jstDay(nowSec()), nowSec()).run();
    return json(env, req, await flagsOf(env));
  }
  if (p === '/api/flags' && M === 'GET') return json(env, req, await flagsOf(env));
  // 不具合報告・お問い合わせ（ログインしていなくても送れる。1日に送れる数に上限）
  if (p === '/api/report' && M === 'POST') {
    const b = await req.json().catch(() => ({})), m = await who(env, req);
    const t = nowSec(), ip = (req.headers.get('CF-Connecting-IP') || 'local').slice(0, 64);
    const cat = ['bug', 'pay', 'account', 'idea', 'other'].includes(b.cat) ? b.cat : 'other';
    const body = String(b.body || '').trim().slice(0, 2000), email = String(b.email || '').trim().slice(0, 120);
    if (body.length < 5) return fail(env, req, '内容をもう少しくわしく書いてください');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(env, req, 'メールアドレスの形がちがいます');
    const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM reports WHERE ip = ? AND created_at > ?').bind(ip, t - 86400).first();
    if (c && c.c >= 5) return fail(env, req, '今日はもう送れません。明日また送ってください', 429);
    const meta = JSON.stringify(b.meta && typeof b.meta === 'object' ? b.meta : {}).slice(0, 2000);
    await env.DB.prepare('INSERT INTO reports (account_id, name, cat, body, email, meta, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(m ? m.id : '', m ? String(m.name || '') : '', cat, body, email, meta, ip, t).run();
    return json(env, req, { ok: true });
  }
  // キャラの人気投票：結果はだれでも見られる（ログインしていれば自分の票も）
  if (p === '/api/vote' && M === 'GET') { const m = await who(env, req); return json(env, req, await voteHome(env, m && m.id)); }
  // ランキング一覧はだれでも見られる
  if (p === '/api/top' && M === 'GET') return rankTop(env, req, url);
  if (p === '/api/vs/top' && M === 'GET') { const m = await who(env, req); return json(env, req, await vsTop(env, VS_KINDS.includes(url.searchParams.get('kind')) ? url.searchParams.get('kind') : 'simple', m && m.id)); }
  // ゲスト登録：名前だけでアカウントを作る（ランキング用）。あとで Google などをつなげられる
  if (p === '/api/guest' && M === 'POST') {
    if (env.GUEST_SIGNUP === '0') return fail(env, req, 'ゲスト登録は終わりました。ログインしてください', 403);
    const b = await req.json().catch(() => ({}));
    const t = nowSec(), ip = (req.headers.get('CF-Connecting-IP') || 'local').slice(0, 64);
    const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM guest_log WHERE ip = ? AND t > ?').bind(ip, t - 86400).first();
    if (c && c.c >= GUEST_PER_IP_DAY) return fail(env, req, '登録が多すぎます。時間をおいてください', 429);
    const id = randId(12), name = cleanName(b.name);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO accounts (id, name, created_at, last_login, country) VALUES (?, ?, ?, ?, ?)').bind(id, name, t, t, countryOf(req)),
      env.DB.prepare('INSERT INTO identities (provider, sub, account_id, created_at) VALUES (?, ?, ?, ?)').bind('guest', id, id, t),
      env.DB.prepare('INSERT INTO guest_log (ip, t) VALUES (?, ?)').bind(ip, t),
      env.DB.prepare('DELETE FROM guest_log WHERE t < ?').bind(t - 86400 * 2),
    ]);
    return json(env, req, { ok: true, token: await makeSession(env, id), name });
  }

  const me = await who(env, req);
  if (!me) return fail(env, req, 'ログインしてください', 401);
  // 引っ越し方式：使っている端末でないときは、データやゴールドが変わる操作をさせない（ほかの端末のデータとぶつかって消えないように）
  const did = String(req.headers.get('X-Did') || '').slice(0, 40);
  if (M !== 'GET' && did && !p.startsWith('/api/save') && !MOVE_FREE.has(p) && !p.startsWith('/api/admin/') && !p.startsWith('/api/friend')) {
    const ad = await activeOf(env, me.id);
    if (ad && ad.did !== did) return movedRes(env, req, ad);
  }
  if (p === '/api/save/active' && M === 'GET') { const ad = await activeOf(env, me.id); return json(env, req, { active: ad ? { me: ad.did === did, device: ad.device.split('|')[0], since: ad.since } : null }); }
  // この端末で遊ぶ：この端末を使う1台にして、クラウドの最新データを返す
  if (p === '/api/save/claim' && M === 'POST') {
    if (!did) return fail(env, req, '端末の印がありません');
    const b = await req.json().catch(() => ({})), t = nowSec();
    await env.DB.prepare('INSERT INTO active_dev (account_id, did, device, since) VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET did = excluded.did, device = excluded.device, since = excluded.since').bind(me.id, did, String(b.device || '').slice(0, 40), t).run();
    const sv = await env.DB.prepare('SELECT rev, data, updated_at, device FROM saves WHERE account_id = ?').bind(me.id).first();
    return json(env, req, sv ? { ok: true, rev: sv.rev, data: JSON.parse(await unz(sv.data)), updated: sv.updated_at, device: sv.device } : { ok: true, rev: 0, data: null });
  }

  if (p === '/api/me' && M === 'GET') {
    const { results } = await env.DB.prepare('SELECT provider FROM identities WHERE account_id = ?').bind(me.id).all();
    const sv = await env.DB.prepare('SELECT rev, updated_at, device FROM saves WHERE account_id = ?').bind(me.id).first();
    return json(env, req, { id: me.id, name: me.name, since: me.created_at, logins: (results || []).map(r => r.provider), gold: await walletOf(env, me.id), save: sv ? { rev: sv.rev, updated: sv.updated_at, device: sv.device } : null, admin: me.id === SV_OWNER || env.DEV_LOGIN === '1', beta: !!(await env.DB.prepare('SELECT 1 FROM beta_claims WHERE account_id = ?').bind(me.id).first()) });
  }
  if (p === '/api/beta/check' && M === 'GET') return json(env, req, await betaCheck(env, me));
  if (p === '/api/beta/claim' && M === 'POST') { const r = await betaClaim(env, me); return r.error ? fail(env, req, r.error, r.status || 400) : json(env, req, r); }
  if (p === '/api/me/name' && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    const name = cleanName(b.name);
    await env.DB.batch([
      env.DB.prepare('UPDATE accounts SET name = ? WHERE id = ?').bind(name, me.id),
      env.DB.prepare('UPDATE scores SET name = ? WHERE player = ?').bind(name, me.id),
    ]);
    return json(env, req, { ok: true, name });
  }
  // アカウントを消す（ストアの決まりで必要）。ゴールドコインの記録は会計のため名前をはずして残す
  if (p === '/api/me' && M === 'DELETE') {
    const b = await req.json().catch(() => ({}));
    if (b.confirm !== 'DELETE') return fail(env, req, '確認の文字が違います');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM identities WHERE account_id = ?').bind(me.id),
      env.DB.prepare('DELETE FROM saves WHERE account_id = ?').bind(me.id),
      env.DB.prepare('DELETE FROM save_hist WHERE account_id = ?').bind(me.id),
      env.DB.prepare('DELETE FROM active_dev WHERE account_id = ?').bind(me.id),
      env.DB.prepare('DELETE FROM wallet WHERE account_id = ?').bind(me.id),
      env.DB.prepare("UPDATE gold_lots SET account_id = 'deleted' WHERE account_id = ?").bind(me.id),
      env.DB.prepare('DELETE FROM scores WHERE player = ?').bind(me.id),
      env.DB.prepare("UPDATE ledger SET account_id = 'deleted' WHERE account_id = ?").bind(me.id),
      env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(me.id),
      ...friendForget(env, me.id),
    ]);
    return json(env, req, { ok: true });
  }

  // セーブ
  if (p === '/api/save' && M === 'GET') {
    const sv = await env.DB.prepare('SELECT rev, data, updated_at, device FROM saves WHERE account_id = ?').bind(me.id).first(), ad = await activeOf(env, me.id);
    const active = ad ? { me: !!did && ad.did === did, device: ad.device.split('|')[0], since: ad.since } : null;
    return json(env, req, sv ? { rev: sv.rev, data: JSON.parse(await unz(sv.data)), updated: sv.updated_at, device: sv.device, active } : { rev: 0, data: null, active });
  }
  if (p === '/api/save/hist' && M === 'GET') {
    return json(env, req, { list: await histList(env, me.id) });
  }
  if (p === '/api/save/hist' && M === 'POST') {
    const b = await req.json().catch(() => ({})), r = await env.DB.prepare('SELECT data FROM save_hist WHERE account_id = ? AND id = ?').bind(me.id, Number(b.id) || 0).first();
    return r ? json(env, req, { data: JSON.parse(await unz(r.data)) }) : fail(env, req, 'その保存はありません', 404);
  }
  // 置きかえる前に、この端末のデータをサーバーの履歴に残す（クラウドのデータを読み込む前に必ず呼ぶ）
  if (p === '/api/save/backup' && M === 'POST') {
    const s = await svBody(req); if (s.err) return fail(env, req, s.err[0], s.err[1]);
    const cur = await env.DB.prepare('SELECT rev FROM saves WHERE account_id = ?').bind(me.id).first(), t = nowSec();
    await histPush(env, me.id, { rev: cur ? cur.rev : 0, data: s.z, updated_at: t }, 'bk:' + String(s.b.device || '').split('|')[0].slice(0, 30), t);
    return json(env, req, { ok: true });
  }
  // 運営：ほかの人のデータの履歴を見て、戻す（問い合わせのとき）。テスト版はテストのため誰でも
  if (p.startsWith('/api/admin/save')) {
    if (!(me.id === SV_OWNER || env.DEV_LOGIN === '1')) return fail(env, req, 'できません', 403);
    if (p === '/api/admin/save' && M === 'GET') {
      const acc = String(url.searchParams.get('acc') || '').trim().slice(0, 40);
      const a = await env.DB.prepare('SELECT id, name FROM accounts WHERE id = ?').bind(acc).first();
      if (!a) return fail(env, req, 'そのアカウントはありません', 404);
      const cur = await env.DB.prepare('SELECT rev, data, updated_at, device FROM saves WHERE account_id = ?').bind(acc).first();
      return json(env, req, { acc: a, cur: cur ? { rev: cur.rev, updated: cur.updated_at, device: cur.device, sum: await svSum(cur.data) } : null, list: await histList(env, acc) });
    }
    if (p === '/api/admin/save/restore' && M === 'POST') {
      const b = await req.json().catch(() => ({})), acc = String(b.acc || '').slice(0, 40);
      const r = await env.DB.prepare('SELECT data FROM save_hist WHERE account_id = ? AND id = ?').bind(acc, Number(b.id) || 0).first();
      if (!r) return fail(env, req, 'その保存はありません', 404);
      const cur = await env.DB.prepare('SELECT rev, data, updated_at, device FROM saves WHERE account_id = ?').bind(acc).first(), t = nowSec();
      if (cur) await histPush(env, acc, cur, cur.device || '', t);   // 戻す前のデータも残す
      await env.DB.prepare("INSERT INTO saves (account_id, rev, data, device, updated_at) VALUES (?, ?, ?, 'admin', ?) ON CONFLICT(account_id) DO UPDATE SET rev = excluded.rev, data = excluded.data, device = excluded.device, updated_at = excluded.updated_at").bind(acc, (cur ? cur.rev : 0) + 1, r.data, t).run();
      return json(env, req, { ok: true });
    }
    return fail(env, req, 'ありません', 404);
  }
  if (p === '/api/save' && M === 'PUT') {
    const s = await svBody(req); if (s.err) return fail(env, req, s.err[0], s.err[1]);
    const b = s.b, bdid = String(b.device || '').split('|')[1] || '';
    // 引っ越し方式：使っている端末でなければ保存しない（強制の上書きでも）。まだ決まっていなければ、この端末にする
    const ad = await activeOf(env, me.id);
    if (ad && ad.did !== bdid) return movedRes(env, req, ad);
    if (!ad && bdid) await env.DB.prepare('INSERT OR IGNORE INTO active_dev (account_id, did, device, since) VALUES (?, ?, ?, ?)').bind(me.id, bdid, String(b.device || '').slice(0, 40), nowSec()).run();
    const cur = await env.DB.prepare('SELECT rev, data, updated_at, device FROM saves WHERE account_id = ?').bind(me.id).first();
    const curRev = cur ? cur.rev : 0;
    // ほかの端末が先に保存していたら、上書きせずにサーバーの方を返す（端末側でどちらを使うか決める）
    // 同じ端末（端末ごとの乱数ID「|」つき）が前に保存したものなら、ぶつかりではない（アプリを閉じる直前の保存の返事を受け取れなかっただけ）
    const sameDev = cur && String(b.device || '').includes('|') && cur.device === String(b.device || '').slice(0, 40);
    if (!b.force && !sameDev && Number(b.baseRev) !== curRev) return json(env, req, { conflict: true, rev: curRev, data: cur ? JSON.parse(await unz(cur.data)) : null, updated: cur ? cur.updated_at : 0, device: cur ? cur.device : '' }, 409);
    const rev = curRev + 1, t = nowSec(), device = String(b.device || '').slice(0, 40), data = s.z;
    // 前の保存を履歴に残す：ちがう端末からの上書き・強制の上書きは必ず、同じ端末は30分に1回
    if (cur) { const last = await env.DB.prepare('SELECT saved_at, device FROM save_hist WHERE account_id = ? ORDER BY id DESC LIMIT 1').bind(me.id).first();
      if (b.force || cur.device !== device || !last || t - last.saved_at >= 1800) {
        await histPush(env, me.id, cur, cur.device || '', t); } }
    await env.DB.prepare('INSERT INTO saves (account_id, rev, data, device, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET rev = excluded.rev, data = excluded.data, device = excluded.device, updated_at = excluded.updated_at').bind(me.id, rev, data, device, t).run();
    return json(env, req, { ok: true, rev, updated: t, size: data.length });
  }

  // ゴールドコイン
  if (p.startsWith('/api/market/')) { const r = await market(env, req, url, me); if (r) return r; }
  if (p === '/api/wallet' && M === 'GET') return json(env, req, await walletOf(env, me.id));
  if (p === '/api/wallet/spend' && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    const amount = Math.floor(Number(b.amount)), reason = String(b.reason || 'spend').slice(0, 24), ref = String(b.ref || '').slice(0, 64);
    if (!(amount > 0 && amount <= 100000)) return fail(env, req, '数が不正です');
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(ref)) return fail(env, req, 'ref が不正です');
    const done = await env.DB.prepare('SELECT 1 FROM ledger WHERE account_id = ? AND ref = ? LIMIT 1').bind(me.id, ref).first();
    if (done) return json(env, req, { ok: true, again: true, gold: await walletOf(env, me.id) });   // 同じ支払いを2回しない
    const w = await walletOf(env, me.id);
    if (w.total < amount) return json(env, req, { error: 'ゴールドコインが足りません', gold: w }, 402);
    // 買ったゴールド（期限の近いものから）→ 配ったゴールド の順に減らす
    let left = amount, nLog = 0; const stmts = [], t = nowSec();
    const refN = sfx => (nLog++ ? ref + '-' + sfx : ref);   // 1つ目はそのままの ref（2回払いの確認に使う）。2つ目からは後ろに印
    const lots = (await env.DB.prepare('SELECT id, source, left_n FROM gold_lots WHERE account_id = ? AND left_n > 0 AND expires_at > ? ORDER BY expires_at ASC, id ASC').bind(me.id, t).all()).results || [];
    for (const l of lots) {
      const take = Math.min(left, l.left_n); if (!take) continue;
      stmts.push(env.DB.prepare('UPDATE gold_lots SET left_n = left_n - ? WHERE id = ? AND left_n >= ?').bind(take, l.id, take));
      stmts.push(env.DB.prepare('INSERT INTO ledger (account_id, source, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(me.id, l.source, -take, 'spend:' + reason, refN(l.id), t));
      left -= take; if (!left) break;
    }
    if (left > 0) {
      stmts.push(env.DB.prepare("UPDATE wallet SET balance = balance - ? WHERE account_id = ? AND source = 'free'").bind(left, me.id));
      stmts.push(env.DB.prepare('INSERT INTO ledger (account_id, source, delta, reason, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(me.id, 'free', -left, 'spend:' + reason, refN('free'), t));
    }
    await env.DB.batch(stmts);
    return json(env, req, { ok: true, gold: await walletOf(env, me.id) });
  }

  // テスト用：ゴールドコインを配る（DEV_LOGIN = "1" のときだけ動く）
  if (p === '/api/dev/grant' && M === 'POST' && env.DEV_LOGIN === '1') {
    const b = await req.json().catch(() => ({}));
    const amount = Math.max(1, Math.min(100000, Math.floor(Number(b.amount) || 1000)));
    await addGold(env, me.id, 'free', amount, 'grant:test', 'test-' + randId(8));
    return json(env, req, { ok: true, gold: await walletOf(env, me.id) });
  }

  // ランキングに登録
  if (p === '/api/score' && M === 'POST') { await setCountry(env, req, me.id); return rankPost(env, req, me); }
  // ---- オートバトル（オフライン対戦）----
  if (p === '/api/arena' && M === 'GET') return json(env, req, await arenaHome(env, me, nowSec()));
  if (p.startsWith('/api/arena/') && M === 'POST') {
    const b = await req.json().catch(() => ({})), op = p.slice(11), t = nowSec();
    const me2 = Object.assign({}, me, { cc: (await env.DB.prepare('SELECT country FROM accounts WHERE id = ?').bind(me.id).first() || {}).country || '' });
    const r = op === 'defense' ? await arenaSetDefense(env, me2, b.team, t) : op === 'fight' ? await arenaFight(env, me2, b, t) : { error: 'not found' };
    return r.error ? fail(env, req, r.error, 409) : json(env, req, r);
  }
  // ---- 対戦の月間プレゼント ----
  if (p === '/api/vs/reward' && M === 'GET') return json(env, req, { rewards: await vsRewards(env, me.id) });
  if (p === '/api/vs/reward/claim' && M === 'POST') { const b = await req.json().catch(() => ({})); const r = await vsClaim(env, me.id, String(b.kind || '')); return r.error ? fail(env, req, r.error, 409) : json(env, req, r); }
  // ---- 対戦メダル ----
  if (p === '/api/medal' && M === 'GET') {
    const m = await medalOf(env, me.id), t = nowSec();
    const today = new Date((t + TZ) * 1000).toISOString().slice(0, 10);
    // はじめての300をまだもらっていない人には「受け取る」を出す（2026-11-23）
    const firstDue = !!MEDAL.first && !(m && await env.DB.prepare("SELECT 1 FROM medal_log WHERE account_id = ? AND reason = 'first' LIMIT 1").bind(me.id).first());
    return json(env, req, { balance: m ? m.balance : 0, daily: firstDue || (!!MEDAL.daily && (!m || m.daily !== today)), first: firstDue, firstN: MEDAL.first, dailyN: MEDAL.daily, bets: MEDAL.bets, shop: await Promise.all(MEDAL_SHOP.map(async it => it.monthly ? Object.assign({}, it, {left: await medalMonthLeft(env, me.id, it, t)}) : it)) });
  }
  if (p === '/api/medal/daily' && M === 'POST') {
    const got = await medalDaily(env, me.id, nowSec()), m = await medalOf(env, me.id);
    return json(env, req, { got, balance: m ? m.balance : 0 });
  }
  if (p === '/api/medal/buy' && M === 'POST') {
    const b = await req.json().catch(() => ({})), it = MEDAL_SHOP.find(x => x.k === b.k);
    if (!it) return fail(env, req, 'その品物はありません');
    if (it.monthly && !(await medalMonthLeft(env, me.id, it, nowSec()))) return fail(env, req, '今月はもう交換しました（月' + it.monthly + '回まで）', 409);
    if (!await medalTake(env, me.id, it.price, 'buy:' + it.k, nowSec())) return fail(env, req, '対戦メダルが足りません', 402);
    const m = await medalOf(env, me.id);
    return json(env, req, { ok: true, k: it.k, balance: m ? m.balance : 0 });
  }
  // ---- CPU戦の結果（レート・勝ち負けの数は変わらない。メダルだけ） ----
  // ---- カジノ：全員の戻りで調整（2026-11-28）----
  if (p === '/api/casino' && M === 'GET') return json(env, req, await casinoLuck(env, nowSec()));
  if (p === '/api/casino/top' && M === 'POST') { const r = await casinoTopPost(env, me, await req.json().catch(() => ({})), nowSec()); return r.error ? fail(env, req, r.error) : json(env, req, r); }
  if (p === '/api/casino/log' && M === 'POST') { const r = await casinoLog(env, me, await req.json().catch(() => ({})), nowSec()); return r.error ? fail(env, req, r.error) : json(env, req, r); }
  // ---- 酒場のキャラ貸し借り（2026-11-28）----
  if (p === '/api/rent' && M === 'GET') return json(env, req, await rentHome(env, me, nowSec()));
  if (p.startsWith('/api/rent/') && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    const r = await rentAct(env, me, p.slice(10), b, nowSec());
    return r.error ? fail(env, req, r.error) : json(env, req, r);
  }
  // ---- フレンド（2026-11-24）----
  if (p === '/api/friend' && M === 'GET') return json(env, req, await friendHome(env, me));
  if (p === '/api/friend/poll' && M === 'GET') return json(env, req, await friendPoll(env, me, nowSec()));
  if (p === '/api/friend/answer' && M === 'POST') return json(env, req, await friendAnswer(env, me, await req.json().catch(() => ({}))));
  if (p === '/api/friend/uninvite' && M === 'POST') { await friendInviteCancel(env, me); return json(env, req, { ok: true }); }
  if (p.startsWith('/api/friend/') && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    const r = await friendAct(env, me, p.slice(12), b, nowSec());
    return r.error ? fail(env, req, r.error) : json(env, req, r);
  }
  if (p === '/api/vs/cpu' && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    const r = await vsCpuDone(env, me.id, String(b.res || ''), nowSec()), m = await medalOf(env, me.id);
    return json(env, req, { ok: true, got: r.got, firstWin: r.firstWin || 0, balance: m ? m.balance : 0 });
  }
  // ---- 対戦の相手さがし ----
  if (p.startsWith('/api/vs/') && M === 'POST') {
    const b = await req.json().catch(() => ({})), op = p.slice(8);
    if (!['quick', 'create', 'join', 'cancel'].includes(op)) return fail(env, req, 'not found', 404);
    const kind = VS_KINDS.includes(b.kind) ? b.kind : 'simple', bet = MEDAL.bets.includes(+b.bet) ? +b.bet : 0;
    if ((op === 'quick' || op === 'create') && bet) {
      const m = await medalOf(env, me.id);
      if (!m || m.balance < bet) return fail(env, req, '対戦メダルが足りません', 402);
    }
    const lob = env.LOBBY.get(env.LOBBY.idFromName('lobby'));
    const r = await lob.fetch('https://lobby/', { method: 'POST', body: JSON.stringify({ op, kind, bet, code: String(b.code || ''), room: String(b.room || ''), player: me.id }) });
    const o = await r.json();
    return o.error ? fail(env, req, o.error) : json(env, req, o);
  }
  // キャラの人気投票：無料は1日1票、ゴールドで追加（先にゴールドを払って、その支払いの ref を出す）
  if (p === '/api/vote' && M === 'POST') {
    const b = await req.json().catch(() => ({})), cid = String(b.id || ''), t = nowSec(), month = jstDay(t).slice(0, 7);
    if (!/^[A-Za-z0-9_]{1,32}$/.test(cid)) return fail(env, req, 'キャラが不正です');
    let n = 1;
    if (b.kind === 'gold') {
      n = Math.floor(Number(b.n)); const cost = VOTE_COST[n], ref = String(b.ref || '');
      if (!cost || !/^[A-Za-z0-9_-]{8,64}$/.test(ref)) return fail(env, req, '票の数が不正です');
      const paid = await env.DB.prepare("SELECT -SUM(delta) AS s FROM ledger WHERE account_id = ? AND reason = 'spend:vote' AND (ref = ? OR ref LIKE ?)").bind(me.id, ref, ref + '-%').first();
      if (!((paid && paid.s) >= cost) && env.VOTE_TEST !== '1') return fail(env, req, 'ゴールドの支払いが確認できません', 402);   // VOTE_TEST="1"（テスト環境）だけ、端末のゴールドでの投票を受け付ける
      const used = await env.DB.prepare('INSERT OR IGNORE INTO vote_refs (ref, account_id, n, created_at) VALUES (?, ?, ?, ?)').bind(ref, me.id, n, t).run();
      if (!used.meta.changes) return fail(env, req, 'この支払いはもう使われています', 409);
    } else {
      const fr = await env.DB.prepare('INSERT OR IGNORE INTO vote_free (account_id, day) VALUES (?, ?)').bind(me.id, jstDay(t)).run();
      if (!fr.meta.changes) return fail(env, req, '今日の無料の票はもう使いました', 409);
    }
    await env.DB.prepare('INSERT INTO votes (month, account_id, cid, n) VALUES (?, ?, ?, ?) ON CONFLICT(month, account_id, cid) DO UPDATE SET n = n + excluded.n').bind(month, me.id, cid, n).run();
    return json(env, req, Object.assign({ ok: true, added: n }, await voteHome(env, me.id)));
  }
  // チャレンジ：先週のお題ごとの順位のごほうび（見る・受け取る）
  if (p === '/api/chal/reward' && M === 'GET') return json(env, req, { rewards: await chRewards(env, me.id) });
  if (p === '/api/chal/reward/claim' && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    const r = (await chRewards(env, me.id)).find(x => x.mode === b.mode);
    if (!r) return fail(env, req, '受け取れるごほうびがありません', 404);
    const res = await env.DB.prepare('INSERT OR IGNORE INTO reward_claims (account_id, month, mode, created_at) VALUES (?, ?, ?, ?)').bind(me.id, 'w' + r.week, r.mode, nowSec()).run();
    if (!res.meta.changes) return fail(env, req, 'もう受け取りました', 409);
    return json(env, req, { ok: true, reward: r });
  }
  // ゴールドのおためし（2026-11-26）：Googleなどでログインした人に1回だけ300枚（無償ゴールド）。ゲーム側はユーザーLV10で案内する
  if (p === '/api/gift/gold' && M === 'POST') {
    const real = await env.DB.prepare("SELECT 1 FROM identities WHERE account_id = ? AND provider <> 'guest' LIMIT 1").bind(me.id).first();
    if (!real) return fail(env, req, 'ログイン（Googleなど）すると受け取れます', 401);
    const ok = await addGold(env, me.id, 'free', 300, 'gift:first', 'gift-first');
    return json(env, req, { ok, gold: await walletOf(env, me.id) });
  }
  if (p === '/api/daily/reward' && M === 'GET') return json(env, req, { rewards: await dmRewards(env, me.id) });
  if (p === '/api/daily/reward/claim' && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    const r = (await dmRewards(env, me.id)).find(x => x.mode === b.mode);
    if (!r) return fail(env, req, '受け取れるごほうびがありません', 404);
    const res = await env.DB.prepare('INSERT OR IGNORE INTO reward_claims (account_id, month, mode, created_at) VALUES (?, ?, ?, ?)').bind(me.id, 'd', r.mode, nowSec()).run();
    if (!res.meta.changes) return fail(env, req, 'もう受け取りました', 409);
    return json(env, req, { ok: true, reward: r });
  }
  // ---- 課金（Stripe）----
  if (p === '/api/pay/status' && M === 'GET') return json(env, req, await payStatus(env, me.id));
  if (p === '/api/pay/checkout' && M === 'POST') return payCheckout(env, req, me);
  if (p === '/api/pay/birth' && M === 'POST') {       // 生年月日：一度だけ登録できる（あとから変えられない＝上限を外すためのうそを防ぐ）
    const b = await req.json().catch(() => ({})), d = String(b.birth || '');
    const age = ageOf(d);
    if (age == null || age < 3 || age > 120) return fail(env, req, '生年月日を正しく入れてください', 400);
    const r = await env.DB.prepare('INSERT OR IGNORE INTO pay_birth (account_id, birth, created_at) VALUES (?, ?, ?)').bind(me.id, d, nowSec()).run();
    if (!r.meta.changes) return fail(env, req, '生年月日はもう登録されています', 409);
    return json(env, req, { ok: true, ...(await payLimit(env, me.id)) });
  }
  if (p === '/api/pay/claim' && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    const row = await env.DB.prepare('SELECT sku FROM purchases WHERE id = ? AND account_id = ? AND claimed = 0').bind(String(b.id || ''), me.id).first();
    if (!row) return fail(env, req, 'もう受け取りました', 409);
    const u = await env.DB.prepare('UPDATE purchases SET claimed = 1 WHERE id = ? AND account_id = ? AND claimed = 0').bind(String(b.id), me.id).run();
    if (!u.meta.changes) return fail(env, req, 'もう受け取りました', 409);
    return json(env, req, { ok: true, sku: row.sku, items: (PAY_SKU[row.sku] || {}).items || {} });
  }
  // 月パスの解約（次の更新から止める。のこりの日数は使える）／解約のとりけし（期限までなら元にもどせる）
  if ((p === '/api/pay/pass/cancel' || p === '/api/pay/pass/resume') && M === 'POST') {
    if (!env.STRIPE_SECRET_KEY) return fail(env, req, '準備中です', 503);
    const e = await entsOf(env, me.id), cancel = p.endsWith('cancel');
    if (!e.pass_sub || e.pass_until <= nowSec()) return fail(env, req, '契約中の月パスが見つかりません', 404);
    if (cancel && !e.pass_auto) return json(env, req, { ok: true, until: e.pass_until, auto: false });
    if (!cancel && e.pass_auto) return json(env, req, { ok: true, until: e.pass_until, auto: true });
    const r = await stripe(env, 'subscriptions/' + encodeURIComponent(e.pass_sub), { cancel_at_period_end: cancel ? 'true' : 'false' });
    if (!r.id) return fail(env, req, (cancel ? '解約' : '解約のとりけし') + 'ができませんでした' + (r.error && r.error.message ? '（' + r.error.message + '）' : ''), 502);
    await entsSet(env, me.id, { pass_auto: cancel ? 0 : 1 });
    return json(env, req, { ok: true, until: e.pass_until, auto: !cancel });
  }
  if (p === '/api/pay/portal' && M === 'POST') {     // 月パス（サブスク）の確認・解約：Stripe のページへ
    if (!env.STRIPE_SECRET_KEY) return fail(env, req, '準備中です', 503);
    const e = await entsOf(env, me.id); if (!e.customer) return fail(env, req, '契約が見つかりません', 404);
    const pb = await req.json().catch(() => ({}));
    const r = await stripe(env, 'billing_portal/sessions', { customer: e.customer, return_url: payOrigin(env, req) + '/', locale: pb.lang === 'en' ? 'en' : 'ja' });
    return r.url ? json(env, req, { url: r.url }) : fail(env, req, 'Stripe のページを開けませんでした', 502);
  }
  // 先月の順位のごほうび（見る・受け取る）
  if (p === '/api/reward' && M === 'GET') return json(env, req, { rewards: await monthRewards(env, me.id) });
  if (p === '/api/reward/claim' && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    const r = (await monthRewards(env, me.id)).find(x => x.mode === b.mode);
    if (!r) return fail(env, req, '受け取れるごほうびがありません', 404);
    const res = await env.DB.prepare('INSERT OR IGNORE INTO reward_claims (account_id, month, mode, created_at) VALUES (?, ?, ?, ?)').bind(me.id, r.month, r.mode, nowSec()).run();
    if (!res.meta.changes) return fail(env, req, 'もう受け取りました', 409);
    return json(env, req, { ok: true, reward: r });
  }

  return fail(env, req, 'not found', 404);
}

// ---------- ランキング ----------
const PERIODS = ['day', 'week', 'month', 'all'];
// 今日・今週・今月の区切りは日本時間（RANK_TZ_HOURS で変えられる）
let TZ = 9 * 3600;
function since(period, t) {
  if (period === 'all') return 0;
  return sinceUtc(period, t + TZ) - TZ;
}
function sinceUtc(period, t) {
  const d = new Date(t * 1000);
  if (period === 'day') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
  if (period === 'week') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - (d.getUTCDay() + 6) % 7) / 1000;
  if (period === 'month') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  return 0;
}
// 順位をつける値。タイムアタック（ta）は「生き残った時間 → 同じなら点数」なので、時間×1000万＋点数を1つの数にして比べる
const RK_MUL = 10000000;
const KEY = mode => mode === 'ta' ? '(dur * ' + RK_MUL + ' + MIN(score, ' + (RK_MUL - 1) + '))' : 'score';
const keyOf = (mode, score, dur) => mode === 'ta' ? Math.max(0, dur | 0) * RK_MUL + Math.min(score, RK_MUL - 1) : score;
const unKey = (mode, k) => mode === 'ta' ? { score: k % RK_MUL, dur: Math.floor(k / RK_MUL) } : { score: k, dur: null };
async function myRank(env, mode, period, player, t) {
  const from = since(period, t), K = KEY(mode);
  const best = await env.DB.prepare('SELECT MAX(' + K + ') AS s FROM scores WHERE mode = ? AND player = ? AND created_at >= ?').bind(mode, player, from).first();
  const s = best && best.s != null ? best.s : null;
  if (s == null) return { best: null, rank: null, total: null };
  const above = await env.DB.prepare('SELECT COUNT(*) AS c FROM (SELECT player, MAX(' + K + ') AS m FROM scores WHERE mode = ? AND created_at >= ? GROUP BY player) WHERE m > ?').bind(mode, from, s).first();
  const total = await env.DB.prepare('SELECT COUNT(DISTINCT player) AS c FROM scores WHERE mode = ? AND created_at >= ?').bind(mode, from).first();
  const u = unKey(mode, s);
  return { best: u.score, bestDur: u.dur, rank: (above.c || 0) + 1, total: total.c || 0 };
}
async function rankTop(env, req, url) {
  const t = nowSec();
  const mode = (url.searchParams.get('mode') || 'sixty').slice(0, 16);
  const period = PERIODS.includes(url.searchParams.get('period')) ? url.searchParams.get('period') : 'day';
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 20)));
  const K = KEY(mode).replace(/dur|score/g, x => 's.' + x);
  const { results } = await env.DB.prepare('SELECT s.player, s.name, MAX(' + K + ') AS k, MAX(s.created_at) AS at, (SELECT country FROM accounts a WHERE a.id = s.player) AS cc FROM scores s WHERE s.mode = ? AND s.created_at >= ? GROUP BY s.player ORDER BY k DESC, at ASC LIMIT ?').bind(mode, since(period, t), limit).all();
  const me = await who(env, req);
  return json(env, req, {
    period, mode,
    top: (results || []).map((r, i) => { const u = unKey(mode, r.k); return { rank: i + 1, name: r.name, cc: r.cc || '', score: u.score, dur: u.dur, me: !!(me && r.player === me.id) }; }),
    me: me ? await myRank(env, mode, period, me.id, t) : null,
    // 月間のごほうび（順位ごとの中身）と、今月のいまの順位
    prizes: MONTH_REWARDS.map(x => ({ upTo: x.upTo, label: x.label, items: x.items })),
    month: me ? await myRank(env, mode, 'month', me.id, t) : null,
  });
}
// ===== サバイバルのレート（2026-11-18 本人：壊した中身と生き残った時間を合わせた独自の計算・簡単には解けないもの）=====
//   式と係数はサーバーだけに置く（ゲームのファイルを読んでも分からない）。人間に無理な数字ははじく
const SV_STEPS = [[60, 1], [120, 2], [150, 3], [180, 4], [210, 5], [240, 6], [270, 7], [300, 8]];
const svPress = t => { for (const [a, v] of SV_STEPS) if (t < a) return v; return 8 + Math.floor((t - 300) / 20) * 2 + 2; };
const svGr = (v, cut) => ['S', 'A', 'B', 'C', 'D'][cut.findIndex(c => v >= c)] || 'E';
function svRate(st) {
  if (!st || typeof st !== 'object') return null;
  const n = k => { const v = Number(st[k]); return Number.isFinite(v) && v >= 0 ? v : -1; };
  const T = n('sec'), sc = n('sc'), bl = n('bl'), tu = n('tu'), sy = n('sy'), ch = n('ch'), cr = n('cr'), oc = n('oc'), pe = n('pe');
  if ([T, sc, bl, tu, sy, ch, cr, oc, pe].some(v => v < 0)) return null;
  if (T < 5 || T > 3600 || tu > T * 4 || sy > tu || ch > tu || cr > tu * 8 || oc > bl + 1 || pe > T / 2 + 1 || bl > T * 40) return null;
  const col = Array.isArray(st.col) ? st.col.slice(0, 12).map(v => Math.max(0, Number(v) || 0)) : [];
  const m = T / 60, dn = sc / 1000 / Math.max(0.5, m);
  if (dn > 80) return null;
  let P = 0; for (let t = 0; t < Math.floor(T); t++) P += svPress(t);
  const k = tu || 1, cs = col.filter(v => v > 0), ca = cs.reduce((a, v) => a + v, 0) / Math.max(1, cs.length);
  const bias = cs.length > 1 && ca ? Math.sqrt(cs.reduce((a, v) => a + (v - ca) ** 2, 0) / cs.length) / ca : 0;
  const Q = Math.max(0.7, Math.min(1.6, 1 + 0.35 * (sy / k) + 0.25 * (ch / k) + 0.2 * Math.min(1, cr / k) + 0.12 * Math.log2(1 + oc / Math.max(0.5, m)) - 0.1 * (pe / Math.max(0.5, m)) - 0.15 * Math.min(1, bias)));
  const rate = Math.round(9.7 * Math.pow(P, 0.92) * Math.pow(dn + 0.6, 0.78) * Math.pow(Q, 1.3) + 0.37 * Math.sqrt(sc) + 3 * Math.sqrt(Math.min(T, 600)));
  return { rate, g: [svGr(T, [330, 270, 210, 150, 90]), svGr(dn, [14, 10, 7, 4.5, 2.5]), svGr(Q, [1.5, 1.35, 1.2, 1.05, 0.9])] };
}
const PLAY_MEDAL = { sixty: () => 10, sv: sc => sc >= 100000 ? 100 : sc >= 50000 ? 50 : sc >= 30000 ? 30 : 0 }, PLAY_MEDAL_DAY = 3;
// 保存の中身のあらまし（履歴で見分けるため）：キャラの数・いちばん高いLv・Lvの合計
function saveSum(raw) {
  try { const d = typeof raw === 'string' ? JSON.parse(raw) : raw, u = JSON.parse(d.units || '[]');
    return { n: u.length, top: u.reduce((a, x) => Math.max(a, +x.lv || 0), 0), sum: u.reduce((a, x) => a + (+x.lv || 0), 0) }; } catch (_) { return null; }
}
// 圧縮（gzip＋base64）。保存は 'z:' をつける。前の圧縮していないデータもそのまま読める
const b64e = u8 => { let x = ''; for (let i = 0; i < u8.length; i += 0x8000) x += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(x); };
async function gzip(str) { return b64e(new Uint8Array(await new Response(new Blob([enc.encode(str)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())); }
async function gunzip(b64, max) {
  const rd = new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (max && n > max) { rd.cancel(); throw new Error('big'); } parts.push(value); }
  const u = new Uint8Array(n); let o = 0; for (const q of parts) { u.set(q, o); o += q.length; } return dec.decode(u);
}
async function unz(raw) { return typeof raw === 'string' && raw.startsWith('z:') ? gunzip(raw.slice(2)) : raw; }
async function svSum(raw) { try { return saveSum(await unz(raw)); } catch (_) { return null; } }
// 送られてきたセーブを読む：dataZ（圧縮）か data（そのまま）
async function svBody(req) {
  const raw = await req.text();
  if (raw.length > SAVE_BODY_MAX) return { err: ['セーブが大きすぎます', 413] };
  let b; try { b = JSON.parse(raw); } catch (e) { return { err: ['JSONが読めません', 400] }; }
  let js;
  if (typeof b.dataZ === 'string') { try { js = await gunzip(b.dataZ, SAVE_RAW_MAX); } catch (e) { return { err: ['セーブが読めません（大きすぎるか、こわれています）', 413] }; } }
  else if (b.data && typeof b.data === 'object') js = JSON.stringify(b.data);
  else return { err: ['data がありません', 400] };
  if (js.length > SAVE_RAW_MAX) return { err: ['セーブが大きすぎます', 413] };
  let d; try { d = JSON.parse(js); } catch (e) { return { err: ['セーブが読めません', 400] }; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { err: ['data がありません', 400] };
  const z = 'z:' + (typeof b.dataZ === 'string' ? b.dataZ : await gzip(js));
  if (z.length > SAVE_STORE_MAX) return { err: ['セーブが大きすぎます', 413] };
  return { b, z, sum: saveSum(js) };
}
// 履歴に残す：最新10件＋この7日間は1日1件（日本時間で日ごとのいちばん新しいもの）
async function histPush(env, acc, row, device, t) {
  await env.DB.prepare('INSERT INTO save_hist (account_id, rev, data, device, updated_at, saved_at) VALUES (?, ?, ?, ?, ?, ?)').bind(acc, row.rev, row.data, device, row.updated_at, t).run();
  await env.DB.prepare('DELETE FROM save_hist WHERE account_id = ?1 AND id NOT IN (SELECT id FROM save_hist WHERE account_id = ?1 ORDER BY id DESC LIMIT 10) AND id NOT IN (SELECT MAX(id) FROM save_hist WHERE account_id = ?1 AND saved_at >= ?2 GROUP BY (saved_at + 32400) / 86400)').bind(acc, t - 7 * 86400).run();
}
const MOVE_FREE = new Set(['/api/hello', '/api/me/name', '/api/score', '/api/report', '/api/vs/cpu']);
async function activeOf(env, acc) { return env.DB.prepare('SELECT did, device, since FROM active_dev WHERE account_id = ?').bind(acc).first(); }
function movedRes(env, req, ad) { return json(env, req, { error: 'このアカウントは、ほかの端末で使われています', moved: true, device: String(ad.device || '').split('|')[0] }, 409); }
async function histList(env, acc) {
  const rs = await env.DB.prepare('SELECT id, rev, data, device, updated_at, saved_at FROM save_hist WHERE account_id = ? ORDER BY id DESC LIMIT 20').bind(acc).all();
  return Promise.all((rs.results || []).map(async r => ({ id: r.id, rev: r.rev, device: r.device, updated: r.updated_at, saved: r.saved_at, sum: await svSum(r.data) })));
}
async function rankPost(env, req, me) {
  const t = nowSec();
  const b = await req.json().catch(() => null); if (!b) return fail(env, req, 'JSONが読めません');
  const row = {
    mode: String(b.mode || 'sixty').slice(0, 16), score: Math.floor(Number(b.score)),
    blocks: Math.floor(Number(b.blocks || 0)), dur: Math.floor(Number(b.dur || 0)),
    ver: String(b.ver || '').slice(0, 16), log: b.log ? String(b.log).slice(0, 20000) : null,
  };
  if (row.mode === 'sv') {   // サバイバル：点数はサーバーでレートを計算しなおす
    const r = svRate(b.st); if (!r) return fail(env, req, '記録の値が不正です');
    row.score = r.rate; row.dur = Math.floor(Number(b.st.sec)); row.blocks = Math.floor(Number(b.st.bl)) || 1;
  }
  const maxPer = Number(env.MAX_SCORE_PER_BLOCK || 1000), minSec = Number(env.MIN_SEC_PER_BLOCK || 0.12);
  if (!Number.isFinite(row.score) || row.score < 0 || row.score > 50000000) return fail(env, req, 'スコアの値が不正です');
  if (row.score > 0 && row.blocks === 0) return fail(env, req, 'ブロックを消さずに得点しています');
  if (row.blocks > 0 && row.score > row.blocks * maxPer) return fail(env, req, 'スコアがブロック数に対して多すぎます');
  if (row.blocks > 0 && row.dur > 0 && row.dur < row.blocks * minSec) return fail(env, req, 'プレイ時間が短すぎます');
  const last = await env.DB.prepare('SELECT created_at FROM scores WHERE player = ? ORDER BY created_at DESC LIMIT 1').bind(me.id).first();
  if (last && t - last.created_at < 10) return fail(env, req, '送信が早すぎます', 429);
  await env.DB.prepare('INSERT INTO scores (player, name, mode, score, blocks, dur, ver, log, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(me.id, me.name, row.mode, row.score, row.blocks, row.dur, row.ver, row.log, t).run();
  // 順位は「今回の点数」で出す（ほかの人の自己ベストと比べる）。自己ベストの順位も別に返す
  const ranks = {};
  for (const pd of PERIODS) {
    const from = since(pd, t), my = await myRank(env, row.mode, pd, me.id, t);
    const above = await env.DB.prepare('SELECT COUNT(*) AS c FROM (SELECT player, MAX(' + KEY(row.mode) + ') AS m FROM scores WHERE mode = ? AND created_at >= ? AND player <> ? GROUP BY player) WHERE m > ?').bind(row.mode, from, me.id, keyOf(row.mode, row.score, row.dur)).first();
    ranks[pd] = { rank: (above.c || 0) + 1, total: my.total, best: my.best, bestRank: my.rank };
  }
  // 2026-11-23 本人：60秒アタック1回10メダル／サバイバルは点数で 3万以上30・5万以上50・10万以上100。どちらも1日3回まで（もらえた回だけ数える）
  let medal = 0;
  const pm = PLAY_MEDAL[row.mode];
  if (pm && row.blocks > 0) {
    const n = pm(row.mode === 'sv' ? Math.floor(Number(b.st && b.st.sc) || 0) : row.score);
    if (n > 0) {
      const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM medal_log WHERE account_id = ? AND reason = ? AND created_at >= ?').bind(me.id, 'play:' + row.mode, since('day', t)).first();
      if (((c && c.n) || 0) < PLAY_MEDAL_DAY) { await medalGive(env, me.id, n, 'play:' + row.mode, t); medal = n; }
    }
  }
  return json(env, req, { ok: true, ranks, medal });
}

// ---------- 月間ランキングのごほうび ----------
// 先月（日本時間）の自己ベストの順位で決まる。中身はここで変えられる（ゲームの更新なしで変わる）
const MONTH_REWARDS = [
  { upTo: 1,   label: '1位',       items: { gticket_hi: 3, refresh50: 5, star9: 1, stampot: 5 } },
  { upTo: 3,   label: '2〜3位',    items: { gticket_hi: 2, refresh50: 4, star6: 1, stampot: 4 } },   // 2026-11-18：リフレッシュは50%まで
  { upTo: 10,  label: '4〜10位',   items: { gticket_hi: 1, refresh50: 3, star3: 2, stampot: 3 } },
  { upTo: 50,  label: '11〜50位',  items: { gticket: 3, refresh30: 3, slow: 1, stampot: 2 } },
  { upTo: 100, label: '51〜100位', items: { gticket: 1, refresh30: 2, stampot: 1 } },
  { upTo: 0,   label: '参加賞',    items: { refresh30: 1, stampot: 1 } },          // 0 は「それ以下ぜんぶ」
];
const REWARD_MODES = ['sixty', 'rank', 'ta', 'sv'];
function lastMonth(t) {
  const to = since('month', t), from = since('month', to - 1);
  const d = new Date((from + TZ) * 1000);
  return { from, to, key: d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') };
}
async function monthRewards(env, player) {
  const m = lastMonth(nowSec()), out = [];
  for (const mode of REWARD_MODES) {
    const K = KEY(mode);
    const best = await env.DB.prepare('SELECT MAX(' + K + ') AS s FROM scores WHERE mode = ? AND player = ? AND created_at >= ? AND created_at < ?').bind(mode, player, m.from, m.to).first();
    if (!best || best.s == null) continue;
    const done = await env.DB.prepare('SELECT 1 FROM reward_claims WHERE account_id = ? AND month = ? AND mode = ?').bind(player, m.key, mode).first();
    if (done) continue;
    const above = await env.DB.prepare('SELECT COUNT(*) AS c FROM (SELECT player, MAX(' + K + ') AS b FROM scores WHERE mode = ? AND created_at >= ? AND created_at < ? GROUP BY player) WHERE b > ?').bind(mode, m.from, m.to, best.s).first();
    const total = await env.DB.prepare('SELECT COUNT(DISTINCT player) AS c FROM scores WHERE mode = ? AND created_at >= ? AND created_at < ?').bind(mode, m.from, m.to).first();
    const rank = (above.c || 0) + 1, tier = MONTH_REWARDS.find(x => !x.upTo || rank <= x.upTo);
    out.push({ month: m.key, mode, rank, total: total.c || 0, best: unKey(mode, best.s).score, label: tier.label, items: tier.items });
  }
  return out;
}

// ---------- 毎日の利用者と、機能のオン・オフ ----------
// チャレンジは「1日の利用者が CHAL_DAU 人（ふつう500人）を超えた日の次の日」から自動で始まる。一度始まったら止めない（meta の chal_on）
// 手で決めたいときは CHAL_ON="1"（いつでもオン）／"0"（いつでもオフ）
const jstDay = t => new Date((t + TZ) * 1000).toISOString().slice(0, 10);
let flagCache = null;
async function flagsOf(env) {
  const t = nowSec();
  if (flagCache && t - flagCache.at < 600) return flagCache.v;
  const need = Number(env.CHAL_DAU || 500);
  const y = await env.DB.prepare('SELECT COUNT(*) AS c FROM daily_active WHERE day = ?').bind(jstDay(t - 86400)).first();
  let on = !!(await env.DB.prepare("SELECT 1 FROM meta WHERE k = 'chal_on' AND v = '1'").first());
  if (!on && (y.c || 0) >= need) { await env.DB.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('chal_on', '1')").run(); on = true; }
  if (env.CHAL_ON === '1') on = true; else if (env.CHAL_ON === '0') on = false;
  const v = { chal: on, dau: y.c || 0 };
  flagCache = { at: t, v };
  return v;
}
// ---------- キャラの人気投票（月ごと。上位3体が次の更新で進化できるようになる）----------
const VOTE_COST = { 1: 10, 10: 90, 50: 400 };   // 票の数 → ゴールド
async function voteHome(env, player) {
  const t = nowSec(), month = jstDay(t).slice(0, 7);
  const d = new Date((t + TZ) * 1000), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  const ends = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000 - TZ;
  const top = (await env.DB.prepare('SELECT cid AS id, SUM(n) AS n FROM votes WHERE month = ? GROUP BY cid ORDER BY n DESC LIMIT 60').bind(month).all()).results || [];
  const prev = (await env.DB.prepare('SELECT cid AS id, SUM(n) AS n FROM votes WHERE month = ? GROUP BY cid ORDER BY n DESC LIMIT 3').bind(last).all()).results || [];
  let me = null;
  if (player) {
    const f = await env.DB.prepare('SELECT 1 FROM vote_free WHERE account_id = ? AND day = ?').bind(player, jstDay(t)).first();
    const mine = (await env.DB.prepare('SELECT cid AS id, n FROM votes WHERE month = ? AND account_id = ? ORDER BY n DESC').bind(month, player).all()).results || [];
    me = { freeUsed: !!f, mine };
  }
  return { month, ends, top, last: { month: last, top: prev }, cost: VOTE_COST, me };
}
// ---------- チャレンジの週間ランキングのごほうび ----------
// お題1つごとに、先週（日本時間の月曜はじまり）の順位で決まる。クリアのごほうびはない
const CH_REWARDS = [
  { upTo: 1,   label: '1位',       items: { gticket_hi: 1, gticket: 3 } },
  { upTo: 3,   label: '2〜3位',    items: { gticket_hi: 1, gticket: 1 } },
  { upTo: 10,  label: '4〜10位',   items: { gticket: 3 } },
  { upTo: 50,  label: '11〜50位',  items: { gticket: 2 } },
  { upTo: 100, label: '51〜100位', items: { gticket: 1 } },
  { upTo: 0,   label: '参加賞',    items: { stampot: 1 } },
];
const chWeekKeyOf = from => jstDay(from).replace(/-/g, '');
async function chRewards(env, player) {
  const to = since('week', nowSec()), from = to - 7 * 86400, wk = chWeekKeyOf(from), out = [];
  for (let k = 0; k < 3; k++) {
    const mode = 'ch' + wk + k;
    const best = await env.DB.prepare('SELECT MAX(score) AS s FROM scores WHERE mode = ? AND player = ?').bind(mode, player).first();
    if (!best || best.s == null) continue;
    if (await env.DB.prepare('SELECT 1 FROM reward_claims WHERE account_id = ? AND month = ? AND mode = ?').bind(player, 'w' + wk, mode).first()) continue;
    const above = await env.DB.prepare('SELECT COUNT(*) AS c FROM (SELECT player, MAX(score) AS b FROM scores WHERE mode = ? GROUP BY player) WHERE b > ?').bind(mode, best.s).first();
    const total = await env.DB.prepare('SELECT COUNT(DISTINCT player) AS c FROM scores WHERE mode = ?').bind(mode).first();
    const rank = (above.c || 0) + 1, tier = CH_REWARDS.find(x => !x.upTo || rank <= x.upTo);
    out.push({ week: wk, mode, k, rank, total: total.c || 0, best: best.s, label: tier.label, items: tier.items });
  }
  return out;
}

// ---------- 今日の崩しミッション（2026-11-25）：前の日（日本時間）の順位のごほうび ----------
const DM_REWARDS = [
  { upTo: 1,   label: '1位',       items: { gticket: 3, evo_c: 2 } },
  { upTo: 3,   label: '2〜3位',    items: { gticket: 2, evo_c: 1 } },
  { upTo: 10,  label: '4〜10位',   items: { gticket: 1, evo_c: 1 } },
  { upTo: 100, label: '11〜100位', items: { stampot: 1 } },
];
async function dmRewards(env, player) {
  const to = since('day', nowSec()), mode = 'dm' + jstDay(to - 3600).replace(/-/g, '');
  const best = await env.DB.prepare('SELECT MAX(score) AS s FROM scores WHERE mode = ? AND player = ?').bind(mode, player).first();
  if (!best || best.s == null || best.s <= 0) return [];
  if (await env.DB.prepare('SELECT 1 FROM reward_claims WHERE account_id = ? AND month = ? AND mode = ?').bind(player, 'd', mode).first()) return [];
  const above = await env.DB.prepare('SELECT COUNT(*) AS c FROM (SELECT player, MAX(score) AS b FROM scores WHERE mode = ? GROUP BY player) WHERE b > ?').bind(mode, best.s).first();
  const total = await env.DB.prepare('SELECT COUNT(DISTINCT player) AS c FROM scores WHERE mode = ?').bind(mode).first();
  const rank = (above.c || 0) + 1, tier = DM_REWARDS.find(x => rank <= x.upTo);
  if (!tier) return [];
  return [{ mode, rank, total: total.c || 0, best: best.s, label: tier.label, items: tier.items }];
}

// ---------- 課金（Stripe）----------
// 値段と中身はサーバーが決める（ゲームから送られた値段は使わない）。秘密の鍵は Cloudflare の設定に入れる（STRIPE_SECRET_KEY・STRIPE_WEBHOOK_SECRET）
// ゴールドはサーバーの財布へ（購入から180日）。初回パックのアイテムは「受け取り待ち」にして、ゲームが受け取る。月パス・広告削除はサーバーが覚える
const PAY_SKU = {
  gold300:   { name: 'ゴールドコイン 300枚', en: '300 Gold Coins',    yen: 300,   gold: 300 },
  gold1050:  { name: 'ゴールドコイン 1,050枚', en: '1,050 Gold Coins',  yen: 1000,  gold: 1050 },
  gold3200:  { name: 'ゴールドコイン 3,200枚', en: '3,200 Gold Coins',  yen: 3000,  gold: 3200 },
  gold5500:  { name: 'ゴールドコイン 5,500枚', en: '5,500 Gold Coins',  yen: 5000,  gold: 5500 },
  gold11500: { name: 'ゴールドコイン 11,500枚', en: '11,500 Gold Coins', yen: 10000, gold: 11500 },
  first:     { name: '初回限定パック', en: 'First-Time Pack', yen: 480, once: 'first', items: { gticket_hi: 2, gticket: 10, stampot: 3 } },
  // 2026-11-26 本人「課金しやすいように・全部入れて」：困ったときだけ出すセット（中身と値段は先に見せる）。onceSku＝1人1回（purchases で確かめる）
  evofirst:  { name: 'はじめての進化パック', en: 'First Evolution Pack', yen: 480, onceSku: true, items: { evo_c: 10, evo_g: 3, gticket: 5 } },
  evoset:    { name: '進化素材セット', en: 'Evolution Material Set', yen: 980, items: { evo_c: 10, evo_g: 5 } },
  bossset:   { name: 'ボス攻略セット', en: 'Boss Battle Set', yen: 480, items: { gticket_hi: 1, bomb: 3, slow: 3 } },
  stamset:   { name: 'スタミナセット', en: 'Stamina Set', yen: 300, items: { stampot: 4, gticket: 2 } },
  // noads（広告削除・買い切り）は 2026-11-18 に販売終了。月パスの特典「広告なし」に（前に買った人の記録 ents.noads はそのまま）
  // 2026-11-19 本人：パスは シルバー（980円）・ゴールド（4,980円）。どちらも毎月自動更新。シルバー→ゴールドはアップグレードだけ（両方は持てない）
  pass:      { name: 'シルバーパス（毎月自動更新）', en: 'Silver Pass (renews monthly)', yen: 980, sub: true, tier: 'silver' },
  gold:      { name: 'ゴールドパス（毎月自動更新）', en: 'Gold Pass (renews monthly)', yen: 4980, sub: true, tier: 'gold' },
  // 2026-12-30 本人：オートで戦ってもアイテムブロックの素材がもらえる（30日・980円・自動更新なし。買い足すと30日ずつのびる）
  autoloot30: { name: 'オート回収パス（30日）', en: 'Auto Loot Pass (30 days)', yen: 980, days: 30, until: 'autoloot_until' },
};
const PASS_RANK = { silver: 1, gold: 2 };
const passTierOf = e => e.pass_until > nowSec() ? (e.pass_tier || 'silver') : '';
// シルバーからゴールドに上げるとき、シルバーの残りの日数ぶんを引く（円）
const passCredit = e => passTierOf(e) === 'silver' ? Math.max(0, Math.floor(PAY_SKU.pass.yen * Math.min(PASS_DAYS, (e.pass_until - nowSec()) / 86400) / PASS_DAYS)) : 0;
const PASS_DAYS = 30;
async function stripe(env, path, params, method) {
  const body = new URLSearchParams();
  const put = (k, v) => { if (v == null) return; if (typeof v === 'object') Object.keys(v).forEach(x => put(k + '[' + x + ']', v[x])); else body.append(k, String(v)); };
  Object.keys(params || {}).forEach(k => put(k, params[k]));
  const r = await fetch('https://api.stripe.com/v1/' + path, { method: method || 'POST', headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  return r.json().catch(() => ({}));
}
function payOrigin(env, req) {
  const o = req.headers.get('Origin') || '', ok = listOf(env.RETURN_ORIGINS);
  return ok.includes(o) ? o : ok[0] || 'https://twistrush.com';
}
async function entsOf(env, id) {
  return (await env.DB.prepare('SELECT * FROM ents WHERE account_id = ?').bind(id).first()) || { pass_until: 0, pass_sub: '', pass_auto: 0, noads: 0, first: 0, customer: '' };
}
async function entsSet(env, id, kv) {
  await env.DB.prepare('INSERT OR IGNORE INTO ents (account_id) VALUES (?)').bind(id).run();
  const ks = Object.keys(kv);
  await env.DB.prepare('UPDATE ents SET ' + ks.map(k => k + ' = ?').join(', ') + ' WHERE account_id = ?').bind(...ks.map(k => kv[k]), id).run();
}
// ---------- 年齢ごとの1か月の上限（日本時間の月で数える）----------
//   15歳以下：5,000円／16〜17歳：10,000円／18歳以上：上限なし。誕生日をむかえると自動で上がる
function ageOf(birth) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth || ''); if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3], dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  const j = new Date(Date.now() + 9 * 3600 * 1000), ty = j.getUTCFullYear(), tm = j.getUTCMonth() + 1, td = j.getUTCDate();
  if (y > ty || (y === ty && (mo > tm || (mo === tm && d > td)))) return null;
  return ty - y - (tm < mo || (tm === mo && td < d) ? 1 : 0);
}
const capOfAge = a => a == null ? null : a < 16 ? 5000 : a < 18 ? 10000 : 0;   // 0＝上限なし
async function payLimit(env, id) {
  const row = await env.DB.prepare('SELECT birth FROM pay_birth WHERE account_id = ?').bind(id).first();
  if (!row) return { birth: false };
  const age = ageOf(row.birth), cap = capOfAge(age);
  const j = new Date(Date.now() + 9 * 3600 * 1000), from = Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), 1) / 1000 - 9 * 3600;
  const s = await env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS y, SUM(CASE WHEN sku IN ('pass', 'gold') THEN 1 ELSE 0 END) AS np FROM purchases WHERE account_id = ? AND created_at >= ?").bind(id, from).first();
  // 月パス契約中（自動更新あり）で、今月まだ更新の支払いがないときは、更新分（980円）を先に「使ったもの」として数えておく
  //   → ほかの買い物で上限いっぱいまで使っても、月パスの更新で上限をこえない
  const e = await entsOf(env, id), reserve = e.pass_auto && e.pass_until > nowSec() && !((s && s.np) | 0) ? PAY_SKU[passTierOf(e) === 'gold' ? 'gold' : 'pass'].yen : 0;
  return { birth: true, minor: age < 18, cap, spent: ((s && s.y) | 0) + reserve, reserve };
}
async function payStatus(env, id) {
  const e = await entsOf(env, id), lim = await payLimit(env, id);
  const claims = (await env.DB.prepare('SELECT id, sku FROM purchases WHERE account_id = ? AND claimed = 0 ORDER BY created_at').bind(id).all()).results || [];
  return { enabled: !!env.STRIPE_SECRET_KEY, passTier: passTierOf(e), passCredit: passCredit(e), passUntil: e.pass_until, passAuto: !!e.pass_auto, passSub: !!e.pass_sub, autoLootUntil: e.autoloot_until | 0, noads: !!e.noads, first: !!e.first && env.PAY_TEST !== '1', limit: lim, portal: !!e.customer, claims: claims.map(c => ({ id: c.id, sku: c.sku, items: (PAY_SKU[c.sku] || {}).items || {} })) };
}
async function payCheckout(env, req, me) {
  if (!env.STRIPE_SECRET_KEY) return fail(env, req, '準備中です', 503);
  const b = await req.json().catch(() => ({})), sku = String(b.sku || ''), it = PAY_SKU[sku];
  if (!it) return fail(env, req, '商品が見つかりません', 404);
  const real = await env.DB.prepare("SELECT 1 FROM identities WHERE account_id = ? AND provider <> 'guest' LIMIT 1").bind(me.id).first();
  if (!real) return fail(env, req, '購入にはログイン（Googleなど）が必要です', 401);
  const e = await entsOf(env, me.id);
  if (it.once && e[it.once] && env.PAY_TEST !== '1') return fail(env, req, 'もう購入済みです', 409);
  if (it.onceSku && env.PAY_TEST !== '1' && await env.DB.prepare('SELECT 1 FROM purchases WHERE account_id = ? AND sku = ? LIMIT 1').bind(me.id, sku).first()) return fail(env, req, 'もう購入済みです', 409);   // PAY_TEST="1"（テスト環境）だけ、初回パックを何度でも買える
  const cur = passTierOf(e);
  if (it.sub && cur && PASS_RANK[cur] > PASS_RANK[it.tier]) return fail(env, req, 'ゴールドパスを契約中です（シルバーパスは買えません）', 409);
  if (it.sub && cur === it.tier && e.pass_auto) return fail(env, req, 'このパスはもう契約中です', 409);
  const credit = it.tier === 'gold' ? passCredit(e) : 0;      // シルバー→ゴールド：シルバーの残りの日数ぶんを最初の支払いから引く
  const lim = await payLimit(env, me.id);
  if (!lim.birth) return json(env, req, { error: '生年月日を入れてください', need: 'birth' }, 402);
  if (lim.cap && lim.spent + it.yen - credit > lim.cap) return json(env, req, { error: '今月の購入の上限（' + lim.cap.toLocaleString() + '円）をこえるため購入できません。今月はあと ' + Math.max(0, lim.cap - lim.spent).toLocaleString() + '円 まで購入できます', need: 'cap' }, 402);
  const o = payOrigin(env, req), md = { account: me.id, sku };
  if (credit > 0 && e.pass_sub) md.up_from = e.pass_sub;
  const en = b.lang === 'en';   // 英語版から来たら、Stripe の画面も英語で
  const price = { currency: 'jpy', unit_amount: it.yen, product_data: { name: en && it.en ? it.en : it.name } };
  if (it.sub) price.recurring = { interval: 'month' };
  const params = {
    mode: it.sub ? 'subscription' : 'payment', locale: en ? 'en' : 'ja', client_reference_id: me.id, metadata: md,
    'line_items[0][quantity]': 1, success_url: o + '/?pay=ok', cancel_url: o + '/?pay=cancel',
  };
  Object.keys(price).forEach(k => { params['line_items[0][price_data][' + k + ']'] = price[k]; });
  if (it.sub) params.subscription_data = { metadata: md }; else params.payment_intent_data = { metadata: md };
  if (e.customer) params.customer = e.customer; else if (!it.sub) params.customer_creation = 'always';
  if (credit > 0) {
    const cp = await stripe(env, 'coupons', { amount_off: credit, currency: 'jpy', duration: 'once', max_redemptions: 1, name: en ? 'Silver Pass remaining days' : 'シルバーパスの残り日数ぶん' });
    if (!cp.id) return fail(env, req, '割引を作れませんでした' + (cp.error && cp.error.message ? '（' + cp.error.message + '）' : ''), 502);
    params['discounts[0][coupon]'] = cp.id;
  }
  const r = await stripe(env, 'checkout/sessions', params);
  if (!r.url) return fail(env, req, '決済のページを作れませんでした' + (r.error && r.error.message ? '（' + r.error.message + '）' : ''), 502);
  return json(env, req, { url: r.url });
}
async function hmacHex(secret, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)))].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function payWebhook(env, req) {
  if (!env.STRIPE_WEBHOOK_SECRET) return new Response('not ready', { status: 503 });
  const raw = await req.text(), sig = req.headers.get('Stripe-Signature') || '';
  const parts = Object.fromEntries(sig.split(',').map(x => x.split('=')).filter(x => x.length === 2).map(([k, v]) => [k, v]));
  const v1s = sig.split(',').filter(x => x.startsWith('v1=')).map(x => x.slice(3)), t = +parts.t;
  if (!t || Math.abs(nowSec() - t) > 300 || !v1s.length) return new Response('bad signature', { status: 400 });
  const want = await hmacHex(env.STRIPE_WEBHOOK_SECRET, t + '.' + raw);
  if (!v1s.includes(want)) return new Response('bad signature', { status: 400 });
  let ev; try { ev = JSON.parse(raw); } catch (_) { return new Response('bad json', { status: 400 }); }
  const o = (ev.data && ev.data.object) || {};
  if (ev.type === 'checkout.session.completed' && (o.payment_status === 'paid' || o.payment_status === 'no_payment_required')) {
    const acc = o.client_reference_id || (o.metadata || {}).account, sku = (o.metadata || {}).sku;
    if (acc && PAY_SKU[sku]) await payFulfill(env, acc, sku, o.id, o.amount_total || 0, { customer: o.customer || '', sub: o.subscription || '', upFrom: (o.metadata || {}).up_from || '' });
  } else if (ev.type === 'invoice.paid' && o.billing_reason === 'subscription_cycle') {   // 月パスの毎月の更新
    const md = (o.subscription_details && o.subscription_details.metadata) || (o.parent && o.parent.subscription_details && o.parent.subscription_details.metadata) || {};
    if (md.account && (md.sku === 'pass' || md.sku === 'gold')) await payFulfill(env, md.account, md.sku, o.id, o.amount_paid || 0, {});
  } else if (ev.type === 'customer.subscription.updated') {                               // Stripe のページで解約・とりけしをしたとき
    const md = o.metadata || {}; if (md.account && (md.sku === 'pass' || md.sku === 'gold')) { const e = await entsOf(env, md.account); if (!e.pass_sub || e.pass_sub === o.id) await entsSet(env, md.account, { pass_auto: o.cancel_at_period_end || o.status !== 'active' ? 0 : 1 }); }
  } else if (ev.type === 'customer.subscription.deleted') {                               // 解約：のこりの日数は使える
    const md = o.metadata || {}; if (md.account) { const e = await entsOf(env, md.account); if (!e.pass_sub || e.pass_sub === o.id) await entsSet(env, md.account, { pass_auto: 0 }); }   // アップグレードで止めた古いシルバーは無視
  }
  return new Response('ok');
}
async function payFulfill(env, acc, sku, id, amount, x) {
  const it = PAY_SKU[sku], t = nowSec();
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO purchases (id, account_id, sku, amount, claimed, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, acc, sku, amount | 0, it.items ? 0 : 1, t).run();
  if (!ins.meta.changes) return;                                     // 同じ通知が2回来ても1回だけ
  if (x.customer) await entsSet(env, acc, { customer: x.customer });
  if (it.gold) await addGold(env, acc, 'web', it.gold, 'buy:' + sku, id);
  if (it.once) await entsSet(env, acc, { [it.once]: 1 });
  if (it.until) { const e = await entsOf(env, acc); await entsSet(env, acc, { [it.until]: Math.max(t, e[it.until] | 0) + it.days * 86400 }); }
  if (it.sub) {
    const e = await entsOf(env, acc), cur = passTierOf(e), up = cur && cur !== it.tier;
    // アップグレード：今日から30日（シルバーの残りは支払いから引いてある）。同じパスの更新：残りに30日足す
    await entsSet(env, acc, Object.assign({ pass_until: (up ? t : Math.max(t, e.pass_until)) + PASS_DAYS * 86400, pass_auto: 1, pass_tier: it.tier }, x.sub ? { pass_sub: x.sub } : {}));
    if (up && x.upFrom && x.upFrom !== x.sub) { try { await stripe(env, 'subscriptions/' + encodeURIComponent(x.upFrom), {}, 'DELETE'); } catch (_) {} }   // 古いシルバーはすぐ止める
  }
}

// つないだ場所の国（Cloudflare が判定する2文字の国コード。住所などは使わない）
const countryOf = req => { const c = String((req.cf && req.cf.country) || '').toUpperCase(); return /^[A-Z]{2}$/.test(c) && c !== 'XX' && c !== 'T1' ? c : ''; };
async function setCountry(env, req, id) { const c = countryOf(req); if (c) await env.DB.prepare('UPDATE accounts SET country = ? WHERE id = ? AND country <> ?').bind(c, id, c).run(); return c; }

// ---------- 準備（テーブルを作る・署名用の秘密を用意する）。1つの実行環境につき1回だけ ----------
let ready = null;
// ---------- テスト用のダミー（ランキングがさびしくないように）----------
// DUMMY_RANK="1" のあいだだけ20人ぶん入れる。毎日入れなおすので「今日」「今週」にも出る。
// 公開前に DUMMY_RANK="0" にすると、次に起動したとき全部消える（IDが dummy_ で始まるものだけ）
const DUMMY = [
  ['Sora', 'JP'], ['Mia', 'US'], ['Lucas', 'BR'], ['Haneul', 'KR'], ['Emma', 'FR'], ['Ken', 'JP'], ['Noah', 'CA'], ['Lina', 'DE'],
  ['Arjun', 'IN'], ['Yui', 'JP'], ['Mateo', 'MX'], ['Chloe', 'GB'], ['Ploy', 'TH'], ['Rizky', 'ID'], ['Ana', 'ES'], ['Wei', 'TW'],
  ['Giulia', 'IT'], ['Minh', 'VN'], ['Jack', 'AU'], ['Riko', 'JP'],
];
async function dummyRank(env) {
  const on = String(env.DUMMY_RANK || '0') === '1', del = [
    "DELETE FROM scores WHERE player LIKE 'dummy\\_%' ESCAPE '\\'", "DELETE FROM ratings WHERE account_id LIKE 'dummy\\_%' ESCAPE '\\'",
    "DELETE FROM ratings_month WHERE account_id LIKE 'dummy\\_%' ESCAPE '\\'", "DELETE FROM accounts WHERE id LIKE 'dummy\\_%' ESCAPE '\\'"];
  const t = nowSec(), day = new Date((t + TZ) * 1000).toISOString().slice(0, 10);
  const mk = await env.DB.prepare("SELECT v FROM meta WHERE k = 'dummy_day'").first();
  if (!on) { if (mk) { await env.DB.batch(del.concat("DELETE FROM meta WHERE k = 'dummy_day'").map(q => env.DB.prepare(q))); } return; }
  if (mk && mk.v === day + 'ta') return;
  const month = new Date((t + TZ) * 1000).toISOString().slice(0, 7), dayStart = t - ((t + TZ) % 86400);
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const q = del.map(x => env.DB.prepare(x));
  DUMMY.forEach(([name, cc], i) => {
    const id = 'dummy_' + String(i + 1).padStart(2, '0'), at = Math.min(t, dayStart + rnd(60, Math.max(120, t - dayStart)));
    q.push(env.DB.prepare('INSERT INTO accounts (id, name, created_at, last_login, banned, country) VALUES (?, ?, ?, ?, 0, ?)').bind(id, name, t, t, cc));
    q.push(env.DB.prepare('INSERT INTO scores (player, name, mode, score, blocks, dur, ver, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, name, 'sixty', rnd(15, 120) * 100, rnd(30, 200), 60, 'dummy', at));
    q.push(env.DB.prepare('INSERT INTO scores (player, name, mode, score, blocks, dur, ver, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, name, 'rank', rnd(30, 400) * 100, rnd(60, 900), rnd(120, 900), 'dummy', at));
    q.push(env.DB.prepare('INSERT INTO scores (player, name, mode, score, blocks, dur, ver, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, name, 'ta', rnd(10, 60) * 100, rnd(60, 500), rnd(100, 330), 'dummy', at));
    for (const kind of ['simple', 'chara']) {
      const rate = rnd(880, 1420), w = rnd(3, 30), l = rnd(3, 25);
      q.push(env.DB.prepare('INSERT INTO ratings (account_id, kind, rate, win, lose, draw, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?)').bind(id, kind, rate, w, l, t));
      q.push(env.DB.prepare('INSERT INTO ratings_month (account_id, kind, month, rate, games) VALUES (?, ?, ?, ?, ?)').bind(id, kind, month, rate, w + l));
    }
  });
  q.push(env.DB.prepare("INSERT INTO meta (k, v) VALUES ('dummy_day', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(day + 'ta'));
  await env.DB.batch(q);
}
function prepared(env) {
  if (!ready) ready = (async () => {
    await env.DB.batch(SCHEMA.concat(FRIEND_SCHEMA, RENT_SCHEMA, CASINO_SCHEMA).map(q => env.DB.prepare(q)));
    // あとから足した列（すでにあればエラーになるので無視）
    for (const q of ["ALTER TABLE accounts ADD COLUMN country TEXT NOT NULL DEFAULT ''", "ALTER TABLE ents ADD COLUMN pass_tier TEXT NOT NULL DEFAULT 'silver'", "ALTER TABLE ents ADD COLUMN autoloot_until INTEGER NOT NULL DEFAULT 0"]) { try { await env.DB.prepare(q).run(); } catch (e) {} }
    let secret = env.SESSION_SECRET;
    if (!secret) {
      await env.DB.prepare("INSERT OR IGNORE INTO meta (k, v) VALUES ('session_secret', ?)").bind(randId(48)).run();
      secret = (await env.DB.prepare("SELECT v FROM meta WHERE k = 'session_secret'").first()).v;
    }
    if (env.RANK_TZ_HOURS != null && env.RANK_TZ_HOURS !== '') TZ = Number(env.RANK_TZ_HOURS) * 3600;
    try { await dummyRank(env); } catch (e) {}
    return secret;
  })().catch(e => { ready = null; throw e; });
  return ready.then(secret => Object.assign({}, env, { SESSION_SECRET: secret }));
}

// ---------- 対戦の部屋へ（WebSocket）。札は ?t= で受け取る ----------
async function wsRoom(env, req, url) {
  if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
  const s = await readSession(env, url.searchParams.get('t'));
  const acc = s && await env.DB.prepare('SELECT id, name, banned FROM accounts WHERE id = ?').bind(s.a).first();
  if (!acc || acc.banned) return new Response('login', { status: 401 });
  const room = url.pathname.slice(9).replace(/[^A-Za-z0-9-]/g, '').slice(0, 64);
  if (!room) return new Response('room', { status: 400 });
  let team = null; try { team = JSON.parse(url.searchParams.get('team') || 'null'); } catch (e) {}
  const cc = (await setCountry(env, req, acc.id)) || (await env.DB.prepare('SELECT country FROM accounts WHERE id = ?').bind(acc.id).first() || {}).country || '';
  const me = { id: acc.id, name: acc.name, cc, kind: url.searchParams.get('kind'), bet: +url.searchParams.get('bet') || 0, room, team };
  const u = new URL(req.url); u.searchParams.set('_me', JSON.stringify(me)); u.searchParams.delete('t');
  return env.ROOM.get(env.ROOM.idFromName(room)).fetch(new Request(u.toString(), req));
}

// ---------- 入口 ----------
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders(env, req) });
    try {
      env = await prepared(env);
      const m = /^\/auth\/([a-z]+)\/(start|callback)$/.exec(url.pathname);
      if (m) return m[2] === 'start' ? authStart(env, req, m[1]) : authCallback(env, req, m[1]);
      if (url.pathname.startsWith('/ws/room/')) return await wsRoom(env, req, url);
      if (url.pathname.startsWith('/api/')) return await api(env, req, url);
      return new Response('TWIST RUSH server', { status: 200 });
    } catch (e) {
      return fail(env, req, 'サーバーのエラー：' + (e && e.message || e), 500);
    }
  },
};
// addGold() は、あとで Stripe・ストアの購入通知を受けたときに使う
