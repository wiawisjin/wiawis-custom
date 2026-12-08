/**
 * WIAWIS 디자인 코드 (주문 연결용 숫자 26자리)
 *
 * 커스터마이저(브라우저)와 서버(Worker)가 같은 파일을 씁니다. 규칙을 바꾸면 양쪽이 함께 바뀝니다.
 * 번호표는 config.json 의 designCode(모델·패턴·로고 타입·마감)와 colors 의 code(색 번호)입니다.
 * 설계: 프로젝트 문서 claude/design-code-api.md
 *
 * 자리 (v1)
 *   [0]      코드 버전 1
 *   [1-2]    모델          [3-4]  패턴         [5] 프레임 마감 (1 유광, 2 무광)
 *   [6-8]    메인 색       [9-11] 서브 색 (단색 패턴 000)
 *   [12-14]  싯포스트 색   [15]   싯포스트 마감 (안 함 0000)
 *   [16-18]  핸들바 색     [19]   핸들바 마감   (안 함 0000)
 *   [20]     로고 타입     [21-23] 로고 색      [24] 로고 마감 (로고 없음 00000)
 *   [25]     검증 숫자 (Luhn)
 */
(function (root) {
  'use strict';

  const VERSION = 1;
  const LENGTH = 26;

  const MESSAGES = {
    FORMAT:   ['디자인 코드는 숫자 26자리입니다. 다시 확인해 주세요.', 'A design code has 26 digits. Please check it again.'],
    CHECKSUM: ['디자인 코드가 올바르지 않습니다. 숫자를 다시 확인해 주세요.', 'This design code is not valid. Please check the digits.'],
    VERSION:  ['지원하지 않는 코드 버전입니다.', 'Unsupported code version.'],
    MODEL:    ['코드의 모델 번호를 찾을 수 없습니다.', 'Unknown model in this code.'],
    PATTERN:  ['코드의 패턴 번호를 찾을 수 없습니다.', 'Unknown pattern in this code.'],
    FINISH:   ['코드의 마감(유광/무광) 값이 올바르지 않습니다.', 'Invalid finish in this code.'],
    COLOR:    ['코드의 메인 색 번호를 찾을 수 없습니다.', 'Unknown main colour in this code.'],
    SUB:      ['코드의 서브 색이 패턴과 맞지 않습니다.', 'The sub colour does not match the pattern.'],
    PART:     ['코드의 싯포스트·핸들바 값이 올바르지 않습니다.', 'Invalid seatpost or handlebar in this code.'],
    LOGO:     ['코드의 로고 값이 올바르지 않습니다.', 'Invalid logo in this code.'],
  };

  const pad = (n, w) => String(n).padStart(w, '0');
  const normalize = (input) => String(input == null ? '' : input).replace(/\D/g, '');
  const format = (code) => normalize(code).replace(/(\d{4})(?=\d)/g, '$1-');

  // Luhn 검증 숫자: 숫자 하나 틀림·이웃 숫자 뒤바뀜을 잡아냄
  function checkDigit(payload) {
    let sum = 0;
    for (let i = 0; i < payload.length; i++) {
      let d = payload.charCodeAt(payload.length - 1 - i) - 48;
      if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    }
    return String((10 - (sum % 10)) % 10);
  }

  // config → 빠른 조회표 (config 객체마다 한 번만 만듦)
  const cache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function tables(cfg) {
    if (cache && cache.has(cfg)) return cache.get(cfg);
    const dc = cfg.designCode || {};
    const invert = (o) => { const r = {}; Object.keys(o || {}).forEach((k) => { if (k[0] !== '_') r[o[k]] = k; }); return r; };
    const byCode = (list) => { const r = {}; (list || []).forEach((c) => { if (c && c.code != null) r[c.code] = c; }); return r; };
    const byId = (list) => { const r = {}; (list || []).forEach((c) => { if (c && c.id) r[c.id] = c; }); return r; };
    const t = {
      dc,
      modelNo: dc.models || {}, modelById: invert(dc.models),
      patternNo: dc.patterns || {}, patternById: invert(dc.patterns),
      logoTypeNo: dc.logoTypes || {}, logoTypeById: invert(dc.logoTypes),
      finishNo: dc.finishes || {}, finishById: invert(dc.finishes),
      frameByCode: byCode(cfg.colors && cfg.colors.frame), frameById: byId(cfg.colors && cfg.colors.frame),
      logoByCode: byCode(cfg.colors && cfg.colors.logo), logoById: byId(cfg.colors && cfg.colors.logo),
    };
    if (cache) cache.set(cfg, t);
    return t;
  }

  const finishName = (cfg, id) => ((cfg.finishes || []).find((f) => f.id === id) || {}).name || id;
  const logoTypeName = (cfg, id) => ((cfg.logoTypes || []).find((f) => f.id === id) || {}).name || id;
  const isGlossOnly = (c) => !!(c && (c.type === 'effect' || c.glossOnly === true));

  /**
   * 선택값(id) → 코드
   * sel = { model, pattern, frameFinish, style: { main, sub, seatpost, handlebar }, logo: { type, color, finish } }
   *   style.main/sub = 색 id, style.seatpost/handlebar = { color: 색 id | null, finish }
   * 만들 수 없는 조합이면 null
   */
  function encode(cfg, sel) {
    const t = tables(cfg);
    const mNo = t.modelNo[sel.model], pNo = t.patternNo[sel.pattern], ff = t.finishNo[sel.frameFinish];
    const pat = cfg.patterns && cfg.patterns[sel.pattern];
    if (!mNo || !pNo || !ff || !pat) return null;
    const color = (id) => (id && t.frameById[id] ? t.frameById[id].code : null);
    const main = color(sel.style.main);
    if (main == null) return null;
    const two = (pat.layers || []).length > 1;
    const sub = two ? color(sel.style.sub) : 0;
    if (sub == null) return null;
    const part = (p) => {
      if (!p || !p.color) return '0000';
      const c = color(p.color), f = t.finishNo[p.finish];
      return c == null || !f ? null : pad(c, 3) + f;
    };
    const sp = part(sel.style.seatpost), hb = part(sel.style.handlebar);
    if (sp == null || hb == null) return null;
    let logo = '00000';
    if (sel.logo && sel.logo.type && sel.logo.color) {
      const lt = t.logoTypeNo[sel.logo.type], lc = t.logoById[sel.logo.color], lf = t.finishNo[isGlossOnly(lc) ? 'gloss' : sel.logo.finish];
      if (!lt || !lc || !lf) return null;
      logo = String(lt) + pad(lc.code, 3) + lf;
    }
    const payload = String(VERSION) + pad(mNo, 2) + pad(pNo, 2) + ff + pad(main, 3) + pad(sub, 3) + sp + hb + logo;
    return payload + checkDigit(payload);
  }

  function fail(error) {
    return { ok: false, error, message: MESSAGES[error][0], messageEn: MESSAGES[error][1] };
  }

  /** 코드 → 해석 결과 { ok, code, display, sel, spec, warnings } 또는 { ok:false, error, message, messageEn } */
  function decode(cfg, input) {
    const code = normalize(input);
    if (code.length !== LENGTH) return fail('FORMAT');
    if (checkDigit(code.slice(0, LENGTH - 1)) !== code[LENGTH - 1]) return fail('CHECKSUM');
    if (+code[0] !== VERSION) return fail('VERSION');
    const t = tables(cfg);
    const warnings = [];
    const num = (a, b) => parseInt(code.slice(a, b), 10);

    const modelId = t.modelById[num(1, 3)];
    const model = modelId && (cfg.models || []).find((m) => m.id === modelId);
    if (!model) return fail('MODEL');
    const patternId = t.patternById[num(3, 5)];
    const pattern = patternId && cfg.patterns && cfg.patterns[patternId];
    if (!pattern) return fail('PATTERN');
    if (model.discontinued) warnings.push('DISCONTINUED:model');
    if (pattern.discontinued) warnings.push('DISCONTINUED:pattern');
    if ((model.patterns || []).indexOf(patternId) < 0) warnings.push('NOT_OFFERED:pattern');

    const ffId = t.finishById[num(5, 6)];
    if (!ffId) return fail('FINISH');

    const frame = (n) => t.frameByCode[n] || null;
    const main = frame(num(6, 9));
    if (!main) return fail('COLOR');
    const two = (pattern.layers || []).length > 1;
    const subNo = num(9, 12);
    const sub = subNo ? frame(subNo) : null;
    if (two ? !sub : subNo !== 0) return fail('SUB');

    const part = (a) => {
      const cNo = num(a, a + 3), fNo = num(a + 3, a + 4);
      if (!cNo && !fNo) return { ok: true, v: null };
      const c = frame(cNo), f = t.finishById[fNo];
      return c && f ? { ok: true, v: { color: c, finish: f } } : { ok: false };
    };
    const sp = part(12), hb = part(16);
    if (!sp.ok || !hb.ok) return fail('PART');

    let logo = null;
    const ltNo = num(20, 21), lcNo = num(21, 24), lfNo = num(24, 25);
    if (ltNo || lcNo || lfNo) {
      const lt = t.logoTypeById[ltNo], lc = t.logoByCode[lcNo], lf = t.finishById[lfNo];
      if (!lt || !lc || !lf) return fail('LOGO');
      if (isGlossOnly(lc) && lf !== 'gloss') return fail('LOGO');
      logo = { type: lt, color: lc, finish: lf };
    }

    [main, sub, sp.v && sp.v.color, hb.v && hb.v.color, logo && logo.color].forEach((c) => {
      if (c && c.discontinued) warnings.push('DISCONTINUED:color:' + c.code);
    });

    const sel = {
      model: modelId, pattern: patternId, frameFinish: ffId,
      style: {
        main: main.id,
        sub: two ? sub.id : main.id,
        seatpost: sp.v ? { color: sp.v.color.id, finish: sp.v.finish } : null,
        handlebar: hb.v ? { color: hb.v.color.id, finish: hb.v.finish } : null,
      },
      logo: logo ? { type: logo.type, color: logo.color.id, finish: logo.finish } : null,
    };

    // ---- 사람·개발사용 사양 ----
    const colorOut = (c) => ({ no: pad(c.code, 3), id: c.id, name: c.name, hex: c.hex || null, pearl: !!c.pearl, special: c.type || null });
    const fin = (id) => ({ no: t.finishNo[id], id, name: finishName(cfg, id) });
    const partOut = (p) => (p ? Object.assign(colorOut(p.color), { finish: fin(p.finish) }) : null);
    const components = [];
    if (sp.v) components.push('seatpost');
    if (hb.v) components.push('handlebar');
    const label = (c) => pad(c.code, 3) + ' ' + c.name + (c.pearl ? '(펄)' : '');
    const lines = [
      model.name + ' ' + pattern.name + ' ' + finishName(cfg, ffId),
      '메인 ' + label(main),
    ];
    if (two) lines.push('서브 ' + label(sub));
    if (sp.v) lines.push('싯포스트 ' + label(sp.v.color) + ' ' + finishName(cfg, sp.v.finish));
    if (hb.v) lines.push('핸들바 ' + label(hb.v.color) + ' ' + finishName(cfg, hb.v.finish));
    if (logo) lines.push(logoTypeName(cfg, logo.type) + ' ' + label(logo.color) + ' ' + finishName(cfg, logo.finish));
    const summary = lines.join(' / ');
    const display = format(code);

    const spec = {
      code, display, version: VERSION,
      model: { no: pad(t.modelNo[modelId], 2), id: modelId, name: model.name },
      pattern: { no: pad(t.patternNo[patternId], 2), id: patternId, name: pattern.name, layers: (pattern.layers || []).length },
      frameFinish: fin(ffId),
      parts: {
        main: colorOut(main),
        sub: two ? colorOut(sub) : null,
        seatpost: partOut(sp.v),
        handlebar: partOut(hb.v),
      },
      logo: logo ? Object.assign(colorOut(logo.color), {
        type: { no: t.logoTypeNo[logo.type], id: logo.type, name: logoTypeName(cfg, logo.type) },
        finish: fin(logo.finish),
      }) : null,
      priceGroup: { type: two ? 'double' : 'single', typeName: two ? '더블' : '싱글', components },
      summary,
      erpNote: '[컬러커스텀] ' + display + ' / ' + summary,
      warnings,
    };
    return { ok: true, code, display, sel, spec, warnings };
  }

  const api = { VERSION, LENGTH, normalize, format, checkDigit, encode, decode, MESSAGES };
  root.WiawisDesignCode = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
