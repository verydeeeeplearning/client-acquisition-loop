# SMB 고객확보 Agentic Workflow

## CAL MCP 빠른 연결

Node 24에서 아래 명령으로 합성 고객용 MCP 연결을 준비합니다.
R6·Pretendard·승인 장면·고정 10쪽 PDF를 포함하므로 별도 StoreManager 복제본은 필요하지 않습니다.

```sh
git clone --branch claude/cal-booklet-mcp https://github.com/verydeeeeplearning/client-acquisition-loop.git
cd client-acquisition-loop
npm ci --ignore-scripts
npm run mcp:setup
```

이미 이 브랜치에 있다면 `git pull --ff-only` 후 설치 명령 두 개를 실행합니다.
소스 패키지나 이 브랜치의 ZIP을 빈 폴더에 풀었다면 clone 대신 그 폴더에서 설치 명령 두 개만 실행합니다.
`runtime/mcp-local/mcp-client.json` 또는 `hermes-mcp.yaml`의 `cal` 블록을 기존 클라이언트 설정에 등록합니다.
`npm run mcp:doctor`로 연결을 확인하고 `npm run mcp:pack`으로 SHA 검증된 소스 패키지를 만듭니다.
실제 메일·모델 호출·운영 예약은 설치 과정에서 실행하지 않습니다. 기존 Hermes 인증과 설정도 바꾸지 않습니다.
[빠른 설치·업데이트·운영 경계](docs/runbooks/mcp-quickstart.md)를 참고하세요.
실제 Hermes 전체 업무 인수는 아직 미완료이며, 패키지 연결 성공과 구분합니다.

기존 Hermes Agent가 설치된 Apple Silicon Mac mini에서 실행하는 **화면 없는 배치 워크플로**입니다. 업종별 SMB를 발굴·정리하고, 역할별 에이전트가 조사·전략·제안·메일·피드백을 처리합니다. Node 워커와 PostgreSQL은 실행 상태, 재시도, 비용 예약과 발송 이력을 보존합니다.

**Git은 설치와 코드 업데이트에만 사용합니다. 정상 배치는 설치된 릴리스를 반복 실행하며 git pull, 재설치, 웹 화면 조작을 하지 않습니다.** 고객에게 전달하는 웹 데모·PDF는 워크플로의 산출물입니다.

## 실행 구조

```mermaid
flowchart LR
  M[Hermes 월간 예약] --> C[다업종 SMB 수집 · 분류]
  C --> SC[근거별 적합도 점수 · 정렬]
  SC --> PP[업종별 Pain Point 가설 · 확인 질문]
  PP --> DB[(월간 조사 스냅샷)]
  H[Hermes 주간 예약] --> Q[주간 배치 명령]
  DB --> D[점수 · 업종 한도로 선정]
  Q --> D
  D --> R[Research Agent]
  R --> S[Strategy Agent + JEV]
  S --> P[Proposal Agent]
  P --> V[Review Agent]
  V -->|수정 지시| P
  V --> O[Outreach Agent + Review]
  O --> A[업종별 6장 제안 · 10장 카탈로그 · 승인된 업무 데모]
  O -. 선택적 고객별 분석 .-> OH[Orchard Harness · 고객 사이트 + 제품 저장소 + OpenAI 계획 · QA]
  OH -. 추가 검토 게이트 .-> A
  A --> E[발송 자격 · Outbox · Resend]
  E --> F[회신 · 수신거부 · 성과]
  F --> L[Feedback Agent · 후보 실험]
  L -->|검증한 변경을 다음 배치에 적용| Q
```

연락 중지·발송 한도·예산·배포 상태는 코드와 DB가 검사합니다. AI 출력은 근거/기능/시나리오 ID로 검사하며 제품의 새 약속이나 연락 권한을 만들 수 없습니다. 작성·검토는 설정한 수정 횟수까지만 반복합니다. 정상 고객별 재승인은 없습니다.

## Mac mini 최초 설치

Node 24가 필요합니다. 이 작업에서는 24.21.0으로 검증했습니다. 기존 Hermes 프로필과 인증은 그대로 사용합니다.

