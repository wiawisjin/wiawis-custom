// custom.wiawis.com (Cloudflare Pages) → 커스터마이저 Worker(wiawis-custom) 연결
// 화면·이미지 같은 정적 파일은 Pages가 바로 내보내고,
// _routes.json 에 적은 /api, /media, /d 만 이 함수가 Worker 로 그대로 넘깁니다 (서비스 바인딩 CUSTOM).
export async function onRequest({ request, env }) {
  if (!env.CUSTOM) return new Response('CUSTOM service binding missing', { status: 500 });
  return env.CUSTOM.fetch(request);
}
