# 구글 플레이스토어 등록 안내 — 따뜻한 말씀한끼(따뜻한교회 2027 성경통독)

이 문서는 지금 있는 웹앱을 **플레이스토어에 올릴 수 있는 안드로이드 앱(TWA)** 으로 묶는
절차를 순서대로 정리한 것입니다. 2026년 12월 17일 기준 Google Play·Chrome 공식 문서를
확인해 작성했습니다.

- 앱 주소: https://zusarang1925-sketch.github.io/warm-church-bible-2027/
- 개인정보처리방침: https://zusarang1925-sketch.github.io/warm-church-bible-2027/privacy.html
- 패키지명(제안): `kr.warmchurch.bible2027`

> **먼저 알아 둘 것**: Play Console 가입·결제(등록비 25달러)·신원 확인·심사 제출은
> **따뜻한교회(형철 님) 본인 계정으로만** 할 수 있습니다. 아래 1~7단계 중 5단계(지문 넣기)까지는
> 준비가 끝나 있고, 6~8단계는 본인 계정으로 진행하셔야 합니다.

---

## 0. 지금 준비된 것 / 남은 것

| 항목 | 상태 |
|---|---|
| PWA 요건(manifest·Service Worker·HTTPS·아이콘 192/512/maskable) | ✅ 준비됨 |
| 오프라인 동작(화면 + 성경 66권 캐시) | ✅ 준비됨 · 검증 완료 |
| 개인정보처리방침 공개 URL | ✅ `privacy.html` |
| 안드로이드 뒤로가기로 시트 닫기 | ✅ 준비됨 |
| 다크모드·글씨 3단계·48px 터치 | ✅ 준비됨 |
| 스토어 이미지(아이콘 512·피처 그래픽 1024×500·휴대폰 스크린샷 3장) | ✅ `store/` 폴더 |
| TWA 설정 파일 | ✅ `twa-manifest.json` |
| Digital Asset Links 템플릿 | ✅ `.well-known/assetlinks.json` (지문 자리표시자) |
| **도메인 루트에 assetlinks.json 놓기** | ⚠️ **남음 — 5단계 참고(중요)** |
| Play Console 개발자 계정·등록비 25달러 | ⚠️ 본인 계정으로 |
| AAB 서명 키 생성·업로드 | ⚠️ 본인 PC/계정으로 |
| 데이터 보안 신고서·콘텐츠 등급·스토어 문구 | ⚠️ 초안은 6단계에 있음 |
| 신규 개인 계정: 비공개 테스트 12명 × 14일 | ⚠️ 성도님들 도움 필요 |

---

## 1. TWA로 묶는다는 것

TWA(Trusted Web Activity)는 **웹앱을 안드로이드 앱 껍데기에 담아** 플레이스토어에 올리는 방식입니다.
주소창이 보이지 않는 전체 화면 앱처럼 실행되며, 앱을 업데이트하지 않아도 웹을 고치면 바로 반영됩니다.

주소창이 사라지려면 **디지털 자산 링크(Digital Asset Links)** 로 "이 앱은 이 도메인의 주인이 만든 앱"임을
안드로이드에 증명해야 합니다. 증명 파일이 바로 `assetlinks.json` 입니다.

---

## 2. 패키징 도구 고르기

