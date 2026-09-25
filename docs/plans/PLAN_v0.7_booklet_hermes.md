# v0.7 책자·Hermes 연결 구현 계획

작성일: 2026-09-25 · 상태: 7단계 완료, 마스터 콘텐츠 승인 대기 · 설계: [시스템 설계 v0.7](../system-design-v0.7.md) · 진행 기록: 10장

## 1. 목적과 범위

이 계획은 시스템 설계 v0.7을 7단계로 구현한다. 단계 구성은 설계 15장의 제안을 따른다. 각 단계는 테스트를 먼저 작성하고, 2장의 품질 게이트를 통과한 뒤 다음 단계로 넘어간다.

| 구분 | 내용 |
|---|---|
| 이 저장소에서 구현 | 마스터 콘텐츠 구조화, 책자·카탈로그·장면 데모 생성, Orchard 분석 순서 변경, MCP 서버와 Skills 8개, 검토 기록과 성과 집계, 통합 검증 |
| 이 저장소 밖의 작업 | StoreManager 저장소의 중립 데모 데이터와 화면 재캡처(설계 7.3), 운영 Mac의 Hermes 프로필 변경, 실제 발송, 법률 검토 |
| 기존 흐름 | v0.6의 `category-v1` 형식과 작업 계약 2는 그대로 둔다. v0.7 흐름은 새 형식 `booklet-v1`과 작업 계약 3으로 추가한다. |

기존 형식을 남기는 이유는 운영 Mac의 캠페인 설정과 DB에 남은 작업을 깨지 않기 위해서다. 운영 설정에서 `releases.proposal_format`을 `booklet-v1`로 바꾸면 그 뒤에 만든 배치부터 v0.7 흐름으로 실행한다.

## 2. 진행 원칙과 품질 게이트

1. 단계마다 새 테스트를 먼저 작성하고, 구현 전에 실패하는지 확인한다.
2. 품질 게이트는 다섯 가지다. 새 테스트가 통과해야 한다. 전체 단위 테스트에서 새 실패가 없어야 한다(3장의 기존 실패 5개 파일은 제외). `scripts/check.mjs`의 구문 검사가 통과해야 한다. 단계별 완료 기준을 확인해야 한다. 마지막으로 10장 진행 기록을 갱신한 뒤 커밋한다.
3. 마스터 콘텐츠는 사용자가 승인한다. 구현 중에 새로 쓰는 마스터 콘텐츠(카드별 책자 문구, 데모 화면)는 모두 `draft` 상태로 둔다. `draft` 항목은 fixture 모드에서만 쓰고, dry_run과 live 모드는 승인된 항목만 쓴다. 이 규칙은 코드가 강제한다.
4. 원본 Orchard Harness(`references/orchard-proposal-harness/`)는 수정하지 않는다. 필요한 함수는 가져와 쓰고, 동작을 바꿔야 하는 부분은 이 저장소의 모듈에서 감싼다.
5. 실행 환경은 `.node-version`의 Node 24.21.0이다.

## 3. 시작 전 확인한 저장소 상태

2026-09-25에 커밋 `68d2ae4`에서 `npm ci --ignore-scripts` 후 단위 테스트를 실행했다. 143건 중 138건이 통과했고 5개 파일이 실패했다.

| 실패 파일 | 원인 |
|---|---|
| `tests/deployment-db.test.mjs`, `tests/feedback-input.test.mjs`, `tests/monthly-research.test.mjs`, `tests/orchard-pipeline.test.mjs`, `tests/runtime.test.mjs` | `packages/runtime/bootstrap.mjs`, `packages/runtime/deployment-db.mjs` 모듈이 저장소에 없다. |

`.gitignore`의 `runtime/` 규칙이 루트의 실행 상태 폴더뿐 아니라 `packages/runtime/`까지 제외했다. 두 모듈은 Git 기록에 한 번도 들어가지 않았다. `scripts/cli.mjs`, `scripts/mac/cli.mjs`, `apps/portal/entry.mjs`도 이 모듈을 가져오므로 새로 복제한 Mac 설치본에서도 같은 오류가 난다.

이 작업 환경의 Chromium은 Playwright 1.63이 기대하는 빌드(1243)가 아니라 1194다. 브라우저를 쓰는 테스트는 `CAL_BROWSER_EXECUTABLE`과 `BROWSER_EXECUTABLE`에 설치된 실행 파일(`/opt/pw-browsers/chromium`)을 지정해 실행한다. 이렇게 지정하면 원본 Orchard Harness 테스트 13건도 모두 통과한다.

이 계획의 첫 커밋(`5b04489`)에서 규칙을 `/runtime/`으로 고쳤다. 모듈 원본은 사용자 작업 환경에만 있으므로 사용자가 `packages/runtime/`을 커밋해야 한다. 그 전까지 새 테스트는 `packages/runtime`에 의존하지 않고, 서비스를 `openDatabase`, `migrate`, `createService`로 직접 만든다. 4단계의 MCP 서버 진입점은 운영 구성을 위해 `createServiceFromEnv`를 쓰므로, 이 작업 환경에서는 진입점 실행을 검증하지 못한다. 진입점 아래의 프로토콜과 도구는 테스트로 검증한다.

## 4. 사용자 결정 전까지 쓰는 기본값

설계 14장의 남은 결정은 코드가 아니라 마스터 콘텐츠나 캠페인 설정의 값으로 둔다. 사용자가 결정하면 값만 바꾸고 코드는 바꾸지 않는다.

| 결정 | 구현 기본값 | 바꾸는 위치 |
|---|---|---|
| 1. 경계 사례 5개 | 헌장 8장의 검토 권장 결정을 `recommended`로 기록하고 상태는 `draft`로 둔다. 판매 자료에 쓰지 않는다는 권장 결정 2건(승인 후 공급사 발주 전송, 급여 금액 계산)은 보류 표현 목록으로 만들어 생성 단계에서 차단한다. | `master/concept-charter.yaml` |
| 2. 개발 예정 기능 11개 | 11개 모두 `draft`. 운영 모드에서는 승인된 기능만 카드와 책자에 쓸 수 있다. | `master/feature-ledger.yaml` |
| 3. 카드 9장과 후보 2장 | 카드 9장은 `draft`. 후보 2장은 카드로 만들지 않고 `candidates` 목록에만 기록한다. | `master/solution-cards/cafe_restaurant.yaml` |
| 4. 저장소 분석 방식 | 커밋별 재사용. 캠페인 설정 `orchard.repository_analysis`의 기본값은 `per_commit`이고, `per_customer`로 바꾸면 고객마다 다시 분석한다. | 캠페인 설정 |
| 5. 중립 화면 재캡처 일정 | 재캡처 전에는 책자와 데모의 모든 화면을 디자인 체계로 만든 예시 화면으로 만든다. 화면 자산 등록부는 비워 둔다. | `master/screen-assets.yaml` |
| 6. 가맹본부용 제품명 표기 | 역할별 `product_name` 값으로 분리한다. 기본값은 세 역할 모두 '내 가게 매니저'다. | `master/concept-charter.yaml` |

구현 중 설계와 마스터 콘텐츠가 맞지 않는 곳을 1건 확인했다. 설계 7.3은 데모를 3~4단계로 정했지만, 카드 B3의 데모 장면은 5단계다(기준 배포, 매장 수신, 사진 등록, 다른 사진 표시, 점주 연락). 카드 문장은 사용자 승인 대상이므로 고치지 않는다. 스키마는 3~5단계를 허용하고, 이 차이를 사용자 확인 사항으로 남긴다.

