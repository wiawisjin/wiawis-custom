// 기존 홈페이지(wiawis.com) 커스텀 갤러리 HTML 읽기 — 목록(gallery.do)·상세(view.do)

const OLD_PHOTO_PATHS = ['/upload/colorgallery/', '/upload/editor/'];

export function decodeEntities(s) {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
export const stripTags = (s) => decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
export function parseOldList(html, base) {
  const start = html.indexOf('customGalleryList');
  const area = start >= 0 ? html.slice(start) : html;
  const chunks = area.split(/(?=<div[^>]*class="[^"]*col-lg-4)/);
  const items = [], seen = new Set();
  for (const c of chunks) {
    const link = c.match(/href="([^"]*\/gallery\/(\d+)\/view\.do[^"]*)"/);
    if (!link || seen.has(link[2])) continue;
    seen.add(link[2]);
    const img = c.match(/<img[^>]+src="([^"]+)"/);
    const h5 = c.match(/<h5[^>]*>([\s\S]*?)<\/h5>/);
    const date = stripTags(c).match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
    items.push({
      oldId: parseInt(link[2], 10),
      title: h5 ? stripTags(h5[1]) : '',
      date: date ? `${date[1]}-${date[2].padStart(2, '0')}-${date[3].padStart(2, '0')}` : '',
      img: img ? new URL(decodeEntities(img[1]), base + '/').href : '',
      link: new URL(decodeEntities(link[1]), base + '/').href,
    });
  }
  let lastPage = 1;
  for (const m of html.matchAll(/currentNum=(\d+)/g)) lastPage = Math.max(lastPage, parseInt(m[1], 10));
  return { items, lastPage };
}
export function parseOldPhotos(html, base) {
  const out = [], seen = new Set();
  for (const m of html.matchAll(/<img[^>]+src="([^"]+)"/g)) {
    const src = decodeEntities(m[1]);
    if (!OLD_PHOTO_PATHS.some((p) => src.includes(p))) continue;
    const abs = new URL(src, base + '/').href;
    if (seen.has(abs)) continue;
    seen.add(abs); out.push(abs);
  }
  return out;
}

