# v0.7 책자·Hermes 연결 구현 검증

2026-09-25, Linux 개발 컨테이너의 Node 24.21.0에서 검증했다. 브라우저 테스트는 설치된 Chromium(`/opt/pw-browsers/chromium`)을 `CAL_BROWSER_EXECUTABLE`과 `BROWSER_EXECUTABLE`로 지정해 실행했다. DB는 PGlite fixture를 썼다. Hermes 대신 테스트가 MCP 도구를 직접 호출했고, OpenAI 대신 fixture Orchard 계획과 가짜 모델 응답을, 메일 공급자 대신 모든 메일을 접수하는 대역 함수를 썼다. 외부 호출은 없다. 구현 순서와 단계별 결정은 [구현 계획](plans/PLAN_v0.7_booklet_hermes.md) 10장에 있다.

## 실행한 검사

| 검사 | 결과 |
|---|---|
| 구문 검사(`scripts/check.mjs`의 `syntaxCheck`) | ESM 모듈 110개, JSON 11개 통과 |
| 전체 단위 테스트 `node --test --test-concurrency=1 tests/*.test.mjs references/orchard-proposal-harness/tests/*.test.mjs` | 217건 중 212건 통과. 실패 5건은 `packages/runtime` 모듈이 저장소에 없어 가져오기 단계에서 실패하는 기존 파일이다(계획 3장). |
| v0.7 테스트 8개 파일 | master 11, booklet 12, orchard-booklet 7, prep 9, mcp 8, demo 7, review-metrics 4, booklet-flow 3. 모두 61건 통과 |
| `node scripts/master.mjs check` | 마스터 콘텐츠 유효. fixture 모드는 카드 9장과 기능 27개를 쓴다. dry_run과 live는 쓸 수 있는 카드가 0장이다(헌장, 세그먼트, 파일럿 조건, 책자 틀, 카드 승인 대기). |
| `node scripts/master.mjs docs --check` | 검토 문서 9개가 YAML에서 생성한 내용과 같다. |
| `node scripts/booklet.mjs samples` | 표본 책자 9부가 결정적 검사와 레이아웃 검사를 통과했다(약 37초). 앱 검토 기준은 A1, B2, B3가 충족하고 나머지 6부는 2쪽 고객 사실이 없다(아래 7단계 발견 사항). |

## 통합 테스트가 확인한 흐름

`tests/booklet-flow.test.mjs`의 세 테스트다.

1. 가상 카페 가맹본부(소담커피, 매장 32곳)가 enrich부터 발송까지 간다.
   - 워커가 enrich를 실행하고, Hermes 단계인 research 작업은 가져가지 않는다.
   - MCP 도구 순서: `next_work`, `record_facts`, `classify`(가맹본부, S2), `run_orchard`(대표 카드 B3), `save_booklet_ir`, `render_booklet`, `record_review`, `save_email_draft`, `mark_ready`.
   - Hermes 단계 7개가 처리권 예산을 한 번씩 예약한다. 책자와 카탈로그 렌더러 모두 설정된 브라우저 경로를 받는다.
   - 워커가 팩을 게시하고 첫 메일을 `awaiting_user_check`로 만든다. 사용자가 승인한 뒤에야 발송 대역이 메일 1통을 받는다. 본문 순서는 인사, Orchard 계획의 첫 문장, 요약 3줄, 파일럿 1줄, 행동 문구, 팩 링크, 수신 거부 줄이다.
   - 포털의 팩 첫 화면과 가상 체험을 열고, 데모 시작 이벤트를 포털 경로로 기록한다. 회신이 들어오면 기존 경로가 관심으로 분류하고 후속 메일을 취소한다. 운영자가 `pilot_agreed`를 기록한다.
   - MCP `status` 도구가 대표 카드 B3의 준비 1, 발송 1, 데모 방문 1, 회신 1, 파일럿 합의 1, 관심 1과 초기 사용자 확인 현황(한도 1, 승인 1)을 준다. campaign-learn 경로의 개선 제안이 제안함에 들어간다.
