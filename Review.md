# AIFFEL Campus Agent Code Review Templete
- 개발자 : 최호수
- 리뷰어 : 김경진

# ART(Agent Review Template)
[x]  **1. 원하는 기능이 의도한 대로 동작하나요?**
- 요청(프롬프트)한 기능이 정상적으로 구현되었는지?
  - 돌멩이가 하늘에서 낙하하며, 플레이어가 양동이를 좌우로 이동해 받는 핵심 기능이 정상 동작합니다.
  - 10단계(10~100점) 크기별 돌멩이, 하트 3개(놓칠 때마다 0.5 감소), 날개 아이템(이동속도 +10%), 점수 저장(localStorage), 일시정지, 소리 켜기/끄기 모두 의도한 대로 동작합니다.
  - 테두리 튕김(최대 2회), 최고 기록 갱신 알림, HUD 상태 색 변화(안전/주의/위험/위독) 도 정상 작동합니다.

- 실제 실행 화면/결과물을 캡처하여 근거로 첨부

  **시작 화면** — 타이틀, 조작 안내, 점수표 표시 확인

  ![시작 화면](Review_fig/fig1_start_screen.jpg)

  **게임 플레이 중** — 돌멩이 낙하, 캐릭터·양동이 렌더링, HUD 점수/하트 갱신 확인

  ![플레이 화면](Review_fig/fig2_gameplay.jpg)

  **하트 감소(경고 상태)** — 돌멩이를 놓칠 때 하트 0.5 감소, HUD 색상이 노란색(주의)으로 변경 확인

  ![경고 상태](Review_fig/fig3_gameplay_warning.jpg)

  **게임 종료** — 하트 소진 시 "게임 종료" 오버레이, 최종 점수·최고 기록 갱신, 다시하기 버튼 확인

  ![게임 오버](Review_fig/fig4_gameover.jpg)

[x]  **2. 보안 검토를 수행했나요?**
- API 키, 비밀번호 등 민감 정보가 코드에 하드코딩되지 않았는지
  - 외부 API 없이 순수 vanilla JS로 구현되어 있으며, API 키나 비밀번호 하드코딩이 없습니다.
  - localStorage에는 `rockCatchBest`(최고 점수), `rockCatchMuted`(음소거 여부)만 저장하며, 개인 식별 정보는 없습니다.
- 사용자 입력값 검증 등 기본 보안 사항 확인
  - 조이스틱 입력값에 `Math.max(-1, Math.min(1, ...))` 클램핑이 적용되어 있습니다.
  - 양동이 위치에 화면 경계 클램핑이 적용되어 화면 밖 이탈을 방지합니다.
  - ⚠️ **주의**: `window.__game` 디버그 객체가 프로덕션 코드에 그대로 노출되어 있습니다(`script.js` 1126~1138행). 콘솔에서 점수, 하트, 아이템 상태, `spawnItem()` 등을 직접 조작할 수 있는 치트 경로가 됩니다.
- 외부 데이터/의존성 사용 시 출처와 위험 검토했는지
  - 외부 라이브러리 의존성이 전혀 없습니다. 사운드도 WebAudio API로 합성하며 외부 파일 없이 동작합니다.

[ ]  **3. 에러가 난 부분을 디버깅하여 "문제를 해결한 기록"을 남겼나요?**
- 에이전트가 만든 코드의 오류를 어떻게 발견하고 수정했는지
  - README.md 또는 별도 파일에 디버깅 과정, 오류 발견·수정 기록이 없습니다.
  - 코드 주석에 일부 설계 의도는 설명되어 있으나(`// 이미 종료됨` 등 try-catch 내 주석), 어떤 에러가 발생했는지 명시적 기록이 없습니다.
- 새로운 시도 및 추가 실험이 기록되어 있는지
  - README.md가 존재하지만 실행 방법, 개발 과정, 실험 내용 등 구체적 기록은 없습니다.



# 참고 링크 및 코드 개선

## 1. 리뷰 시 참고한 링크

| 링크 | 설명 |
|------|------|
| [MDN - Canvas API](https://developer.mozilla.org/ko/docs/Web/API/Canvas_API) | 게임 렌더링에 사용된 `CanvasRenderingContext2D` 메서드 레퍼런스 |
| [MDN - Web Audio API](https://developer.mozilla.org/ko/docs/Web/API/Web_Audio_API) | 외부 파일 없이 사운드를 합성하는 `AudioContext`, `OscillatorNode`, `BiquadFilterNode` 레퍼런스 |
| [MDN - requestAnimationFrame](https://developer.mozilla.org/ko/docs/Web/API/window/requestAnimationFrame) | 게임 루프 구현에 사용된 `requestAnimationFrame` 동작 원리 |
| [MDN - localStorage](https://developer.mozilla.org/ko/docs/Web/API/Window/localStorage) | 최고 점수·음소거 설정 저장에 사용된 `localStorage` 레퍼런스 |
| [HTML5 Game Devs Forum](https://www.html5gamedevs.com/) | Vanilla JS 2D 게임 구조 및 Canvas 최적화 관련 커뮤니티 |

## 2. 코드 개선 제안

### ① `window.__game` 디버그 객체 제거 (우선순위: 높음)

**위치**: `script.js` 1126~1138행

현재 콘솔에서 `__game.spawnItem()`, `__game.hearts = 0` 등으로 게임 상태를 직접 조작할 수 있습니다. 개발·디버깅 목적이라면 빌드 환경을 분리하거나, 배포 시에는 아래와 같이 제거를 권장합니다.

```js
// 삭제 권장 (또는 개발 환경에서만 활성화)
// window.__game = { ... }
```

### ② 낙하 간격 상수에 단위 주석 추가 (우선순위: 낮음)

**위치**: `script.js` 11행

`SPAWN_MIN`, `SPAWN_MAX`의 단위(초)가 명시되어 있지 않아 수정 시 혼란을 줄 수 있습니다.

```js
// 현재
const SPAWN_MIN = 1, SPAWN_MAX = 10;

// 개선
const SPAWN_MIN = 1;   // 낙하 간격 최솟값 (초)
const SPAWN_MAX = 10;  // 낙하 간격 최댓값 (초)
```

### ③ `fallTime` 물리 공식 출처 주석 추가 (우선순위: 낮음)

**위치**: `script.js` 364행

`y = m·(140t + 80t²)` 공식의 유도 과정이나 근거가 없어 나중에 파라미터를 조정할 때 어렵습니다. 공식의 의미를 주석으로 남기면 유지보수가 쉬워집니다.

```js
// 초기속도 140, 중력가속도 160(= 80*2)인 등가속도 운동: y = v0*t + (1/2)*a*t²
// m은 돌멩이별 속도 배율(1~2), D는 목표 거리
const fallTime = (m, D) => (-140 * m + Math.sqrt((140 * m) ** 2 + 320 * m * D)) / (160 * m);
```

### ④ 모바일 세로 화면 플레이 옵션 (우선순위: 중간)

현재 세로 화면에서는 "화면을 가로로 돌려주세요" 안내만 표시되고 게임이 차단됩니다. 세로 모드에서도 간소화된 레이아웃으로 플레이할 수 있도록 대안 레이아웃을 제공하면 접근성이 향상됩니다.

# 총평
