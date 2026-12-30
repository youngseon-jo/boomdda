# 붐따 안드로이드 앱

붐따 웹을 여는 앱이다. 사용자가 고른 앱의 결제 알림을 읽어 수신함으로 보낸다. 웹 로그인 세션과 연결 계정이 같을 때만 서버가 요청을 받고, 알림 원문은 기기에 따로 저장하지 않는다.

## 준비

- JDK 17 이상, Gradle 8.11.1, Android SDK 플랫폼 36, 빌드 도구 35.0.0
- `MainActivity.java`의 `APP_HOST`와 `AUTH_HOST`를 내 웹 주소와 Supabase 주소로 바꾼다.

## 빌드

저장소 루트에서 실행한다. 웹이 오래된 앱에 업데이트를 안내하므로, 배포할 때 `lib/app-release.ts`의 `code`, `version`, `url`을 빌드한 앱에 맞춘다. Firebase 설정 없이 빌드한 카드 알림 앱의 버전 코드는 6이다.

```powershell
gradle -p android :app:assembleBasicDebug       # 웹만 여는 버전
gradle -p android :app:assembleCardAlertsDebug  # 카드 알림을 읽는 버전
```

앱 푸시 알림을 쓰려면 Firebase에 `app.boomdda.android`를 등록하고 `google-services.json`을 `android/app/`에 둔다. 서버에는 발송용 서비스 계정 JSON을 `FCM_SERVICE_ACCOUNT_JSON`으로 넣는다. 두 값과 서명 키는 저장소에 올리지 않는다.