2. 가맹점주(소담커피 연남점)의 C1 책자는 초안 단계에서 2쪽 기준을 맞추지 못한다. Hermes가 `changes`로 F1(가맹 브랜드) 근거의 장면 조정을 보내면 앱이 IR을 조합하고, 렌더링 뒤 검토를 통과한다.
3. fixture 실행기로 워커가 전체 흐름을 실제 렌더러(Playwright)로 실행한다. 팩에는 6쪽 PDF, 쪽별 PNG 6개, 장면 데모, 역할별 카탈로그 PDF와 HTML이 들어가고, 레이아웃 검사와 Pretendard 글꼴 기록이 남는다. 메일 1통이 발송된다.

## 거부 사례

| 사례 | 결과 | 테스트 |
|---|---|---|
| 캠페인 중지 중 도구 호출 | `PAUSED` | booklet-flow |
| 잠금 필드 수정(6쪽 질문 문장) | `BOOKLET_IR_INVALID`(`IR_FIELD_LOCKED`) | booklet-flow, booklet |
| 사실 목록에 없는 ID로 장면 조정 | `BOOKLET_IR_INVALID`(`ADJUSTMENT_EVIDENCE`) | booklet-flow |
| 허용 위치 밖 장면 조정 | `INVALID_ARGUMENTS` | booklet-flow |
| `ir`과 `changes`를 함께 보냄 | `INVALID_INPUT` | booklet-flow |
| 최신 렌더링이 아닌 버전 검토 | `VERSION_CONFLICT` | booklet-flow, prep |
| 2쪽 고객 사실이 없는 통과 판단 | `REVIEW_CRITERIA`(`PAGE2_FACT`) | review-metrics |
| 메일 초안 없이 발송 준비 | `STAGE_ORDER` | booklet-flow |
| 메일 초안에 링크 | `EMAIL_DRAFT_INVALID` | booklet-flow |
| 위조, 만료, 교체된 처리권과 다른 단계 처리권 | `CLAIM_INVALID`, `CLAIM_STAGE_MISMATCH` | mcp, prep |
| 단계 예산 소진 | `BUDGET_EXHAUSTED` | mcp |
| 역할 판단 불가, 규모 구간 밖, 계획 세그먼트 불일치 | 사용자 검토 대기(`ROLE_UNDETERMINED`, `SIZE_OUT_OF_RANGE`, `SEGMENT_MISMATCH`) | prep, orchard-booklet |
| 두 번째 검토에서도 불통과 | 사용자 검토 대기(`REVIEW_LIMIT`) | prep |
| fixture 실행기에서 2쪽 기준 미충족 | 사용자 검토 대기(`REVIEW_HELD`, 사유에 `PAGE2_FACT`) | review-metrics |
| 결정한 확인 메일을 다시 결정, 사유 없는 거절 | `CALIBRATION_DECIDED`, `INVALID_INPUT` | review-metrics |
| 없는 결과 상태 | `Invalid outcome status` | review-metrics |
| 중단된 Orchard 호출, 바뀐 커밋 | `ORCHARD_CALL_UNRESOLVED`, `ORCHARD_REPOSITORY_CHANGED` | orchard-booklet |
| 운영 모드에서 역할 없이 MCP 서버 시작 | `WORKER_ROLE_REQUIRED` | mcp |

## 7단계에서 찾아 고친 점

- 표본 9부 가운데 6부(A2, A3, B1, C1, C2, C3)는 2쪽 문구에 사실 개인화 칸이 없다. 6단계의 검토 기준(2쪽 고객 사실)을 맞추려면 장면 조정이 필요한데, Hermes가 IR을 직접 고치면 인용 사실 목록까지 맞춰야 해서 잠금 필드 검사에 걸리기 쉽다. 네 가지를 고쳤다. Orchard 계획 입력에 카드별 2쪽 개인화 칸(`scene_slots`)을 넣고, 계획 지시문에 2쪽 규칙을 더했다. 책자 초안에 앱 검토 기준 결과(`review_criteria`)를 붙였다. `save_booklet_ir`가 허용된 변경만(`changes`: 제목 줄바꿈, 장면 조정) 받아 앱이 IR을 조합하는 입력을 더했다. booklet-build Skill도 이 흐름으로 바꿨다.
- 카탈로그 렌더러가 서비스 환경의 브라우저 경로(`CAL_BROWSER_EXECUTABLE`)를 받지 않고 프로세스 환경 변수에만 기대던 문제를 고쳤다. 책자 렌더러와 같은 값을 넘긴다.
- 표본 책자 목록(`output/pdf/booklet-v0.7-samples/README.md`)에 검토 기준 열을 더했다.
- 릴리스 계약(`release.contract.json`)에 작업 계약 3, DB 스키마 1~5, 템플릿 `booklet-v1`과 `scene-demo-v1`을 적었다. 패키지 버전은 0.7.0이다.

