/**
 * WIAWIS 커스텀 갤러리 + 커스터마이저 Worker
 *
 * - 정적 파일(커스터마이저, /gallery/, /admin/)은 assets 가 그대로 내보냄
 * - 이 스크립트는 /api/* 와 /media/* 만 처리
 *
 * 바인딩 (wrangler.jsonc)
 *   DB     : D1 (글·사용자·로그인·변경 기록)
 *   MEDIA  : R2 (갤러리 사진)
 *   ASSETS : 정적 파일
 * 비밀값 (Cloudflare 대시보드 > 설정 > 변수 및 비밀)
 *   ADMIN_INIT_PASSWORD : 마스터(wiawisjin) 첫 로그인용 비밀번호. 첫 로그인 후 바로 변경하도록 안내함
 * 일반 변수 (선택)
 *   OLD_SITE_BASE : 기존 갤러리 주소 (기본 https://www.wiawis.com)
 */

import { parseOldList, parseOldPhotos, stripTags } from './old-site.js';
import CONFIG from '../config.json';
import DC from '../js/design-code.js';   // 디자인 코드 규칙 (커스터마이저와 같은 파일)

const MASTER_ID = 'wiawisjin';
const SESSION_HOURS = 12;
const PBKDF2_ITER = 100000;          // Workers 에서 허용하는 최대치
const MAX_FAILS = 5;
const LOCK_MINUTES = 10;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MODELS = ['WAWS', 'RADICAL', '기타'];
const TRASH_DAYS = 30;              // 휴지통에 이 기간 넘게 있던 글은 매일 새벽 자동 영구 삭제
const STATUSES = ['published', 'hidden', 'trash'];
// 최신순: 날짜가 같으면 새로 등록한 글 → 기존 갤러리의 최신 글(번호 큰 순) → 등록 순
const ORDER_LATEST = "ORDER BY date DESC, (source IS NULL) DESC, CAST(substr(source, 5) AS INTEGER) DESC, id DESC";
const OLD_SITE_DEFAULT = 'https://www.wiawis.com';
const OLD_LIST_PATH = '/bikes/kr/bikesCustom/gallery.do';
const OLD_VIEW_PATH = (id) => `/bikes/kr/bikesCustom/gallery/${id}/view.do`;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS items (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     title TEXT NOT NULL DEFAULT '',
     model TEXT NOT NULL DEFAULT '',
     date TEXT NOT NULL,
     photos TEXT NOT NULL DEFAULT '[]',
     status TEXT NOT NULL DEFAULT 'published',
     source TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     deleted_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS items_list ON items (status, date DESC, id DESC)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS items_source ON items (source) WHERE source IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL DEFAULT '',
     role TEXT NOT NULL,
     pw_hash TEXT NOT NULL,
     pw_salt TEXT NOT NULL,
     active INTEGER NOT NULL DEFAULT 1,
     must_change INTEGER NOT NULL DEFAULT 0,
     fails INTEGER NOT NULL DEFAULT 0,
     locked_until TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     last_login TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token TEXT PRIMARY KEY,
     user_id TEXT NOT NULL,
     expires_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS logs (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     at TEXT NOT NULL,
     user_id TEXT,
     action TEXT NOT NULL,
     target TEXT,
     detail TEXT)`,
  // [v1.11.0] 디자인 코드 발급 집계 (사양서를 만든 횟수). 코드·모델·패턴·횟수만, 개인정보 없음
  `CREATE TABLE IF NOT EXISTS design_stats (
     code TEXT PRIMARY KEY,
     model TEXT NOT NULL,
     pattern TEXT NOT NULL,
     count INTEGER NOT NULL DEFAULT 0,
     first_at TEXT NOT NULL,
     last_at TEXT NOT NULL)`,
];

let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  schemaReady = true;
}

// ---------- 공통 ----------
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const nowIso = () => new Date().toISOString();
const PUBLIC_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });
}
async function readJson(req) {
  try { return await req.json(); } catch { throw new HttpError(400, '요청 형식이 올바르지 않습니다.'); }
}
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
function randomHex(bytes) {
  const a = new Uint8Array(bytes); crypto.getRandomValues(a); return toHex(a);
}
async function sha256Hex(text) {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
async function hashPassword(password, saltHex) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, key, 256);
  return { hash: toHex(bits), salt: toHex(salt) };
}
function checkPasswordRule(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, '비밀번호는 8자 이상으로 입력해 주세요.');
  if (pw.length > 100) throw new HttpError(400, '비밀번호가 너무 깁니다.');
}
function cleanText(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
function cleanDate(v) {
  const s = String(v || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(Date.parse(s))) throw new HttpError(400, '날짜를 YYYY-MM-DD 형식으로 입력해 주세요.');
  return s;
}
const PHOTO_KEY = /^p\/\d{4}\/\d{2}\/[0-9a-f]{24}-(full|thumb)\.(webp|jpg|png)$/;
function cleanPhotos(v) {
  if (!Array.isArray(v)) throw new HttpError(400, '사진 정보가 올바르지 않습니다.');
  if (v.length > 30) throw new HttpError(400, '사진은 한 글에 30장까지 올릴 수 있습니다.');
  return v.map((p) => {
    if (!p || !PHOTO_KEY.test(p.full) || !PHOTO_KEY.test(p.thumb)) throw new HttpError(400, '사진 정보가 올바르지 않습니다.');
    return { full: p.full, thumb: p.thumb, w: Math.max(0, p.w | 0), h: Math.max(0, p.h | 0) };
  });
}
async function addLog(env, userId, action, target, detail) {
  await env.DB.prepare('INSERT INTO logs (at, user_id, action, target, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(nowIso(), userId || null, action, target == null ? null : String(target), detail ? JSON.stringify(detail) : null).run();
}

// ---------- 공개 API ----------
function publicItem(row, origin) {
  const photos = JSON.parse(row.photos || '[]').map((p) => ({
    full: `${origin}/media/${p.full}`, thumb: `${origin}/media/${p.thumb}`, w: p.w, h: p.h,
  }));
  return { id: row.id, title: row.title, model: row.model, date: row.date, thumb: photos[0] ? photos[0].thumb : '', photos };
}

async function apiPublicList(url, env) {
  const model = url.searchParams.get('model') || '';
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);
  const limit = Math.min(48, Math.max(1, parseInt(url.searchParams.get('limit') || '12', 10) || 12));
  const where = model && MODELS.includes(model) ? "status = 'published' AND model = ?" : "status = 'published'";
  const binds = model && MODELS.includes(model) ? [model] : [];
  const rows = await env.DB.prepare(`SELECT * FROM items WHERE ${where} ${ORDER_LATEST} LIMIT ? OFFSET ?`)
    .bind(...binds, limit, offset).all();
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM items WHERE ${where}`).bind(...binds).first('n');
  return json({ items: rows.results.map((r) => publicItem(r, url.origin)), total, offset, limit }, 200,
    { ...PUBLIC_CORS, 'Cache-Control': 'public, max-age=60' });
}