7단계에서 사용자 확인 사항을 1건 더 찾았다. 카드 6장(A2, A3, B1, C1~C3)의 2쪽 문구에는 사실 개인화 칸이 없어서, Hermes가 근거 있는 장면 조정을 넣어야 6단계의 검토 기준(2쪽 고객 사실)을 맞춘다. 카드별 책자 문구에 개인화 칸을 더할지는 사용자가 정한다(10.7).

## 5. 실행 모델

### 5.1 작업 계약 3의 단계

`booklet-v1` 배치의 업체는 아래 순서로 진행한다. 순서는 설계 6.1의 10단계와 같고, render와 review 사이의 반복은 별도 작업으로 나눴다.

| 순서 | 작업 단계 | 실행 주체 | 단계를 완료하는 도구·함수 | 다음 단계 |
|---|---|---|---|---|
| 1 | enrich | 워커 | 기존 공식 사이트 수집 | research |
| 2 | research | Hermes `prospect-research`, `brand-kit` | `cal_record_facts` (`final: true`) | classify |
| 3 | classify | Hermes `opportunity-match`, 판정은 앱 규칙 | `cal_classify` | orchard_analysis |
| 4 | orchard_analysis | Hermes `booklet-build`, 실행은 앱의 Orchard | `cal_run_orchard` | booklet_write |
| 5 | booklet_write | Hermes `booklet-build` | `cal_save_booklet_ir` | render |
| 6 | render | Hermes `booklet-build`, 렌더링은 앱 | `cal_render_booklet` | review. 레이아웃 문제가 있으면 booklet_write |
| 7 | review | Hermes `booklet-review` | `cal_record_review` | 통과하면 outreach, 수정 지시면 booklet_write, 한도를 넘으면 검토 대기 |
| 8 | outreach | Hermes `outreach-plan` | `cal_save_email_draft` 후 `cal_mark_ready` | publish |
| 9 | publish | 워커 | 기존 게시 | outbox |
| 10 | outbox | 워커 | 기존 Outbox와 초기 교정 대기(6단계) | 발송 |

Hermes 단계의 작업은 `jobs.executor='hermes'`로 저장하고, 워커는 이 작업을 가져가지 않는다. fixture 모드에서는 워커가 모든 단계를 실행한다. 이때 Hermes 단계는 Skill 동작을 흉내 내는 fixture 실행기가 맡고, fixture 실행기는 MCP 도구와 같은 준비 서비스 함수(`packages/prep/`)를 호출한다. 이렇게 하면 fixture 통합 테스트가 MCP 도구의 검사 규칙을 그대로 거친다.

### 5.2 처리권

`cal_next_work`는 단계와 개수를 받아 작업을 임대하고 무작위 처리권 ID를 발급한다. 처리권 ID는 작업의 소유자 값으로 저장한다. 모든 쓰기 도구는 처리권 ID로 작업을 찾고 상태, 임대 만료 시각, fence를 확인한 뒤 실행한다. 확인에 실패하면 도구 실행을 거부한다.

단계를 완료한 도구는 다음 단계도 Hermes 단계이면 같은 호출자에게 새 처리권을 발급해 결과에 넣는다. 한 번의 Skill 실행이 업체 하나를 조사부터 발송 준비까지 이어서 처리할 수 있다. 임대가 만료된 작업은 기존 대조 작업이 재시도 대기로 돌리고, 다른 실행이 다시 가져갈 수 있다.

### 5.3 버전 충돌

책자 IR은 저장할 때마다 버전이 1씩 오른다. `cal_render_booklet`은 최신 버전을 렌더링하고, `cal_record_review`는 검토한 렌더링 버전을 받아야 한다. 저장된 최신 버전과 다르면 기록을 거부한다. `cal_mark_ready`는 통과한 검토, 렌더링한 PDF의 해시, 메일 초안이 같은 버전을 가리키는지 확인한다.

### 5.4 예산

Hermes에는 금액 상한 기능이 없다(설계 8.3). 앱은 Hermes 단계의 처리권을 발급할 때 `budgets.hermes_stage_reservation`을 업체, 배치, 월 범위에 예약한다. `cal_run_orchard`는 기존 `budgets.max_harness_customer_reservation`을 예약한다. Hermes 사용량은 앱이 알 수 없으므로 처리권 예약은 정산하지 않고 유지한다. 수정 반복과 재렌더링은 새 작업이므로 예약이 누적된다. 한도를 넘으면 처리권 발급이나 도구 실행을 거부한다. 설계 9장의 렌더링, 검토 예산 예약은 이 처리권 예약으로 구현한다.

## 6. 단계별 계획

### 6.1 1단계: 마스터 콘텐츠 구조화

목표: 마스터 콘텐츠의 원본을 YAML로 옮기고, 앱이 스키마와 참조를 검사한다. 사용자 검토용 Markdown은 YAML에서 생성한다(설계 5.1).

| 산출물 | 내용 |
|---|---|
| `master/concept-charter.yaml` | 정의, 핵심 흐름, 승인 범위 T0~T2, 역할, 판단 기준 5가지, 컨셉 밖 유형, 경계 사례, 표현 규칙, 금지 표현 목록, 승인한 값 |
| `master/feature-ledger.yaml` | 상태 정의, 기능(ID, 이름, 장면, 사용자, 상태, 근거 또는 확장 기반, 화면, 조건과 제한, 승인 상태), 컨셉 밖 기능 |
| `master/segments.yaml` | 업종, 세부 업종 허용 목록(공정위 정보공개서 업종명 대응), 역할, 규모 구간, 사실 종류 |
| `master/solution-cards/cafe_restaurant.yaml` | 카드 9장의 모든 필드, 개인화 칸 선언과 대체 문구, 세부 업종 변형, 후보 카드 |
| `master/pilot-offer.yaml` | 파일럿 범위(가맹본부 3곳, 독립 점주 1곳), 준비 2주와 운영 6주, 비용 조건, 결과 보고 방식 |
| `packages/master/` | YAML 로드, 스키마 검사, 교차 검사, 승인 필터, 내용 해시, 검토 문서 생성, 기존 제품 릴리스 형식으로 변환 |
| `scripts/master.mjs` | `check`, `docs`, `docs --check` 명령 |
| `docs/master/*.md` | YAML에서 생성한 검토 문서로 교체 |
| 의존성 | `yaml@2.9.1`(ISC, 하위 의존성 없음) |

마스터 콘텐츠를 기존 제품 릴리스 형식으로 바꾸는 이유는 배치 생성, 버전 고정, 자료 포인터를 그대로 쓰기 위해서다. 변환한 릴리스의 기능 목록은 기능 대장에서, 시나리오 목록은 카드에서 만들고, 내용 해시를 릴리스 ID에 넣는다.

먼저 작성할 테스트(`tests/master.test.mjs`):

- 저장소의 마스터 콘텐츠가 스키마와 교차 검사를 통과한다.
- 카드의 기능 ID가 기능 대장에 있고 '컨셉 밖'이 아니다.
- 세 역할마다 세 영역의 카드가 있다.
- 장면 문장의 개인화 칸이 모두 선언되어 있고 대체 문구가 있다.
- 금지 표현이 카드 문장에 없다.
- 중복 ID, 모르는 기능, 컨셉 밖 기능, 모르는 역할과 규모 구간을 거부한다.
- 운영 모드 필터는 승인되지 않은 항목을 제외하고, 쓸 수 있는 카드가 없으면 오류를 낸다.
- 생성한 검토 문서가 YAML과 일치한다.
- 변환한 릴리스로 fixture 배치를 만들 수 있다.

