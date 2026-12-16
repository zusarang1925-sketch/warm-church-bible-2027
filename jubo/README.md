# 📱 따뜻한교회 모바일 주보 & 오시는 길

교인들이 카카오톡으로 매주 열어 보는 모바일 주보 웹페이지입니다.

- 배포 주소(예정): `https://zusarang1925-sketch.github.io/warm-church-bible-2027/jubo/`
- 배포 위치: `warm-church-bible-2027` 저장소의 `jubo/` 폴더에 이 폴더 내용을 그대로 넣고 push
- 외부 라이브러리 없음 · 단일 `index.html` (Google Fonts `Hahmlet` · `Noto Sans KR`만 불러옴)

## 파일

| 파일 | 설명 |
|---|---|
| `index.html` | 모바일 주보 전체 (HTML + CSS + JS, 아래 `JUBO` 데이터로 주보 내용 렌더) |
| `og-image.png` | 카카오톡·SNS 링크 미리보기 (1200×630) |
| `favicon.svg`, `apple-touch-icon.png` | 홈 화면·탭 아이콘 |
| `README.md` | 이 문서 |

## 화면 구성

- **상단 배너**: 따뜻한교회 · 담임목사 김형철 · 2027 표어 「그분을 알고, 그분을 알리자」 · 이번 주 주일 날짜
  - 성탄 감사예배(12.25 금) · 송구영신 예배(12.31 목) 안내 배너 — 누르면 「예배·말씀」 탭의 예배 예고 카드로 이동
- **탭 3개** (스크롤 시 상단 고정, `#worship` / `#news` / `#map` 해시·키보드 좌우 이동 지원)
  1. **예배·말씀** — 주일 예배 시간, 주일 예배 순서, 이번 주 말씀(요약·묵상 질문 펼침), 12월 성탄·송구영신 예배 예고, 주간 모임
  2. **교회 소식** — 따뜻한 밥상 블로그·유튜브·인스타그램·X, 2027 성경통독표, 새가족 환영
  3. **오시는 길** — 주소 복사 버튼, 네이버 지도·카카오맵 바로 열기, 교회 정보, 공식 채널 바로가기
- `prefers-color-scheme`에 따라 **라이트/다크 모드** 자동 전환, 390px 모바일 우선(320px~넓은 화면 대응)

## 매주 업데이트하는 방법

`index.html` 안 `<script>` 맨 위의 **`const JUBO = { ... }`** 객체만 고치면 주보가 자동으로 다시 그려집니다.

| 키 | 내용 |
|---|---|
| `week` | `dateISO`(YYYY-MM-DD), `dateText`("2026년 12월 20일"), `dayText`("주일"), `issueText`(꼬리말) |
| `sundayServices` | 주일 예배 이름·시간·장소 (예: `{ name, time, place }`) |
| `order` | 예배 순서 `{ part, content, who }` — 설교 행은 `highlight: true` |
| `sermon` | `title`, `scripture`, `preacher`, `points[{head, ref, body}]`, `questions[]` |
| `upcoming` | 예배 예고 `{ date, dow, title, place, time, pending, christmas, note }` — `pending: true`면 "시간 확인 필요" 표시 |
| `weekly` | 주간 모임 `{ name, when }` |

내용을 **확인된 실제 값**으로 바꿀 때는 화면의 "예시 · 확인 필요" 표시를 함께 정리합니다.

- `#panel-worship .ph-row .tag-sample` (패널 제목 옆 배지)
- `#panel-worship .sample-note` (안내 문구)
- 주일 예배 시간·순서·주간 모임 `.card-head .tag-soft`
- `#sermon-card`의 `.s-eyebrow .tag` ("예시")
- `upcoming` 항목의 `pending: false`와 `time` 값

## 지금 들어 있는 값의 확인 상태

| 항목 | 값 | 상태 |
|---|---|---|
| 교회명 · 담임목사 | 따뜻한교회 · 김형철 목사 | 확인됨 |
| 2027 표어 | 「그분을 알고, 그분을 알리자」 | 확인됨 |
| 주소 | 경기도 광주시 양벌로 195-40 (오포읍) | 확인됨 |
| 교회 전화 | 031-761-1533 | 확인됨 (기존 교회 정보 기록) |
| 공식 채널 | 유튜브 `@따뜻한교회-z8t`, 블로그 `warmbapsang.tistory.com`, 인스타그램 `warmbapsang_warmchurch`, X `@warmbapsang`, 2027 성경통독표 | 확인됨 (브리프 제공) |
| 이번 주 주일 날짜 | 2026년 12월 20일 주일 | 이번 주 기준 |
| 주일 예배 시간 | 주일 1부 오전 11:00 · 주일 2부 오후 2:00 · 4층 본당 | **예시 · 확인 필요** (A4 주보 양식·교회 홈페이지 예배시간 안내 이미지 기준) |
| 주일 예배 순서 · 찬송 · 담당자 | 예배로의 부름 ~ 축도 9행 (○○○ 표시 포함) | **예시 · 확인 필요** (A4 주보 양식 예시 그대로) |
| 이번 주 말씀 | 냄새가 남는 삶, 향기가 되는 해 — 고린도후서 2:14–17 · 김형철 목사 · 3대지 · 묵상 질문 3 | **예시 · 확인 필요** (A4 주보 양식 예시 그대로) |
| 성탄 감사예배 · 송구영신 예배 | 12월 25일(금) · 12월 31일(목) · 4층 본당 | 날짜·장소는 A4 주보 양식 기준, **시간 확인 필요** |
| 신년 첫 예배 | 2027년 1월 3일(주일) · 1부 11:00 / 2부 14:00 · 4층 본당 | **예시 · 확인 필요** |
| 주간 모임 | 저녁 기도회 월–금 21:30 · 금요찬양기도회 금 21:30 | **예시 · 확인 필요** |

## OG · 메타 태그

- `og:title` = `따뜻한교회 모바일 주보`
- `og:description` = `경기도 광주시 양벌로 195-40 · 주일 예배 순서, 교회 소식, 오시는 길 · 그분을 알고 그분을 알리자`
- `og:url` = `https://zusarang1925-sketch.github.io/warm-church-bible-2027/jubo/`
- `og:image` = `https://zusarang1925-sketch.github.io/warm-church-bible-2027/jubo/og-image.png` (1200×630)
- `twitter:card` = `summary_large_image`, `canonical` 동일 주소

## 검증

- `work/jubo-verify/verify.py` — 정적 검사 + Playwright 헤드리스(390×844 라이트/다크, 320px, 클립보드 폴백)
- 결과: `work/jubo-verify/verify.log`, `verify-result.json` (206개 검사 전부 통과)
- 화면 캡처: `work/jubo-verify/light-*.png`, `dark-*.png`, `320-*.png`