```sh
git clone https://github.com/verydeeeeplearning/client-acquisition-loop.git
cd client-acquisition-loop
node scripts/mac/bootstrap.mjs --profile <EXISTING_HERMES_PROFILE> --apply
npm ci --ignore-scripts
```

bootstrap이 체크아웃 밖에 `host.production.json`, 비활성 `campaign.production.json`, `runtime.env.example`을 만듭니다. 기존 파일과 Hermes 프로필은 덮어쓰지 않습니다. 실제 제품/업종 팩, 수집원, 발송 정책, 모델·예산, PostgreSQL URL과 필요한 공급자 값을 한 번 설정합니다.

```sh
npm run install:mac -- --config /absolute/host.production.json --apply
npm run doctor:mac -- --config /absolute/host.production.json
npm run schedules-on:mac -- --config /absolute/host.production.json --apply
```

설치는 DB migration → 제품/캠페인 등록 → 준비도 검사 → 커밋별 릴리스 검증 → launchd 워커 → Hermes 스킬·예약 등록으로 진행합니다. 예약을 활성화하면 이후 배치는 자동으로 돌아갑니다. 기존 Hermes gateway가 해당 프로필의 예약을 처리해야 합니다. launchd는 운영 계정 로그인 세션에서 실행됩니다.

실행 절차와 설정 항목은 [Mac 설치·운영 설명서](docs/runbooks/mac-mini.md)와 [워크플로 설정](docs/runbooks/agentic-workflow.ko.md)에 있습니다.

## 일상 운영 — Git 작업 없음

```sh
npm run status:mac -- --config /absolute/host.production.json
npm run logs:mac -- --config /absolute/host.production.json
npm run pause:mac -- --config /absolute/host.production.json --apply
npm run resume:mac -- --config /absolute/host.production.json --apply
```

Hermes에는 `client-acquisition-loop` 스킬이 설치됩니다. 월간 조사, 점수 조회·재계산, 현재 배치 실행, 상태 확인, 실행 이력, 중지·재개를 요청하면 설치된 프로필 스크립트를 호출합니다. 예약은 월간 조사, 주간 획득, 주기적 대조, 피드백·개선, 주간 보고와 배포 복구를 담당합니다.

코드가 바뀔 때만 아래 명령을 사용합니다. 설정과 비밀값, DB와 생성 자료는 유지합니다.

```sh
npm run update:mac -- --config /absolute/host.production.json --apply
# 이미 별도로 pull했다면:
npm run deploy:mac -- --config /absolute/host.production.json --apply
```

## 다양한 업종

월간 조사는 매월 1일 00:10 KST에 실행하며, 같은 달 재실행은 저장된 수집·평가 결과를 재사용합니다. 주간 배치는 그 달의 점수와 Pain Point 문서를 고정해 가져옵니다. 월간 예약을 놓쳤다면 첫 주간 실행이 해당 월 조사부터 보완합니다. 업체별 제안 작성 직전에는 기존 정책에 따라 공식 사이트 근거의 유효성을 다시 확인합니다.

조사 분류표에는 미용·웰니스, 카페·식음료, 교육, 생활서비스, 피트니스, 소매, 전문서비스가 있습니다. [점수 정책](config/scoring.default.json)은 서비스 적합성 35, 업무 부담 25, 디지털 간극 15, 운영 복잡성 10, 사업 규모 10, 변화 계기 5의 초안입니다. 자료가 없으면 미확인으로 남기고, 가중치 변경은 새 수집·모델 호출 없이 재계산합니다. [월간 조사 설정·운영](docs/monthly-research-v0.4.md)에 파라미터, 수집원 연결, 조회·재점수 명령을 정리했습니다.

업종은 [industry-packs](industry-packs/README.md)의 데이터 계약입니다. 샘플은 미용·웰니스, 카페·식음료, 교육, 생활서비스이며 실제 특정 고객이나 제품을 뜻하지 않습니다. 같은 배치가 여러 업종을 처리하고 업종별 한도와 선정 순서를 적용합니다.