완료 기준: 현재 Markdown 초안의 기능 ID, 카드 ID, 표 행 수, 숫자 표현이 YAML과 생성 문서에서 빠지지 않았는지 비교해 확인한다.

### 6.2 2단계: 책자 IR, 결정적 검사, 렌더러, 카탈로그

목표: 설계 7.1의 6쪽 책자를 IR로 정의하고, 저장 전 검사와 렌더링 후 레이아웃 검사를 앱이 실행한다. 카탈로그는 기능 대장에서 역할별로 만든다(설계 7.2).

| 산출물 | 내용 |
|---|---|
| `packages/booklet/ir.mjs` | IR 스키마 `booklet-ir/v1`. 쪽별 원형 6개와 예시 영역 표시 |
| `packages/booklet/checks.mjs` | 설계 9장 검사: 컨셉(기능 ID, 컨셉 밖 차단), 금지 표현(헌장 목록, 경쟁사명 목록, 가격과 성과 수치, 제공 상태 문구), 숫자 출처 3가지, 예시 화면 익명 표기, 가상 업체 표시, 세그먼트별 허용 카드, 잠금 필드 |
| `packages/booklet/compose.mjs` | 카드 문장, 개인화 칸, 파일럿 조건으로 IR 초안을 만든다. 같은 입력이면 같은 IR을 만든다. |
| `packages/booklet/render.mjs` | 시안 렌더러를 패키지로 옮긴다. 6쪽 PNG, PDF, 레이아웃 검사 결과를 반환하고, 문제가 있으면 오류로 끝내지 않고 수정 지시로 돌려준다. |
| `packages/booklet/catalogue.mjs` | 역할별 10쪽 카탈로그. 제공 상태표는 9쪽에만 둔다. 기능 대장 버전이 같으면 캐시를 재사용한다. |
| 카드별 책자 문구 | 카드 YAML에 `booklet` 블록(표지, 장면, 달라지는 업무, 확인할 결과, 보조 카드 요약, 운영 흐름 행)을 추가한다. B1, B2, B3는 시각 시안의 검토 반영 문구를 옮기고, 나머지 6장은 카드 본문으로 새로 쓴 `draft`다. |
| 글꼴 | Pretendard 가변 글꼴(npm `pretendard@1.3.9`의 woff2 1개, OFL-1.1)을 라이선스와 함께 `assets/fonts/`에 넣는다. 레이아웃 검사 결과가 글꼴 너비에 따라 달라지므로 개발 환경과 운영 Mac이 같은 글꼴을 써야 한다. |

잠금 필드 규칙: 해결책 카드 문서는 '고객별 단계는 카드의 문장을 새로 만들지 않고 개인화 칸만 채운다'고 정했다. 앱은 Hermes가 저장한 IR을 같은 입력으로 조합한 기준 IR과 비교한다. 바뀐 경로가 허용 목록(제목 줄바꿈, 근거가 있는 장면 조정 문장, 근거가 있는 개인화 값, 예시 영역의 가상 데이터)에 없으면 저장을 거부한다. 카드 문장 자체의 문제는 2회 반복 후 검토 대기로 넘어가고 사용자가 카드를 고친다(설계 6.4).

먼저 작성할 테스트(`tests/booklet.test.mjs`):

- 검사 규칙마다 통과 사례와 거부 사례
- 시안의 가상 고객사(소담커피, 대표 카드 B3)를 조합한 IR이 검사를 통과한다.
- 잠금 필드를 바꾼 IR을 거부한다.
- 렌더링 결과가 6쪽 PNG와 6쪽 PDF이고 레이아웃 문제가 없다.
- 넘치는 제목을 수정 지시로 반환한다.
- 카탈로그가 10쪽이고 제공 상태표가 9쪽에만 있으며 캐시를 재사용한다.

완료 기준: 카드 9장을 각각 대표 카드로 삼은 가상 고객사 표본 책자가 검사와 레이아웃 검사를 통과한다. 표본 PNG를 `output/pdf/booklet-v0.7-samples/`에 남겨 사용자 검토 자료로 쓴다.

### 6.3 3단계: 고객별 Orchard 분석과 단계 순서

목표: Orchard를 조사 직후로 옮기고 결과를 책자 계획으로 쓴다(설계 6장). 저장소 근거는 승인 커밋마다 한 번 분석한다.

| 산출물 | 내용 |
|---|---|
| `packages/orchard/repository.mjs` | 승인 커밋 SHA를 지정해 가져온다(`git fetch --depth=1 <url> <sha>`). 원본의 `scanRepository`, `batches`, `evidenceSchema`, `verifyEvidence`, `readSelectedSources`로 근거를 만들고, `orchard-cache/<commit>/`에 저장해 재사용한다. 가져온 커밋이 기능 대장의 근거 커밋과 다르면 중단한다. |
| `packages/orchard/plan.mjs` | `booklet_plan` JSON 스키마(설계 6.3)와 검증: 허용 카드, 보조 카드 영역, 개인화 값의 근거, 근거 ID, 세그먼트 대조 |
| `packages/orchard/index.mjs` | 고객 사이트 수집(원본 `collectWebsite`), 커밋 근거 재사용, 계획 호출, 체크포인트. 호출 결과가 불확실하면 기존 규칙(`ORCHARD_CALL_UNRESOLVED`)대로 다시 호출하지 않는다. |
| `packages/prep/classify.mjs` | 역할(정보공개서 등록, 가맹점 사실, 독립 점주), 규모 구간(운영 매장 수), 세부 업종(Hermes 제안을 허용 목록과 대조) |
| `packages/prep/service.mjs` | 준비 서비스: 처리권, 단계 함수. MCP 도구와 fixture 실행기가 같이 쓴다. |
| `packages/core/engine.mjs`, `store.mjs` | 작업 계약 3, 실행 주체, 다음 단계 규칙. 메일 첫 문장은 통과한 책자의 `email_hook`에서 가져온다. |
| `db/migrations/004_booklet_pipeline.sql` | 7장 |

원본의 근거 수집 지시문은 원본 모듈이 내보내지 않는다. 같은 문장을 새 모듈에 두고, 원본 파일에 같은 문장이 있는지 테스트로 확인해 두 문장이 어긋나지 않게 한다. 커밋 근거를 고객 사이에 재사용하려면 파일 선택 단계에 고객 자료를 넣지 않아야 한다. 그래서 커밋별 재사용 설정에서는 기능 대장을 기준으로 파일을 고르고, 고객별 재분석 설정에서는 원본처럼 고객 페이지를 함께 넣는다.

먼저 작성할 테스트(`tests/orchard-booklet.test.mjs`, `tests/prep.test.mjs`):

- 로컬 Git 저장소로 커밋 고정 가져오기를 확인하고, 다른 커밋이면 `ORCHARD_REPOSITORY_CHANGED`로 중단한다.
- 두 번째 고객은 저장소 AI 호출 없이 캐시를 재사용하고, 사이트 수집과 계획 호출은 다시 실행한다.
- `per_customer` 설정이면 저장소를 다시 분석한다.
- `booklet_plan` 거부 사례: 허용 밖 카드, 같은 영역 보조 카드, 근거 없는 개인화 값, 모르는 근거 ID
- 세그먼트가 다르면 검토 대기로 보낸다.
- 중단된 호출은 다시 호출하지 않는다.
- 분류 규칙: 정보공개서 등록, 가맹점, 독립 점주, 규모 구간 경계값(4, 5, 19, 20, 49, 50, 149, 150, 299, 300), 확인 불가 U
- 작업 계약 3의 단계 순서, 워커가 Hermes 단계를 가져가지 않는 것