| 도구 | 특징 | 추천 |
|---|---|---|
| **PWABuilder**(웹, https://www.pwabuilder.com) | 주소만 넣으면 아이콘·매니페스트 검사 후 AAB까지 만들어 줌. 화면으로 진행 | 처음 한 번은 이쪽이 쉽습니다 |
| **Bubblewrap**(CLI) | `twa-manifest.json`으로 재현 가능한 빌드. 자동화·재빌드에 유리 | 두 번째부터 |

### Bubblewrap 명령 (참고)

```bash
npm install -g @bubblewrap/cli        # Node 18 이상
mkdir twa && cd twa
# 이미 만들어 둔 설정을 그대로 쓰려면 이 저장소의 twa-manifest.json을 복사해 두고:
cp /path/to/warm-church-bible-2027/twa-manifest.json .
bubblewrap build                       # ./android.keystore 가 없으면 새로 만들어 줌
# 결과: app-release-bundle.aab (플레이스토어 업로드용), app-release-signed.apk(직접 설치 테스트용)
```

처음부터 만들려면:

```bash
bubblewrap init --manifest https://zusarang1925-sketch.github.io/warm-church-bible-2027/manifest.webmanifest
```

- **키 파일(`android.keystore`)과 비밀번호는 절대 잃어버리면 안 됩니다.** 잃으면 같은 앱으로
  업데이트를 올릴 수 없습니다. 교회 USB·클라우드 두 곳에 백업하세요.
- `targetSdkVersion`은 **36(Android 16)** 이상이어야 합니다.
  2026년 8월 31일부터 신규 앱·업데이트 모두 API 36 이상이 요구됩니다.
  (Bubblewrap 최신 버전은 기본값이 35일 수 있으니 `bubblewrap build` 후
  `app/build.gradle` 또는 `twa-manifest.json`의 targetSdk를 확인하세요.)

---

## 3. 서명 지문(SHA-256) 확인

```bash
keytool -list -v -keystore android.keystore -alias android
# → SHA256: AB:CD:EF:... 형태의 값을 복사
```

**플레이스토어에 올린 뒤에는 구글의 앱 서명 키로 다시 서명됩니다.**
그래서 `assetlinks.json`에는 두 지문을 모두 넣는 것이 안전합니다.

1. 업로드 키 지문(위에서 뽑은 값)
2. Play 앱 서명 지문 — Play Console → (앱) → **테스트 및 출시 → 설정 → 앱 서명** 에서 확인

---

## 4. assetlinks.json 채우기

이 저장소의 `.well-known/assetlinks.json`에서 두 자리표시자를 실제 지문으로 바꿉니다.

```json
"sha256_cert_fingerprints": [
  "AB:CD:...:99",   // Play 앱 서명 인증서
  "12:34:...:FF"    // 업로드 키 인증서
]
```

- 콜론이 포함된 **대문자** 형식 그대로 넣습니다.
- JSON 문법이 깨지면 인증이 실패하니, 저장 후 꼭 브라우저로 열어 확인하세요.

---

## 5. ⚠️ 가장 중요한 함정 — 파일은 **도메인 루트**에 있어야 합니다

TWA는 `https://도메인/.well-known/assetlinks.json` 만 확인합니다.
지금 앱은 `https://zusarang1925-sketch.github.io/**warm-church-bible-2027/**` 라는
**하위 경로**에 있어서, 이 저장소에 파일을 넣어도
`/warm-church-bible-2027/.well-known/assetlinks.json` 이 되어 **인증되지 않습니다.**
(그러면 앱 위에 주소창이 남아 "그냥 웹뷰"가 되고, 심사에서도 품질이 낮게 평가됩니다.)

### 해결책 A — 계정 루트 저장소 만들기 (무료, 추천)

1. GitHub에서 **`zusarang1925-sketch.github.io`** 라는 이름의 저장소를 새로 만듭니다.
   (아이디와 똑같은 이름이어야 합니다.)
2. 그 저장소 루트에 아래 두 파일을 넣습니다.
   - `.well-known/assetlinks.json` (이 저장소의 파일을 지문 채워서)
   - `.nojekyll` (빈 파일 — GitHub Pages가 점(.) 폴더를 건너뛰지 않게)
3. 저장소 → Settings → Pages → Branch: `main` / root 로 켭니다.
4. 브라우저에서 확인:
   `https://zusarang1925-sketch.github.io/.well-known/assetlinks.json` → JSON이 보이면 성공.
5. (선택) 이 루트에는 `index.html`을 하나 두어 교회 안내 페이지로 쓰셔도 좋습니다.

> 이 저장소에도 같은 파일이 들어 있습니다(`.well-known/assetlinks.json`, `.nojekyll` 있음).
> 루트 저장소를 만들 때 **파일만 복사**하면 됩니다.

### 해결책 B — 교회 도메인 연결

`warmchurch.org` 같은 교회 도메인이 있다면 GitHub Pages에 연결하고
`https://도메인/.well-known/assetlinks.json` 을 두면 됩니다. 주소도 짧아져 더 좋습니다.
(도메인 DNS 설정은 도메인 관리 업체에서 하셔야 합니다.)

---

## 6. Play Console 등록 정보 초안

### 앱 이름 (30자 이내)
```
따뜻한 말씀한끼 — 따뜻한교회 2027 성경통독
```

### 짧은 설명 (80자 이내)
```
2027년 365일 성경통독. 누르면 바로 읽히고 들리는 말씀, 오프라인도 됩니다.
```

### 전체 설명 (4000자 이내)
```
따뜻한교회가 성도님들과 함께 만든 2027년 성경 1독 통독표 앱입니다.

■ 누르면 바로 읽히고 들립니다
개역한글판 성경 66권 1,189장이 앱 안에 들어 있어, 본문을 따로 붙여넣지 않아도
‘오늘 말씀 바로 듣기’ 한 번이면 그날 배정된 장이 화면에 뜨고 기기 음성으로 읽힙니다.

■ 하루 3장, 365일
창세기 1장부터 요한계시록 22장까지 365일로 나눈 통독표.
읽음 도장과 한 줄 메모로 하루하루가 쌓입니다.

■ 어르신도 편하게
글씨 크기 3단계, 큰 버튼, 절 단위 하이라이트, 장 이동 탭, 0.8배속부터 2.5배속까지.
지난번 멈춘 절에서 이어 듣습니다.

■ 인터넷이 없어도
‘말씀 전체 저장’을 한 번 눌러 두면 성경 66권을 오프라인에서 읽고 들을 수 있습니다.

■ 안전합니다
회원가입 없음, 광고 없음, 서버 없음. 읽음 기록과 메모는 오직 성도님 휴대폰에만 저장되고
어디에도 전송되지 않습니다.

■ 저작권
내장 본문은 성경전서 개역한글판(대한성서공회, 1961)으로 저작재산권 보호기간이 만료되어
자유롭게 사용할 수 있는 공용 저작물입니다. 개역개정 본문과 공식 오디오는 대한성서공회
공식 홈페이지로 연결합니다.

따뜻한 밥상 · 따뜻한 말씀한끼.
```

### 카테고리·태그
- 카테고리: **도서 및 참고 자료** (또는 라이프스타일)
- 태그: 성경, 묵상, 통독, 기독교
- 연락처 이메일: 교회 대표 메일, 웹사이트: https://warmchurch.org
- 개인정보처리방침 URL: `https://zusarang1925-sketch.github.io/warm-church-bible-2027/privacy.html`

### 그래픽 자산 (`store/` 폴더)
| 파일 | 용도 |
|---|---|
| `icon-512-store.png` | 앱 아이콘 512×512 |
| `feature-graphic-1024x500.png` | 피처 그래픽 |
| `phone-1-home.png` | 휴대폰 스크린샷 1 (오늘의 말씀·바로 듣기) |
| `phone-2-listen.png` | 휴대폰 스크린샷 2 (본문·낭독대) |
| `phone-3-offline.png` | 휴대폰 스크린샷 3 (내 기록·전체 저장) |

---

## 7. 데이터 보안 신고서 — 이렇게 답합니다

| 질문 | 답 |
|---|---|
| 앱이 사용자 데이터를 수집하거나 공유하나요? | **아니요** |
| 데이터가 전송 중 암호화되나요? | (해당 없음 — 수집하지 않음) |
| 사용자가 데이터 삭제를 요청할 수 있나요? | (해당 없음, 앱 안에서 직접 삭제 가능) |
| 광고/분석 SDK | 없음 |

근거: 앱은 계정·서버가 없고, 진도·메모·설정은 기기 `localStorage`에만 저장됩니다.
성경 본문은 앱에 내장되어 있고, 최초 1회 파일을 내려받을 뿐 개인정보를 보내지 않습니다.
글꼴(Google Fonts)과 호스팅(GitHub Pages)은 접속 IP가 각 사업자 정책에 따라 처리되며
`privacy.html` 5항에 밝혀 두었습니다. (SDK 형태로 앱에 포함된 것은 없습니다.)

---

## 8. 콘텐츠 등급 설문 요지

- 폭력성: 성경 본문에 전쟁·심판 서술이 있으나 **텍스트**이며 묘사적이지 않음 → '있음(문학적 서술)' 정도로 정직하게 답변
- 성적 콘텐츠: 없음
- 욕설: 없음
- 도박·약물: 없음
- 사용자 간 소통·위치 공유·구매: 없음
- 광고: 없음
→ 통상 **전체이용가** 또는 **12세 이상** 수준으로 나옵니다. 종교 콘텐츠 자체는 제한 사유가 아닙니다.

---

## 9. 신규 개인 개발자 계정의 비공개 테스트(12명 × 14일)

2023년 11월 13일 이후 만든 **개인** 계정은 정식 출시 전에
**비공개 테스트에 최소 12명이 14일 연속 참여**해야 합니다(2024년 12월 20명→12명 완화).
교회 성도님 12~15분께 부탁하시면 충분합니다.

1. Play Console → 테스트 및 출시 → **비공개 테스트** → 새 트랙
2. 테스터 목록에 성도님들 **Gmail 주소** 12명 이상 등록 (또는 Google 그룹)
3. AAB 업로드 → 출시 노트 작성 → **테스트 시작**
4. 성도님들이 초대 링크로 **옵트인(참여)** 후 앱 설치 → 14일 내내 옵트인 유지
5. 14일이 지나면 대시보드에서 **프로덕션 액세스 신청** → 질문 3개 답변(테스트 방법·피드백·개선점)

> 테스터가 도중에 옵트인을 해제하면 그 사람은 카운트되지 않습니다. 12명이 **연속 14일**입니다.

---

## 10. 출시 후 유지보수

- 웹을 고치면 앱은 자동 반영됩니다(앱 업데이트 불필요). 단, 아이콘·앱 이름·시작 주소를 바꾸면 AAB 재빌드가 필요합니다.
- 새 버전을 올릴 때마다 `appVersionCode`를 1씩 올립니다.
- 매년 8월 말 Google이 target API를 올립니다 → `twa-manifest.json`의 targetSdk를 최신으로 재빌드.
- 앱을 내릴 때는 Play Console에서 배포 중지.

---

## 11. 아직 넣지 않은 것 — 알림과 백그라운드 오디오 (정직한 한계)

### 일일 리마인더 알림
이 앱은 **알림을 보내지 않습니다.** 웹 기술만으로는 정해진 시각에 알림을 띄우는 것이 불가능하고,
가능하게 하려면 서버(웹 푸시)가 필요합니다. 선택지는 세 가지입니다.

| 방법 | 준비물 | 비고 |
|---|---|---|
| 교회 카톡 채널/단체방 아침 안내 | 없음 | **지금 바로 가능한 가장 확실한 방법** |
| 휴대폰 캘린더에 매일 반복 일정 | 없음 | ‘매일 오전 6:30 따뜻한 말씀한끼’ 반복 일정 + 앱 링크 |
| 앱 푸시 알림 | Firebase(FCM) + 웹 푸시 서버 | 서버·키 관리가 필요해 “서버 없음” 원칙이 깨집니다. 넣으실 거면 privacy.html도 함께 고쳐야 합니다 |

### 화면을 끄면 낭독이 멈추는 문제
브라우저 음성합성(speechSynthesis)은 화면이 꺼지거나 앱이 백그라운드로 가면
안드로이드가 멈추게 합니다. 그래서 앱은 ① 낭독 중 화면 꺼짐 방지(Wake Lock),
② 다시 열었을 때 그 절부터 이어 읽기, ③ 들으며 걸으실 때는 공식 오디오 링크를 함께 제공합니다.
완전한 잠금 화면 재생은 TWA로는 어렵고, 네이티브 오디오 재생(ExoPlayer)을 붙이는 별도 개발이 필요합니다.

## 12. 지금 상태에서 꼭 실기기로 확인하실 것

헤드리스 브라우저로는 소리를 확인할 수 없어, 아래는 **실제 휴대폰**에서 한 번 봐 주셔야 합니다.

- [ ] 갤럭시 크롬에서 ‘오늘 말씀 바로 듣기’ → 한국어 음성이 나오는지
- [ ] 카카오톡으로 링크를 열었을 때: 본문이 뜨는지 / 소리가 나오는지 (안 나오면 화면의 안내대로 크롬으로 열기)
- [ ] 화면을 껐다 켰을 때 낭독이 이어지는지(잠금 상태에서 멈추면 ‘이어 듣기’로 복귀)
- [ ] 2.5배속이 너무 빠르지 않은지(기기마다 다름)
- [ ] 비행기 모드에서 ‘말씀 전체 저장’ 후 본문이 열리는지
- [ ] 앱 설치 후 아이콘·이름이 ‘따뜻한 말씀한끼’로 보이는지

---

## 13. 참고 링크

- Target API 요구사항: https://support.google.com/googleplay/android-developer/answer/11926878
- 개인 계정 테스트 요건: https://support.google.com/googleplay/android-developer/answer/14151465
- 개인정보처리방침 요건: https://support.google.com/googleplay/android-developer/answer/9859455
- 데이터 보안: https://support.google.com/googleplay/android-developer/answer/10787469
- TWA 안내(Chrome): https://developer.chrome.com/docs/android/trusted-web-activity
- Bubblewrap: https://github.com/GoogleChromeLabs/bubblewrap
- PWABuilder: https://www.pwabuilder.com
- Digital Asset Links: https://developers.google.com/digital-asset-links/v1/getting-started
