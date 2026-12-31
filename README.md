# 붐따 (BOOMDDA.)

친구끼리 한 달 지출을 겨루는 가계부입니다. 덜 쓴 사람이 이깁니다.

친구들과 실제로 쓰는 앱에서 개인정보와 내부 기록을 빼고 정리한 포트폴리오용 공개본입니다. 화면과 테스트의 이름, 금액은 모두 예시입니다.

| 홈 | 지출 피드 | 수신함 | 이번 달 순위(30초마다 갱신) |
|---|---|---|---|
| ![홈 화면](docs/screens/home.webp) | ![지출 피드](docs/screens/feed.webp) | ![수신함](docs/screens/inbox.webp) | ![순위](docs/screens/season.webp) |

## 만든 이유

친구들과 디스코드에서 지출을 겨루고 있었습니다. 카드를 쓰고 봇에 다시 입력하는 일이 번거로워 앱 하나로 합쳤습니다.

## 제가 정한 것

- **월세를 내도 겨룰 수 있게:** 월세나 보험료처럼 줄이기 어려운 고정비는 순위에서 빼고, 구독료처럼 줄일 수 있는 고정비는 넣었습니다.
- **카드 쓰고 또 적던 지출을 알림 확인으로:** 안드로이드에서는 카드 앱 알림을 수신함에 모으고, 확인해서 등록합니다.
- **일부만 환불되면 남은 금액만 지출로:** 취소 금액을 원래 결제에 묶어 남은 금액만 셉니다.

## AI 활용 범위

코드는 AI 코딩 도구(Claude Code, Codex)로 구현했습니다. 저는 무엇을 만들지와 규칙을 정하고, 결과를 확인하고, 운영 반영을 결정했습니다.

## 살펴볼 코드

| 주제 | 파일 |
|---|---|
| 친구의 지출은 볼 수만 있고 고칠 수 없으며, 휴지통은 본인만 보는 행 단위 권한(RLS) | [초기 정책](supabase/migrations/20261201000000_init.sql), [휴지통 정책](supabase/migrations/20261230000100_trash_owner_only.sql), [테스트](tests/trash-privacy.test.ts) |
| 이름을 바꾼 지출의 원래 가맹점명은 친구가 읽지 못하는 열 단위 권한 | [정책](supabase/migrations/20261231000000_merchant_owner_only.sql), [테스트](tests/merchant-privacy.test.ts) |
| 카드 앱과 간편결제 앱이 함께 알린 같은 결제 찾기(다른 앱에서 5초 안에 온 알림의 승인·취소 구분, 금액, 가맹점이 같으면 한 건) | [중복 판정](supabase/migrations/20261231000100_card_duplicate_5s.sql), [테스트](tests/card-duplicate.test.ts) |
| 카드 알림 문구에서 금액, 가맹점, 취소 읽기 | [lib/push-ledger.ts](lib/push-ledger.ts), [테스트](tests/push-ledger.test.ts) |
| 카드 내역 사진 판독과 하루 한도(판독을 요청한 뒤 실패한 것도 셉니다) | [API](app/api/photo-read/route.ts), [한도](supabase/migrations/20261230000200_photo_read_limit.sql), [테스트](tests/photo-read-limit.test.ts) |
| 안드로이드 알림 수신 | [CardAlertListener.java](android/app/src/main/java/app/boomdda/android/CardAlertListener.java) |

## 기술

TypeScript, React, Next.js, Tailwind CSS, Supabase(PostgreSQL), Vitest, PWA, Android(Java)

## 실행

Node.js 22.12 이상(22.x), 24.x, 26 이상 중 하나가 필요합니다. 기본 테스트는 계정이나 키 없이 바로 돌릴 수 있습니다. 휴지통과 가맹점명 권한, 사진 판독 한도는 메모리 안의 PostgreSQL(PGlite)에 마이그레이션을 모두 적용해 확인합니다.

```bash
npm ci
npm test
```

앱을 띄우려면 Supabase 프로젝트와 카카오 로그인 설정이 필요합니다.

1. `.env.example`을 `.env.local`로 복사하고 값을 채웁니다. 사진 판독과 푸시 알림 키는 비워 두면 그 기능만 꺼집니다.
2. Supabase에서 새 프로젝트를 만들고 `npx supabase login`, `npx supabase link`, `npx supabase db push`를 차례로 실행해 DB를 만듭니다.
3. 카카오 개발자 사이트에서 앱을 만들고, 로그인 Redirect URI에 `https://<내 프로젝트>.supabase.co/auth/v1/callback`을 등록합니다.
4. Supabase 로그인 설정에서 카카오를 켜고 카카오 앱의 REST API 키와 Client Secret을 넣습니다. Redirect URLs에는 `http://localhost:3000/**`를 추가합니다.
5. `npm run dev`를 실행합니다.

안드로이드 앱은 HTTPS로 배포한 웹 주소가 있어야 합니다. 그 주소의 `/auth/callback`도 Supabase Redirect URLs에 `https://<내 웹 주소>/**`로 추가합니다. 빌드 방법은 [android/README.md](android/README.md)에 있습니다.

그룹, 지출 등 나머지 권한 테스트는 `npm run test:supabase`에 있습니다. 임시 계정을 만들고 지우므로 시험용 Supabase에서만 실행합니다. 실행 전에 그 프로젝트에 `npx supabase db push`로 마이그레이션을 적용하고, `.env.local`의 URL, 공개 키, 서버 비밀 키가 모두 시험용 프로젝트의 값인지 확인합니다.