### 6.4 4단계: MCP 서버와 Skills

목표: 설계 8장의 MCP 도구 13개와 Skills 8개를 만든다.

| 산출물 | 내용 |
|---|---|
| `packages/mcp/protocol.mjs` | stdio JSON-RPC 2.0. `initialize`(프로토콜 버전 협상), `ping`, `tools/list`, `tools/call`만 처리한다. 도구 기능만 선언하고 sampling, resources, prompts는 선언하지 않는다. |
| `packages/mcp/tools.mjs` | 도구 13개의 입력 스키마와 처리 함수. 처리 함수는 준비 서비스를 호출한다. 도구 실행 오류는 `isError` 결과로 돌려준다. |
| `scripts/mcp-server.mjs` | 진입점. 운영 구성은 `createServiceFromEnv`를 쓴다(3장). |
| `integrations/hermes/skills/<이름>/SKILL.md` | 8개 Skill. 목적, 입력, 사용하는 도구, 순서, 출력, 근거 규칙, 보류 처리, 비용과 작업 한도, 검토 기준, 예시를 담는다(파이프라인 설계 13.3). |
| `integrations/hermes/sync.mjs` | Skills 설치, MCP 서버 설정 검사, 에이전트 cron 등록(`--skill`). Hermes 설정 파일은 직접 고치지 않는다. 설정이 없거나 다르면 붙여 넣을 설정 블록을 보여 주고 중단한다. |

Hermes 공식 문서(2026-09-25 확인)에 따르면 MCP 서버는 `mcp_servers.<이름>`에 `command`, `args`, `env`, `tools.include`, `sampling.enabled`로 설정하고, 도구 이름은 `mcp_<서버>_<도구>` 형식으로 노출된다. 에이전트 cron은 `hermes cron create <일정> <지시문> --skill <이름>`으로 만든다. 도구 호출 승인 절차는 없으므로 발송, 한도 변경, 연락 중지 해제, 마스터 콘텐츠 수정은 도구로 노출하지 않는다(설계 8.1).

먼저 작성할 테스트(`tests/mcp.test.mjs`):

- 초기화와 버전 협상, 도구 목록 13개, 금지 기능 도구가 없음
- 입력 스키마 위반, 처리권 위조, 임대 만료, fence 변경을 거부한다.
- 예산을 넘으면 거부한다.
- 도구 호출만으로 한 업체를 research부터 `cal_mark_ready`까지 진행한다.
- 개선 제안은 제안함에만 기록한다.
- Skills 문서의 frontmatter, 참조하는 도구 이름, 금지 도구 언급 여부
- cron 등록 인자

### 6.5 5단계: 장면 데모와 화면 자산

목표: 카드의 데모 장면으로 3~5단계 클릭형 데모를 만든다(설계 7.3). 중립 재캡처 전에는 예시 화면만 쓴다.

| 산출물 | 내용 |
|---|---|
| 카드 YAML의 `demo` 블록 | 단계별 예시 화면(제목, 목록, 상태, 다음 행동, 버튼) |
| `master/screen-assets.yaml` | 재캡처 등록부. 중립 브랜드 확인과 캡처 커밋이 없는 화면은 등록할 수 없다. 처음에는 비어 있다. |
| `packages/booklet/demo.mjs` | 장면 데모 HTML. 첫 화면에 '가상 체험'을 표시하고, 고객사 이름만 개인화 칸으로 넣는다. |
| 포털 경로와 책자 링크 | `/p/<token>/demo`, 책자 6쪽의 데모 링크 |

먼저 작성할 테스트: 단계 수, 첫 화면 표시, 예시 화면 표시, 고객 운영 데이터가 없음, 등록부 규칙, 브라우저에서 단계 이동과 처음으로 돌아가기.

### 6.6 6단계: 품질 검토와 성과 측정

목표: 3개 관점과 이미지 검토의 기록 계약, 반복 한도, 초기 교정 기간, 카드와 세그먼트 단위 성과 집계, 개선 제안함을 만든다(설계 10장, 11장).

| 산출물 | 내용 |
|---|---|
| 검토 기록 규칙 | 관점별 판단(업종, 컨셉, 고객, 이미지)과 수정 지시. 앱이 확인할 수 있는 기준(2쪽에 고객사 사실 1개 이상, 6쪽 자주 받는 질문 4개 주제)은 코드로 검사한다. 2회 반복 후에도 불통과면 검토 대기로 보낸다. |
| 초기 교정 기간 | 캠페인 설정 `delivery.initial_user_check_sends`(첫 캠페인 10). 이 건수에 이를 때까지 메일은 사용자 확인 대기 상태로 만든다. 명령 `calibration-list`, `calibration-approve`, `calibration-reject`를 추가한다. |
| `packages/core/metrics.mjs` | 대표 카드와 세그먼트 단위의 발송 수, 데모 방문, 회신, 시연 요청, 파일럿 합의. 제안한 개발 예정 기능별 관심 회신 수 |
| 결과 상태 | `outcome` 명령에 `pilot_agreed`를 추가한다. |
| 개선 제안함 | `cal_propose_improvement`가 기록한다. 마스터 콘텐츠는 바꾸지 않는다. |

먼저 작성할 테스트: 반복 한도, 처음 10건 대기와 11번째 정상 대기열, 확인 후 발송 대기로 이동, 거절 시 취소, 집계 값, 개발 예정 기능별 관심 회신 수.

### 6.7 7단계: 통합 검증

목표: 가상 카페 가맹본부 한 곳으로 v0.7 전체 흐름을 fixture 모드에서 검증하고 기록한다.

| 산출물 | 내용 |
|---|---|
| `tests/booklet-flow.test.mjs` | enrich부터 발송까지. MCP 도구 호출 경로를 포함한다. |
| `docs/implementation-verification-v0.7.md` | 실행 명령, 결과, 이 환경에서 검증하지 못한 항목 |
| 문서 갱신 | README, `docs/runbooks/agentic-workflow.ko.md`, `docs/runbooks/mac-mini.md` |
| `release.contract.json` | 작업 계약 3, DB 스키마 5(6단계의 005 마이그레이션 포함), 템플릿 버전 |

완료 기준: 실제 Hermes, OpenAI, 메일 호출 없이 전체 단계와 거부 사례가 통과한다. 운영 Mac에서 확인할 항목을 목록으로 남긴다.

## 7. 데이터 변경

`db/migrations/004_booklet_pipeline.sql`은 기존 테이블을 고치지 않고 추가만 한다.

| 변경 | 용도 |
|---|---|
| `jobs.executor` (`worker` 기본값) | Hermes 단계 작업 구분 |
| `members.segment`, `members.booklet_plan`, `members.email_draft` | 분류 결과, Orchard 계획, 메일 초안 |
| `booklet_versions(member_id, version, ir, ir_hash, checks, render, created_at)` | 책자 IR 버전과 렌더링 결과 |
| `booklet_reviews(member_id, iteration, booklet_version, lenses, verdict, created_at)` | 관점별 검토 기록 |
| `improvement_proposals(id, campaign_id, source, card_id, segment, proposal, evidence, status, created_at)` | 개선 제안함 |
| `calibration_checks(message_id, campaign_id, decision, actor, note, created_at, decided_at)` | 초기 사용자 확인의 결정 기록. 6단계에서 `db/migrations/005_calibration.sql`로 더했다(10.6). |

