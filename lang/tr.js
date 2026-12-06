// TWIST RUSH 英語版（2026-12-06）：画面に出る日本語を、辞書（lang/en.js の TR_DICT）で英語に置きかえる。
// ゲームのコードはそのまま。日本語のときはこのファイル自体を読まない。
(function(){
  'use strict';
  var D = window.TR_DICT || {}, X = window.TR_EXACT || {};
  var JP = /[぀-ヿ㐀-鿿！-｠　-〿]/;
  var cache = new Map(), MISS = window.TR_MISS = new Set();
  var keys = Object.keys(D).filter(function(k){ return k.length >= 2; }).sort(function(a, b){ return b.length - a.length; });
  var esc = function(s){ return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  var RX = keys.length ? new RegExp(keys.map(esc).join('|'), 'g') : null;
  // 数字を含む言葉（「建築時短券（1時間）」など）は、数字の文より先に置きかえる
  var XRX;
  var dkeys = keys.filter(function(k){ return /\d/.test(k); });
  var RXD = dkeys.length ? new RegExp(dkeys.map(esc).join('|'), 'g') : null;
  // 数字が入る文（# のところに数字）。英語の {1} {2} は日本語の何番目の数字か（なければ順番どおり）
  var NUM = '([+\\-−]?\\d[\\d,]*(?:\\.\\d+)?)';
  var PAT = (window.TR_PAT || []).map(function(p){ var a = p[0].charAt(0) === '^', src = esc(a ? p[0].slice(1) : p[0]).split('#').join(NUM).split('\\*').join('(.+?)'); return [new RegExp(a ? '^' + src + '$' : src, 'g'), p[1], a]; });   // 先頭が ^ ＝文全体が一致するときだけ   // * は名前など（何でも）
  function fillPat(en, nums){ if (/\{\d\}/.test(en)) return en.replace(/\{(\d)\}/g, function(m, i){ return nums[+i - 1] != null ? String(nums[+i - 1]).trim() : ''; }); var k = 0; return en.replace(/#/g, function(){ return nums[k++] != null ? nums[k - 1] : ''; }); }
  // 1文字だけ残った漢字（属性・ステータスなど）
  var ONE = {'攻': 'ATK', '防': 'DEF', '速': 'SPD', '氷': 'Ice', '石': 'Stone', '火': 'Fire', '水': 'Water', '風': 'Wind', '雷': 'Thunder', '光': 'Light', '闇': 'Dark', '土': 'Earth', '無': 'None', '剣': 'Sword', '槍': 'Spear', '弓': 'Bow', '杖': 'Staff', '斧': 'Axe', '刀': 'Katana', '銃': 'Gun', '拳': 'Fist', '城': 'Castle', '肉': 'Meat', '米': 'Rice', '皮': 'Hide', '大': 'L', '小': 'S', '券': 'Ticket', '枠': 'slot', '技': 'Skill', '極': 'Ult.', '人': '', '個': '', '体': '', '枚': '', '冊': '', '匹': ''};
  var ONE_RX = new RegExp('[' + Object.keys(ONE).join('') + ']', 'g');
  // 数字のあとの1文字（単位）
  var UNIT = {'票': ' votes', '個': '', '回': 'x', '体': '', '人': '', '秒': 's', '分': 'min', '時間': 'h', '日': 'd', '枚': '', '冊': '', '匹': '', '本': '', '点': ' pts', '位': '', '件': '', '段': '', '章': '', '周': ' laps', '連': '-pull', '倍': 'x', '円': ' yen', '週': 'w', '年': 'y', '歳': '', '月': '', '杯': '', '台': '', '軒': '', '頭': '', '着': '', '発': ''};
  var PUN = [[/、/g, ', '], [/。/g, '. '], [/「|『/g, '"'], [/」|』/g, '"'], [/（/g, ' ('], [/）/g, ') '], [/・/g, ' / '], [/！/g, '!'], [/？/g, '?'], [/：/g, ': '], [/〜|～/g, '~'], [/…/g, '...'], [/　/g, ' '], [/＋/g, '+'], [/－/g, '-'], [/／/g, ' / '], [/【/g, '['], [/】/g, ']'], [/％/g, '%'], [/＆/g, '&'], [/→/g, ' → ']];
  function fix(s){
    PUN.forEach(function(p){ s = s.replace(p[0], p[1]); });
    s = s.replace(/(\d[\d,.]*)\s*(時間|[個票回体人秒分日枚冊匹本点位件段章周連倍円週年歳月杯台軒頭着発])/g, function(m, n, u){ return n + (UNIT[u] != null ? UNIT[u] : ''); });
    s = s.replace(/[ \t]{2,}/g, ' ').replace(/ +([,.!?:;)\]%])/g, '$1').replace(/([(\[]) +/g, '$1').replace(/" +"/g, '" "');
    return s;
  }
  function TR(s){
    if (!s || !JP.test(s)) return s;
    var c = cache.get(s); if (c != null) return c;
    var lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0], core = s.trim().replace(/\s+/g, ' '), r;
    if (X[core] != null) r = X[core];
    else if (D[core] != null) r = D[core];
    else {
      r = core;
      // 文全体が一致する形（^）は、ほかの置きかえより先に
      for (var q = 0; q < PAT.length; q++) { var pq = PAT[q]; if (pq[2] && pq[0].test(r)) { pq[0].lastIndex = 0; r = r.replace(pq[0], function(){ var a = Array.prototype.slice.call(arguments, 1, -2); return fillPat(pq[1], a); }); break; } pq[0].lastIndex = 0; }
      if (RXD) r = r.replace(RXD, function(m){ return ' ' + D[m] + ' '; });
      PAT.forEach(function(p){ if (p[0].test(r)) { p[0].lastIndex = 0; r = r.replace(p[0], function(){ var a = Array.prototype.slice.call(arguments, 1, -2); return ' ' + fillPat(p[1], a) + ' '; }); } p[0].lastIndex = 0; });
      if (RX) r = r.replace(RX, function(m){ return ' ' + D[m] + ' '; });
      if (JP.test(r)) { if (XRX === undefined) { var xk = Object.keys(X).filter(function(k){ return k.length >= 3 && JP.test(k) && !D[k]; }).sort(function(a, b){ return b.length - a.length; }); XRX = xk.length ? new RegExp(xk.map(esc).join('|'), 'g') : null; }
        if (XRX) r = r.replace(XRX, function(m){ return ' ' + X[m] + ' '; }); }   // まだ日本語が残るときだけ：完全一致用の言葉も、文の一部として使う
      r = r.replace(ONE_RX, function(m){ return ' ' + ONE[m] + ' '; });
      // 残った助詞（を・は・が・に・で・と・も・の・へ・や）だけの切れ端は消す
      r = r.replace(/(^|[\s"(\/])[をはがにでとものへや](?=[\s")\/.,!?:]|$)/g, '$1');
      r = fix(r).trim();
    }
    if (JP.test(r) && MISS.size < 3000) MISS.add(core);   // 訳し残し（調べる用）
    r = lead + r + tail;
    if (cache.size > 20000) cache.clear();
    cache.set(s, r); cache.set(r, r);
    return r;
  }
  window.TR = TR;
  var SKIP = {SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1};
  var ATTR = ['placeholder', 'title', 'data-tip', 'aria-label', 'alt'];
  function noTr(el){ for (var e = el; e && e.nodeType === 1; e = e.parentNode) { if (SKIP[e.tagName] || e.hasAttribute('data-notr') || e.isContentEditable) return true; } return false; }
  function doText(n){ var s = n.data; if (!JP.test(s) || (n.parentNode && noTr(n.parentNode))) return; var t = TR(s); if (t !== s) n.data = t; }
  function doAttr(el, a){ var v = el.getAttribute(a); if (v && JP.test(v)) { var t = TR(v); if (t !== v) el.setAttribute(a, t); } }
  function doEl(el){
    if (el.nodeType === 3) return doText(el);
    if (el.nodeType !== 1 || noTr(el)) return;
    ATTR.forEach(function(a){ doAttr(el, a); });
    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit')) { var v = el.value; if (JP.test(v)) el.value = TR(v); }
    // 中の要素は、data-notr などの枝ごと飛ばす（1つずつ親をさかのぼらない＝速い）
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {acceptNode: function(x){ return x.nodeType === 1 && (SKIP[x.tagName] || x.hasAttribute('data-notr') || x.isContentEditable) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; }}), n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) { var s = n.data; if (JP.test(s)) { var t = TR(s); if (t !== s) n.data = t; } } else { for (var i = 0; i < ATTR.length; i++) { var v = n.getAttribute(ATTR[i]); if (v && JP.test(v)) { var t2 = TR(v); if (t2 !== v) n.setAttribute(ATTR[i], t2); } } } }
  }
  var mo = new MutationObserver(function(ms){
    for (var i = 0; i < ms.length; i++) { var m = ms[i];
      if (m.type === 'childList') { for (var j = 0; j < m.addedNodes.length; j++) { var an = m.addedNodes[j]; if (an.isConnected) doEl(an); } }
      else if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doAttr(m.target, m.attributeName);
    }
  });
  function start(){ doEl(document.documentElement); if (document.title) document.title = TR(document.title);
    mo.observe(document.documentElement, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR}); }
  mo.observe(document.documentElement, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ doEl(document.documentElement); if (document.title) document.title = TR(document.title); });
  else start();
  // canvas の文字も
  var P = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  if (P) ['fillText', 'strokeText', 'measureText'].forEach(function(f){ var o = P[f]; P[f] = function(t){ var a = Array.prototype.slice.call(arguments); if (typeof t === 'string') a[0] = TR(t); return o.apply(this, a); }; });
  // toast や alert のように、文字列で直接出すもの
  var oa = window.alert; window.alert = function(s){ return oa.call(window, TR(String(s))); };
  var oc = window.confirm; window.confirm = function(s){ return oc.call(window, TR(String(s))); };
})();
