# CAU 리듬 배틀 (causchoolFNF)

교실을 무대로 한 4방향 리듬 배틀 웹게임 초안입니다. 상대가 먼저 멜로디를 부르면 플레이어가 화살표 키로 받아칩니다.
빌드 과정 없이 순수 HTML/CSS/JS(ES 모듈)로 만들었고, Firebase Hosting 무료(Spark) 플랜에 그대로 배포됩니다.

- 배포 주소(예정): https://causchoolfnf.web.app
- 음악, 효과음, 캐릭터는 모두 코드로 직접 만들어서 외부 에셋이나 저작권 걱정이 없습니다.

## 리듬 정확도를 위한 설계

| 항목 | 방식 |
| --- | --- |
| 시계 | `AudioContext` 시계를 기준으로 하고, `getOutputTimestamp()`로 출력 지연까지 보정합니다. 화면 프레임 타이머를 쓰지 않습니다. |
| 음 예약 | 25ms마다 0.2초 앞 구간의 음을 미리 예약합니다(lookahead scheduler). 프레임이 끊겨도 박자가 밀리지 않습니다. |
| 입력 판정 | 키를 누른 순간의 `event.timeStamp`를 오디오 시계로 변환해 판정합니다. 프레임 단위가 아니라 실제 입력 시각을 씁니다. |
| 노트와 음 일치 | 멜로디의 음 하나가 곧 노트 하나입니다. 노트를 치면 실제 소리와 겹치고, 놓치면 내 목소리가 끊깁니다. |
| 판정 범위 | 완벽 ±45ms · 좋아 ±90ms · 괜찮아 ±135ms · 아쉽다 ±170ms |
| 싱크 보정 | 메트로놈에 맞춰 탭하면 중앙값으로 오프셋을 자동 계산합니다. 블루투스 이어폰 지연 대응용입니다. |
| 피드백 | 판정마다 빠름/느림을 ms 단위로 보여주고, 타이밍 오차 막대를 표시합니다. |

## 폴더 구조

```
firebase.json            Hosting + Firestore 설정
.firebaserc              Firebase 프로젝트 ID (causchoolfnf)
firestore.rules          랭킹 보안 규칙 (읽기 공개, 형식 검증된 추가만 허용)
firestore.indexes.json   랭킹 조회용 복합 인덱스
public/
  index.html             화면(타이틀/곡 선택/설정/싱크 보정/결과)
  css/style.css
  js/main.js             화면 전환, 설정, 싱크 보정, 결과 처리
  js/game.js             시계 동기화, 판정, 렌더링
  js/songs.js            곡 정의 + 채보 자동 생성
  js/audio.js            Web Audio 합성 악기
  js/draw.js             무대/캐릭터 그리기
  js/leaderboard.js      Firestore 온라인 랭킹 + 로컬 최고 기록
```

## 로컬에서 실행

ES 모듈을 쓰기 때문에 파일을 더블클릭하면 실행되지 않고, 로컬 서버가 필요합니다.

```bash
cd public && python3 -m http.server 8000
```

그다음 http://localhost:8000 에 접속합니다. 로컬에서는 온라인 랭킹이 꺼지고 내 기록만 저장됩니다.

## Firebase 배포 (무료 Spark 플랜)

1. https://console.firebase.google.com 에서 프로젝트를 만들고 프로젝트 ID를 `causchoolfnf`로 지정합니다.
   - 주소는 `https://<프로젝트ID>.web.app` 형식이고 대소문자를 구분하지 않으므로, `causchoolFNF.web.app`과 같은 주소입니다.
   - ID가 이미 사용 중이면 다른 ID로 만들고 `.firebaserc`의 값도 바꿔야 합니다.
2. (온라인 랭킹을 쓰려면) 콘솔 → Firestore Database → 데이터베이스 만들기 (프로덕션 모드)
3. Firebase CLI를 설치하고 배포합니다.

```bash
npm install -g firebase-tools
```

```bash
firebase login
```

```bash
firebase deploy
```

Firestore를 아직 만들지 않았다면 Hosting만 먼저 배포할 수 있습니다.

```bash
firebase deploy --only hosting
```

Firebase Hosting은 `/__/firebase/init.json`으로 프로젝트 설정을 자동 제공하기 때문에, API 키를 코드에 직접 넣을 필요가 없습니다.

## 다음 단계 아이디어

- 직접 그린 캐릭터 스프라이트와 녹음한 음원(mp3/ogg)으로 교체 (`draw.js`, `songs.js`)
- 직접 만든 채보 파일(JSON) 불러오기와 채보 에디터
- 스토리 모드 (1~3교시 연속 플레이)
- 랭킹 부정 방지 (Firebase App Check, Cloud Functions 검증. 단, Functions는 유료 Blaze 플랜 필요)