메일과 업체의 사용자 확인 대기(`awaiting_user_check`)와 결과 상태 `pilot_agreed`는 기존 텍스트 열의 새 값이다.

## 8. 운영 절차 변경

| 항목 | 변경 |
|---|---|
| 캠페인 설정 | `releases.proposal_format: booklet-v1`, `agents.executor: hermes_mcp`, `budgets.hermes_stage_reservation`, `orchard.repository_analysis`, `delivery.initial_user_check_sends`, `master.directory` |
| Hermes 프로필 | 영업 전용 프로필, cron 도구 설정(웹, 브라우저, 이미지 분석, 하위 작업 위임, CAL MCP만), `mcp_servers.cal` 설정 블록, Skills 8개, 에이전트 cron |
| 운영 Mac 확인 | 설치된 Hermes 버전의 MCP, cron `--skill`, Skills 동작. 프로필 도구 설정. OpenAI 모델의 JSON 스키마 출력 지원 |

## 9. 위험과 대응

| 위험 | 대응 |
|---|---|
| `packages/runtime/` 모듈이 저장소에 없다. | 사용자가 커밋할 때까지 새 테스트와 모듈은 이 모듈에 의존하지 않는다(3장). |
| 카드 6장의 책자 문구와 데모 화면은 새 초안이다. | `draft` 상태로 두고 fixture에서만 쓴다. 표본 책자를 검토 자료로 남긴다. |
| Hermes MCP 동작은 공식 문서 기준이다. | 앱 쪽 프로토콜은 테스트로 검증하고, 운영 Mac 확인 항목에 넣는다. |
| 잠금 필드 때문에 Hermes가 고칠 수 있는 범위가 좁다. | 카드 문장 문제는 2회 반복 후 검토 대기로 사용자에게 넘긴다. 설계 6.4와 같다. |
| 글꼴이 다르면 레이아웃 검사 결과가 달라진다. | Pretendard 파일을 저장소에 넣고 렌더링 결과에 사용한 글꼴을 기록한다. |
| 원본 Orchard 지시문과 새 모듈의 복사본이 어긋날 수 있다. | 원본 파일에 같은 문장이 있는지 테스트로 확인한다. |

## 10. 진행 기록

| 단계 | 상태 | 커밋 | 검증 |
|---|---|---|---|
| 준비: `.gitignore` 수정 | 완료 | `5b04489` | `packages/runtime/`이 더 이상 제외되지 않음 |
| 1. 마스터 콘텐츠 구조화 | 완료 | `d4bb3c5` | `tests/master.test.mjs` 11건 통과. 전체 단위 테스트의 새 실패 0건. 기존 검토 문서 3개는 생성 문서에서 머리말 한 줄과 부록을 빼면 원본과 바이트 단위로 같다. |
| 2. 책자 IR, 검사, 렌더러, 카탈로그 | 완료 | `43e8e5a` | `tests/booklet.test.mjs` 12건과 `tests/master.test.mjs` 11건 통과. 전체 단위 테스트 179건 중 174건 통과(실패 5건은 3장의 기존 실패). 표본 책자 9부가 결정적 검사와 레이아웃 검사를 통과했다. |
| 3. 고객별 Orchard 분석과 단계 순서 | 완료 | `6e6bf3a` | `tests/orchard-booklet.test.mjs` 7건과 `tests/prep.test.mjs` 9건 통과. 전체 단위 테스트 195건 중 190건 통과(실패 5건은 3장의 기존 실패). |
| 4. MCP 서버와 Skills | 완료 | `3eac70f` | `tests/mcp.test.mjs` 8건 통과. 전체 단위 테스트 203건 중 198건 통과(실패 5건은 3장의 기존 실패). |
| 5. 장면 데모와 화면 자산 | 완료 | `6481b7c` | `tests/demo.test.mjs` 7건 통과. 전체 단위 테스트 210건 중 205건 통과(실패 5건은 3장의 기존 실패). 표본 9부의 장면 데모가 검사를 통과했다. |
| 6. 품질 검토와 성과 측정 | 완료 | `3b43b88` | `tests/review-metrics.test.mjs` 4건 통과. 전체 단위 테스트 214건 중 209건 통과(실패 5건은 3장의 기존 실패). |
| 7. 통합 검증 | 완료 | `1ebb3a3` | `tests/booklet-flow.test.mjs` 3건 통과. 전체 단위 테스트 217건 중 212건 통과(실패 5건은 3장의 기존 실패). 검증 기록은 [구현 검증](../implementation-verification-v0.7.md). |

### 10.1 1단계 기록

- 원본 Markdown 3개를 파싱해 YAML로 옮겼다. 문장은 손으로 다시 쓰지 않았고, 기능 ID, 카드 ID, 역할, 영역, 규모 구간, 승인 상태 같은 기계용 필드만 추가했다.
- 카드의 '연결 기능'은 기능 대장의 이름을 그대로 쓰지만 APR과 HQ는 짧은 이름('승인함', '본사 기준 배포')을 쓴다. 기능 대장에 `short_name`을 두고 생성 문서가 같은 표기를 만들게 했다.
- 새 파일 `segments.yaml`과 `pilot-offer.yaml`은 설계 5.2장, 1.1장, 업종 조사 문서에서 옮겼다. 파일럿 조건 가운데 범위, 기간, 비용은 사용자 결정이고, 합의 절차와 결과 보고 문구는 시각 시안의 검토 반영 문구에서 옮긴 기본값이다. 파일 전체는 `draft`로 두고 사용자 승인을 기다린다.
- 가맹점주 파일럿 범위는 설계에 정해지지 않았다. 가맹점주는 보통 매장 1~2개를 운영하므로 기본값을 1곳으로 두고, 사용자 결정 사항에 추가한다.
- 운영 모드(`dry_run`, `live`)는 현재 쓸 수 있는 카드가 없다. 헌장, 세그먼트 모델, 파일럿 조건, 카드와 카드가 쓰는 기능을 사용자가 승인해야 한다. `node scripts/master.mjs check`가 모드별로 쓸 수 있는 카드와 막힌 이유를 보여 준다.

### 10.2 2단계 기록

