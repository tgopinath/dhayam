/* Baniantree language switcher. English text on screen is swapped for the chosen language using lang/<code>.json.
   <script src="lang/lang.js" data-own="ta,hi" data-slot=".header-actions"></script>
   data-own: languages the app draws by itself. They stay in the list, but the app must listen for the 'bt:lang' event and switch (any other language: switch itself to English).
   data-slot: selector of the bar that gets the globe button. data-float: selector of the screens where it floats in the top corner instead (data-side="left" for the other corner).
   data-extra="te:తెలుగు,kn:ಕನ್ನಡ": more languages only this app has (name them in data-own too).
   Mark text that must stay as it is with translate="no". */
(function () {
  if (window.BTLang) return;
  var me = document.currentScript, D = (me && me.dataset) || {};
  var base = me ? me.src.replace(/[^/]*$/, '') : 'lang/', ver = me && me.src.indexOf('?') > 0 ? me.src.slice(me.src.indexOf('?')) : '';
  var ALL = [['en', 'English'], ['zh', '中文'], ['ja', '日本語'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['ru', 'Русский'], ['ar', 'العربية'], ['hi', 'हिन्दी'], ['ta', 'தமிழ்'], ['id', 'Bahasa Indonesia'], ['ko', '한국어']];
  var own = (D.own || '').split(','), LANGS = D.extra ? ALL.concat(D.extra.split(',').map(function (x) { return x.split(':'); })) : ALL;
  var KEY = 'bt.lang', has = function (c) { return LANGS.some(function (l) { return l[0] === c; }); };
  var store = { get: function () { try { return localStorage.getItem(KEY); } catch (e) { return null; } }, set: function (v) { try { localStorage.setItem(KEY, v); } catch (e) {} } };
  function first() {
    var q = (/[?&]lang=([a-z]{2})/.exec(location.search) || [])[1]; if (q && has(q)) { store.set(q); return q; }
    var s = store.get(); if (s && has(s)) return s;
    var n = (navigator.language || 'en').slice(0, 2).toLowerCase(); return has(n) ? n : 'en';
  }
  var lang = 'en', dict = null, pats = [], cache = new Map(), nodes = new WeakMap(), attrs = new WeakMap(), roots = [];
  var ATTR = ['placeholder', 'title', 'aria-label', 'alt'], SKIP = /^(SCRIPT|STYLE|TEXTAREA|CODE|PRE|NOSCRIPT)$/;
  var norm = function (s) { return s.replace(/\s+/g, ' ').trim(); };

  function compile(d) {
    dict = d; cache.clear(); pats = [];
    Object.keys(d).forEach(function (k) {
      if (!/\{\d\}/.test(k)) return;
      var lits = k.split(/\{\d+\}/), len = lits.join('').replace(/[^A-Za-z]/g, '').length; if (len < 2) return;
      var word = lits.slice().sort(function (a, b) { return b.length - a.length; })[0].trim();
      pats.push({ len: len, word: word, lits: lits, re: null, to: d[k], pl: lits.map(function (x) { return /[A-Za-z]$/.test(x); }) });
    });
    pats.sort(function (a, b) { return b.len - a.len; });
  }
  function exact(s) {
    if (Object.prototype.hasOwnProperty.call(dict, s)) return dict[s];
    var m = date(s); if (m) return m;
    m = /^([^A-Za-z]*)(.*?)([^A-Za-z)]*)$/.exec(s);
    if (m && m[2] && m[2] !== s && Object.prototype.hasOwnProperty.call(dict, m[2])) return m[1] + dict[m[2]] + m[3];
    return null;
  }
  // "Thu", "31 Dec", "Thursday 31 December", "Thu Dec 31 2026", "December 2026": written again the way the chosen language writes it
  var DAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' '), MONTHS = 'January February March April May June July August September October November December'.split(' ');
  var DATE = /^(?:(Sun|Mon|Tue|Wed|Thu|Fri|Sat)([a-z]*)(?:,? (?=.)|$))?(?:(\d{1,2}) (?=[A-Z]))?(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)([a-z]*))?(?: (\d{1,2}))?(?:,? (\d{4}))?$/;
  function date(s) {
    var m = s.length < 30 && DATE.exec(s); if (!m || !m[1] && !m[4] || m[1] && !m[4] && (m[6] || m[7]) || m[3] && m[6]) return null;
    var wd = m[1] ? DAYS.findIndex(function (x) { return x.slice(0, 3) === m[1]; }) : -1, mo = m[4] ? MONTHS.findIndex(function (x) { return x.slice(0, 3) === m[4].slice(0, 3); }) : 0, day = +(m[3] || m[6] || 0);
    if (m[2] && m[1] + m[2] !== DAYS[wd] || m[5] && m[4] + m[5] !== MONTHS[mo]) return null;
    var o = {}, y = +(m[7] || 2024), d = new Date(y, mo, day || 1), i;
    if (wd >= 0) for (i = 0; i < 40 && d.getDay() !== wd; i++) d = m[4] ? new Date(m[7] ? y : y + i + 1, mo, day || 1) : new Date(y, 0, i + 2);
    if (wd >= 0) o.weekday = m[2] ? 'long' : 'short'; if (m[4]) o.month = m[5] || m[4] === 'May' && m[2] ? 'long' : 'short'; if (day) o.day = 'numeric'; if (m[7]) o.year = 'numeric';
    try { return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn' : lang === 'zh' ? 'zh-Hans' : lang, o).format(d); } catch (e) { return null; }
  }
  function find(s) {
    var r = exact(s), i, p, m; if (r != null) return r;
    for (i = 0; i < pats.length; i++) {
      p = pats[i]; if (s.indexOf(p.word) < 0) continue;
      if (!p.re) p.re = new RegExp('^' + p.lits.map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('(.*?)') + '$');
      if ((m = p.re.exec(s))) return p.to.replace(/\{(\d+)\}/g, function (_, n) { var v = m[+n + 1]; if (v == null || p.pl[+n] && /^(s|es|ies|y)?$/.test(v)) return ''; var t = /[A-Za-z]{2}/.test(v) ? exact(v) : null; if (t == null && /^[a-z]/.test(v)) { t = exact(v.charAt(0).toUpperCase() + v.slice(1)); if (t == null) t = exact(v.replace(/\b[a-z]/g, function (x) { return x.toUpperCase(); })); } return t == null ? v : t; });
    }
    // "Level 5", "Moves 3 · Best 9": translate the words around numbers and separators when every one is known
    var parts = s.split(/(\s*[·|•:/]\s*|[\d][\d.,:%×x]*)/), ok = parts.length > 1, any = false;
    for (i = 0; ok && i < parts.length; i++) {
      if (!/[A-Za-z]/.test(parts[i])) continue;
      var a = /^(\s*)(.*?)(\s*)$/.exec(parts[i]), t = exact(a[2]); if (t == null) ok = false; else { parts[i] = a[1] + t + a[3]; any = true; }
    }
    if (ok && any) return parts.join('');
    // several sentences joined in code: translate one by one when every one is known
    var sen = s.split(/([.!?…]\s+)/), o = '', i2;
    if (sen.length < 3) return null;
    for (i2 = 0; i2 < sen.length; i2 += 2) { if (!sen[i2]) continue; var one = sen[i2] + (sen[i2 + 1] || '').trim(), t2 = find(one); if (t2 == null) return null; o += (o ? ' ' : '') + t2; }
    return o;
  }
  function tr(s) {
    if (!dict || typeof s !== 'string' || !/[A-Za-z]{2}/.test(s) || s.length > 1500) return s;
    if (cache.has(s)) return cache.get(s);
    var n = norm(s), r = find(n), out = r == null ? s : /^\s*/.exec(s)[0] + r + /\s*$/.exec(s)[0];
    if (cache.size > 6000) cache.clear(); cache.set(s, out); return out;
  }
  function blocked(el) {
    for (; el; el = el.parentElement) { if (SKIP.test(el.tagName) || el.isContentEditable || el.getAttribute('translate') === 'no' || el.classList && el.classList.contains('notranslate')) return true; }
    return false;
  }
  function text(n) {
    var r = nodes.get(n); if (r && r.out === n.data) { if (r.lang === lang) return; } else r = { src: n.data };
    if (!r.lang && !dict) return;
    var out = blocked(n.parentElement) ? r.src : tr(r.src); r.out = out; r.lang = lang; nodes.set(n, r); if (n.data !== out) n.data = out;
  }
  function attr(el, a) {
    var v = el.getAttribute(a); if (v == null) return; var m = attrs.get(el); if (!m) { if (!dict) return; attrs.set(el, m = {}); }
    var r = m[a]; if (r && r.out === v) { if (r.lang === lang) return; } else r = m[a] = { src: v };
    var out = el.closest('[translate="no"]') ? r.src : tr(r.src); r.out = out; r.lang = lang; if (out !== v) el.setAttribute(a, out);
  }
  function walk(n) {
    if (n.nodeType === 3) return text(n);
    if (n.nodeType === 1) { if (n.tagName === 'SCRIPT' || n.tagName === 'STYLE') return; for (var i = 0; i < 4; i++) if (n.hasAttribute(ATTR[i])) attr(n, ATTR[i]); }
    for (var c = n.firstChild; c; c = c.nextSibling) walk(c);
  }
  var mo = new MutationObserver(function (ms) {
    if (!dict) return place();
    for (var i = 0; i < ms.length; i++) { var m = ms[i]; if (m.type === 'characterData') text(m.target); else if (m.type === 'attributes') attr(m.target, m.attributeName); else for (var j = 0; j < m.addedNodes.length; j++) walk(m.addedNodes[j]); }
    place();
  });
  function watch(root) { roots.push(root); mo.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTR }); if (dict) walk(root); }
  var as = Element.prototype.attachShadow; if (as) Element.prototype.attachShadow = function (o) { var r = as.call(this, o); watch(r); return r; };
  if (window.CanvasRenderingContext2D) ['fillText', 'strokeText', 'measureText'].forEach(function (k) { var f = CanvasRenderingContext2D.prototype[k]; CanvasRenderingContext2D.prototype[k] = function (s) { if (dict) arguments[0] = tr(String(s)); return f.apply(this, arguments); }; });
  ['alert', 'confirm', 'prompt'].forEach(function (k) { var f = window[k]; window[k] = function (s, d) { return k === 'prompt' ? f.call(window, tr(s), d) : f.call(window, tr(s)); }; });

  function apply(c, d) {
    lang = c; if (d) compile(d); else { dict = null; cache.clear(); }
    document.documentElement.lang = c === 'zh' ? 'zh-Hans' : c; if (btn) btn.lastChild.textContent = c.toUpperCase();
    roots.forEach(walk); if (sheet) paint();
    window.dispatchEvent(new CustomEvent('bt:lang', { detail: c }));
  }
  function set(c, keep) {
    if (!has(c)) c = 'en'; if (keep !== false) store.set(c);
    if (c === 'en' || own.indexOf(c) >= 0) return Promise.resolve(lang === c && !dict ? 0 : apply(c, null));
    var tries = 0, get = function () { return fetch(base + c + '.json' + ver).catch(function (e) { if (++tries > 3 || (keep !== false && store.get() !== c)) throw e; return new Promise(function (r) { setTimeout(r, 1500 * tries); }).then(get); }); };
    return get().then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) { apply(c, d); }).catch(function () {});
  }

  var btn, sheet, host;
  var CSS = 'html[lang=ar] body *{unicode-bidi:plaintext}.btl-b{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;min-height:36px;padding:0 10px;border-radius:18px;cursor:pointer;font:600 12px/1 system-ui,sans-serif;color:inherit;background:rgba(127,127,127,.16);-webkit-tap-highlight-color:transparent;flex:none}.btl-b svg{width:18px;height:18px}.btl-b:focus-visible,.btl-s button:focus-visible{outline:3px solid #6c8cff;outline-offset:2px}' +
    '.btl-f{position:fixed;z-index:2147482000;right:calc(10px + env(safe-area-inset-right));top:calc(var(--btl-top,10px) + env(safe-area-inset-top));color:#fff;background:rgba(25,25,40,.62);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}' +
    '@media(max-width:520px){.btl-b:not(.btl-f){width:36px;padding:0;justify-content:center}.btl-b:not(.btl-f) span{display:none}}.btl-l{right:auto;left:calc(10px + env(safe-area-inset-left))}.btl-s{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.45);font:500 16px/1.3 system-ui,sans-serif}.btl-s>div{box-sizing:border-box;width:min(480px,100%);max-height:80vh;overflow:auto;padding:18px 16px calc(18px + env(safe-area-inset-bottom));background:#fff;color:#1b1b26;border-radius:22px 22px 0 0}@media(min-width:560px){.btl-s{align-items:center}.btl-s>div{border-radius:22px}}' +
    '.btl-s h2{all:unset;display:block;margin:0 4px 12px;font-weight:700;font-size:18px}.btl-g{display:grid;grid-template-columns:1fr 1fr;gap:8px}.btl-s button{all:unset;box-sizing:border-box;min-height:48px;padding:12px 14px;border-radius:14px;background:#f1f1f6;cursor:pointer}.btl-s button[aria-pressed=true]{background:#3d4fd8;color:#fff}@media(prefers-color-scheme:dark){.btl-s>div{background:#20202c;color:#f4f4fa}.btl-s button{background:#30303f}}';
  function paint() { sheet.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.c === lang); }); }
  function close() { if (sheet) { sheet.remove(); sheet = null; if (btn) btn.focus({ preventScroll: true }); } }
  function open() {
    if (sheet) return; sheet = document.createElement('div'); sheet.className = 'btl-s'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', 'Language'); sheet.setAttribute('translate', 'no');
    sheet.innerHTML = '<div><h2>Language · 语言 · Idioma</h2><div class="btl-g">' + LANGS.map(function (l) { return '<button type="button" lang="' + l[0] + '" data-c="' + l[0] + '">' + l[1] + '</button>'; }).join('') + '</div></div>';
    ['pointerdown', 'mousedown', 'touchstart', 'keydown'].forEach(function (e) { sheet.addEventListener(e, function (x) { x.stopPropagation(); if (x.key === 'Escape') close(); }, { passive: true }); });
    sheet.addEventListener('click', function (e) { e.stopPropagation(); var b = e.target.closest('button'); if (b) { set(b.dataset.c).then(close); } else if (e.target === sheet) close(); });
    var dl = document.querySelectorAll('dialog[open]'); (dl[dl.length - 1] || document.body).appendChild(sheet); paint(); /* a modal dialog covers the body */ sheet.querySelector('[aria-pressed=true],button').focus({ preventScroll: true });
  }
  function place() {
    if (!btn || !document.body) return; var s = null;
    var seen = function (q) { var c = document.querySelectorAll(q), dl = document.querySelectorAll('dialog[open]'), i; dl = dl[dl.length - 1]; if (dl) for (i = 0; i < c.length; i++) if (dl.contains(c[i]) && c[i].getClientRects().length) return c[i]; for (var i = 0; i < c.length; i++) if (c[i].getClientRects().length) return c[i]; return null; };
    if (D.slot) s = seen(D.slot);
    if (s) { if (btn.parentElement !== s) { btn.className = 'btl-b'; s.appendChild(btn); } }
    else if (D.float || !D.slot) { if (D.float && !seen(D.float)) { if (btn.parentElement) btn.remove(); } else if (btn.parentElement !== document.body) { btn.className = 'btl-b btl-f' + (D.side === 'left' ? ' btl-l' : ''); document.body.appendChild(btn); } }
    else if (btn.parentElement) btn.remove();
  }
  function boot() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btl-b'; btn.setAttribute('aria-label', 'Language'); btn.setAttribute('translate', 'no');
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg><span></span>'; btn.lastChild.textContent = lang.toUpperCase();
    btn.addEventListener('pointerdown', function (e) { e.stopPropagation(); }); btn.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); open(); });
    if (D.top) btn.style.setProperty('--btl-top', D.top + 'px'); watch(document.documentElement); place(); setInterval(place, 900); var f = first(); if (f !== 'en') set(f, false);
  }
  window.BTLang = { set: set, open: open, get current() { return lang; }, t: tr, languages: LANGS };
  // data-wait: server-rendered pages (Next.js) must finish hydrating before their text changes
  if ('wait' in D) { var go = function () { setTimeout(boot, 600); }; if (document.readyState === 'complete') go(); else addEventListener('load', go); }
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
