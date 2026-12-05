/*!
 * WIAWIS 커스텀 갤러리 위젯 v1.10.3
 *
 * 어디에 붙이든 같은 갤러리를 보여 줍니다. 데이터는 이 파일이 있는 서버의 /api/gallery 에서 읽습니다.
 *
 * ① 갤러리 페이지 (신규 홈페이지 내부 페이지 / 단독 페이지)
 *    <div id="wiawis-gallery"></div>
 *    <script src="https://custom.wiawis.com/gallery/widget.js" data-mode="page" defer></script>
 *
 * ② 커스터마이저 소개 화면 하단 (최신 6개 + "디자인 더 보기")
 *    <script src="https://custom.wiawis.com/gallery/widget.js" data-mode="intro" defer></script>
 *
 * 공통: 사진을 누르면 레이어로 크게 보기, 레이어에서 이전/다음 제품, 휴대폰은 밀어서 넘기기, 뒤로가기로 닫기
 */
(function () {
  'use strict';
  if (window.WiawisGallery) return;

  var script = document.currentScript || (function () {
    var s = document.querySelectorAll('script[src*="gallery/widget.js"]'); return s[s.length - 1];
  })();
  var API = (script && script.getAttribute('data-api')) || new URL('..', script ? script.src : location.href).href.replace(/\/$/, '');
  var MODE = (script && script.getAttribute('data-mode')) || 'page';
  var PAGE_SIZE = 12;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------- 스타일 ----------
  var CSS = [
    /* 페이지 모드 */
    '.wgx{max-width:1100px;margin:0 auto;padding:56px 20px 72px;font-family:inherit;color:#111;box-sizing:border-box}',
    '.wgx *{box-sizing:border-box}',
    '.wgx-h{font-size:1.8rem;font-weight:800;text-align:center;margin:0 0 8px;letter-spacing:.01em}',
    '.wgx-sub{font-size:.95rem;color:#888;text-align:center;margin:0 0 28px}',
    '.wgx-filter{display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin:0 0 32px}',
    '.wgx-filter button{min-height:44px;min-width:88px;padding:0 20px;border:1px solid #d1d1d6;border-radius:22px;background:#fff;color:#222;font:inherit;font-size:15px;font-weight:600;cursor:pointer}',
    '.wgx-filter button.on{background:#111;border-color:#111;color:#fff}',
    '.wgx-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:28px 18px;margin:0 0 36px}',
    '.wgx-item{margin:0}',
    '.wgx-item a{display:block;border-radius:12px;overflow:hidden;background:#f2f2f4}',
    '.wgx-item img{width:100%;aspect-ratio:3/2;object-fit:cover;display:block;transition:transform .3s}',
    /* 커스터마이저 소개 화면 카드도 사진 비율(3:2)에 맞춤 — 바퀴 끝이 잘리지 않게 */
    '#wiawis-custom .intro-gallery-item img{aspect-ratio:3/2}',
    '.wgx-item a:hover img{transform:scale(1.04)}',
    '.wgx-item figcaption{padding:12px 4px 0;font-size:.95rem;font-weight:500;color:#333;text-align:center;word-break:keep-all}',
    '.wgx-empty{grid-column:1/-1;text-align:center;color:#999;padding:48px 0}',
    '.wgx-item.wg-added,#wiawis-custom .intro-gallery-item.wg-added{animation:wgFadeIn .35s ease both}',
    '@keyframes wgFadeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}',
    '@media(max-width:900px){.wgx-grid{grid-template-columns:repeat(2,1fr);gap:22px 12px}.wgx-h{font-size:1.35rem}.wgx{padding-top:40px}}',
    /* 디자인 더 보기 버튼 (페이지·소개 화면 공통) */
    '.wg-more,#wiawis-custom .wg-more{display:flex;align-items:center;justify-content:center;margin:0 auto 12px;min-width:200px;min-height:48px;padding:0 28px;border:1px solid #c7c7cc;border-radius:24px;background:#fff;color:#222;font-family:inherit;font-size:15px;font-weight:500;cursor:pointer;-webkit-appearance:none;appearance:none}',
    '.wg-more:hover,#wiawis-custom .wg-more:hover{background:#f5f5f7}.wg-more:disabled,#wiawis-custom .wg-more:disabled{color:#8e8e93;cursor:default}',
    '.wg-more:focus{outline:none}.wg-more:focus-visible{outline:2px solid #111;outline-offset:2px}',
    /* 레이어 (A안) */
    'html.wg-lock,html.wg-lock body{overflow:hidden}',
    '#wg-layer{position:fixed;inset:0;z-index:100000;display:none;align-items:center;justify-content:center;padding:40px;background:rgba(0,0,0,.55);font-family:"Noto Sans KR",-apple-system,BlinkMacSystemFont,sans-serif;color:#222}',
    '#wg-layer.on{display:flex}',
    '#wg-layer *{margin:0;padding:0;box-sizing:border-box}',
    '#wg-layer .wg-card{position:relative;width:min(980px,100%,calc((100vh - 300px) * 1.5));min-width:min(560px,100%);max-height:100%;display:flex;flex-direction:column;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.25)}',
    '#wg-layer .wg-grab{display:none}',
    '#wg-layer button{font-family:inherit;cursor:pointer;border:0;-webkit-appearance:none;appearance:none}',
    '#wg-layer .wg-x{position:absolute;top:14px;right:14px;z-index:3;width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.92);color:#222;font-size:20px;line-height:44px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.1)}',
    '#wg-layer .wg-main{position:relative;flex:1 1 auto;min-height:0;aspect-ratio:3/2;background:#f2f2f4;touch-action:pan-y;user-select:none;-webkit-user-select:none}',
    '#wg-layer .wg-main img{width:100%;height:100%;object-fit:contain;display:block}',
    '#wg-layer .wg-arrow{position:absolute;top:50%;transform:translateY(-50%);width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.92);color:#222;font-size:24px;line-height:48px;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.12)}',
    '#wg-layer .wg-arrow.l{left:16px}#wg-layer .wg-arrow.r{right:16px}',
    '#wg-layer .wg-arrow[hidden],#wg-layer .wg-cnt[hidden]{display:none}',
    '#wg-layer .wg-cnt{position:absolute;right:16px;bottom:14px;padding:4px 10px;border-radius:20px;background:rgba(0,0,0,.6);color:#fff;font-size:12px}',
    '#wg-layer .wg-info{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 24px 22px}',
    '#wg-layer .wg-title{font-size:20px;font-weight:700;line-height:1.4;word-break:keep-all}',
    '#wg-layer .wg-model{display:block;font-size:13px;font-weight:600;color:#8e8e93;letter-spacing:.04em;margin-bottom:2px}',
    '#wg-layer .wg-model:empty{display:none}',
    '#wg-layer .wg-nav{display:flex;gap:8px;flex:none}',
    '#wg-layer .wg-nav button{display:inline-flex;align-items:center;justify-content:center;min-width:112px;min-height:44px;padding:0 16px;border:1px solid #d1d1d6;border-radius:22px;background:#fff;color:#222;font-size:14px;white-space:nowrap}',
    '#wg-layer .wg-nav button:hover:not(:disabled){background:#f5f5f7}',
    '#wg-layer .wg-nav button:disabled{color:#c7c7cc;border-color:#e5e5ea;cursor:default}',
    '#wg-layer .wg-thumbs{display:flex;gap:8px;padding:0 24px 24px;margin-top:-4px;overflow-x:auto;scrollbar-width:none}',
    '#wg-layer .wg-thumbs::-webkit-scrollbar{display:none}#wg-layer .wg-thumbs:empty{display:none}',
    '#wg-layer button:focus,#wg-layer a:focus{outline:none}',
    '#wg-layer button:focus-visible,#wg-layer a:focus-visible{outline:2px solid #111;outline-offset:2px}',
    '#wg-layer .wg-thumbs button{flex:0 0 auto;width:84px;height:56px;border-radius:8px;overflow:hidden;background:#f2f2f4;border:2px solid transparent;opacity:.55}',
    '#wg-layer .wg-thumbs button.on{opacity:1;border-color:#111}',
    '#wg-layer .wg-thumbs img{width:100%;height:100%;object-fit:cover;display:block}',
    '@media(max-width:768px){#wg-layer{padding:0;align-items:flex-end}',
    '#wg-layer .wg-card{width:100%;min-width:0;max-height:92vh;border-radius:20px 20px 0 0}',
    '#wg-layer .wg-grab{display:block;width:40px;height:5px;margin:8px auto 0;border-radius:3px;background:#d1d1d6;flex:none}',
    '#wg-layer .wg-arrow{display:none}',
    '#wg-layer .wg-info{flex-direction:column;align-items:flex-start;gap:12px;padding:16px}',
    '#wg-layer .wg-title{font-size:18px}#wg-layer .wg-nav{width:100%}#wg-layer .wg-nav button{flex:1;min-width:0}',
    '#wg-layer .wg-thumbs{padding:0 16px calc(20px + env(safe-area-inset-bottom))}',
    '#wg-layer .wg-thumbs button{width:64px;height:44px}}'
  ].join('\n');
  function injectCss() {
    if (document.getElementById('wg-style')) return;
    var st = document.createElement('style'); st.id = 'wg-style'; st.textContent = CSS;
    document.head.appendChild(st);
  }

  // ---------- 데이터 ----------
  function Source(model) {
    this.model = model || '';
    this.items = []; this.total = null; this.inflight = null;
  }
  Source.prototype.hasMore = function () { return this.total === null || this.items.length < this.total; };
  Source.prototype.fetchNext = function () {
    var self = this;
    if (self.inflight) return self.inflight;
    if (!self.hasMore()) return Promise.resolve([]);
    var url = API + '/api/gallery?offset=' + self.items.length + '&limit=' + PAGE_SIZE + (self.model ? '&model=' + encodeURIComponent(self.model) : '');
    self.inflight = fetch(url).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status); return res.json();
    }).then(function (d) {
      self.total = d.total;
      var known = {}; self.items.forEach(function (x) { known[x.id] = 1; });
      var add = d.items.filter(function (x) { return !known[x.id]; });
      self.items = self.items.concat(add);
      if (!d.items.length) self.total = self.items.length;   // 더 없음
      return add;
    }).then(function (r) { self.inflight = null; return r; }, function (e) { self.inflight = null; throw e; });
    return self.inflight;
  };
  Source.prototype.fill = function (n) {
    var self = this;
    if (self.items.length >= n || !self.hasMore()) return Promise.resolve();
    return self.fetchNext().then(function () { return self.fill(n); });
  };

  // ---------- 레이어 ----------
  var Layer = (function () {
    var layer, mainImg, cntEl, titleEl, modelEl, thumbsEl, btnPrev, btnNext, btnClose, btnPrevItem, btnNextItem;
    var src = null, cur = null, photos = [], index = 0, pushed = false, lastFocus = null, navBusy = false;

    function build() {
      if (layer) return;
      injectCss();
      layer = document.createElement('div');
      layer.id = 'wg-layer';
      layer.setAttribute('role', 'dialog');
      layer.setAttribute('aria-modal', 'true');
      layer.innerHTML =
        '<div class="wg-card"><div class="wg-grab"></div>' +
        '<button type="button" class="wg-x" aria-label="닫기">✕</button>' +
        '<div class="wg-main"><img alt="">' +
          '<button type="button" class="wg-arrow l" aria-label="이전 사진">‹</button>' +
          '<button type="button" class="wg-arrow r" aria-label="다음 사진">›</button>' +
          '<span class="wg-cnt"></span></div>' +
        '<div class="wg-info"><h4 class="wg-title"><span class="wg-model"></span><span class="wg-tt"></span></h4>' +
          '<div class="wg-nav"><button type="button" class="wg-prev">‹ 이전 제품</button><button type="button" class="wg-next">다음 제품 ›</button></div></div>' +
        '<div class="wg-thumbs"></div></div>';
      document.body.appendChild(layer);
      mainImg = layer.querySelector('.wg-main img');
      cntEl = layer.querySelector('.wg-cnt');
      titleEl = layer.querySelector('.wg-tt');
      modelEl = layer.querySelector('.wg-model');
      thumbsEl = layer.querySelector('.wg-thumbs');
      btnPrev = layer.querySelector('.wg-arrow.l');
      btnNext = layer.querySelector('.wg-arrow.r');
      btnClose = layer.querySelector('.wg-x');
      btnPrevItem = layer.querySelector('.wg-prev');
      btnNextItem = layer.querySelector('.wg-next');
      btnPrevItem.addEventListener('click', function () { goItem(-1); });
      btnNextItem.addEventListener('click', function () { goItem(1); });
      btnClose.addEventListener('click', requestClose);
      btnPrev.addEventListener('click', function () { show(index - 1); });
      btnNext.addEventListener('click', function () { show(index + 1); });
      layer.addEventListener('click', function (e) { if (e.target === layer) requestClose(); });
      thumbsEl.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-i]'); if (b) show(parseInt(b.getAttribute('data-i'), 10));
      });
      var main = layer.querySelector('.wg-main'), sx = 0, sy = 0;
      main.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
      main.addEventListener('touchend', function (e) {
        var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) show(index + (dx < 0 ? 1 : -1));
      }, { passive: true });
      document.addEventListener('keydown', function (e) {
        if (!layer.classList.contains('on')) return;
        if (e.key === 'Escape') requestClose();
        else if (e.key === 'ArrowLeft') show(index - 1);
        else if (e.key === 'ArrowRight') show(index + 1);
      });
      window.addEventListener('popstate', function () { if (pushed) { pushed = false; hide(); } });
    }
    function pos() {
      if (!src || !cur) return -1;
      for (var i = 0; i < src.items.length; i++) if (src.items[i].id === cur.id) return i;
      return -1;
    }
    function updateNav() {
      var i = pos();
      btnPrevItem.disabled = navBusy || i <= 0;
      btnNextItem.disabled = navBusy || i === -1 || (i >= src.items.length - 1 && !src.hasMore());
      var label = navBusy ? '불러오는 중…' : '다음 제품 ›';
      if (btnNextItem.textContent !== label) btnNextItem.textContent = label;
    }
    function goItem(step) {
      if (navBusy || !src) return;
      var i = pos(), j = i + step;
      if (i === -1 || j < 0) return;
      if (j < src.items.length) { open(src.items[j], src, true); return; }
      if (!src.hasMore()) return;
      navBusy = true; updateNav();
      src.fetchNext().catch(function () {}).then(function () {
        navBusy = false;
        if (!layer.classList.contains('on')) return;
        if (j < src.items.length) open(src.items[j], src, true); else updateNav();
        if (Layer.onMore) Layer.onMore(src);
      });
    }
    function render() {
      var n = photos.length;
      btnPrev.hidden = btnNext.hidden = cntEl.hidden = n < 2;
      cntEl.textContent = (index + 1) + ' / ' + n;
      thumbsEl.innerHTML = n < 2 ? '' : photos.map(function (p, i) {
        return '<button type="button" data-i="' + i + '" aria-label="사진 ' + (i + 1) + '"' + (i === index ? ' class="on"' : '') + '><img src="' + esc(p.thumb) + '" alt=""></button>';
      }).join('');
    }
    function show(i) {
      var n = photos.length; if (!n) return;
      index = (i + n) % n;
      mainImg.src = photos[index].full;
      cntEl.textContent = (index + 1) + ' / ' + n;
      var btns = thumbsEl.querySelectorAll('button');
      for (var k = 0; k < btns.length; k++) btns[k].classList.toggle('on', k === index);
      if (btns[index] && btns[index].scrollIntoView) btns[index].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    function open(item, source, fromNav) {
      build();
      src = source; cur = item;
      if (!fromNav) lastFocus = document.activeElement;
      titleEl.textContent = item.title || '';
      modelEl.textContent = '';
      photos = item.photos && item.photos.length ? item.photos : [{ full: item.thumb, thumb: item.thumb }];
      index = 0;
      mainImg.src = photos[0].full;
      render();
      layer.classList.add('on');
      document.documentElement.classList.add('wg-lock');
      if (!pushed) { history.pushState(Object.assign({}, (history.state && typeof history.state === 'object') ? history.state : {}, { wgLayer: 1 }), ''); pushed = true; }
      updateNav();
      if (!fromNav) btnClose.focus();
      // 마지막 항목이면 다음 목록을 미리 받아둠
      if (src && src.hasMore() && pos() >= src.items.length - 1) {
        src.fetchNext().catch(function () {}).then(function () {
          if (layer.classList.contains('on')) updateNav();
          if (Layer.onMore) Layer.onMore(src);
        });
      }
    }
    function hide() {
      if (!layer || !layer.classList.contains('on')) return;
      layer.classList.remove('on');
      document.documentElement.classList.remove('wg-lock');
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    function requestClose() { if (pushed) history.back(); else hide(); }
    return { open: open, onMore: null };
  })();

  // ---------- 숨은 관리자 입구 ----------
  // 갤러리 제목을 3초 안에 5번 누르면 관리자 페이지를 새 탭으로 엽니다. (들어가도 로그인은 필요)
  var SECRET_TAPS = 5, SECRET_WINDOW = 3000;
  function secretEntry(el) {
    if (!el || el.getAttribute('data-wg-secret')) return;
    el.setAttribute('data-wg-secret', '1');
    var taps = [];
    el.addEventListener('click', function () {
      var now = Date.now();
      taps = taps.filter(function (t) { return now - t < SECRET_WINDOW; });
      taps.push(now);
      if (taps.length >= SECRET_TAPS) { taps = []; window.open(API + '/admin/', '_blank', 'noopener'); }
    });
  }

  // ---------- ① 갤러리 페이지 ----------
  function mountPage(el, opts) {
    injectCss();
    opts = opts || {};
    var FIRST = opts.first || 12, STEP = opts.step || 12;
    var models = opts.models || ['WAWS', 'RADICAL'];
    var src, shown = 0;
    el.innerHTML =
      '<section class="wgx">' +
        '<h2 class="wgx-h">' + esc(opts.title || 'CUSTOM GALLERY') + '</h2>' +
        '<p class="wgx-sub">' + esc(opts.subtitle || '커스텀으로 제작된 디자인을 만나보세요.') + '</p>' +
        (opts.filter ? '<div class="wgx-filter" role="group" aria-label="모델 선택">' +
          [''].concat(models).map(function (m) { return '<button type="button" data-m="' + esc(m) + '">' + (m || '전체') + '</button>'; }).join('') +
        '</div>' : '') +
        '<div class="wgx-grid" aria-live="polite"></div>' +
        '<button type="button" class="wg-more" hidden>디자인 더 보기</button>' +
      '</section>';
    var grid = el.querySelector('.wgx-grid'), more = el.querySelector('.wg-more'), filter = el.querySelector('.wgx-filter');
    secretEntry(el.querySelector('.wgx-h'));

    function card(it, isNew) {
      return '<figure class="wgx-item' + (isNew ? ' wg-added' : '') + '" data-id="' + it.id + '">' +
        '<a href="#g' + it.id + '"><img src="' + esc(it.thumb) + '" alt="' + esc(it.title) + '" loading="lazy"></a>' +
        '<figcaption>' + esc(it.title) + '</figcaption></figure>';
    }
    function sync() {
      if (shown < src.items.length && grid.querySelector('.wgx-empty')) grid.innerHTML = '';
      more.hidden = !(shown < src.items.length || src.hasMore()) || !shown;
    }
    function append(n, animate) {
      var add = src.items.slice(shown, shown + n);
      if (add.length) {
        if (grid.querySelector('.wgx-empty')) grid.innerHTML = '';
        grid.insertAdjacentHTML('beforeend', add.map(function (x) { return card(x, animate); }).join(''));
      }
      shown += add.length;
      sync();
      postHeight();
    }
    function load(model) {
      src = new Source(model); shown = 0;
      var btns = filter ? filter.querySelectorAll('button') : [];
      for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('on', btns[i].getAttribute('data-m') === model);
      grid.innerHTML = '<p class="wgx-empty">불러오는 중…</p>';
      more.hidden = true;
      var my = src;
      src.fill(FIRST).then(function () {
        if (my !== src) return;
        if (!src.items.length) { grid.innerHTML = '<p class="wgx-empty">등록된 디자인이 없습니다.</p>'; more.hidden = true; postHeight(); return; }
        grid.innerHTML = '';
        append(FIRST, false);
      }).catch(function () {
        if (my !== src) return;
        grid.innerHTML = '<p class="wgx-empty">갤러리를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>';
      });
    }
    if (filter) filter.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-m]'); if (b) load(b.getAttribute('data-m'));
    });
    more.addEventListener('click', function () {
      more.disabled = true; more.textContent = '불러오는 중…';
      src.fill(shown + STEP).catch(function () {}).then(function () {
        more.disabled = false; more.textContent = '디자인 더 보기';
        append(STEP, true);
      });
    });
    grid.addEventListener('click', function (e) {
      var a = e.target.closest('a[href^="#g"]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      var id = parseInt(a.getAttribute('href').slice(2), 10);
      var it = src.items.filter(function (x) { return x.id === id; })[0];
      if (it) Layer.open(it, src);
    });
    // 레이어에서 다음 제품으로 넘기며 새로 받은 글은 목록에도 이어 붙임
    Layer.onMore = function (s) { if (s === src) sync(); };

    load('');

    // 주소에 #g123 이 있으면 그 글을 바로 엶 (공유 링크)
    var m = location.hash.match(/^#g(\d+)$/);
    if (m) {
      fetch(API + '/api/gallery/' + m[1]).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (it) { if (it) Layer.open(it, src); }).catch(function () {});
    }
  }

  // iframe 안에 넣었을 때 바깥 페이지가 높이를 맞출 수 있게 알려 줌
  function postHeight() {
    if (window.parent === window) return;
    var h = document.documentElement.scrollHeight;
    try { window.parent.postMessage({ type: 'wiawis-gallery-height', height: h }, '*'); } catch (e) {}
  }
  if (window.parent !== window) {
    window.addEventListener('load', postHeight);
    window.addEventListener('resize', postHeight);
  }

  // ---------- ② 커스터마이저 소개 화면 ----------
  function mountIntro() {
    injectCss();
    var FIRST = 6, STEP = 6;
    var src = new Source(''), shown = 0, ready = false, loading = false;

    function itemHtml(g, isNew) {
      return '<figure class="intro-gallery-item' + (isNew ? ' wg-added' : '') + '" data-id="' + g.id + '">' +
        '<a href="#g' + g.id + '"><img src="' + esc(g.thumb) + '" alt="' + esc(g.title) + '" loading="lazy"></a>' +
        '<figcaption>' + esc(g.title) + '</figcaption></figure>';
    }
    function syncGrid() {
      var grid = document.getElementById('intro-gallery-grid');
      if (!grid || !ready) return;
      if (!grid.getAttribute('data-wg')) {
        // app.js 가 그린 기본 내용(불러오는 중 문구 등)을 갤러리로 교체
        grid.setAttribute('data-wg', '1');
        grid.innerHTML = shown
          ? src.items.slice(0, shown).map(function (g) { return itemHtml(g, false); }).join('')
          : '<p class="intro-gallery-empty">등록된 갤러리가 없습니다.</p>';
      }
      var section = grid.parentNode;
      secretEntry(section.querySelector('.intro-h2'));
      var link = section.querySelector('.intro-gallery-link');
      if (link) link.parentNode.removeChild(link);
      var btn = section.querySelector('.wg-more');
      var hasMore = shown < src.items.length || src.hasMore();
      if (!hasMore || !shown) { if (btn) btn.parentNode.removeChild(btn); return; }
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'wg-more';
        btn.addEventListener('click', loadMore);
        grid.parentNode.insertBefore(btn, grid.nextSibling);
      }
      var label = loading ? '불러오는 중…' : '디자인 더 보기';
      if (btn.disabled !== loading) btn.disabled = loading;
      if (btn.textContent !== label) btn.textContent = label;
    }
    function loadMore() {
      if (loading) return;
      loading = true; syncGrid();
      src.fill(shown + STEP).catch(function () {}).then(function () {
        loading = false;
        var add = src.items.slice(shown, shown + STEP);
        var grid = document.getElementById('intro-gallery-grid');
        if (grid && add.length) grid.insertAdjacentHTML('beforeend', add.map(function (g) { return itemHtml(g, true); }).join(''));
        shown += add.length;
        if (shown >= src.items.length && src.hasMore()) return src.fetchNext().catch(function () {});
      }).then(syncGrid);
    }
    Layer.onMore = function () { syncGrid(); };

    src.fill(FIRST + 1).catch(function (err) { console.warn('[wiawis-gallery] 갤러리 불러오기 실패', err); })
      .then(function () {
        shown = Math.min(FIRST, src.items.length);
        window.WIAWIS_CUSTOM_GALLERY = src.items.slice(0, shown).map(function (g) { return { img: g.thumb, caption: g.title, link: '#g' + g.id }; });
        ready = true; syncGrid();
      });

    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest('#intro-gallery-grid a[href^="#g"]');
      if (!a) return;
      e.preventDefault();
      var id = parseInt(a.getAttribute('href').slice(2), 10);
      var it = src.items.filter(function (x) { return x.id === id; })[0];
      if (it) Layer.open(it, src);
    }, true);

    // 커스터마이저가 소개 화면을 다시 그리면 다시 채움
    function watch() {
      var target = document.getElementById('wiawis-custom');
      if (!target || !window.MutationObserver) return;
      new MutationObserver(function () {
        var grid = document.getElementById('intro-gallery-grid');
        if (grid && !grid.getAttribute('data-wg')) syncGrid();
        else syncGrid();
      }).observe(target, { childList: true, subtree: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  }

  window.WiawisGallery = { mountPage: mountPage, mountIntro: mountIntro, api: API };

  function auto() {
    if (MODE === 'intro') mountIntro();
    else if (MODE === 'page') {
      var el = document.getElementById((script && script.getAttribute('data-target')) || 'wiawis-gallery');
      if (el) mountPage(el, {
        title: script && script.getAttribute('data-title'),
        subtitle: script && script.getAttribute('data-subtitle'),
        filter: script && script.getAttribute('data-filter') === 'on'
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto); else auto();
})();