- 책자 문구는 카드 YAML의 `booklet` 블록 대신 `master/booklets/cafe_restaurant.yaml`에 따로 두었다. 카드 검토 문서는 카드 YAML에서 그대로 생성되고, 카드 승인(장면과 기능)과 책자 문구 승인(고객에게 보이는 문장)은 따로 검토하기 때문이다. 운영 모드에서는 카드와 책자 문구가 모두 승인되어야 그 카드를 대표 카드나 보조 카드로 쓴다.
- 여러 카드가 함께 쓰는 틀 문구는 `master/booklet-template.yaml`에 두었다. 쪽 제목, 독자 호칭, 4~6쪽 제목, 파일럿 단계, 자주 묻는 질문 주제, 발신자 자리표시, 카탈로그 문구, 디자인 토큰이 들어 있다. 이 파일도 `draft`이며 운영 모드는 승인된 틀만 쓴다.
- B3 전체 문구와 B1, B2의 보조 카드 문구는 시각 시안 v0.7의 검토 반영 문구를 옮겼다. 표본 B3는 시안과 같은 문장을 만든다. 나머지 대표 카드 문구 8장(A1~A3, B1, B2, C1~C3)은 카드 본문을 바탕으로 새로 쓴 초안이다. 사용자 검토 자료는 `output/pdf/booklet-v0.7-samples/`의 표본이다.
- IR 스키마, 쪽 원형, 조정 가능한 위치, 예시 영역은 `packages/booklet/ir.mjs`에 모았다. 예시 영역은 표지 도식, 3쪽 제품 화면, 4쪽 보조 도식 2개다.
- 잠금 필드 규칙이 허용하는 변경은 제목 줄바꿈(글자는 그대로)과 장면 조정이다. 장면 조정은 표지 보조 문장과 2쪽 장면 3칸의 '누가', '무엇을'만 바꾼다. 장면 조정에는 근거 ID가 있어야 하고, 문장에 나온 숫자는 사실이나 마스터 콘텐츠에 있어야 한다. 개인화 값은 인용한 사실이 그 값을 담고 있을 때만 쓴다.
- 가격 표현 검사는 숫자 뒤의 '원'을 가격으로 본다('30만원으로', '3,000원가량'). '원칙', '원인', '원가율'처럼 '원'으로 시작하는 낱말은 제외하고, 헌장의 승인된 값(무상, 가맹점주 부담 없음)만 허용한다.
- Pretendard 1.3.9 가변 글꼴을 라이선스(OFL-1.1)와 함께 `assets/fonts/`에 넣었다. 글꼴 파일이 없으면 Noto Sans KR로 대체하고 레이아웃 결과에 어떤 글꼴을 썼는지 남긴다.
- 카탈로그 캐시 키는 카탈로그 HTML의 해시다. 기능 대장, 카드, 틀 문구, 글꼴이 바뀌면 키가 달라진다. 캐시 파일의 해시가 기록과 다르면 `CATALOGUE_CACHE_CHANGED`로 멈춘다.
- `node scripts/booklet.mjs samples`가 표본 9부를 만들고, `node scripts/booklet.mjs catalogue <역할>`이 역할별 카탈로그를 만든다. 개발 컨테이너처럼 Playwright가 기대하는 브라우저 빌드가 없으면 `CAL_BROWSER_EXECUTABLE`로 브라우저를 지정한다.

### 10.3 3단계 기록

- 테스트 두 파일을 모듈보다 먼저 작성했다. 새 모듈이 없으면 두 파일 모두 가져오기 단계에서 실패한다.
- 준비 서비스(`packages/prep/service.mjs`)에는 research부터 발송 준비(`markReady`)까지 모든 단계 함수를 넣었다. fixture 실행기가 작업 계약 3 전체를 워커에서 실행하려면 모든 단계 함수가 필요하기 때문이다. 4단계는 이 함수를 MCP 도구로 감싸는 일만 한다. 검토 기록은 기본 규칙만 둔다. 통과하려면 네 관점이 모두 통과해야 하고, 수정 판단에는 수정 지시가 있어야 하며, 검토 2회 뒤에도 통과하지 못하면 검토 대기로 보낸다. 앱이 검사할 수 있는 검토 기준과 초기 교정 기간은 6단계에서 더한다.
- 조사 사실의 ID는 F로 시작한다. Orchard 웹 페이지(W)와 저장소 근거(R)와 겹치지 않게 하려는 규칙이다. 사실 종류는 `segments.yaml`의 목록만 받고, 매장 수는 정수, 대표 색상은 #RRGGBB만 받는다.
- 분류는 `segments.yaml`의 규칙을 그대로 코드로 옮겼다. 역할 사실이 충돌하거나 없으면 검토 대기다. 규모 구간 밖의 매장 수도 검토 대기다. 매장 수 사실이 없거나 같은 기준일에 값이 다르면 U로 둔다. 분류 결과에 쓸 수 있는 카드가 없을 때도 검토 대기(`NO_ALLOWED_CARDS`)로 보낸다. 예를 들어 규모가 U인 가맹본부에는 B 카드를 쓸 수 없다.
- `booklet_plan`에서 근거가 맞지 않는 개인화 값과 장면 조정은 그 항목만 빼고 계획을 쓴다. 뺀 항목은 목록으로 남기고, 빠진 칸은 카드의 대체 문구로 채운다(설계 6.4). 허용 밖 카드와 모르는 근거 ID는 계획 전체를 무효로 보고 검토 대기로 보낸다. 세그먼트가 분류 결과와 다르면 계획을 회원 기록에 남긴 채 검토 대기로 보낸다.
- 저장소 근거 캐시는 `orchard-cache/<커밋>/`에 둔다. 분석이 2시간 안에 시작된 상태면 다른 고객이 분석 중인 것으로 보고 재시도 가능한 오류를 돌려준다. 모델 호출 뒤에 중단된 분석은 `ORCHARD_CALL_UNRESOLVED`로 막는다. 모델을 한 번도 호출하지 않고 실패했으면 다음 고객이 다시 시작할 수 있다. 커밋별 재사용에서는 기능 대장을 기준으로 소스 파일을 고른다. 태그 객체 ID처럼 다른 커밋을 가리키는 값은 `ORCHARD_REPOSITORY_CHANGED`로 막는다.
- 예산 예약(`reserveBudgetIn`)은 모든 범위의 여유를 먼저 확인한 뒤 한꺼번에 올린다. 처리권 발급과 같은 트랜잭션에서 실행하기 위해서다. 처리권 예약 ID는 `claim:<처리권>`이고, Orchard 예약은 회원마다 `orchard:<회원>` 한 번이다.
- 팩 ID와 링크 토큰은 회원 ID로 정해진다. 책자 6쪽의 데모 링크는 `/p/<토큰>/demo`이고 경로는 5단계에서 만든다. 메일 첫 문장은 계획의 `email_hook`이고, 그 뒤에 책자 요약 3줄과 파일럿 제안 1줄이 온다.
- 새 캠페인 설정: `agents.executor`(`fixture` 또는 `hermes_mcp`), `orchard.repository_analysis`, `budgets.hermes_stage_reservation`, `runtime.max_booklet_reviews`(기본 2), `runtime.max_booklet_versions`(기본 4), `runtime.hermes_claim_lease_seconds`(기본 1800), `booklet.sender`(발신 회사와 연락처), `master.directory`.
- 이 환경에서 확인하지 못한 항목: 실제 OpenAI 호출(테스트는 가짜 모델 응답을 쓴다), GitHub 저장소를 SHA로 가져오는 동작(테스트는 로컬 저장소를 쓴다), `packages/runtime`이 필요한 기존 테스트 5개 파일. 이 5개 파일은 월간 조사와 기존 Orchard 흐름을 다루므로, 이번 단계의 작업 저장소와 예산 변경이 그 흐름에 주는 영향은 사용자 환경에서 다시 확인해야 한다.

### 10.4 4단계 기록

