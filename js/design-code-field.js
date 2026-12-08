/**
 * WIAWIS 디자인 코드 입력칸 (커머스 주문서용 위젯)
 *
 * 붙이는 법
 *   <div data-wiawis-design-code data-name="design_code"></div>
 *   <script src="https://custom.wiawis.com/js/design-code-field.js" defer></script>
 *
 * 옵션 (data-*)
 *   data-name   폼으로 보낼 hidden input 이름 (기본 design_code). 값 = 숫자 26자리, 확인 전에는 빈 값
 *   data-lang   ko(기본) | en
 *   data-value  처음부터 넣어 둘 코드 (주문 수정 화면 등)
 *
 * 결과 받기
 *   el.addEventListener('wiawis:design', (e) => { e.detail ... })
 *   e.detail = { ok: true, code, display, priceGroup, summary, erpNote, viewUrl, spec }
 *            | { ok: false, error, message }   (지웠거나 잘못된 코드)
 *   priceGroup = { type: 'single' | 'double', typeName: '싱글' | '더블', components: ['seatpost', 'handlebar'] }
 *
 * 직접 붙이기 (SPA 화면 전환 후 등)
 *   window.WiawisDesignCodeField.mount(element, { name, lang, value })
 *
 * 연동 가이드: 프로젝트 문서 claude/design-code-vendor-guide.md
 */