async function apiPublicItem(id, url, env) {
  const row = await env.DB.prepare("SELECT * FROM items WHERE id = ? AND status = 'published'").bind(id).first();
  if (!row) throw new HttpError(404, '글을 찾을 수 없습니다.');
  return json(publicItem(row, url.origin), 200, { ...PUBLIC_CORS, 'Cache-Control': 'public, max-age=60' });
}

// 사진은 파일 이름이 바뀌지 않으므로(새로 올리면 새 이름) Cloudflare 서버 캐시에 1년 보관
// ※ Cloudflare 캐시는 workers.dev 주소에서는 동작하지 않고, custom.wiawis.com 같은 회사 도메인 연결 후 적용됨
async function serveMedia(key, req, env, ctx) {
  if (!/^p\/[\w./-]+$/.test(key) || key.includes('..')) return new Response('Not found', { status: 404 });
  const cache = caches.default;
  const cacheKey = new Request(new URL(req.url).origin + '/media/' + key, { method: 'GET' });
  if (req.method === 'GET' && !req.headers.get('If-None-Match')) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const res = await serveMediaFromR2(key, req, env);
  if (req.method === 'GET' && res.status === 200 && ctx) ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}
async function serveMediaFromR2(key, req, env) {
  const obj = await env.MEDIA.get(key, { onlyIf: req.headers });
  if (!obj) return new Response('Not found', { status: 404 });
  const headers = new Headers({
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Access-Control-Allow-Origin': '*',
    ETag: obj.httpEtag,
  });
  obj.writeHttpMetadata(headers);
  if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers });
  return new Response(obj.body, { headers });
}