- 테스트(`tests/mcp.test.mjs`)를 서버 구성, Skills, sync 변경보다 먼저 작성했고, 모듈이 없어 실패하는 것을 확인했다. 3단계와 4단계 테스트가 같이 쓰는 가상 고객사 준비 코드는 `tests/helpers/booklet-fixture.mjs`로 옮겼다.
- MCP 도구 이름에서 `cal_` 접두어를 뺐다(`next_work`, `record_facts` 등 13개). 서버 이름을 `cal`로 설정하면 Hermes에는 `mcp_cal_next_work`처럼 보이므로 설계의 `cal_next_work`와 같은 이름이 된다. 접두어를 남기면 Hermes에서 `mcp_cal_cal_next_work`가 된다.
- 프로토콜은 `initialize`, `ping`, `tools/list`, `tools/call`만 처리한다. 지원 버전은 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05이고, 모르는 버전을 요청하면 최신 버전으로 답한다. 입력 스키마 위반과 도구 실행 오류는 `isError` 결과로, 모르는 도구는 JSON-RPC 오류(-32602)로 돌려준다.
- 단계를 마치는 도구에 `claim_next`(기본값 true)를 두었다. 예약 실행마다 맡은 단계가 다르므로, 조사 실행이 Orchard 단계 처리권을 받아 두고 쓰지 않는 일을 막기 위해서다. 받은 처리권을 쓰지 않으면 임대가 끝날 때까지 작업이 묶이고 단계 예산도 남는다.
- `next_work`는 캠페인과 모드가 같은 작업만 가져오고, 워커처럼 작업마다 동결된 배치 설정의 준비 상태(readiness)를 확인한다. 예산이 모자라 처리권을 하나도 못 주면 `BUDGET_EXHAUSTED`, 준비 상태가 아니면 `READINESS_FAILED` 오류다.
- 진입점(`scripts/mcp-server.mjs`)은 표준 출력을 프로토콜 전용으로 쓰기 위해 `console` 출력을 표준 오류로 돌린다. 원본 Orchard의 수집 함수가 진행 상황을 `console.log`로 쓰기 때문이다.
- `status` 도구는 reply-triage가 답변 초안을 쓸 수 있게 최근 회신의 발췌(500자 이내)를 준다.
- Hermes sync는 캠페인이 `booklet-v1`과 `agents.executor: hermes_mcp`를 쓸 때만 Skills 8개를 설치하고 에이전트 cron 6개(조사, 책자 제작, 검토, 메일, 회신 정리, 주간 개선 제안)를 `--skill`과 함께 일시 정지 상태로 만든다. 먼저 `config get mcp_servers --json`으로 설정 블록을 읽고, 없거나 다르면 붙여 넣을 블록을 보여 주고 멈춘다. Hermes 설정 파일은 고치지 않는다.
- 에이전트 cron의 일정, 지시문, Skill 목록이 바뀌면 sync가 기존 작업을 고치지 않고 멈춘다. 운영자가 기존 작업을 확인해 지운 뒤 다시 sync한다. 설정값의 해시는 `state/hermes-agent-specs.json`에 둔다. 캠페인이 v0.7 흐름을 그만 쓰면 sync가 에이전트 cron을 일시 정지한다.
- 새 캠페인 설정: `agents.companies_per_run`(한 번 실행에서 처리할 업체 수, 기본 3), `schedules.booklet_preparation_interval_minutes`(준비 cron 간격, 기본 60).
- 이 환경에서 확인하지 못한 항목: `scripts/mcp-server.mjs` 실행(`packages/runtime` 필요), 설치된 Hermes의 도구 이름 형식(`mcp_cal_*`), `cron create`의 `--skill` 반복 지정, `config get mcp_servers --json`의 출력 형식, 도구 호출 제한 시간(설정 블록은 3600초). 모두 운영 Mac 확인 항목에 넣는다.

### 10.5 5단계 기록

- 테스트(`tests/demo.test.mjs`)를 먼저 작성했고, 데모 모듈이 없어 실패하는 것을 확인했다.
- 장면 데모 문구는 카드 YAML의 `demo` 블록 대신 `master/demos/cafe_restaurant.yaml`에 따로 두었다. 2단계의 책자 문구와 같은 이유다. 카드 검토 문서는 카드 YAML에서 그대로 생성되고, 고객에게 보이는 화면과 문장은 카드와 따로 승인한다. 9장 모두 새로 쓴 초안(`draft`)이다.
- 데모 단계는 카드의 데모 장면과 이름, 순서가 같아야 한다(`DEMO_SCENE_MISMATCH`). B3는 5단계이고 스키마는 3~5단계를 허용한다. 설계 7.3의 3~4단계와 다른 점은 4장의 사용자 확인 사항으로 남아 있다.
- 데모에는 상호(브랜드명)와 제품명만 넣는다. 다른 개인화 칸은 쓸 수 없고(`DEMO_SLOT`), 표의 매장은 '07번 매장'처럼 익명으로 쓴다. 매장 이름, 메뉴, 지역처럼 고객사 사실로 기록한 값이 데모에 나오면 거부한다(`CUSTOMER_DATA`). 데모 전체가 가상 데이터이므로 숫자와 가격의 출처 검사는 하지 않는다.
- 화면 자산 등록부(`master/screen-assets.yaml`)는 비어 있다. 캡처 커밋, 중립 데모 데이터, 중립 브랜드 확인 통과가 없으면 스키마에서 거부하고, 제공 중인 기능의 화면만, 기능 대장의 저장소에서 캡처한 화면만 받는다. 데모 단계가 등록된 화면을 가리키면 예시 화면 대신 그 화면을 보여 주고 팩에 함께 게시한다.
- 운영 모드에서 카드를 쓰려면 카드, 책자 문구, 장면 데모가 모두 승인되어야 한다.
- `booklet-v1` 팩에는 책자 PDF와 쪽별 PNG, `demo.html`, 역할별 카탈로그 PDF와 HTML, 등록된 화면 자산이 들어간다. 포털의 기존 경로가 `/p/<토큰>/demo`와 `/p/<토큰>/catalogue`를 제공하고, 팩 첫 화면은 책자 형식일 때 책자, 가상 체험, 카탈로그와 쪽 미리 보기를 보여 준다.
- 데모 페이지는 외부 요청 없이 한 파일로 동작하고, 글꼴을 내장하지 않고 시스템 글꼴을 쓴다. 단계 이동에 따라 `demo_started`, `demo_completed`, `demo_reset`을 팩의 기존 이벤트 경로로 보낸다. 6단계의 데모 방문 집계가 이 기록을 쓴다.
- 표본 폴더(`output/pdf/booklet-v0.7-samples/`)에 표본마다 `demo.html`을 더했다. 브라우저로 열어 단계 이동을 확인할 수 있다.
- 준비 서비스 테스트는 카탈로그 렌더러 대신 대역 함수를 쓴다. 실제 카탈로그 렌더링은 2단계 테스트가 확인한다.

### 10.6 6단계 기록