## 이 환경에서 검증하지 못한 항목

1. `packages/runtime/` 모듈이 저장소에 없어 기존 테스트 5개 파일, `scripts/build.mjs`, CLI 진입점(`scripts/cli.mjs`), MCP 진입점(`scripts/mcp-server.mjs`)을 실행하지 못했다. 새 CLI 명령(`calibration-list`, `calibration-approve`, `calibration-reject`, `metrics`, `outcome`)은 서비스 명령 수준에서만 테스트했다. 사용자가 `packages/runtime/`을 커밋한 뒤 전체 테스트를 다시 실행해야 한다.
2. 실제 OpenAI 호출과 strict JSON 스키마 응답.
3. GitHub 저장소를 커밋 SHA로 가져오는 동작. 테스트는 로컬 저장소를 썼다.
4. Hermes 동작: 도구 이름 형식(`mcp_cal_*`), `cron create`의 `--skill` 반복 지정, `config get mcp_servers --json`의 출력 형식, 도구 호출 제한 시간, Skills를 불러온 예약 실행, 프로필 도구 설정.
5. 실제 메일 발송, Resend 웹훅, 회신 도메인.
6. 운영 PostgreSQL. 여러 워커가 초기 사용자 확인의 마지막 자리를 두고 경쟁하는 경우는 캠페인 행 잠금으로 막았지만, 테스트는 단일 연결 PGlite에서만 돌았다.
7. macOS의 글꼴과 PDF 모양, launchd, Vercel 공개 호스트.

## 운영 Mac 확인 항목

[Mac 운영 설명서](runbooks/mac-mini.md)의 v0.7 절과 같은 목록이다.

1. 설치된 Hermes가 CAL 도구를 `mcp_cal_<도구>`로 보여 주고, 대화에서 `next_work`를 한 번 호출할 수 있다.
2. `cron create --skill`이 한 작업에 여러 Skill을 받고, 예약 실행이 그 Skills를 불러온다.
3. `config get mcp_servers --json`의 출력이 sync가 기대하는 형식이고, 첫 Orchard 저장소 분석처럼 한 시간 가까운 도구 호출이 제한 시간에 끊기지 않는다.
4. 설정한 OpenAI 모델이 strict `booklet_plan` 스키마에 맞는 JSON을 돌려준다.
5. 승인한 카드 1장으로 dry_run 배치가 `mark_ready`까지 가고, macOS에서 PDF, 쪽별 PNG, 장면 데모가 Pretendard로 렌더링된다.

## 사용자 결정 사항

1. 마스터 콘텐츠 승인: 헌장, 기능 대장(개발 예정 기능 11개 포함), 세그먼트 모델, 파일럿 조건, 책자 틀, 카드 9장, 카드별 책자 문구, 장면 데모. 모두 `draft`다. 후보 카드 2장은 카드로 만들지 않았다.
2. 헌장의 경계 사례 5개에 기록한 권장 결정.
3. 가맹점주 파일럿 범위. 기본값은 매장 1곳이다.
4. B3 장면 데모의 단계 수. 카드 장면은 5단계이고 설계 7.3은 3~4단계다.
5. 첫 캠페인의 초기 사용자 확인 건수(`delivery.initial_user_check_sends`). 권장값은 10이다.
6. 저장소 분석 방식(`per_commit` 기본, `per_customer` 선택), 중립 화면 재캡처 일정, 가맹본부용 제품명 표기.
7. 2쪽에 사실 개인화 칸이 없는 카드 6장(A2, A3, B1, C1~C3)의 처리. 카드별 책자 문구에 개인화 칸을 더할지, Hermes의 장면 조정에 맡길지 정한다. 지금 구현은 장면 조정으로 기준을 맞추고, 조정할 사실이 없으면 검토 대기로 보낸다.

이번 검증은 생성과 준비 파이프라인 구현의 증거다. 실제 StoreManager 기능의 제공 승인, Hermes 실호출, OpenAI 비용, 실제 고객 발송은 수행하지 않았다.