// ---------- 로그인 ----------
function getCookie(req, name) {
  const m = (req.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : '';
}
function sessionCookie(token, maxAge) {
  return `wg_s=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}
async function currentUser(req, env) {
  const token = getCookie(req, 'wg_s');
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const th = await sha256Hex(token);
  const row = await env.DB.prepare(
    'SELECT u.id, u.name, u.role, u.active, u.must_change, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?'
  ).bind(th).first();
  if (!row || !row.active || row.expires_at < nowIso()) return null;
  return { id: row.id, name: row.name, role: row.role, mustChange: !!row.must_change, tokenHash: th };
}
async function createSession(env, userId) {
  const token = randomHex(32);
  const exp = new Date(Date.now() + SESSION_HOURS * 3600e3).toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowIso()),
    env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), userId, exp),
  ]);
  return token;
}

async function apiLogin(req, env) {
  const body = await readJson(req);
  const id = cleanText(body.id, 40).toLowerCase();
  const pw = String(body.password || '');
  if (!id || !pw) throw new HttpError(400, '아이디와 비밀번호를 입력해 주세요.');

  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first('n');
  if (count === 0) {
    // 첫 로그인: 마스터 계정을 만듦 (비밀번호는 Cloudflare 비밀값 ADMIN_INIT_PASSWORD)
    if (!env.ADMIN_INIT_PASSWORD) throw new HttpError(503, '첫 로그인 비밀번호(ADMIN_INIT_PASSWORD)가 아직 설정되지 않았습니다. Cloudflare 설정을 확인해 주세요.');
    if (id !== MASTER_ID || !safeEqual(pw, env.ADMIN_INIT_PASSWORD)) {
      await addLog(env, null, 'login_fail', id, { reason: 'init' });
      throw new HttpError(401, '아이디 또는 비밀번호가 맞지 않습니다.');
    }
    const { hash, salt } = await hashPassword(pw);
    const t = nowIso();
    await env.DB.prepare('INSERT INTO users (id, name, role, pw_hash, pw_salt, must_change, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)')
      .bind(MASTER_ID, '마스터', 'master', hash, salt, t, t).run();
    await addLog(env, MASTER_ID, 'user_create', MASTER_ID, { role: 'master', first: true });
  }

  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!u || !u.active) {
    await addLog(env, null, 'login_fail', id, { reason: u ? 'inactive' : 'no_user' });
    throw new HttpError(401, '아이디 또는 비밀번호가 맞지 않습니다.');
  }
  if (u.locked_until && u.locked_until > nowIso()) {
    throw new HttpError(423, `비밀번호를 ${MAX_FAILS}번 틀려 잠시 잠겼습니다. ${LOCK_MINUTES}분 뒤에 다시 시도해 주세요.`);
  }
  const { hash } = await hashPassword(pw, u.pw_salt);
  if (!safeEqual(hash, u.pw_hash)) {
    const fails = u.fails + 1;
    const lock = fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60e3).toISOString() : null;
    await env.DB.prepare('UPDATE users SET fails = ?, locked_until = ? WHERE id = ?').bind(lock ? 0 : fails, lock, id).run();
    await addLog(env, null, 'login_fail', id, { fails, locked: !!lock });
    throw new HttpError(401, lock ? `비밀번호를 ${MAX_FAILS}번 틀려 ${LOCK_MINUTES}분 동안 잠깁니다.` : '아이디 또는 비밀번호가 맞지 않습니다.');
  }
  await env.DB.prepare('UPDATE users SET fails = 0, locked_until = NULL, last_login = ? WHERE id = ?').bind(nowIso(), id).run();
  const token = await createSession(env, id);
  await addLog(env, id, 'login', id);
  return json({ ok: true, user: { id: u.id, name: u.name, role: u.role, mustChange: !!u.must_change } }, 200,
    { 'Set-Cookie': sessionCookie(token, SESSION_HOURS * 3600) });
}

async function apiLogout(req, env, user) {
  await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(user.tokenHash).run();
  await addLog(env, user.id, 'logout', user.id);
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
}

async function apiChangePassword(req, env, user) {
  const body = await readJson(req);
  checkPasswordRule(body.next);
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  const { hash: cur } = await hashPassword(String(body.current || ''), u.pw_salt);
  if (!safeEqual(cur, u.pw_hash)) throw new HttpError(400, '현재 비밀번호가 맞지 않습니다.');
  if (body.current === body.next) throw new HttpError(400, '새 비밀번호를 현재와 다르게 입력해 주세요.');
  const { hash, salt } = await hashPassword(body.next);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw_hash = ?, pw_salt = ?, must_change = 0, updated_at = ? WHERE id = ?').bind(hash, salt, nowIso(), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').bind(user.id, user.tokenHash),
  ]);
  await addLog(env, user.id, 'password_change', user.id);
  return json({ ok: true });
}

// ---------- 사용자 관리 (마스터만) ----------
function requireMaster(user) {
  if (user.role !== 'master') throw new HttpError(403, '마스터 계정만 할 수 있습니다.');
}
const ROLES = { master: '마스터', editor: '편집자' };

async function apiUsers(req, env, user, id) {
  requireMaster(user);
  if (req.method === 'GET') {
    const rows = await env.DB.prepare('SELECT id, name, role, active, must_change, last_login, created_at FROM users ORDER BY created_at').all();
    return json({ users: rows.results });
  }
  if (req.method === 'POST') {
    const b = await readJson(req);
    const newId = cleanText(b.id, 40).toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(newId)) throw new HttpError(400, '아이디는 영문 소문자·숫자 3자 이상으로 입력해 주세요.');
    const role = b.role === 'master' ? 'master' : 'editor';
    checkPasswordRule(b.password);
    if (await env.DB.prepare('SELECT 1 FROM users WHERE id = ?').bind(newId).first()) throw new HttpError(409, '이미 있는 아이디입니다.');
    const { hash, salt } = await hashPassword(b.password);
    const t = nowIso();
    await env.DB.prepare('INSERT INTO users (id, name, role, pw_hash, pw_salt, must_change, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)')
      .bind(newId, cleanText(b.name, 40), role, hash, salt, t, t).run();
    await addLog(env, user.id, 'user_create', newId, { role });
    return json({ ok: true });
  }
  if (!id) throw new HttpError(404, '사용자를 찾을 수 없습니다.');
  const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!target) throw new HttpError(404, '사용자를 찾을 수 없습니다.');
  if (req.method === 'PUT') {
    const b = await readJson(req);
    const changes = {};
    let name = target.name, role = target.role, active = target.active;
    if (b.name !== undefined) { name = cleanText(b.name, 40); changes.name = name; }
    if (b.role !== undefined && id !== MASTER_ID) { role = b.role === 'master' ? 'master' : 'editor'; changes.role = role; }
    if (b.active !== undefined && id !== MASTER_ID && id !== user.id) { active = b.active ? 1 : 0; changes.active = !!active; }
    const stmts = [env.DB.prepare('UPDATE users SET name = ?, role = ?, active = ?, updated_at = ? WHERE id = ?').bind(name, role, active, nowIso(), id)];
    if (b.resetPassword) {
      checkPasswordRule(b.resetPassword);
      const { hash, salt } = await hashPassword(b.resetPassword);
      stmts.push(env.DB.prepare('UPDATE users SET pw_hash = ?, pw_salt = ?, must_change = 1, fails = 0, locked_until = NULL WHERE id = ?').bind(hash, salt, id));
      stmts.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id));
      changes.passwordReset = true;
    }
    if (!active) stmts.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id));
    await env.DB.batch(stmts);
    await addLog(env, user.id, 'user_update', id, changes);
    return json({ ok: true });
  }
  if (req.method === 'DELETE') {
    if (id === MASTER_ID || id === user.id) throw new HttpError(400, '이 계정은 삭제할 수 없습니다.');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
      env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
    ]);
    await addLog(env, user.id, 'user_delete', id);
    return json({ ok: true });
  }
  throw new HttpError(405, '지원하지 않는 요청입니다.');
}

// ---------- 갤러리 글 관리 ----------
function adminItem(row, origin) {
  const photos = JSON.parse(row.photos || '[]');
  return {
    id: row.id, title: row.title, model: row.model, date: row.date, status: row.status, source: row.source,
    created_at: row.created_at, updated_at: row.updated_at, deleted_at: row.deleted_at,
    photos: photos.map((p) => ({ ...p, fullUrl: `${origin}/media/${p.full}`, thumbUrl: `${origin}/media/${p.thumb}` })),
  };
}

async function apiItems(req, env, user, url, id, action) {
  const origin = url.origin;
  if (req.method === 'GET' && !id) {
    const status = url.searchParams.get('status') || 'active';
    const model = url.searchParams.get('model') || '';
    const q = cleanText(url.searchParams.get('q'), 40);
    const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '30', 10) || 30));
    const where = [], binds = [];
    if (status === 'active') where.push("status != 'trash'");
    else if (STATUSES.includes(status)) { where.push('status = ?'); binds.push(status); }
    if (model) { where.push('model = ?'); binds.push(model); }
    if (q) { where.push('title LIKE ?'); binds.push(`%${q}%`); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const rows = await env.DB.prepare(`SELECT * FROM items ${w} ${ORDER_LATEST} LIMIT ? OFFSET ?`).bind(...binds, limit, offset).all();
    const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM items ${w}`).bind(...binds).first('n');
    const counts = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM items GROUP BY status').all();
    return json({ items: rows.results.map((r) => adminItem(r, origin)), total, counts: Object.fromEntries(counts.results.map((c) => [c.status, c.n])) });
  }
  if (req.method === 'POST' && !id) {
    const b = await readJson(req);
    const t = nowIso();
    const photos = cleanPhotos(b.photos || []);
    if (!photos.length) throw new HttpError(400, '사진을 1장 이상 올려 주세요.');
    const status = b.status === 'hidden' ? 'hidden' : 'published';
    const source = b.source && /^old:\d+$/.test(b.source) ? b.source : null;
    if (source && await env.DB.prepare('SELECT 1 FROM items WHERE source = ?').bind(source).first()) throw new HttpError(409, '이미 가져온 글입니다.');
    const r = await env.DB.prepare('INSERT INTO items (title, model, date, photos, status, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(cleanText(b.title, 120), MODELS.includes(b.model) ? b.model : '', cleanDate(b.date), JSON.stringify(photos), status, source, t, t).run();
    const newId = r.meta.last_row_id;
    await addLog(env, user.id, source ? 'item_import' : 'item_create', newId, { title: cleanText(b.title, 120), photos: photos.length, source });
    return json({ ok: true, id: newId });
  }
  const row = await env.DB.prepare('SELECT * FROM items WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, '글을 찾을 수 없습니다.');
  if (req.method === 'GET') return json(adminItem(row, origin));
  if (req.method === 'PUT' && !action) {
    const b = await readJson(req);
    const next = {
      title: b.title !== undefined ? cleanText(b.title, 120) : row.title,
      model: b.model !== undefined ? (MODELS.includes(b.model) ? b.model : '') : row.model,
      date: b.date !== undefined ? cleanDate(b.date) : row.date,
      photos: b.photos !== undefined ? cleanPhotos(b.photos) : JSON.parse(row.photos),
      status: b.status === 'hidden' || b.status === 'published' ? (row.status === 'trash' ? 'trash' : b.status) : row.status,
    };
    if (!next.photos.length) throw new HttpError(400, '사진을 1장 이상 남겨 주세요.');
    const changes = {};
    for (const k of ['title', 'model', 'date', 'status']) if (next[k] !== row[k]) changes[k] = [row[k], next[k]];
    if (JSON.stringify(next.photos) !== row.photos) changes.photos = [JSON.parse(row.photos).length, next.photos.length];
    await env.DB.prepare('UPDATE items SET title = ?, model = ?, date = ?, photos = ?, status = ?, updated_at = ? WHERE id = ?')
      .bind(next.title, next.model, next.date, JSON.stringify(next.photos), next.status, nowIso(), id).run();
    await addLog(env, user.id, 'item_update', id, changes);
    return json({ ok: true });
  }
  if (req.method === 'POST' && action === 'trash') {
    await env.DB.prepare("UPDATE items SET status = 'trash', deleted_at = ?, updated_at = ? WHERE id = ?").bind(nowIso(), nowIso(), id).run();
    await addLog(env, user.id, 'item_trash', id, { title: row.title, from: row.status });
    return json({ ok: true });
  }
  if (req.method === 'POST' && action === 'restore') {
    await env.DB.prepare("UPDATE items SET status = 'hidden', deleted_at = NULL, updated_at = ? WHERE id = ?").bind(nowIso(), id).run();
    await addLog(env, user.id, 'item_restore', id, { title: row.title });
    return json({ ok: true });
  }
  if (req.method === 'DELETE') {
    requireMaster(user);
    if (row.status !== 'trash') throw new HttpError(400, '휴지통에 있는 글만 영구 삭제할 수 있습니다.');
    const keys = JSON.parse(row.photos).flatMap((p) => [p.full, p.thumb]);
    if (keys.length) await env.MEDIA.delete(keys);
    await env.DB.prepare('DELETE FROM items WHERE id = ?').bind(id).run();
    await addLog(env, user.id, 'item_delete', id, { title: row.title, photos: keys.length / 2, source: row.source });
    return json({ ok: true });
  }
  throw new HttpError(405, '지원하지 않는 요청입니다.');
}

// 사진 올리기: 관리자 화면에서 미리 줄인 큰 사진(full)·목록용(thumb) 두 장을 함께 받음
async function apiUpload(req, env, user) {
  const form = await req.formData().catch(() => { throw new HttpError(400, '사진을 받지 못했습니다.'); });
  const full = form.get('full'), thumb = form.get('thumb');
  if (!(full instanceof File) || !(thumb instanceof File)) throw new HttpError(400, '사진을 받지 못했습니다.');
  const types = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
  for (const f of [full, thumb]) {
    if (!types[f.type]) throw new HttpError(400, 'JPG·PNG·WEBP 사진만 올릴 수 있습니다.');
    if (f.size > MAX_UPLOAD_BYTES) throw new HttpError(400, '사진 한 장이 20MB를 넘습니다.');
  }
  const d = new Date();
  const base = `p/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${randomHex(12)}`;
  const fullKey = `${base}-full.${types[full.type]}`, thumbKey = `${base}-thumb.${types[thumb.type]}`;
  await Promise.all([
    env.MEDIA.put(fullKey, full.stream(), { httpMetadata: { contentType: full.type } }),
    env.MEDIA.put(thumbKey, thumb.stream(), { httpMetadata: { contentType: thumb.type } }),
  ]);
  const origin = new URL(req.url).origin;
  return json({
    full: fullKey, thumb: thumbKey,
    w: parseInt(form.get('w'), 10) || 0, h: parseInt(form.get('h'), 10) || 0,
    fullUrl: `${origin}/media/${fullKey}`, thumbUrl: `${origin}/media/${thumbKey}`,
  });
}

async function apiLogs(url, env) {
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);
  const rows = await env.DB.prepare('SELECT * FROM logs ORDER BY id DESC LIMIT 50 OFFSET ?').bind(offset).all();
  return json({ logs: rows.results.map((l) => ({ ...l, detail: l.detail ? JSON.parse(l.detail) : null })) });
}