업종 팩에는 문제 가설과 승인된 기능·시나리오, 업무 명칭과 합성 체험 데이터를 연결합니다. 후속 관리·예약·문의 분류 템플릿을 재사용할 수 있어 새 업종마다 실행 엔진을 바꿀 필요가 없습니다. 새로운 상호작용 자체가 필요한 경우에만 템플릿 코드를 추가합니다.

새 `category-v1` 형식은 [7개 업종 × 3개 메시지 카드](config/message-cards.v1.json)를 바탕으로 맞춤 제안서를 6장으로 만듭니다. 매출·재방문, 고객관리, 운영·수익성을 각각 질문으로 제시하고, 승인된 기능이 연결된 한 영역만 가상 데모로 체험하게 합니다. [자료 생성·제품 연결 계약](docs/category-proposal-pipeline-v0.6.md)을 참고하세요.

## v0.7 책자 흐름

`releases.proposal_format: "booklet-v1"` 캠페인은 업체마다 6쪽 인포그래픽 책자, 클릭형 장면 데모, 역할별 기능 카탈로그를 보냅니다. 책자 문장은 사용자가 승인한 마스터 콘텐츠(`master/`)에서만 오고, 고객사마다 바뀌는 것은 사실 근거가 있는 개인화 값과 장면 조정뿐입니다. 조사부터 메일 초안까지는 Hermes가 CAL MCP 도구와 Skills 8개로 처리하고, 발송 자격과 한도는 워커가 검사합니다.

```mermaid
flowchart LR
  E[워커 enrich] --> R[Hermes 조사 · 분류]
  R --> O[Orchard 책자 계획]
  O --> B[책자 IR 저장 · 렌더링]
  B --> V[네 관점 검토 + 앱 기준]
  V -->|수정 지시| B
  V --> W[메일 초안 · 발송 준비]
  W --> P[워커 게시 · Outbox]
  P --> U[초기 사용자 확인]
  U --> S[발송 검사 · 발송]
  S --> M[회신 · 데모 방문 · 결과 기록 → 성과 집계]
  M --> L[주간 개선 제안함]
```

첫 캠페인의 처음 10건은 사용자가 책자와 메일을 확인한 뒤에 발송합니다(`delivery.initial_user_check_sends`). 결과는 대표 카드, 세그먼트, 제안한 개발 예정 기능별로 집계합니다. 설정, 명령, 승인 절차는 [워크플로 설정](docs/runbooks/agentic-workflow.ko.md)의 v0.7 절에 있습니다. 지금은 마스터 콘텐츠가 모두 `draft`라서 dry_run과 live 모드에서 쓸 카드가 없습니다. `npm run master:check`로 모드별 사용 가능 카드와 막힌 이유를 봅니다.

## 개발 PC에서 전체 흐름 검증

```sh
npm ci --ignore-scripts
npm run setup:browser
npm run fixture
npm run fixture:research
npm run check
npm run test:browser
```

v0.7 책자 흐름은 아래 명령으로 확인합니다. `booklet:samples`는 카드 9장마다 표본 책자, 쪽별 PNG, 장면 데모를 `output/pdf/booklet-v0.7-samples/`에 만듭니다. Playwright가 기대하는 브라우저 빌드가 없는 환경에서는 `CAL_BROWSER_EXECUTABLE`에 Chromium 실행 파일을 지정합니다.

```sh
npm run master:check
npm run booklet:samples
node --test --test-concurrency=1 tests/booklet-flow.test.mjs tests/review-metrics.test.mjs
```

`fixture`는 운영용 웹 서버 없이 실행합니다. 네 업종의 연구·전략·작성·검토·메일·개선 역할을 합성 응답으로 실행하고, 실제 HTML/PDF/데모 생성·QA와 모의 발송·회신 처리를 검증합니다. 외부 모델·메일 API는 호출하지 않습니다. 결과와 역할별 기록은 `runtime/workflow/workflow-report.json`, `runtime/workflow/agent-trace.jsonl`입니다.

`fixture:research`는 합성 업체 9개의 월간 조사·분류·점수·업종별 가설과 주간 선정 연결을 검증합니다. 결과는 `runtime/research/reports/monthly-research.md`와 같은 경로의 JSON입니다. 미확인·업종 충돌·낮은 서비스 적합성·수신거부 사례를 포함하며 실제 업체 조사 결과는 아닙니다.