(function () {
  'use strict';
  if (window.WiawisDesignCodeField) return;

  const SCRIPT = document.currentScript;
  const API_BASE = (function () {
    try { return new URL('..', SCRIPT.src).href.replace(/\/$/, ''); } catch (e) { return ''; }
  })();

  const TEXT = {
    ko: {
      label: '디자인 코드', placeholder: '숫자 26자리 (예: 1010-2204-…)', check: '확인', checking: '확인 중…',
      need: '손님의 컬러 커스텀 사양서(PDF)에 있는 디자인 코드를 입력해 주세요.',
      view: '사양 보기', clear: '지우기', net: '코드를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      parts: { main: '메인', sub: '서브', seatpost: '싯포스트', handlebar: '핸들바' }, logo: '로고',
      price: '가격 구분', comp: { seatpost: '싯포스트 추가', handlebar: '핸들바 추가' }, none: '컴포넌트 없음',
    },
    en: {
      label: 'Design code', placeholder: '26 digits (e.g. 1010-2204-…)', check: 'Check', checking: 'Checking…',
      need: 'Enter the design code printed on the customer\'s colour custom spec (PDF).',
      view: 'View spec', clear: 'Clear', net: 'Could not check the code. Please try again shortly.',
      parts: { main: 'Main', sub: 'Sub', seatpost: 'Seatpost', handlebar: 'Handlebar' }, logo: 'Logo',
      price: 'Price group', comp: { seatpost: '+ Seatpost', handlebar: '+ Handlebar' }, none: 'No components',
    },
  };

  const CSS = `
.wdc{font-family:inherit;max-width:560px;color:#1d1d1f}
.wdc *{box-sizing:border-box}
.wdc-label{display:block;font-weight:700;font-size:16px;margin:0 0 6px}
.wdc-help{margin:0 0 8px;font-size:14px;color:#555;line-height:1.5}
.wdc-row{display:flex;gap:8px}
.wdc-input{flex:1;min-width:0;min-height:48px;padding:0 14px;border:1px solid #c7c7cc;border-radius:10px;background:#fff;font:600 17px/1 Menlo,Consolas,monospace;letter-spacing:.04em;color:#111}
.wdc-input:focus{outline:2px solid #222;outline-offset:1px;border-color:#222}
.wdc-input[aria-invalid=true]{border-color:#d70015}
.wdc-btn{min-width:88px;min-height:48px;padding:0 16px;border:0;border-radius:10px;background:#222;color:#fff;font-size:16px;font-weight:600;cursor:pointer}
.wdc-btn:disabled{opacity:.5;cursor:default}
.wdc-msg{min-height:22px;margin:6px 0 0;font-size:15px;color:#555}
.wdc-msg.err{color:#d70015;font-weight:600}
.wdc-card{margin-top:8px;padding:14px 16px;border:2px solid #222;border-radius:12px;background:#fff}
.wdc-card h4{margin:0 0 4px;font-size:17px}
.wdc-code{margin:0 0 8px;font:700 15px Menlo,Consolas,monospace;letter-spacing:.03em}
.wdc-list{list-style:none;margin:0 0 10px;padding:0;font-size:15px;line-height:1.7}
.wdc-list b{display:inline-block;min-width:76px;font-weight:600;color:#555}
.wdc-dot{display:inline-block;width:12px;height:12px;border-radius:50%;border:1px solid #ccc;margin-right:6px;vertical-align:-1px}
.wdc-price{margin:0 0 10px;padding:8px 10px;background:#f5f5f7;border-radius:8px;font-size:15px}
.wdc-actions{display:flex;gap:8px;flex-wrap:wrap}
.wdc-actions a,.wdc-actions button{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border:1px solid #222;border-radius:22px;background:#fff;color:#222;font-size:15px;font-weight:600;text-decoration:none;cursor:pointer}
@media (max-width:480px){.wdc-row{flex-direction:column}}`;

  function injectCss() {
    if (document.getElementById('wdc-style')) return;
    const s = document.createElement('style');
    s.id = 'wdc-style';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const digits = (v) => String(v || '').replace(/\D/g, '');
  const fmt = (v) => digits(v).replace(/(\d{4})(?=\d)/g, '$1-');
  let uid = 0;

  function mount(el, opts) {
    if (!el || el.__wdc) return el && el.__wdc;
    opts = opts || {};
    const lang = (opts.lang || el.dataset.lang || 'ko') === 'en' ? 'en' : 'ko';
    const t = TEXT[lang];
    const name = opts.name || el.dataset.name || 'design_code';
    const id = 'wdc-input-' + (++uid);
    injectCss();
    el.classList.add('wdc');
    el.innerHTML = `
      <label class="wdc-label" for="${id}">${esc(t.label)}</label>
      <p class="wdc-help">${esc(t.need)}</p>
      <div class="wdc-row">
        <input id="${id}" class="wdc-input" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="40" placeholder="${esc(t.placeholder)}">
        <button type="button" class="wdc-btn">${esc(t.check)}</button>
      </div>
      <input type="hidden" name="${esc(name)}" value="">
      <p class="wdc-msg" role="status" aria-live="polite"></p>
      <div class="wdc-result"></div>`;
    const input = el.querySelector('.wdc-input'), btn = el.querySelector('.wdc-btn');
    const hidden = el.querySelector('input[type=hidden]'), msg = el.querySelector('.wdc-msg'), out = el.querySelector('.wdc-result');
    let lastChecked = '', seq = 0;

    const emit = (detail) => el.dispatchEvent(new CustomEvent('wiawis:design', { detail, bubbles: true }));
    const setMsg = (text, err) => { msg.textContent = text || ''; msg.classList.toggle('err', !!err); input.setAttribute('aria-invalid', err ? 'true' : 'false'); };

    function reset(silent) {
      hidden.value = ''; out.innerHTML = ''; lastChecked = '';
      if (!silent) emit({ ok: false, error: 'EMPTY', message: '' });
    }

    function show(d) {
      const row = (label, c, finish) => c ? `<li><b>${esc(label)}</b><span class="wdc-dot" style="background:${esc(c.hex || '#ccc')}"></span>${esc(c.no)} ${esc(c.name)}${c.pearl ? (lang === 'en' ? ' (pearl)' : ' (펄)') : ''}${finish ? ' · ' + esc(finish.name) : ''}</li>` : '';
      const P = d.parts;
      const comps = d.priceGroup.components.map((k) => t.comp[k]).join(', ') || t.none;
      out.innerHTML = `
        <div class="wdc-card">
          <h4>${esc(d.model.name)} · ${esc(d.pattern.name)} · ${esc(d.frameFinish.name)}</h4>
          <p class="wdc-code">${esc(d.display)}</p>
          <ul class="wdc-list">
            ${row(t.parts.main, P.main)}${row(t.parts.sub, P.sub)}
            ${row(t.parts.seatpost, P.seatpost, P.seatpost && P.seatpost.finish)}${row(t.parts.handlebar, P.handlebar, P.handlebar && P.handlebar.finish)}
            ${d.logo ? row(d.logo.type.name, d.logo, d.logo.finish) : ''}
          </ul>
          <p class="wdc-price"><b>${esc(t.price)}</b> ${esc(d.priceGroup.typeName)} · ${esc(comps)}</p>
          <div class="wdc-actions">
            <a href="${esc(d.viewUrl)}" target="_blank" rel="noopener">${esc(t.view)}</a>
            <button type="button" class="wdc-clear">${esc(t.clear)}</button>
          </div>
        </div>`;
      out.querySelector('.wdc-clear').addEventListener('click', () => { input.value = ''; setMsg(''); reset(); input.focus(); });
    }

    async function check() {
      const code = digits(input.value);
      if (!code) { setMsg(''); if (lastChecked) reset(); return; }
      if (code === lastChecked) return;
      const my = ++seq;
      btn.disabled = true; setMsg(t.checking);
      let res, body;
      try {
        res = await fetch(`${API_BASE}/api/designs/${code}`, { headers: { Accept: 'application/json' } });
        body = await res.json();
      } catch (e) { body = null; }
      if (my !== seq) return;            // 그 사이 다시 입력함
      btn.disabled = false;
      if (!body) { setMsg(t.net, true); reset(true); return; }
      if (!body.ok) {
        setMsg(lang === 'en' ? body.messageEn : body.message, true);
        if (lastChecked || hidden.value) reset(); else reset(true);
        emit({ ok: false, error: body.error, message: lang === 'en' ? body.messageEn : body.message });
        return;
      }
      lastChecked = code; hidden.value = body.code; input.value = body.display;
      setMsg('');
      show(body);
      emit({ ok: true, code: body.code, display: body.display, priceGroup: body.priceGroup, summary: body.summary, erpNote: body.erpNote, viewUrl: body.viewUrl, spec: body });
    }

    btn.addEventListener('click', check);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
    input.addEventListener('input', () => {
      const n = digits(input.value).length;
      if (n === 26) check();
      else if (lastChecked) { setMsg(''); reset(); }
    });
    input.addEventListener('blur', () => { if (digits(input.value).length && digits(input.value) !== lastChecked) check(); });

    const initial = opts.value || el.dataset.value;
    if (initial) { input.value = fmt(initial); check(); }

    el.__wdc = { check, input, getValue: () => hidden.value };
    return el.__wdc;
  }

  function mountAll() { document.querySelectorAll('[data-wiawis-design-code]').forEach((el) => mount(el)); }

  window.WiawisDesignCodeField = { mount, mountAll };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll); else mountAll();
})();
