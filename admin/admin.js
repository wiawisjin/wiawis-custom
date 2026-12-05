/* WIAWIS 커스텀 갤러리 관리자 화면 */
(function () {
  'use strict';

  var MODELS = ['WAWS', 'RADICAL', '기타'];
  // 크게 보기용: 원본 크기 그대로(아주 큰 사진만 긴 변 4096px로), 고화질 WEBP로 용량만 줄임
  var FULL_MAX = 4096;
  var FULL_QUALITY = 0.92;
  // 목록용: 고해상도 화면에서도 선명하게
  var THUMB_MAX = 900;
  var THUMB_QUALITY = 0.85;
  // 사진 가이드: 갤러리 목록 카드·레이어가 3:2 이므로 대표 사진은 3:2 로 맞춤
  var GUIDE_RATIO = 3 / 2;
  var GUIDE_TOLERANCE = 0.03;   // 3% 이내면 맞는 것으로 봄
  var GUIDE_MIN_WIDTH = 1280;
  function ratioOk(w, h) { return !w || !h || Math.abs(w / h - GUIDE_RATIO) / GUIDE_RATIO <= GUIDE_TOLERANCE; }
  var STATUS_LABEL = { published: '공개', hidden: '숨김', trash: '휴지통' };
  var ACTION_LABEL = {
    login: '로그인', logout: '로그아웃', login_fail: '로그인 실패', password_change: '비밀번호 변경',
    user_create: '사용자 추가', user_update: '사용자 수정', user_delete: '사용자 삭제',
    item_create: '글 등록', item_import: '기존 글 가져옴', item_update: '글 수정', item_trash: '휴지통으로 이동',
    item_restore: '휴지통에서 복원', item_delete: '영구 삭제', item_auto_delete: '휴지통 자동 비움(30일)', export: '전체 내보내기'
  };

  var me = null;
  var view = document.getElementById('view');

  // ---------- 도우미 ----------
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', credentials: 'same-origin', headers: { 'X-WG': '1' } };
    if (opts.body instanceof FormData) init.body = opts.body;
    else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers['Content-Type'] = 'application/json'; }
    return fetch(path, init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401 && path !== '/api/admin/login') { me = null; go('#/login'); }
        if (!res.ok) { var e = new Error(data.error || ('오류가 생겼습니다 (' + res.status + ')')); e.status = res.status; throw e; }
        return data;
      });
    });
  }
  var toastTimer;
  function toast(text, isErr) {
    var t = document.getElementById('toast');
    t.textContent = text;
    t.className = 'on' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, isErr ? 5000 : 2500);
  }
  function go(hash) { if (location.hash !== hash) location.hash = hash; else route(); }
  function today() {
    var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  }
  function fmtTime(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    function p(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function modelLabel(m) { return m || '미분류'; }

  // 사진 줄이기: 원본 → 크게 보기용(1600) + 목록용(640). WEBP가 안 되는 브라우저는 JPG
  function loadImage(blob) {
    if (window.createImageBitmap) {
      return createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(function () { return loadImgTag(blob); });
    }
    return loadImgTag(blob);
  }
  function loadImgTag(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('사진을 열 수 없습니다.')); };
      img.src = url;
    });
  }
  function toBlob(canvas, type, q) {
    return new Promise(function (resolve) { canvas.toBlob(resolve, type, q); });
  }
  function scaled(src, max, q) {
    var w = src.width, h = src.height, k = Math.min(1, max / Math.max(w, h));
    var c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);   // 투명 PNG → 흰 바탕
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return toBlob(c, 'image/webp', q).then(function (b) {
      if (b && b.type === 'image/webp') return b;
      return toBlob(c, 'image/jpeg', q);
    });
  }
  function processPhoto(blob) {
    return loadImage(blob).then(function (img) {
      return Promise.all([scaled(img, FULL_MAX, FULL_QUALITY), scaled(img, THUMB_MAX, THUMB_QUALITY)]).then(function (r) {
        var fd = new FormData();
        fd.append('full', new File([r[0]], 'full', { type: r[0].type }));
        fd.append('thumb', new File([r[1]], 'thumb', { type: r[1].type }));
        fd.append('w', img.width); fd.append('h', img.height);
        return api('/api/admin/upload', { method: 'POST', body: fd });
      });
    });
  }

  // ---------- 화면 전환 ----------
  function setTabs(name) {
    var tabs = document.querySelectorAll('#tabs a');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('on', tabs[i].getAttribute('data-tab') === name);
      if (tabs[i].hasAttribute('data-master')) tabs[i].hidden = !me || me.role !== 'master';
    }
  }
  function route() {
    var h = location.hash || '#/list';
    var top = document.querySelector('.top');
    if (!me && h !== '#/login') { checkMe(); return; }
    top.hidden = !me;
    if (me) document.getElementById('who-name').textContent = (me.name || me.id) + ' (' + (me.role === 'master' ? '마스터' : '편집자') + ')';
    if (me && me.mustChange && h !== '#/password') { go('#/password'); return; }
    var m;
    if (h === '#/login') return viewLogin();
    if (h === '#/list') return viewList();
    if (h === '#/new') return viewEdit(null);
    if ((m = h.match(/^#\/edit\/(\d+)$/))) return viewEdit(+m[1]);
    // 기존 갤러리 가져오기: 이전 완료로 메뉴에서 뺌. 기존 홈페이지가 닫히기 전까지 마스터만 주소(#/import)로 열 수 있음
    if (h === '#/import') return me.role === 'master' ? viewImport() : go('#/list');
    if (h === '#/logs') return viewLogs();
    if (h === '#/users') return viewUsers();
    if (h === '#/password') return viewPassword();
    go('#/list');
  }
  function checkMe() {
    api('/api/admin/me').then(function (d) { me = d.user; route(); })
      .catch(function () { me = null; document.querySelector('.top').hidden = true; viewLogin(); });
  }
  window.addEventListener('hashchange', route);
  document.getElementById('btn-logout').addEventListener('click', function () {
    api('/api/admin/logout', { method: 'POST' }).catch(function () {}).then(function () { me = null; go('#/login'); });
  });

  // ---------- 로그인 ----------
  function viewLogin() {
    setTabs('');
    document.querySelector('.top').hidden = true;
    view.innerHTML =
      '<form class="login card" id="f-login" autocomplete="on">' +
        '<div class="brand-big"><img src="logo-black.svg" alt="WIAWIS"></div><div>커스텀 갤러리 관리</div>' +
        '<label class="f" for="l-id">아이디</label><input type="text" id="l-id" autocomplete="username" required autocapitalize="off">' +
        '<label class="f" for="l-pw">비밀번호</label><input type="password" id="l-pw" autocomplete="current-password" required>' +
        '<button class="btn big" type="submit">로그인</button>' +
        '<div class="msg err" id="l-msg" hidden></div>' +
      '</form>';
    var f = document.getElementById('f-login');
    document.getElementById('l-id').focus();
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = f.querySelector('button'), msg = document.getElementById('l-msg');
      btn.disabled = true; btn.textContent = '확인 중…'; msg.hidden = true;
      api('/api/admin/login', { method: 'POST', body: { id: document.getElementById('l-id').value, password: document.getElementById('l-pw').value } })
        .then(function (d) { me = d.user; go(me.mustChange ? '#/password' : '#/list'); })
        .catch(function (err) { msg.textContent = err.message; msg.hidden = false; btn.disabled = false; btn.textContent = '로그인'; });
    });
  }

  // ---------- 글 목록 ----------
  var listState = { status: 'active', model: '', q: '', items: [], total: 0 };
  function viewList() {
    setTabs('list');
    view.innerHTML =
      '<div class="row"><h1>갤러리 글</h1><span class="space"></span>' +
        '<a class="btn ghost sm" href="/api/admin/export" download>전체 백업 받기</a>' +
        '<a class="btn big" href="#/new">+ 새 글 등록</a></div>' +
      '<div class="filters" id="filters"></div>' +
      '<div class="tools one"><input type="search" id="f-q" placeholder="제목(색상 이름)으로 찾기" value="' + esc(listState.q) + '"></div>' +
      '<div class="items" id="items"><div class="empty">불러오는 중…</div></div>' +
      '<div class="more" id="more"></div>';
    var qt;
    document.getElementById('f-q').addEventListener('input', function () {
      var v = this.value; clearTimeout(qt); qt = setTimeout(function () { listState.q = v; loadList(true); }, 300);
    });
    loadList(true);
  }
  function renderFilters(counts) {
    counts = counts || {};
    var all = (counts.published || 0) + (counts.hidden || 0);
    var defs = [['active', '전체', all], ['published', '공개', counts.published || 0], ['hidden', '숨김', counts.hidden || 0], ['trash', '휴지통', counts.trash || 0]];
    var el = document.getElementById('filters');
    if (!el) return;
    el.innerHTML = defs.map(function (d) {
      return '<button type="button" class="chip' + (listState.status === d[0] ? ' on' : '') + '" data-s="' + d[0] + '">' + d[1] + '<small>' + d[2] + '</small></button>';
    }).join('');
    el.onclick = function (e) {
      var b = e.target.closest('button[data-s]'); if (!b) return;
      listState.status = b.getAttribute('data-s'); loadList(true);
    };
  }
  function loadList(reset) {
    if (reset) listState.items = [];
    var qs = '?status=' + listState.status + '&model=' + encodeURIComponent(listState.model) + '&q=' + encodeURIComponent(listState.q) +
      '&offset=' + listState.items.length + '&limit=30';
    return api('/api/admin/items' + qs).then(function (d) {
      listState.items = listState.items.concat(d.items);
      listState.total = d.total;
      renderFilters(d.counts);
      renderItems();
    }).catch(function (err) { toast(err.message, true); });
  }
  function renderItems() {
    var box = document.getElementById('items'), more = document.getElementById('more');
    if (!box) return;
    if (!listState.items.length) {
      box.innerHTML = '<div class="empty">' + (listState.status === 'trash' ? '휴지통이 비어 있습니다.' : '등록된 글이 없습니다.') + '</div>';
      more.innerHTML = ''; return;
    }
    box.innerHTML = listState.items.map(function (it) {
      var p = it.photos[0];
      var acts;
      if (it.status === 'trash') {
        acts = '<button class="btn ghost sm" data-a="restore">복원</button>' +
          (me.role === 'master' ? '<button class="btn danger sm" data-a="purge">영구 삭제</button>' : '');
      } else {
        acts = '<a class="btn sm" href="#/edit/' + it.id + '">수정</a>' +
          (it.status === 'published'
            ? '<button class="btn ghost sm" data-a="hide">숨기기</button>'
            : '<button class="btn ghost sm" data-a="show">공개하기</button>') +
          '<button class="btn danger sm" data-a="trash">휴지통</button>';
      }
      return '<div class="item" data-id="' + it.id + '">' +
        (p ? '<img src="' + esc(p.thumbUrl) + '" alt="" loading="lazy">' : '<img alt="">') +
        '<div><div class="t">' + esc(it.title || '(제목 없음)') + '</div>' +
        '<div class="m"><span class="badge ' + it.status + '">' + STATUS_LABEL[it.status] + '</span>' +
        '<span>' + esc(it.date) + '</span><span>사진 ' + it.photos.length + '장</span>' +
        (it.source ? '<span>기존 갤러리 #' + esc(it.source.replace('old:', '')) + '</span>' : '') +
        (it.status === 'trash' && it.deleted_at ? '<span class="badge trash">' + Math.max(0, 30 - Math.floor((Date.now() - Date.parse(it.deleted_at)) / 86400000)) + '일 뒤 자동 삭제</span>' : '') + '</div></div>' +
        '<div class="acts">' + acts + '</div></div>';
    }).join('');
    more.innerHTML = listState.items.length < listState.total
      ? '<button class="btn ghost" id="btn-more">더 보기 (' + listState.items.length + ' / ' + listState.total + ')</button>' : '';
    var bm = document.getElementById('btn-more');
    if (bm) bm.onclick = function () { bm.disabled = true; bm.textContent = '불러오는 중…'; loadList(false); };
    box.onclick = function (e) {
      var b = e.target.closest('button[data-a]'); if (!b) return;
      var id = b.closest('.item').getAttribute('data-id');
      var a = b.getAttribute('data-a');
      var it = listState.items.filter(function (x) { return String(x.id) === id; })[0];
      var req;
      if (a === 'hide' || a === 'show') req = api('/api/admin/items/' + id, { method: 'PUT', body: { status: a === 'hide' ? 'hidden' : 'published' } });
      else if (a === 'trash') { if (!confirm('"' + (it.title || '제목 없음') + '" 글을 휴지통으로 옮길까요?\n30일 안에는 휴지통에서 다시 복원할 수 있고, 30일이 지나면 자동으로 영구 삭제됩니다.')) return; req = api('/api/admin/items/' + id + '/trash', { method: 'POST' }); }
      else if (a === 'restore') req = api('/api/admin/items/' + id + '/restore', { method: 'POST' });
      else if (a === 'purge') { if (!confirm('"' + (it.title || '제목 없음') + '" 글과 사진을 영구 삭제할까요?\n되돌릴 수 없습니다.')) return; req = api('/api/admin/items/' + id, { method: 'DELETE' }); }
      b.disabled = true;
      req.then(function () {
        toast({ hide: '숨겼습니다.', show: '공개했습니다.', trash: '휴지통으로 옮겼습니다.', restore: '복원했습니다. (숨김 상태)', purge: '영구 삭제했습니다.' }[a]);
        loadList(true);
      }).catch(function (err) { b.disabled = false; toast(err.message, true); });
    };
  }

  // ---------- 글 등록/수정 ----------
  function viewEdit(id) {
    setTabs('list');
    var state = { photos: [], busy: 0 };
    view.innerHTML = '<div class="empty">불러오는 중…</div>';
    var load = id ? api('/api/admin/items/' + id) : Promise.resolve({ title: '', model: '', date: today(), status: 'published', photos: [] });
    load.then(function (it) {
      if (it.status === 'trash') { toast('휴지통에 있는 글은 먼저 복원해 주세요.', true); go('#/list'); return; }
      state.photos = it.photos.map(function (p) { return { full: p.full, thumb: p.thumb, w: p.w, h: p.h, url: p.thumbUrl }; });
      view.innerHTML =
        '<a href="#/list" class="btn ghost sm">‹ 목록으로</a>' +
        '<h1>' + (id ? '글 수정' : '새 글 등록') + '</h1>' +
        '<div class="card">' +
          '<label class="f">① 사진 <span style="font-weight:500;color:#555">— 첫 번째 사진이 목록에 대표로 나옵니다</span></label>' +
          '<div class="guide">' +
            '<div class="guide-fig" aria-hidden="true"><span>3 : 2</span></div>' +
            '<div><b>권장 사진: 가로 1280 × 세로 853px 이상, 3:2 비율</b> (예: 1280×853, 1500×1000, 1920×1280)' +
            '<ul><li><b>대표 사진(첫 번째)</b>은 갤러리 목록에 3:2 그대로 보입니다. 비율이 다르면 양옆이나 위아래가 잘릴 수 있어요.</li>' +
            '<li>포토샵 가이드에 맞춰 바퀴 끝·프레임 크기를 맞춘 뒤 3:2로 잘라서 올려 주세요.</li>' +
            '<li>본문 사진은 비율 자유 · JPG·PNG·WEBP · 올리면 자동으로 고화질 WEBP로 바뀌어 저장됩니다.</li></ul></div>' +
          '</div>' +
          '<div class="drop" id="drop" tabindex="0" role="button">여기를 눌러 사진 고르기<small>또는 사진을 끌어다 놓으세요 · 여러 장 한 번에 가능</small></div>' +
          '<div class="msg info" id="ratio-warn" hidden></div>' +
          '<input type="file" id="file" accept="image/jpeg,image/png,image/webp" multiple hidden>' +
          '<div class="photos" id="photos"></div>' +
          '<label class="f" for="e-title">② 제목 (색상 이름)</label>' +
          '<input type="text" id="e-title" maxlength="120" placeholder="예: 펄화이트 / 미디엄 블루" value="' + esc(it.title) + '">' +
          '<label class="f" for="e-date">③ 날짜 <span style="font-weight:500;color:#555">— 최신 날짜가 앞에 나옵니다</span></label>' +
          '<input type="date" id="e-date" value="' + esc(it.date) + '" style="max-width:260px">' +
          '<label class="f">④ 공개 여부</label><div class="choice">' +
            '<label><input type="radio" name="status" value="published"' + (it.status !== 'hidden' ? ' checked' : '') + '>공개</label>' +
            '<label><input type="radio" name="status" value="hidden"' + (it.status === 'hidden' ? ' checked' : '') + '>숨김 (홈페이지에 안 보임)</label>' +
          '</div>' +
        '</div>' +
        '<div class="savebar"><button class="btn big" id="btn-save">' + (id ? '수정 내용 저장' : '등록하기') + '</button>' +
          '<a class="btn ghost big" href="#/list">취소</a></div>';
      renderPhotos();

      var drop = document.getElementById('drop'), file = document.getElementById('file');
      drop.addEventListener('click', function () { file.click(); });
      drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
      file.addEventListener('change', function () { addFiles(file.files); file.value = ''; });
      drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', function () { drop.classList.remove('over'); });
      drop.addEventListener('drop', function (e) { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); });

      document.getElementById('btn-save').addEventListener('click', function () {
        var btn = this;
        if (state.busy) { toast('사진을 올리는 중입니다. 잠시만 기다려 주세요.', true); return; }
        var ok = state.photos.filter(function (p) { return p.full; });
        if (!ok.length) { toast('사진을 1장 이상 올려 주세요.', true); return; }
        var body = {
          title: document.getElementById('e-title').value,
          date: document.getElementById('e-date').value,
          status: document.querySelector('input[name=status]:checked').value,
          photos: ok.map(function (p) { return { full: p.full, thumb: p.thumb, w: p.w, h: p.h }; })
        };
        btn.disabled = true; btn.textContent = '저장 중…';
        (id ? api('/api/admin/items/' + id, { method: 'PUT', body: body }) : api('/api/admin/items', { method: 'POST', body: body }))
          .then(function () { toast(id ? '수정 내용을 저장했습니다.' : '등록했습니다.'); go('#/list'); })
          .catch(function (err) { btn.disabled = false; btn.textContent = id ? '수정 내용 저장' : '등록하기'; toast(err.message, true); });
      });
    }).catch(function (err) { toast(err.message, true); go('#/list'); });

    function addFiles(files) {
      Array.prototype.forEach.call(files, function (f) {
        if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { toast(f.name + ': JPG·PNG·WEBP만 올릴 수 있습니다.', true); return; }
        var p = { url: URL.createObjectURL(f), loading: true };
        state.photos.push(p); state.busy++;
        renderPhotos();
        processPhoto(f).then(function (r) {
          p.full = r.full; p.thumb = r.thumb; p.w = r.w; p.h = r.h; p.loading = false;
        }).catch(function (err) {
          p.loading = false; p.error = err.message;
          toast(f.name + ': ' + err.message, true);
        }).then(function () { state.busy--; renderPhotos(); });
      });
    }
    function renderPhotos() {
      var box = document.getElementById('photos'); if (!box) return;
      box.innerHTML = state.photos.map(function (p, i) {
        return '<div class="ph' + (i === 0 ? ' first' : '') + (p.loading ? ' loading' : '') + (p.error ? ' error' : '') + '" data-msg="' + (p.loading ? '올리는 중…' : '') + '">' +
          '<img src="' + esc(p.url) + '" alt="">' + (i === 0 ? '<span class="cap">대표</span>' : '') +
          (p.w && !p.loading ? '<span class="dim' + (i === 0 && !ratioOk(p.w, p.h) ? ' bad' : '') + '">' + p.w + '×' + p.h + (i === 0 && !ratioOk(p.w, p.h) ? ' · 3:2 아님' : '') + '</span>' : '') +
          (p.error ? '<span class="cap" style="background:#c62828">실패</span>' : '') +
          '<div class="bar"><button type="button" data-m="-1" aria-label="앞으로"' + (i === 0 ? ' disabled' : '') + '>←</button>' +
          '<button type="button" class="del" data-d aria-label="빼기">✕</button>' +
          '<button type="button" data-m="1" aria-label="뒤로"' + (i === state.photos.length - 1 ? ' disabled' : '') + '>→</button></div></div>';
      }).join('');
      var warn = document.getElementById('ratio-warn'), first = state.photos[0];
      if (warn) {
        var msgs = [];
        if (first && first.w && !first.loading && !ratioOk(first.w, first.h)) msgs.push('대표 사진이 3:2 비율이 아닙니다 (' + first.w + '×' + first.h + '). 갤러리 목록에서 가장자리가 잘려 보일 수 있어요. 3:2로 잘라서 다시 올리거나, 3:2 사진을 화살표로 맨 앞에 두세요.');
        if (first && first.w && !first.loading && first.w < GUIDE_MIN_WIDTH) msgs.push('대표 사진의 가로가 ' + first.w + 'px 입니다. 1280px 이상이면 더 선명해요.');
        warn.textContent = msgs.join(' ');
        warn.hidden = !msgs.length;
      }
      box.onclick = function (e) {
        var b = e.target.closest('button'); if (!b) return;
        var i = Array.prototype.indexOf.call(box.children, b.closest('.ph'));
        if (b.hasAttribute('data-d')) {
          if (state.photos[i].loading) return;
          state.photos.splice(i, 1);
        } else {
          var j = i + parseInt(b.getAttribute('data-m'), 10);
          if (j < 0 || j >= state.photos.length) return;
          var t = state.photos[i]; state.photos[i] = state.photos[j]; state.photos[j] = t;
        }
        renderPhotos();
      };
    }
  }

  // ---------- 기존 갤러리 가져오기 ----------
  var imp = { list: [], running: false, stop: false };
  function viewImport() {
    setTabs('import');
    view.innerHTML =
      '<h1>기존 갤러리 가져오기</h1>' +
      '<p class="help">현재 홈페이지(wiawis.com) 커스텀 갤러리의 글과 사진을 이곳으로 옮깁니다. 이미 가져온 글은 건너뛰니 여러 번 눌러도 괜찮습니다.</p>' +
      '<div class="row"><button class="btn big" id="btn-scan">① 기존 갤러리 목록 읽기</button>' +
      '<button class="btn big" id="btn-run" disabled>② 새 글 모두 가져오기</button>' +
      '<button class="btn ghost" id="btn-stop" hidden>멈추기</button></div>' +
      '<div class="progress" id="imp-prog" hidden><i></i></div><div id="imp-msg" class="help" style="margin:4px 0 14px"></div>' +
      '<div id="imp-table"></div>';
    document.getElementById('btn-scan').onclick = scan;
    document.getElementById('btn-run').onclick = runImport;
    document.getElementById('btn-stop').onclick = function () { imp.stop = true; this.disabled = true; this.textContent = '멈추는 중…'; };
    if (imp.list.length) renderImport();
  }
  function setProg(done, total, text) {
    var pr = document.getElementById('imp-prog'); if (!pr) return;
    pr.hidden = false; pr.firstChild.style.width = (total ? Math.round(done / total * 100) : 0) + '%';
    document.getElementById('imp-msg').textContent = text;
  }
  function scan() {
    var btn = document.getElementById('btn-scan');
    btn.disabled = true; btn.textContent = '목록 읽는 중…';
    imp.list = [];
    var page = 1, last = 1;
    function next() {
      setProg(page - 1, last, '목록 ' + page + ' / ' + last + ' 페이지 읽는 중…');
      return api('/api/admin/import/page?n=' + page).then(function (d) {
        last = Math.max(last, d.lastPage);
        var seen = {};
        imp.list.forEach(function (x) { seen[x.oldId] = 1; });
        var fresh = d.items.filter(function (x) { return !seen[x.oldId]; });
        fresh.forEach(function (x) { x.state = x.exists ? 'done' : 'wait'; });
        imp.list = imp.list.concat(fresh);
        renderImport();
        if (fresh.length && page < last) { page++; return next(); }
      });
    }
    next().then(function () {
      var n = imp.list.filter(function (x) { return x.state === 'wait'; }).length;
      setProg(1, 1, '기존 갤러리 ' + imp.list.length + '개를 찾았습니다. 새로 가져올 글: ' + n + '개');
    }).catch(function (err) { toast(err.message, true); setProg(0, 1, '목록을 읽지 못했습니다: ' + err.message); })
      .then(function () { btn.disabled = false; btn.textContent = '① 기존 갤러리 목록 다시 읽기'; renderImport(); });
  }
  function renderImport() {
    var box = document.getElementById('imp-table'); if (!box) return;
    var wait = imp.list.filter(function (x) { return x.state === 'wait' || x.state === 'error'; }).length;
    var run = document.getElementById('btn-run');
    run.disabled = imp.running || !wait;
    run.textContent = '② 새 글 ' + wait + '개 가져오기';
    if (!imp.list.length) { box.innerHTML = ''; return; }
    var L = { wait: ['st-wait', '가져올 예정'], doing: ['st-wait', '가져오는 중…'], done: ['st-ok', '가져옴'], error: ['st-err', '실패'] };
    box.innerHTML = '<table class="t"><thead><tr><th>사진</th><th>번호</th><th>제목</th><th class="hide-m">날짜</th><th>상태</th></tr></thead><tbody>' +
      imp.list.map(function (x) {
        var s = L[x.state];
        return '<tr><td>' + (x.img ? '<img src="' + esc(x.img) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') + '</td><td>' + x.oldId + '</td><td>' + esc(x.title) +
          '</td><td class="hide-m">' + esc(x.date) + '</td><td class="' + s[0] + '">' + s[1] + (x.error ? '<br><small>' + esc(x.error) + '</small>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function runImport() {
    var todo = imp.list.filter(function (x) { return x.state === 'wait' || x.state === 'error'; });
    if (!todo.length) return;
    imp.running = true; imp.stop = false;
    var stopBtn = document.getElementById('btn-stop');
    stopBtn.hidden = false; stopBtn.disabled = false; stopBtn.textContent = '멈추기';
    document.getElementById('btn-scan').disabled = true;
    var i = 0, ok = 0, fail = 0;
    function one() {
      if (imp.stop || i >= todo.length) return Promise.resolve();
      var x = todo[i++];
      x.state = 'doing'; x.error = ''; renderImport();
      setProg(i - 1, todo.length, i + ' / ' + todo.length + ' 가져오는 중: ' + x.title);
      return api('/api/admin/import/detail?id=' + x.oldId).then(function (d) {
        var urls = d.photos.length ? d.photos : (x.img ? [x.img] : []);
        if (!urls.length) throw new Error('사진이 없습니다.');
        var photos = [];
        return urls.reduce(function (p, u) {
          return p.then(function () {
            return fetch('/api/admin/import/image?url=' + encodeURIComponent(u), { credentials: 'same-origin' })
              .then(function (res) { if (!res.ok) return res.json().then(function (j) { throw new Error(j.error || '사진을 받지 못했습니다.'); }); return res.blob(); })
              .then(processPhoto)
              .then(function (r) { photos.push({ full: r.full, thumb: r.thumb, w: r.w, h: r.h }); });
          });
        }, Promise.resolve()).then(function () {
          return api('/api/admin/items', { method: 'POST', body: {
            title: x.title || d.title, model: '', date: x.date || today(), status: 'published', source: 'old:' + x.oldId, photos: photos
          } });
        });
      }).then(function () { x.state = 'done'; ok++; }, function (err) {
        if (err.status === 409) { x.state = 'done'; ok++; return; }
        x.state = 'error'; x.error = err.message; fail++;
      }).then(function () { renderImport(); return one(); });
    }
    one().then(function () {
      imp.running = false;
      stopBtn.hidden = true;
      document.getElementById('btn-scan').disabled = false;
      setProg(1, 1, (imp.stop ? '멈췄습니다. ' : '완료했습니다. ') + '가져옴 ' + ok + '개' + (fail ? ', 실패 ' + fail + '개 (다시 누르면 실패한 것만 다시 시도합니다)' : ''));
      renderImport();
      toast('가져오기 ' + (imp.stop ? '멈춤' : '완료') + ': ' + ok + '개' + (fail ? ', 실패 ' + fail + '개' : ''), !!fail);
    });
  }

  // ---------- 변경 기록 ----------
  function viewLogs() {
    setTabs('logs');
    var logs = [];
    view.innerHTML = '<h1>변경 기록</h1><p class="help">누가 언제 무엇을 바꿨는지 모두 남습니다.</p><div id="logs"></div><div class="more" id="more"></div>';
    function detailText(l) {
      var d = l.detail; if (!d) return '';
      var parts = [];
      if (d.title) parts.push(d.title);
      if (d.photos !== undefined && !Array.isArray(d.photos)) parts.push('사진 ' + d.photos + '장');
      if (d.role) parts.push(d.role === 'master' ? '마스터' : '편집자');
      if (d.passwordReset) parts.push('비밀번호 초기화');
      if (d.active !== undefined) parts.push(d.active ? '사용' : '사용 중지');
      if (d.locked) parts.push('잠김');
      if (d.status) parts.push('공개 여부: ' + d.status.map(function (s) { return STATUS_LABEL[s] || s; }).join(' → '));
      if (d.model) parts.push('모델: ' + d.model.map(modelLabel).join(' → '));
      if (d.date && Array.isArray(d.date)) parts.push('날짜: ' + d.date.join(' → '));
      if (Array.isArray(d.title)) parts.push('제목: ' + d.title.join(' → '));
      if (Array.isArray(d.photos)) parts.push('사진 ' + d.photos.join('장 → ') + '장');
      if (d.items !== undefined) parts.push(d.items + '개');
      return parts.filter(function (p) { return typeof p === 'string'; }).join(' · ');
    }
    function load() {
      return api('/api/admin/logs?offset=' + logs.length).then(function (d) {
        logs = logs.concat(d.logs);
        document.getElementById('logs').innerHTML = logs.length
          ? '<table class="t"><thead><tr><th>시각</th><th>사용자</th><th>내용</th><th class="hide-m">대상</th><th>자세히</th></tr></thead><tbody>' +
            logs.map(function (l) {
              return '<tr><td>' + fmtTime(l.at) + '</td><td>' + esc(l.user_id || '-') + '</td><td>' + esc(ACTION_LABEL[l.action] || l.action) +
                '</td><td class="hide-m">' + esc(l.target || '') + '</td><td>' + esc(detailText(l)) + '</td></tr>';
            }).join('') + '</tbody></table>'
          : '<div class="empty">기록이 없습니다.</div>';
        document.getElementById('more').innerHTML = d.logs.length === 50 ? '<button class="btn ghost" id="btn-more">더 보기</button>' : '';
        var b = document.getElementById('btn-more'); if (b) b.onclick = load;
      }).catch(function (err) { toast(err.message, true); });
    }
    load();
  }

  // ---------- 사용자 관리 (마스터) ----------
  function viewUsers() {
    if (!me || me.role !== 'master') { go('#/list'); return; }
    setTabs('users');
    view.innerHTML =
      '<h1>사용자 관리</h1><p class="help">갤러리를 관리할 사람을 추가합니다. 추가한 사람은 처음 로그인할 때 비밀번호를 직접 바꾸게 됩니다.<br>' +
      '<b>편집자</b>: 글 등록·수정·숨김·휴지통 · <b>마스터</b>: 편집자 권한 + 사용자 관리·영구 삭제</p>' +
      '<form class="card form-grid" id="f-add" autocomplete="off">' +
        '<div><label class="f" for="u-id">아이디</label><input type="text" id="u-id" placeholder="영문 소문자·숫자" required autocapitalize="off"></div>' +
        '<div><label class="f" for="u-name">이름</label><input type="text" id="u-name" placeholder="예: 홍길동"></div>' +
        '<div><label class="f" for="u-pw">임시 비밀번호</label><input type="text" id="u-pw" placeholder="8자 이상" required></div>' +
        '<div><label class="f" for="u-role">권한</label><select id="u-role"><option value="editor">편집자</option><option value="master">마스터</option></select></div>' +
        '<button class="btn" type="submit">추가</button>' +
      '</form><h2>등록된 사용자</h2><div id="users"></div>';
    document.getElementById('f-add').addEventListener('submit', function (e) {
      e.preventDefault();
      var b = this.querySelector('button'); b.disabled = true;
      api('/api/admin/users', { method: 'POST', body: {
        id: document.getElementById('u-id').value, name: document.getElementById('u-name').value,
        password: document.getElementById('u-pw').value, role: document.getElementById('u-role').value
      } }).then(function () { toast('사용자를 추가했습니다. 임시 비밀번호를 본인에게 전달해 주세요.'); viewUsers(); })
        .catch(function (err) { toast(err.message, true); }).then(function () { b.disabled = false; });
    });
    api('/api/admin/users').then(function (d) {
      document.getElementById('users').innerHTML = '<table class="t"><thead><tr><th>아이디</th><th>이름</th><th>권한</th><th>상태</th><th class="hide-m">마지막 로그인</th><th>관리</th></tr></thead><tbody>' +
        d.users.map(function (u) {
          var fixed = u.id === 'wiawisjin', self = u.id === me.id;
          return '<tr data-id="' + esc(u.id) + '"><td><b>' + esc(u.id) + '</b></td><td>' + esc(u.name) + '</td>' +
            '<td>' + (fixed ? '마스터 (고정)' : '<select data-a="role" aria-label="권한"><option value="editor"' + (u.role === 'editor' ? ' selected' : '') + '>편집자</option><option value="master"' + (u.role === 'master' ? ' selected' : '') + '>마스터</option></select>') + '</td>' +
            '<td>' + (u.active ? '<span class="badge published">사용</span>' : '<span class="badge trash">중지</span>') + (u.must_change ? ' <span class="badge hidden">비밀번호 변경 전</span>' : '') + '</td>' +
            '<td class="hide-m">' + fmtTime(u.last_login) + '</td><td><div class="row">' +
            '<button class="btn ghost sm" data-a="reset">비밀번호 초기화</button>' +
            (fixed || self ? '' : (u.active ? '<button class="btn ghost sm" data-a="off">사용 중지</button>' : '<button class="btn ghost sm" data-a="on">다시 사용</button>') +
              '<button class="btn danger sm" data-a="del">삭제</button>') +
            '</div></td></tr>';
        }).join('') + '</tbody></table>';
      var box = document.getElementById('users');
      box.onchange = function (e) {
        var s = e.target.closest('select[data-a=role]'); if (!s) return;
        var id = s.closest('tr').getAttribute('data-id');
        api('/api/admin/users/' + encodeURIComponent(id), { method: 'PUT', body: { role: s.value } })
          .then(function () { toast('권한을 바꿨습니다.'); }).catch(function (err) { toast(err.message, true); viewUsers(); });
      };
      box.onclick = function (e) {
        var b = e.target.closest('button[data-a]'); if (!b) return;
        var id = b.closest('tr').getAttribute('data-id'), a = b.getAttribute('data-a'), req;
        if (a === 'reset') {
          var pw = prompt(id + ' 의 새 임시 비밀번호를 입력하세요 (8자 이상).\n본인이 다음 로그인 때 바꾸게 됩니다.');
          if (!pw) return;
          req = api('/api/admin/users/' + encodeURIComponent(id), { method: 'PUT', body: { resetPassword: pw } });
        } else if (a === 'off' || a === 'on') {
          req = api('/api/admin/users/' + encodeURIComponent(id), { method: 'PUT', body: { active: a === 'on' } });
        } else if (a === 'del') {
          if (!confirm(id + ' 사용자를 삭제할까요?')) return;
          req = api('/api/admin/users/' + encodeURIComponent(id), { method: 'DELETE' });
        }
        b.disabled = true;
        req.then(function () { toast('저장했습니다.'); viewUsers(); }).catch(function (err) { b.disabled = false; toast(err.message, true); });
      };
    }).catch(function (err) { toast(err.message, true); });
  }

  // ---------- 내 비밀번호 ----------
  function viewPassword() {
    setTabs('password');
    view.innerHTML =
      '<h1>내 비밀번호 바꾸기</h1>' +
      (me.mustChange ? '<div class="msg info">처음 로그인하셨습니다. 계속하려면 비밀번호를 새로 정해 주세요.</div>' : '') +
      '<form class="card" id="f-pw" style="max-width:480px;margin-top:14px">' +
        '<label class="f" for="p-cur">현재 비밀번호</label><input type="password" id="p-cur" autocomplete="current-password" required>' +
        '<label class="f" for="p-new">새 비밀번호 (8자 이상)</label><input type="password" id="p-new" autocomplete="new-password" required>' +
        '<label class="f" for="p-new2">새 비밀번호 한 번 더</label><input type="password" id="p-new2" autocomplete="new-password" required>' +
        '<button class="btn big" type="submit" style="margin-top:22px;width:100%">비밀번호 바꾸기</button>' +
      '</form>';
    document.getElementById('f-pw').addEventListener('submit', function (e) {
      e.preventDefault();
      var n1 = document.getElementById('p-new').value, n2 = document.getElementById('p-new2').value;
      if (n1 !== n2) { toast('새 비밀번호 두 칸이 서로 다릅니다.', true); return; }
      var b = this.querySelector('button'); b.disabled = true;
      api('/api/admin/password', { method: 'POST', body: { current: document.getElementById('p-cur').value, next: n1 } })
        .then(function () { me.mustChange = false; toast('비밀번호를 바꿨습니다.'); go('#/list'); })
        .catch(function (err) { b.disabled = false; toast(err.message, true); });
    });
  }

  route();
})();