- 테스트(`tests/review-metrics.test.mjs`)를 먼저 작성했고, 검토 기준, 초기 사용자 확인, 집계가 없어 3건 모두 실패하는 것을 확인했다. 구현 중에 fixture 검토자의 보류와 취소된 대기 메일의 자리 반환을 확인하는 검사를 더해 4건이 됐다. 검토 반복 한도는 3단계의 `tests/prep.test.mjs`가 이미 확인한다.
- 앱이 확인하는 검토 기준은 두 가지다. 2쪽에는 고객사 사실이 1개 이상 있어야 한다. 대표 카드의 2쪽 문구에 있는 사실 개인화 칸이 사실 값으로 채워져 보이거나, 근거가 있는 2쪽 장면 조정이 있으면 통과한다. 6쪽 자주 받는 질문은 틀 문구의 4개 주제(설치, 기존 도구 병행, 대체 수단, 자료 보관)를 모두 다뤄야 한다. pass 판단이 기준을 못 맞추면 `REVIEW_CRITERIA`로 거부한다. Hermes는 `get_account` 결과의 `booklet.review_criteria`로 기준 충족 여부를 미리 본다.
- 가맹점주 카드(C1~C3)의 2쪽 문구에는 사실 개인화 칸이 없다. 이 카드들은 Hermes가 근거 있는 장면 조정을 써야 통과한다. fixture 실행기는 장면 조정을 쓰지 못하므로, 기준을 못 맞춘 책자를 hold로 기록하고 사용자 검토 대기로 보낸다. 보류 사유에는 통과하지 못한 관점의 메모가 붙는다(예: `REVIEW_HELD: ...; customer: PAGE2_FACT`). 반복 한도로 보류할 때는 마지막 수정 지시가 붙는다.
- 초기 사용자 확인의 결정 기록은 새 표 `calibration_checks`에 둔다(`db/migrations/005_calibration.sql`). 7장은 기존 열의 새 값만 쓰려 했지만, 확인한 메일이 발송된 뒤에도 몇 건을 확인했는지 세려면 결정 기록이 따로 있어야 한다. 마이그레이션 실행기는 적용한 파일의 체크섬을 검사하므로 004를 고치지 않고 005를 더했다. 7단계 릴리스 계약의 DB 스키마는 5가 된다.
- 캠페인의 첫 메일(touch 1)은 `delivery.initial_user_check_sends`건까지 `awaiting_user_check`로 만든다. 승인한 건은 자리를 계속 차지하고, 거절한 건과 대기 중에 취소된 건(회신, 수신 거부, 결과 기록)은 자리를 돌려준다. 거절하면 메일과 업체를 취소하고 사유를 `USER_REJECTED: <사유>`로 남긴다. 승인한 메일은 발송 대기열로 가서 기존 발송 검사를 모두 다시 거친다. dry_run 모드는 메일을 보내지 않으므로 확인 대기를 만들지 않는다. 대기 중인 업체는 다른 캠페인의 배치에서도 선택하지 않는다.
- 이 설정은 `booklet-v1` 캠페인의 dry_run과 live 준비 상태(readiness)에서 필수다. 첫 캠페인은 10, 확인 없이 보내려면 0을 명시한다. 예시 설정 파일(`config/campaign.example.json`)은 `category-v1` 형식이라 이 값을 넣지 않았다. 넣으면 기존 fixture 흐름의 첫 메일이 사용자 확인에서 멈춘다.
- 명령은 CLI(`node scripts/cli.mjs <명령>`)로 쓴다. `calibration-list`, `calibration-approve --message-id <ID> [--note <메모>]`, `calibration-reject --message-id <ID> --reason <사유>`, `metrics`, `outcome --account-id <ID> --status <결과>`를 더했다. 포털 관리 API는 명령 이름에 하이픈을 받지 않으므로 이 명령들은 기존 `research-monthly`처럼 CLI 전용이다. 운영 화면은 새 상태를 '사용자 확인 대기'로 표시한다.
- 성과 집계(`packages/core/metrics.mjs`)의 값은 모두 업체 수다. 데모 방문은 첫 메일이 접수된 뒤의 `demo_started` 기록만 센다. 사용자가 확인 기간에 팩을 열어 본 기록을 빼기 위해서다. 시연 요청은 상담 예약과 상담 완료 결과를 센다. 결과 `won`은 파일럿 합의로도 센다. 개발 예정 기능별 수치는 그 기능을 제안한 책자를 받은 업체 수와 그중 관심을 보인 업체 수다.
- 결과 상태에 `pilot_agreed`를 더했다. 관심 이상의 결과(`interested`, `consultation_booked`, `consultation_completed`, `pilot_agreed`, `won`)는 후속 메일을 멈추고, 기존 실험 평가에서도 긍정 결과로 센다.
- MCP `status` 도구에 성과 집계(`metrics`), 초기 사용자 확인 현황(`user_check`), 사용자가 거절한 사유(`user_rejections`)를 더했다. campaign-learn Skill이 이 값을 근거로 개선 제안을 쓴다. booklet-review, outreach-plan, reply-triage Skill의 설명도 새 규칙에 맞췄다.
- 11개 업체 테스트에서 카탈로그 대역 함수의 경쟁 상태를 찾았다. 여러 업체가 같은 파일을 동시에 다시 쓰는 사이에 다른 업체가 그 파일을 해시하면 `Artifact changed after QA`로 보류된다. 대역 함수가 임시 파일에 쓴 뒤 이름을 바꾸도록 고쳤다. 실제 카탈로그 렌더러는 준비 폴더를 캐시 위치로 한 번에 옮기므로 같은 문제가 없다.

### 10.7 7단계 기록

- 통합 테스트(`tests/booklet-flow.test.mjs`)를 먼저 작성해 6단계까지의 구현에 돌렸다. 첫 실행의 실패 두 건은 테스트 쪽 오류(6쪽 행동 문구의 형식, 카탈로그 파일 순서)였다. 테스트를 쓰면서 카탈로그 렌더러가 서비스 환경의 브라우저 경로를 받지 않는 것을 찾았다. 두 렌더러가 받은 경로를 확인하는 검사를 더하고, 고치기 전에 이 검사가 실패하는 것을 확인했다.
- 표본 9부에 6단계 검토 기준을 적용하자 6부(A2, A3, B1, C1~C3)가 2쪽 고객 사실 기준을 맞추지 못했다. 이 카드들은 2쪽 문구에 사실 개인화 칸이 없어 장면 조정으로만 기준을 맞출 수 있다. 가맹점주 흐름 테스트와 Orchard 입력 검사를 먼저 쓰고 실패를 확인한 뒤 네 가지를 고쳤다.
  - Orchard 계획 입력의 카드마다 2쪽 개인화 칸 목록(`scene_slots`)을 넣고, 계획 지시문에 2쪽 규칙을 더했다.
  - 책자 초안(`draftIr`, `get_account`와 `run_orchard` 결과의 `draft`)에 앱 검토 기준 결과(`review_criteria`)를 붙였다.
  - `save_booklet_ir`가 초안 IR 전체 대신 허용된 변경만(`changes`: 제목 줄바꿈 `headlines`, 장면 조정 전체 목록 `scene_adjustments`) 받을 수 있게 했다. 앱이 계획과 변경으로 IR을 조합하므로 인용 사실 목록 같은 파생 필드가 어긋나지 않는다. 4단계 도구 계약에 입력 하나를 더한 변경이고, IR 전체를 보내는 방식도 그대로 받는다.
  - booklet-build Skill을 이 흐름에 맞췄다.
- fixture Orchard 계획은 장면 조정을 만들지 않는다. fixture 모드에서 2쪽 개인화 칸이 없는 카드가 대표 카드가 되면 6단계처럼 검토 대기로 간다.
- `release.contract.json`에 작업 계약 3, 단계 구현 버전 3, DB 스키마 1~5, 템플릿 `booklet-v1`과 `scene-demo-v1`을 적었다. 6.7의 DB 스키마 4는 6단계의 005 마이그레이션 때문에 5가 됐다. 이 릴리스를 배포한 뒤에는 스키마 3까지만 지원하는 이전 릴리스로 되돌릴 수 없다.
- 패키지 버전을 0.7.0으로 올렸다. MCP 서버가 이 값을 서버 버전으로 알린다. npm 명령 `metrics`, `calibration:list`, `calibration:approve`, `calibration:reject`, `outcome`을 더했다.
- 표본 책자 목록(`output/pdf/booklet-v0.7-samples/README.md`)에 검토 기준 열을 더했다. 표본 파일은 다시 만들지 않고 목록만 바꿨다.
- README, `docs/runbooks/agentic-workflow.ko.md`, `docs/runbooks/mac-mini.md`에 v0.7 설정, 단계, 승인 절차, 초기 사용자 확인, 성과 집계, 운영 Mac 확인 항목을 적었다. 검증 결과와 이 환경에서 검증하지 못한 항목은 `docs/implementation-verification-v0.7.md`에 있다.