async function apiExport(url, env, user) {
  const rows = await env.DB.prepare(`SELECT * FROM items ${ORDER_LATEST}`).all();
  await addLog(env, user.id, 'export', null, { items: rows.results.length });
  const data = {
    exported_at: nowIso(),
    note: '사진 파일은 photos 의 fullUrl / thumbUrl 에서 받을 수 있습니다.',
    items: rows.results.map((r) => adminItem(r, url.origin)),
  };
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="wiawis-gallery-${nowIso().slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}

// ---------- 기존 갤러리 가져오기 ----------
function oldBase(env) { return (env.OLD_SITE_BASE || OLD_SITE_DEFAULT).replace(/\/+$/, ''); }
async function fetchOld(env, path) {
  const res = await fetch(oldBase(env) + path, { headers: { 'User-Agent': 'WIAWIS-Gallery-Import/1.0' }, redirect: 'follow' });
  if (!res.ok) throw new HttpError(502, `기존 갤러리를 읽지 못했습니다 (HTTP ${res.status}).`);
  return res.text();
}
async function apiImport(req, env, url, sub) {
  const base = oldBase(env);
  if (sub === 'page') {
    const n = Math.max(1, parseInt(url.searchParams.get('n') || '1', 10) || 1);
    const html = await fetchOld(env, OLD_LIST_PATH + (n > 1 ? `?currentNum=${n}` : ''));
    const { items, lastPage } = parseOldList(html, base);
    const done = await env.DB.prepare("SELECT source FROM items WHERE source LIKE 'old:%'").all();
    const have = new Set(done.results.map((r) => r.source));
    return json({ page: n, lastPage, items: items.map((i) => ({ ...i, exists: have.has(`old:${i.oldId}`) })) });
  }
  if (sub === 'detail') {
    const id = parseInt(url.searchParams.get('id') || '', 10);
    if (!id) throw new HttpError(400, '글 번호가 없습니다.');
    const html = await fetchOld(env, OLD_VIEW_PATH(id));
    const h = html.match(/<h[1-4][^>]*class="[^"]*(?:title|subject)[^"]*"[^>]*>([\s\S]*?)<\/h[1-4]>/);
    return json({ id, photos: parseOldPhotos(html, base), title: h ? stripTags(h[1]) : '' });
  }
  if (sub === 'image') {
    // 기존 사이트의 /upload/ 사진만 대신 받아 줌 (관리자 화면에서 줄여서 다시 올리기 위해)
    let target;
    try { target = new URL(url.searchParams.get('url') || ''); } catch { throw new HttpError(400, '사진 주소가 올바르지 않습니다.'); }
    const allowed = new Set([new URL(base).host, 'wiawis.com', 'www.wiawis.com']);
    if (!allowed.has(target.host) || !target.pathname.startsWith('/upload/')) throw new HttpError(400, '기존 갤러리 사진만 가져올 수 있습니다.');
    const res = await fetch(target.href, { headers: { 'User-Agent': 'WIAWIS-Gallery-Import/1.0' } });
    if (!res.ok) throw new HttpError(502, `사진을 받지 못했습니다 (HTTP ${res.status}).`);
    const type = res.headers.get('Content-Type') || 'application/octet-stream';
    if (!type.startsWith('image/')) throw new HttpError(502, '사진 파일이 아닙니다.');
    return new Response(res.body, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
  }
  throw new HttpError(404, '없는 주소입니다.');
}

// ---------- [v1.11.0] 디자인 코드 (주문 연결) ----------
// 설계: 프로젝트 문서 claude/design-code-api.md
const DESIGN_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

// GET /api/designs/{코드} — 사양 조회 (공개, 읽기 전용)
function apiDesign(code, url) {
  const r = DC.decode(CONFIG, code);
  if (!r.ok) {
    return json({ ok: false, error: r.error, message: r.message, messageEn: r.messageEn }, 400, DESIGN_CORS);
  }
  return json({ ok: true, ...r.spec, viewUrl: `${url.origin}/d/${r.code}` }, 200, {
    ...DESIGN_CORS,
    'Cache-Control': 'public, max-age=86400',
  });
}

// POST /api/designs/{코드}/issued — 사양서를 만들 때 +1 (같은 접속의 짧은 반복은 무시)
const recentIssued = new Map();     // 이 서버 인스턴스 메모리에만 잠깐 (저장 안 함)
async function apiDesignIssued(code, req, env) {
  const r = DC.decode(CONFIG, code);
  if (!r.ok) return new Response(null, { status: 400, headers: DESIGN_CORS });
  const who = await sha256Hex((req.headers.get('CF-Connecting-IP') || '') + '|' + r.code);
  const now = Date.now();
  if (recentIssued.size > 5000) recentIssued.clear();
  if (now - (recentIssued.get(who) || 0) < 10 * 60 * 1000) return new Response(null, { status: 204, headers: DESIGN_CORS });
  recentIssued.set(who, now);
  const at = nowIso();
  await env.DB.prepare(
    `INSERT INTO design_stats (code, model, pattern, count, first_at, last_at) VALUES (?, ?, ?, 1, ?, ?)
     ON CONFLICT(code) DO UPDATE SET count = count + 1, last_at = excluded.last_at`
  ).bind(r.code, r.sel.model, r.sel.pattern, at, at).run();
  return new Response(null, { status: 204, headers: DESIGN_CORS });
}

// ---------- 라우팅 ----------
async function handleApi(req, env, url) {
  const p = url.pathname.replace(/\/+$/, '');
  if (req.method === 'OPTIONS' && p.startsWith('/api/gallery')) return new Response(null, { status: 204, headers: PUBLIC_CORS });
  if (req.method === 'OPTIONS' && p.startsWith('/api/designs/')) return new Response(null, { status: 204, headers: DESIGN_CORS });

  // 디자인 코드 사양 조회는 DB 가 필요 없음
  let d = p.match(/^\/api\/designs\/([\d-]+)$/);
  if (d && req.method === 'GET') return apiDesign(d[1], url);

  await ensureSchema(env);

  // 공개
  if (p === '/api/gallery' && req.method === 'GET') return apiPublicList(url, env);
  let m = p.match(/^\/api\/gallery\/(\d+)$/);
  if (m && req.method === 'GET') return apiPublicItem(+m[1], url, env);
  d = p.match(/^\/api\/designs\/([\d-]+)\/issued$/);
  if (d && req.method === 'POST') return apiDesignIssued(d[1], req, env);

  if (!p.startsWith('/api/admin')) throw new HttpError(404, '없는 주소입니다.');

  // 관리자: 다른 사이트에서 보내는 요청 차단 (쿠키 SameSite=Strict + 사용자 지정 헤더)
  if (req.method !== 'GET' && req.headers.get('X-WG') !== '1') throw new HttpError(403, '허용되지 않은 요청입니다.');

  if (p === '/api/admin/login' && req.method === 'POST') return apiLogin(req, env);

  const user = await currentUser(req, env);
  if (!user) throw new HttpError(401, '로그인이 필요합니다.');

  if (p === '/api/admin/me') return json({ user: { id: user.id, name: user.name, role: user.role, mustChange: user.mustChange } });
  if (p === '/api/admin/logout' && req.method === 'POST') return apiLogout(req, env, user);
  if (p === '/api/admin/password' && req.method === 'POST') return apiChangePassword(req, env, user);
  if (user.mustChange) throw new HttpError(403, '먼저 비밀번호를 바꿔 주세요.');

  if (p === '/api/admin/users') return apiUsers(req, env, user, null);
  m = p.match(/^\/api\/admin\/users\/([a-z0-9._-]+)$/);
  if (m) return apiUsers(req, env, user, m[1]);

  if (p === '/api/admin/items') return apiItems(req, env, user, url, null, null);
  m = p.match(/^\/api\/admin\/items\/(\d+)(?:\/(trash|restore))?$/);
  if (m) return apiItems(req, env, user, url, +m[1], m[2] || null);

  if (p === '/api/admin/upload' && req.method === 'POST') return apiUpload(req, env, user);
  if (p === '/api/admin/logs' && req.method === 'GET') return apiLogs(url, env);
  if (p === '/api/admin/export' && req.method === 'GET') return apiExport(url, env, user);
  m = p.match(/^\/api\/admin\/import\/(page|detail|image)$/);
  if (m && req.method === 'GET') return apiImport(req, env, url, m[1]);

  throw new HttpError(404, '없는 주소입니다.');
}

// 휴지통 자동 비우기 (wrangler.jsonc 의 triggers.crons 로 매일 실행)
async function purgeTrash(env) {
  await ensureSchema(env);
  const cutoff = new Date(Date.now() - TRASH_DAYS * 86400e3).toISOString();
  const rows = await env.DB.prepare("SELECT * FROM items WHERE status = 'trash' AND deleted_at IS NOT NULL AND deleted_at < ? LIMIT 200").bind(cutoff).all();
  for (const row of rows.results) {
    const keys = JSON.parse(row.photos || '[]').flatMap((p) => [p.full, p.thumb]);
    if (keys.length) await env.MEDIA.delete(keys);
    await env.DB.prepare("DELETE FROM items WHERE id = ? AND status = 'trash'").bind(row.id).run();
    await addLog(env, 'system', 'item_auto_delete', row.id, { title: row.title, photos: keys.length / 2, source: row.source, days: TRASH_DAYS });
  }
  return rows.results.length;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(purgeTrash(env));
  },

  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(req, env, url);
      if (url.pathname.startsWith('/media/') && (req.method === 'GET' || req.method === 'HEAD')) {
        return await serveMedia(decodeURIComponent(url.pathname.slice(7)), req, env, ctx);
      }
      // [v1.11.0] 사양 페이지 /d/{코드} → d/index.html (코드는 페이지가 주소에서 읽음)
      if (/^\/d\/[\d-]*\/?$/.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) {
        const page = await env.ASSETS.fetch(new Request(new URL('/d/', url), req));
        const res = new Response(page.body, page);
        res.headers.set('Cache-Control', 'no-cache');
        res.headers.set('X-Robots-Tag', 'noindex');
        return res;
      }
      return env.ASSETS.fetch(req);
    } catch (err) {
      if (err instanceof HttpError) {
        const pub = url.pathname.startsWith('/api/gallery') ? PUBLIC_CORS : url.pathname.startsWith('/api/designs') ? DESIGN_CORS : {};
        return json({ error: err.message }, err.status, pub);
      }
      console.error(err);
      return json({ error: '서버에서 문제가 생겼습니다. 잠시 후 다시 시도해 주세요.' }, 500);
    }
  },
};