운영 모드의 같은 단계들은 [versioned role prompts](agents/roles/README.md)를 Hermes CLI의 별도 세션으로 실행합니다. 역할마다 모델/프로필을 지정할 수 있고, JEV는 시나리오·회신의 typed 판단에 사용합니다. 결과·입력 해시·역할·모델·사용량·수정 시도는 DB에 남습니다. 생성 중단 후에는 완료된 결과를 재사용합니다.

Orchard Harness를 활성화하면 고객별 자료 생성 때 공식 웹사이트와 **승인된 커밋의 제품 GitHub 저장소를 매 고객마다 다시 분석**합니다. 원본 Harness의 OpenAI Responses API 계획·렌더·브라우저/PDF QA를 실행합니다. 새 `category-v1` 형식에서는 이 원본 제안서를 내부 분석·검토 자료로 보관하고 고객에게는 새 6장 제안서를 보여줍니다. 기존 `legacy-v1`에서는 원본 제안 HTML·PDF를 고객 자료 묶음에도 추가합니다. 이 호출은 Hermes/JEV 호출과 별도 과금되며 저장소 텍스트 일부가 OpenAI API로 전송됩니다. 내부 저장소 복제본과 근거 파일은 고객에게 공개하지 않습니다. [설정·비용·복구 계약](docs/orchard-harness-integration-v0.5.md)을 참고하세요.

웹 미리보기가 필요한 경우에만 `npm run preview`를 사용합니다. 로컬 dry_run은 S3나 공개 웹 배포 없이 Mac에 자료를 만들 수 있습니다. 실제 발송을 하는 live 모드에서는 원래 설계대로 공개 자료 호스트, private 저장소와 웹훅이 필요합니다.

## 검증 범위와 자료

실제 Mac 서비스/예약 등록, Hermes·JEV·OpenAI 과금 호출, 실제 수신자 발송과 Vercel 배포는 이 Windows 작업 공간에서 수행하지 않았습니다. 운영 계정·승인 제품·정책을 넣은 대상 환경 검증이 필요합니다. 예산 예약은 공급자의 실제 청구 상한과 동일하지 않으며 불확실한 비용은 예약으로 남깁니다.

- [v0.3 구현 검증](docs/implementation-verification-v0.3.md)
- [v0.4 월간 조사·점수화](docs/monthly-research-v0.4.md) · [점수 정책 해설](docs/scoring-policy.ko.md)
- [v0.4 구현 검증](docs/implementation-verification-v0.4.md)
- [v0.5 Orchard Harness 통합·검증](docs/orchard-harness-integration-v0.5.md) · [검증 기록](docs/implementation-verification-v0.5.md)
- [v0.6 업종별 6장 제안서·데모](docs/category-proposal-pipeline-v0.6.md) · [구현 검증](docs/implementation-verification-v0.6.md)
- [v0.7 시스템 설계](docs/system-design-v0.7.md) · [구현 계획과 진행 기록](docs/plans/PLAN_v0.7_booklet_hermes.md) · [구현 검증](docs/implementation-verification-v0.7.md) · [마스터 콘텐츠 검토 문서](docs/master/)
- [StoreManager 업종별 3대 Pain Point·확장 제안서 v0.3](docs/storemanager-three-painpoint-proposal-v0.3.md) · [매출 관점 v0.2](docs/storemanager-revenue-messaging-v0.2.md) · [업종별 초안 v0.1](docs/storemanager-category-message-brainstorm-v0.1.md)
- [Mac 운영 절차](docs/runbooks/mac-mini.md)
- [에이전트·업종·정책 설정](docs/runbooks/agentic-workflow.ko.md)
- [전체 설계](docs/system-design-v0.2.md) · [원본 자료와 출처](references/SOURCES.md)

이전 v0.2 문서의 피트니스 단일 템플릿 제한은 v0.3에서 제거했습니다. 원본 Orchard Harness 파일은 reference로 보존하며 변경하지 않습니다.
