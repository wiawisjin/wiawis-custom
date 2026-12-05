# 커스텀 갤러리 설치·운영 안내 (v1.10.0)

## 새로 생긴 주소
| 주소 | 용도 |
|---|---|
| /admin/ | 관리자 페이지 (로그인 필요) |
| /gallery/ | 공개 갤러리 페이지 (본문만, 홈페이지에 넣는 용도) |
| /gallery/widget.js | 홈페이지·커스터마이저에 붙이는 갤러리 스크립트 |
| /api/gallery | 공개 목록 API (신규 홈페이지 업체가 직접 화면을 만들 때 사용) |
| /media/... | 갤러리 사진 |

## 처음 한 번만 하는 설정 (Cloudflare 대시보드)
1. **R2** > 버킷 만들기 > 이름 `wiawis-gallery` (공개 설정 필요 없음)
2. **D1** > 데이터베이스 만들기 > 이름 `wiawis-gallery` > 만들어진 **데이터베이스 ID**를 복사
3. `wrangler.jsonc` 의 `PASTE-D1-DATABASE-ID-HERE` 를 그 ID로 바꿈
4. **Workers > wiawis-custom > 설정 > 변수 및 비밀** > 추가 > 종류 **비밀(Secret)**
   - 이름: `ADMIN_INIT_PASSWORD`
   - 값: 마스터 첫 로그인용 임시 비밀번호 (12자 이상 권장)
   - ※ 코드·채팅·시트 어디에도 적지 마세요.
5. 파일을 GitHub에 올리면 자동 배포됩니다. (표·저장 공간은 첫 접속 때 자동으로 만들어짐)

## 첫 로그인
1. `/admin/` 접속 > 아이디 `wiawisjin` + 4번의 임시 비밀번호
2. 바로 새 비밀번호를 정하라는 화면이 나옴 → 변경
3. 이후 `ADMIN_INIT_PASSWORD` 는 쓰이지 않습니다 (지워도 됨)

## 기존 갤러리 옮기기
1. 관리자 > **기존 갤러리 가져오기** > ① 목록 읽기 > ② 새 글 모두 가져오기
2. 이미 가져온 글은 건너뜀 → 중간에 멈춰도 다시 누르면 이어서 진행
3. 가져온 글은 "미분류" → 글 목록에서 **수정**을 눌러 모델(WAWS·RADICAL) 지정
4. 다 옮긴 뒤 서버의 `custom-simulator.jsp` 를 v1.10.0 으로 교체 (커스터마이저 하단 갤러리가 새 갤러리를 읽음)

## 사용자·권한
- 마스터 `wiawisjin`: 모든 기능 + 사용자 관리 + 영구 삭제 (삭제·권한 변경 불가 고정 계정)
- 사용자 관리에서 사람 추가: 아이디 / 이름 / 임시 비밀번호 / 권한(편집자·마스터)
  - 추가된 사람은 첫 로그인 때 비밀번호를 직접 바꿈
- 편집자: 글 등록·수정·숨김·휴지통
- 비밀번호 5번 틀리면 10분 잠김, 로그인은 12시간 유지
- 모든 변경(로그인·등록·수정·숨김·삭제·사용자 변경)은 **변경 기록**에 남음

## 백업·이전
- 글 목록 > **전체 백업 받기**: 모든 글 정보와 사진 주소가 담긴 파일(JSON)
- NHN 등으로 옮길 때 이 파일과 사진으로 그대로 옮길 수 있음

## 신규 홈페이지(wiawis.com/ko/bike)에 넣는 방법 — 제작사 전달용
**권장: 페이지 안에 스크립트로 넣기** (헤더·푸터는 신규 홈페이지 것 그대로, 레이어도 화면 전체로 정상 동작)
```html
<div id="wiawis-gallery"></div>
<script src="https://(갤러리 주소)/gallery/widget.js" data-mode="page" defer></script>
```
- CUSTOM GALLERY 메뉴 페이지 본문에 위 두 줄
- 직접 화면을 만들고 싶으면 `GET /api/gallery?offset=0&limit=12&model=WAWS` (공개, CORS 허용) 사용
  - 응답: `items[{ id, title, model, date, thumb, photos[{ full, thumb, w, h }] }], total`

## custom.wiawis.com 으로 바꿀 때
- Workers > wiawis-custom > 설정 > 도메인 및 경로 > 사용자 지정 도메인 추가
- 이때 wiawis.com 의 DNS가 Cloudflare에서 관리되고 있어야 함 (아니면 도메인 관리 쪽과 협의 필요)
- 바꾼 뒤 JSP의 `SIM_BASE` 와 신규 홈페이지 스크립트 주소만 새 주소로 교체
