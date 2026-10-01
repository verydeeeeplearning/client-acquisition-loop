# Hermes Agent와 CAL MCP v0.8 상세 구현 계획

작성일: 2026-09-30. 갱신일: 2026-10-01. 상태: 0~6단계 완료, GCAF v4·CR1 v3 보완 승인·기계적 회귀·로컬 bundle 검증 완료, 실제 Hermes 전체 인수 미완료. 기준: [전체 설계 v0.8](../system-design-v0.8.md). 실행 호스트 순서: Windows 개발·검증 후 별도 Mac mini 운영 전환.

최신 요청: pull 후 바로 연결할 수 있는 MCP 패키징. [Quick Start](../runbooks/mcp-quickstart.md)의 setup/doctor/직접 Node 연결과 자체 포함 자산·소스 패키지를 추가했고 깨끗한 Windows 설치·7곳/42쪽 실제 렌더를 검증했다. 실제 Hermes 전체 업무 인수와 원격 commit/push는 별도다. 아래 카탈로그 보완·제한 실행 결과는 그 실행 당시 이력이다.

**최신 요청: GCAF·CR1 새 버전 보완을 승인했다.** 승인 반영은 완료했다. 현재 GCAF v4·CR1 v3은 가상 고객 3종씩 렌더·운영자 검토 후 승인됐고 이전 원문/승인은 보존했다. 전체 535/535·browser 22/22·fail/cancel/skip/todo 0이다. 마지막 실제 Hermes 창은 GCAF 시간 초과·필수 기록 미완료, CR1 일부 검토·필수 기록 미완료로 종료했다. 추가 유료 재시도는 하지 않는다. Gate 7·8 전체와 운영 전환은 미완료이며 마지막 실행 기록을 따른다. 과거 진단의 행 번호는 당시 위치다.

상세 실행 명세: [현재 기준과 우선순위](#20-현재-기준과-실행-우선순위), [설계별 작업 명세](#21-설계별-작업-명세), [업체 처리 계약](#22-업체별-입출력과-상태-전이), [오류·재시도](#23-오류와-재시도-결정표), [발송 안전 감사](#24-gate-6-발송-안전-감사-실행안), [실제 Hermes 검증](#25-gate-7-실제-hermes-검증-실행안), [최종 통합·배포 준비](#26-gate-8-최종-통합과-배포-준비), [요구사항 추적](#27-요구사항별-완료-판정표), [인수·복구](#28-운영-인수와-복구-절차).

이 계획의 목표는 **실제 Hermes Agent가 CAL MCP로 고객 작업을 진행하고, 앱이 동일한 승인 입력으로 맞춤 카탈로그 6쪽·고정 제품 브로슈어 10쪽을 준비하며, 모의 발송·회신 중지·카드별 개선 제안까지 연결하는 것**이다. 스크립트가 대신 처리한 성공이나 도구 목록 조회를 Hermes 종단 완료로 취급하지 않는다.

사용자는 상세 계획 수립 후 전체 구현을 지시했다. 승인 카드·이미지·고정 PDF와 운영 설정·DB는 보존하며 격리된 합성 데이터로 구현·검증한다. 아래 완료 표시는 실제 근거가 있는 작업만 뜻한다.

기존 [CAL 구현 계획](PLAN_cal-booklet-mcp.md)은 1~7단계와 자료 제작의 이력을 보존한다. v0.8의 실제 작업 순서·테스트·합격 조건은 이 문서를 정본으로 사용한다. 문서 버전은 DB·캠페인·MCP 프로토콜 버전과 별개다.

## 1. 목표와 완료 범위

### 1.1 개발 완료와 운영 완료의 구분

| 구분 | 완료 조건 | 이 계획의 위치 |
|---|---|---|
| Windows 개발 완료 | 진단 결함 수정, 실제 stdio 6개 업종과 CR1 처리, 실제 Hermes 독립 운영자·가맹점주 처리, 모의 게시·접수·회신·개선, 복구·안전 회귀 통과 | 0~8단계의 필수 목표 |
| 운영 전환 준비 | 검증된 코드와 고정 자료의 배포 가능성, 호스트 점검·필수 설정·보존·복귀 절차 정리 | 8단계에 포함 |
| 실제 운영 완료 | 대상 Mac·DB·저장소·공개 호스트·발신·웹훅·자격·첫 10건 확인의 실제 검증 | 9단계, 별도 운영 조건·실행 승인 필요 |

실제 발신 정보나 Mac 접속 정보가 없어도 0~8단계는 진행할 수 있다. 반면 9단계를 로컬 모의 결과로 완료 처리하지 않는다. 실제 외부 전송·예약 활성화·운영 DB 적용은 구현 검증의 부수 동작으로 실행하지 않는다.

### 1.2 유지할 기존 기능

- `cal` stdio MCP 서버 1개, 업체 처리 도구 13종과 팩 도구 9종.
- 기존 `booklet-v1`과 역사적 legacy·다업종·월간 조사 fixture.
- 승인된 6쪽 원고·장면·R6·Pretendard와 고정 브로슈어 v2.0.
- 앱 작업자·PostgreSQL/PGlite·객체 저장소·Outbox·Inbox·예산·배포 계약.
- 처리권·검토 버전·수신거부·회신 중지·중복 전송 방지와 첫 10건 사용자 확인.

새 MCP SDK, Agent 프레임워크, 별도 예약 엔진, 승인 DB, 고객별 저장소와 영업 웹앱은 만들지 않는다. 기존 생성물의 디자인 개선은 이번 결함 수정 범위가 아니다.

### 1.3 요구사항과 합격 증거

| ID | 요구사항 | 최종 합격 증거 | 주 단계 |
|---|---|---|---|
| R01 | 명시한 fixture 설정·릴리스·업체를 보존한다. | 실제 서버가 요청한 campaign/release를 읽고 다른 fixture로 교체하지 않는다. | 4, 5 |
| R02 | 공유 입력의 불일치를 처리권 전에 발견한다. | 잘못된 master·팩·브로슈어로 active claim과 단계 예산 예약이 생기지 않는다. | 3, 4 |
| R03 | 같은 승인 카드가 조회·선택·조립에 사용된다. | get_master와 pack 조회·계획의 ID·역할·버전 일치, 캠페인 비허용 카드 제외 | 2, 3 |
| R04 | 새 카드 ID의 개선 제안을 저장한다. | GCAF·CR1의 제안 저장, 미등록·초안·타 캠페인 문맥의 거부 | 2, 7 |
| R05 | 팩·문구·장면을 동결한다. | 동결 뒤 3종 변경을 실제 입력 복제본으로 시험해 새 내용 사용 차단 | 3, 6 |
| R06 | 무관한 초안·OS 경로에 영향받지 않는다. | 입력 외 초안 추가·절대 경로·열거 순서 변경에도 지문이 같다. | 3 |
| R07 | 고정 10쪽 자료를 같은 바이트로 제공한다. | 모든 묶음의 PDF SHA가 캠페인 핀과 같고 10쪽 검증 기록이 유효하다. | 3, 5, 7 |
| R08 | 공통 자료 오류를 보존·보류한다. | source·renderer·PDF·cache·pin 오류가 구분되고 profile 수정으로 반복하지 않는다. | 3, 6 |
| R09 | 실제 PNG 6장과 맞춤 PDF를 만든다. | 실제 렌더러 출력·이미지 로드·PDF·레이아웃·SHA 검사 | 5 |
| R10 | 첫 메일 이미지와 후속 링크를 구분한다. | 첫 touch의 정렬된 이미지 6장, 둘째 touch의 이미지 0장·두 자료 링크 | 5, 6 |
| R11 | 제공 중 기능을 예정 기능으로 집계하지 않는다. | GCAF의 예정 지표가 비어 있고 실제 planned 기능의 양성 대조는 집계된다. | 2, 5 |
| R12 | 실제 stdio로 전체 업체 준비를 끝낸다. | 6개 업종과 CR1의 research부터 mark_ready까지 실제 실행 파일 호출·DB 결과 | 5 |
| R13 | 실제 Hermes가 같은 흐름을 수행한다. | GCAF·CR1 각각 실제 모델 도구 이력·검토·자료·초안·준비 완료 | 7 |
| R14 | 카드별 개선을 실제 Agent가 기록한다. | 실제 Hermes의 propose_improvement 호출과 같은 제안 ID의 DB 행 | 7 |
| R15 | 캠페인·모드·형식·단계를 격리한다. | 다른 유효 claim을 포함한 교차 접근 거부, 상대 작업·예산·파일 불변 | 3, 6 |
| R16 | 긴 도구 실행 중 처리권을 유지한다. | 느린 작업의 앱 heartbeat, fence 상실 시 쓰기 거부, 타이머 종료 | 3, 6 |
| R17 | Agent 중단 후 단계 큐를 복구한다. | classify·작성·render·review·outreach의 재점유·체크포인트 대조 | 6 |
| R18 | 발송 전 승인과 최신 정책을 유지한다. | 초기 확인 대기·pause·한도·자격 만료의 전송 차단 | 6 |
| R19 | 회신·거부 후 후속을 중지한다. | 분류 전 중지, 중복 수신 1회 효과, 예정된 후속 취소 | 5, 6 |
| R20 | 불확실한 외부 호출을 무조건 반복하지 않는다. | Orchard·발송 불확실 상태의 대조와 예약 유지, 중복 호출 없음 | 6 |
| R21 | 새 형식이 이전 자동 자료 실험으로 바뀌지 않는다. | 6p feedback의 집계·제안만 실행, 기존 형식 실험은 유지 | 6 |
| R22 | 실제 전송·승인·마스터 수정 도구가 없다. | 정확한 tools/list, 알 수 없는 금지 tool 호출의 거부 | 2, 5, 7 |
| R23 | 승인 PDF를 코드와 함께 배포할 수 있다. | 필수 파일 포함·SHA·소스 일치와 미추적 파일 의존성 검사 | 8 |
| R24 | 증거가 실제 검증한 소스·범위를 식별한다. | 코드 해시·설정 해시·transport·executor·model·simulated 표식과 누락 없는 보고 | 0, 5, 7, 8 |

## 2. 현황과 재검증할 근거

아래 행 번호는 진단 당시 참조이며 구현 중 변경됐다. 파일과 함수 이름을 함께 사용한다. 2.1의 결함 설명은 수정 전 기준선이지 현재 결함 판정이 아니다. 현재 구현·검증 범위는 19장 실행 기록과 20장 상태표를 따른다. 설계상 추가 검증과 외부 운영 조건도 구분한다.

### 2.1 확인된 결함

| 결함 | 현재 근거 | 영향 |
|---|---|---|
| 시험용 업체 조회 실패 | [bootstrap](../../packages/runtime/bootstrap.mjs) 34·42·62행의 createServiceFromEnv, [prep](../../packages/prep/service.mjs) 157행의 context | 실제 stdio next_work 뒤 get_account가 MASTER_CHANGED로 실패한다. |
| 카드 조회 불일치 | [MCP tools](../../packages/mcp/tools.mjs) 22·35행의 masterView | get_master에는 A1~C3만 보이고 새 승인 팩과 다르다. |
| 개선 ID·존재 검사 불일치 | [MCP tools](../../packages/mcp/tools.mjs) 164행, [campaign](../../packages/prep/campaign.mjs) 14·21·24행 | GCAF·CR1이 거부되고 패턴만 바꿔도 이전 master.cards 검사에 막힌다. |
| 동결 검사 누락 | [release](../../packages/master/release.mjs) 9·18·30행, [prep](../../packages/prep/service.mjs) 157행, [팩 저장소](../../packages/booklet/infrastructure/yaml-pack-repository.mjs) 68·77행 | 카드 객체 해시는 기록하지만 실행에서 쓰지 않고 현재 YAML을 다시 읽는다. |
| 예정 기능 오분류 | [formats](../../packages/prep/booklet-formats.mjs) 34행, [metrics](../../packages/core/metrics.mjs) 18·42행 | 제공 중 기능을 planned_features에 집계한다. |

### 2.2 계획에서 추가로 검증할 경계

처리권의 교차 캠페인·형식 접근, 장시간 도구의 heartbeat, 복구된 classify 큐, 축소 검토와 고정 콘텐츠의 관계, 새 형식의 이전 feedback 경로, 승인 파일의 배포 포함을 추가 시험한다. 이는 확인된 5건과 구분한 설계 요구사항이며 아직 실제 재현 결함으로 단정하지 않는다.

참조: [prep의 nextWork·resolveJob](../../packages/prep/service.mjs) 104·134행, [store의 stageExecutor·reconcileJobs](../../packages/core/store.mjs) 63·220행, [Hermes agentSchedules](../../integrations/hermes/sync.mjs) 61행, [engine의 feedback](../../packages/core/engine.mjs) 370행.

### 2.3 기존 증거의 한계

전체 회귀 455건과 MCP 관련 14건의 통과, 6개 업종 앱 모의 접수와 브라우저 26개 검사는 보존한다. 반면 기존 [시험용 MCP 테스트](../../tests/runtime-booklet-fixture.test.mjs)는 도구 노출을 확인하고, [stdio 미리보기](../../tests/browser/mcp-preview.test.mjs)는 팩 미리보기만 수행한다. [coldcall preview](../../scripts/coldcall-preview.mjs) 33행은 executor가 fixture다.

이 결과를 실제 Hermes의 최신 전체 처리 증거로 바꾸지 않는다. 새 계획의 RED 테스트와 별도 stdio·Hermes 게이트를 추가한다.

## 3. 구현 전에 고정할 결정

### 3.1 설정 로딩

명시적인 `--config`, `--release`, `--accounts`, `--data-dir`를 기준으로 한다. [기존 CLI](../../scripts/cli.mjs)는 이미 이 인자와 bootstrap 인자 구조를 사용한다. [MCP 실행 파일](../../scripts/mcp-server.mjs) 23행의 main은 현재 config와 data-dir만 전달하므로 같은 release/accounts 전달을 연결한다. 존재하지 않는 CAL_CONFIG 환경변수를 새 기준으로 가정하지 않는다.

명시 config가 없는 기존 fixture 경로는 보존한다. 명시 fixture config가 있으면 자동 fixture loader가 설정·릴리스·업체를 덮어쓰지 않는다. 필요한 release·accounts가 없거나 맞지 않으면 실패로 보고한다. 제공한 파일이 잘못됐다는 이유로 이전 기본 자료로 대체하지 않는다.

`CAL_FIXTURE_PROPOSAL_FORMAT`은 이전 조회·미리보기 호환 경로다. 그 값만으로 구성한 불일치 배치에는 처리권을 발급하지 않는다. 새 정식 시험은 전체 config와 일치하는 release·accounts를 사용한다.

### 3.2 공통 카드 읽기

기존 YamlPackRepository·createBookletService를 재사용한다. 별도 카드 DB·registry 서비스·복제된 JSON 마스터를 만들지 않는다. 카드 목록, 후보 선택, 프로필 조립과 개선 제안에 같은 승인·캠페인·릴리스 입력 집합을 전달한다.

카드 ID는 기존 [card-draft](../../packages/booklet/domain/card-draft.mjs) 18행의 `^[A-Z][A-Z0-9]{1,15}$` 규칙을 순수 도메인의 공통 상수로 둔다. MCP 스키마는 그 source를 사용하고 저장·계획·설정 검사도 같은 규칙을 따른다. 이전 마스터의 역할별 첫 글자 규칙까지 새 팩에 강제하지 않는다.

6p get_master.cards는 승인·캠페인 허용·릴리스 포함 조건의 교집합을 반환한다. list_packs는 저작용 초안도 표시하므로 두 목록의 전체 원소가 같을 필요는 없다. 실제 승인 후보의 교집합과 ID·역할·버전이 같아야 한다.

### 3.3 개선 제안 문맥

기존 card_id를 유지하고 새 팩의 기준 릴리스·카드 버전·팩 지문을 내부 제안 문맥으로 보관한다. 필요 입력은 선택형 구조화 card_ref로 추가하고 기존 B3 입력은 호환한다. 저장은 기존 improvement_proposals의 JSON을 사용한다.

같은 캠페인의 실제 사용 릴리스·버전과 대조한다. 임의의 다른 릴리스를 지정하는 것으로 승인·캠페인 검사를 우회할 수 없다. 현재 버전이 명확하면 서버가 문맥을 채우고, 여러 사용 버전이 가능하면 모호함을 거부한다. 과거 카드가 현재 파일 목록에서 사라졌어도 검증된 동결 릴리스에 대한 제안은 기록할 수 있어야 한다.

### 3.4 동결 지문과 기존 릴리스

새 6p 릴리스의 입력 집합은 실제 포함된 승인 카드다. pack.cards의 전체 목록이나 무관한 초안을 그대로 해시하지 않는다. 팩 메타데이터는 schema·industry_id·label·frame·count_unit·site_nouns·descriptor_noun 등 출력에 사용하는 필드의 정해진 projection을 사용한다.

새 metadata의 계획 이름은 `master.pack_fingerprint_version`, `master.pack_inputs`, `master.pack_content_hash`다. 지문 버전은 `cal-booklet-pack-inputs/v1`로 명시한다. 기존 pack_content_hash의 의미를 같은 릴리스 ID에서 바꾸지 않는다. 카드 ID·버전·정규화한 pack/scene 경로·장면 바이트 SHA와 승인 근거를 정렬해 구성하며 절대 경로·mtime·디렉터리 순서를 제외한다.

기존 릴리스는 조회·감사·이미 게시한 파일 제공과 booklet-v1 호환을 유지한다. 반면 완전한 입력 지문이 없는 예전 6p 릴리스로 새 2종 자료 작업을 조립할 때는 카드 객체 해시만으로 통과시키지 않는다. 기존 기록을 수정하지 않고 새 릴리스를 등록하거나 보류한다. 안전 검사를 생략하는 legacy fallback을 넣지 않는다.

### 3.5 읽기와 검증의 같은 입력

지문을 검사한 객체와 실제 조립에 사용한 객체가 같아야 한다. 검사 후 loadCard를 다시 호출해 바뀐 YAML을 읽는 경로를 피한다. 렌더링에 사용하는 장면도 검증한 바이트를 기존 콘텐츠 주소 기반 저장소·렌더 캐시로 넘기거나 같은 읽기 결과에서 처리한다.

동결 검증에 mtime 캐시나 장기적인 '이미 검사했다' 플래그를 사용하지 않는다. 새 콘텐츠 보관·선택 엔진을 만들지는 않지만, 개별 작업이 검증한 입력과 다른 바이트를 사용하지 않도록 해야 한다. source 변경 시험은 합격한 기존 입력 사용 또는 명확한 차단 중 하나여야 하며 혼합된 출력은 실패다.

### 3.6 지표와 이전 데이터

새 manifest의 features_used와 planned_feature_ids를 구분한다. planned 여부는 현재 파일이 아니라 배치가 고정한 제품 릴리스의 기능 상태에서 읽는다. ledger의 provided와 release의 released를 혼동하지 않는다.

과거 6p manifest에 예정 기능이 잘못 기록된 경우 공개 파일·불변 manifest를 수정하지 않는다. metrics가 해당 동결 릴리스의 상태와 대조해 잘못된 planned 집계를 배제한다. 근거 상태를 복원할 수 없으면 미확인으로 표시하고 예정 기능으로 추정하지 않는다. 같은 ID의 다른 카드 버전은 분리해서 비교한다.

### 3.7 시험 구성과 DB 단일 소유

공유 시험 구성은 새 소형 `packages/runtime/booklet-fixture.mjs`에 둔다. 이는 기존 여러 fixture loader의 패턴을 따르는 시험 데이터 factory이며 새 실행 엔진이 아니다. coldcall preview·stdio 시험·Hermes 준비가 같은 factory를 사용해 설정 중복을 없앤다.

PGlite는 동일 데이터 폴더의 동시 소유를 허용하지 않는다. 시험은 seed·enrich 후 DB를 닫고 MCP child를 실행한다. MCP 종료·DB 잠금 해제 후 worker를 다시 열어 publish·mock 접수를 진행한다. 운영 PostgreSQL의 병행 실행과 시험 소유 순서를 구분한다.

합성 여부는 account·run metadata와 자료의 가상 표기로 보관한다. 현재 record_facts inputSchema에 없는 synthetic 속성을 fixture 내부 객체에서 그대로 복사해 보내지 않는다. 실제 도구가 선언한 사실 필드만 wire 입력으로 사용한다.

### 3.8 브로슈어와 배포

검증된 현재 PDF를 재사용한다. 결함 수정 중 HTML 렌더러나 원고를 바꾸지 않으며 PDF를 불필요하게 다시 만들지 않는다. 최소 배포 파일은 현재 경로의 product-brochure.pdf·manifest.json·pdf-check.json과 코드에 포함된 원고·렌더러다. 55MB HTML·전체 PNG를 운영 연결에 필수로 요구하지 않는다.

배포는 이 승인 파일들이 실제 코드 릴리스에 포함되는 것을 확인한다. 현재 미추적 출력이 git archive에 자동 포함된다고 가정하지 않는다. 운영에서 누락된 파일을 모델이 재생성해 같은 버전으로 사용하지 않는다.

## 4. 단계 의존성과 작업 소유

```mermaid
flowchart TD
  P0[0 기준선과 보호] --> P1[1 실패 재현]
  P1 --> P2[2 카드와 제안과 지표]
  P2 --> P3[3 동결과 처리권과 준비 검사]
  P3 --> P4[4 일치하는 runtime 시험 구성]
  P4 --> P5[5 실제 stdio와 모의 worker]
  P5 --> P6[6 Skills와 복구와 안전]
  P6 --> P7[7 실제 Windows Hermes]
  P7 --> P8[8 전체 회귀와 인수인계]
  P8 --> P9[9 별도 운영 전환]
```

기본 실행은 순차다. 0~1단계의 gate는 '기준선 확보·의도한 RED 확인'이며, 아직 수정하지 않은 새 RED는 명시한 대기 목록으로만 유지한다. 2단계 이후 각 단계에 배정한 테스트와 기존 관련 회귀는 모두 통과해야 다음 단계로 간다. 남은 RED를 skip이나 기대 실패로 숨기지 않는다.

| 책임 묶음 | 주 파일 | 소유 규칙 |
|---|---|---|
| MCP 카드·제안·성과 | tools.mjs, campaign.mjs, metrics.mjs, booklet-formats.mjs, ID 규칙 | 한 구현자가 계약을 함께 변경한다. |
| 동결·처리권·공통 준비 | prep/service.mjs, master/release.mjs, booklet-service·pack repository, config.mjs | service.mjs는 분할 병렬 편집하지 않는다. |
| runtime·stdio·증거 | bootstrap.mjs, mcp-server.mjs, 시험 factory·prepare script·stdio helper | fixture 로딩과 실제 child 인자가 일치해야 한다. |
| Hermes·예약·복구 | sync.mjs, Skills, local runbook, engine feedback | 예약 변경과 복구 검사를 같은 소유자가 검증한다. |
| 최종 통합 검증 | 전체 테스트·증거·계획·인계 | 통합 담당자가 실제 전체 결과로 체크한다. |

추후 병렬 작업을 선택해도 서로 같은 service·fixture helper를 중복 편집하지 않는다. 작업자는 기존 사용자 변경과 다른 작업자의 변경을 되돌리지 않으며, 단계 gate 전에 통합 검증을 수행한다. 현재 계획 수립에서는 병렬 구현을 시작하지 않는다.

## 5. 0단계 기준선과 변경 보호

**목표:** 수정 전 실제 소스·환경·필수 입력과 실패를 식별한다. **선행:** 없음.

### 작업

- [x] 0.1 git status·branch·현재 diff·미추적 파일을 기록하고 원래 있던 변경과 새 변경을 구분한다.
- [x] 0.2 기본 Node와 번들 Node의 실제 버전을 확인하고 모든 gate를 Node 24로 실행한다.
- [x] 0.3 현재 카드·장면·승인 기록·원고·PDF·manifest·pdf-check·폰트의 SHA를 기록한다.
- [x] 0.4 기존 전체 회귀와 MCP·브라우저 관련 시험을 다시 실행한다. 누락 자산으로 skip된 필수 시험은 합격으로 세지 않는다.
- [x] 0.5 실제 stdio next_work 뒤 get_account 실패, 카드 조회·ID 거부·예정 기능 오분류를 새 격리 데이터로 재확인한다.
- [x] 0.6 현재 테스트가 실제로 호출하는 경로·renderer·provider·executor를 기록한다.
- [x] 0.7 3장의 metadata·호환·시험 정책을 구현 전 기준으로 기록한다.

### 산출물과 gate

`runtime/cal-mcp-v0.8/<run>/baseline.json`에 코드·설정·자산 지문, Node·브라우저·현재 Hermes 버전의 관찰값, 테스트와 실패 요약을 저장한다. 실제 인증값은 저장하지 않는다.

Gate 0은 기존 기준선과 5건의 원인이 구분되는 상태다. 기존 실패가 새 결함인지 환경 문제인지 식별하지 않은 채 구현하지 않는다. baseline 455건이라는 숫자를 앞으로의 고정 기대 개수로 사용하지 않는다.

## 6. 1단계 진단 반례와 계약 시험

**목표:** 수정 전에 현재 공개 API에서 실패하는 재현을 남긴다. **선행:** Gate 0.

### 변경 범위

기존 tests/mcp.test.mjs, runtime-booklet-fixture.test.mjs, mcp-6p.test.mjs, coldcall-contract.test.mjs, booklet-6p-flow.test.mjs, review-metrics.test.mjs를 우선 확장한다. 동결·안전 사례가 커지면 전용 tests/booklet-pack-freeze.test.mjs를 추가한다. 새 테스트 프레임워크는 추가하지 않는다.

### RED

- [x] 1.1 명시 config·release·accounts를 가진 fixture가 그대로 읽혀야 한다는 시험을 추가한다.
- [x] 1.2 형식만 바꾼 불일치 배치는 claim을 발급하지 않아야 한다는 시험을 추가한다.
- [x] 1.3 6p get_master.cards가 새 승인·캠페인 허용 카드 집합을 반환해야 한다는 시험을 추가한다.
- [x] 1.4 GCAF·CR1의 카드별 제안 저장과 미등록·초안 거부 시험을 추가한다.
- [x] 1.5 지문이 동결된 뒤 카드·pack projection·scene 바이트를 바꾼 시험을 추가한다.
- [x] 1.6 제공 중 기능만 사용한 manifest·metrics의 planned 집계가 비어 있어야 한다는 시험을 추가한다.
- [x] 1.7 같은 카드의 과거 잘못된 manifest를 조회해도 planned 오분류가 없어야 한다는 시험을 추가한다.

### RED 품질 기준

각 시험은 실제 기존 함수·MCP 경로의 잘못된 결과 때문에 실패해야 한다. 파일·모듈 미존재, 구문 오류, 자산 누락, PGlite 잠금 충돌이나 네트워크 장애를 진단 결함의 RED로 세지 않는다. 어떤 기대값이 어떤 결과와 달랐는지 기록한다.

소스 변조 시험은 격리된 팩·승인·장면 복사본 또는 기존 주입 포트를 사용한다. 실제 master/packs·고정 PDF·사용자 파일을 직접 고치지 않는다. 준비 helper는 설정·DB·데이터만 만들고 결과를 미리 통과 상태로 주입하지 않는다.

### Gate 1

5개 원인과 T01~T14의 해당 반례가 의도대로 실패하고 이전 형식의 기존 관련 시험은 유지돼야 한다. 여기서 코드를 먼저 고쳐 RED 증거를 잃지 않는다. 현재 실패 목록을 2~4단계 담당으로 배정한다.

## 7. 2단계 공통 카드와 개선 제안과 성과

**목표:** Agent와 앱의 카드 식별·존재·버전·기능 의미를 일치시킨다. **선행:** Gate 1.

### 대상 함수

- [createCalMcpServer](../../packages/mcp/index.mjs) 25행: 같은 booklet service·승인 입력을 prep·tool 조회에 연결한다.
- [createCalTools·masterView](../../packages/mcp/tools.mjs) 49·22행: 6p 카드 읽기와 inputSchema.
- [createBookletService](../../packages/booklet/infrastructure/booklet-service.mjs) 48행, [YamlPackRepository](../../packages/booklet/infrastructure/yaml-pack-repository.mjs) 11행: 기존 조회를 확장한다.
- [recordProposal·campaignStatus](../../packages/prep/campaign.mjs) 21·38행: 실제 사용 릴리스의 문맥 검증·저장·조회.
- [manifestFields](../../packages/prep/booklet-formats.mjs) 34행, [campaignMetrics](../../packages/core/metrics.mjs) 18행: 고정 제품 근거의 feature 상태와 카드 버전.

### GREEN 카드 읽기와 ID

- [x] 2.1 순수 도메인의 공통 CARD_ID 규칙을 정하고 schema·저장·계획·새 팩 검증에서 재사용한다.
- [x] 2.2 승인·업종·캠페인 허용·릴리스 포함 조건의 카드 조회를 기존 booklet service에 연결한다.
- [x] 2.3 get_master.cards에 ID·version·industry·segment·variants·perspective·features·slots·기준 참조를 반환한다.
- [x] 2.4 get_card·계획 후보와 동일 카드 참조인지 대조한다. 초안은 저작 조회에만 남긴다.
- [x] 2.5 booklet-v1의 이전 cards 응답과 도구 13종 계약은 유지한다.

### GREEN 개선 제안

- [x] 2.6 MCP inputSchema와 내부 proposalShape의 ID를 함께 수정한다.
- [x] 2.7 master.cards만 확인하는 존재 검사를 같은 캠페인의 승인 팩·동결 릴리스로 확장한다.
- [x] 2.8 버전이 모호한 새 카드 제안은 card_ref를 요구하고, 현재 단일 문맥은 서버가 채운다.
- [x] 2.9 card_ref와 실제 사용 릴리스·카드 버전을 대조하고 기존 proposal JSON에 문맥을 보관한다.
- [x] 2.10 과거 릴리스에 대한 제안·미등록·초안·다른 캠페인·열린 제안 한도·중복을 검증한다.
- [x] 2.11 제안 저장 전후 master·카드·브로슈어 SHA와 material pointer가 바뀌지 않았음을 확인한다.

### GREEN 성과

- [x] 2.12 markReady에서 frozen product를 format의 manifestFields에 전달한다.
- [x] 2.13 features_used는 사용 기능을, planned_feature_ids는 frozen product에서 planned인 사용 기능만 담는다.
- [x] 2.14 metrics는 member의 frozen product release와 대조해 과거 오분류 manifest도 잘못 집계하지 않는다.
- [x] 2.15 같은 카드 ID의 버전·팩 지문이 다른 결과를 구분할 수 있는 참조·집계를 제공한다.
- [x] 2.16 후속·중복 회신·여러 이벤트를 신규 업체 성과로 중복 계산하지 않는다. 버전별 집계와 전체 합계가 맞아야 한다.

### REFACTOR와 Gate 2

같은 ID 패턴·카드 조건을 각 파일에 복사하지 않는다. 데이터 값·버전 참조는 기존 JSON 구조를 확장하고 DB 마이그레이션을 먼저 추가하지 않는다.

T03~T09와 기존 MCP·booklet-v1·metrics 시험이 통과해야 한다. 테스트가 lookup 오류를 피하려고 GCAF 대신 B3를 쓰거나 card_id를 생략하면 실패다. 이 단계 이후 초기 5건 중 카드 조회·제안·지표 3건이 실제 경로에서 해결돼야 한다.

## 8. 3단계 동결과 처리권과 공통 준비 검사

**목표:** 잘못된 공통 입력과 작업 범위로 비용·콘텐츠·상태를 확정하지 않는다. **선행:** Gate 2.

### 대상 함수와 파일

[masterRelease](../../packages/master/release.mjs) 9행, [팩 loadPack·loadCard](../../packages/booklet/infrastructure/yaml-pack-repository.mjs) 37·77행, [prep nextWork·resolveJob·context·renderStage·markReady](../../packages/prep/service.mjs) 104·134·157·445·588행, [config](../../packages/core/config.mjs), [브로슈어 어댑터](../../packages/booklet/product-brochure/render.mjs) 11행, [마이그레이션 006](../../db/migrations/006_booklet_6p.sql).

### RED와 GREEN 지문

- [x] 3.1 현재 카드 객체 해시와 다른 새 지문 형식을 명시하고 입력 집합을 release metadata에 기록한다.
- [x] 3.2 팩 projection·카드 원문/정규화 값·승인 근거·선택 장면 SHA를 같은 순서로 계산한다.
- [x] 3.3 승인 record의 card_sha256·scene SHA와 배포 파일을 대조한다.
- [x] 3.4 동일 입력의 순서·OS 경로·mtime 변경은 해시를 바꾸지 않으며 실제 출력 입력의 변경은 바꾼다.
- [x] 3.5 릴리스 밖 초안의 추가는 해당 배치의 해시에 영향을 주지 않는다.
- [x] 3.6 old 6p metadata의 부족한 동결은 보류하고, 새 등록을 요구한다. 기존 release 행과 ID는 수정하지 않는다.
- [x] 3.7 metadata 검증과 조립에 같은 읽기 결과를 사용한다. 장면 읽기의 동시 변경도 혼합된 출력으로 이어지지 않는다.
- [x] 3.8 의미가 바뀐 지문은 새 product·industry·material ID를 생성하고 기존 immutable release 등록 검사를 유지한다.

### GREEN claim 전후 검사

- [x] 3.9 nextWork에서 동결 master·product·pack·brochure의 준비 검사를 claim·reserve 전에 수행한다.
- [x] 3.10 비교할 현재 입력과 동결 입력 집합이 같은지 검사하고, 오류 원인을 not_ready/details로 보관한다.
- [x] 3.11 claim 발급 뒤 콘텐츠 변경도 context·저장·렌더·준비 경계에서 다시 차단한다.
- [x] 3.12 긴 파일·API 작업을 DB의 전역 claim 잠금 안에 유지하지 않는다. 잠금 안에서는 확인된 참조와 상태를 원자적으로 점유한다.
- [x] 3.13 resolveJob의 서버 campaign·mode·proposal_format 범위를 확인한다. 읽기와 쓰기에 동일 범위를 적용한다.
- [x] 3.14 형식이 바뀐 대기 배치를 잘못된 도구로 점유하지 않는다. 동일 campaign 전환은 정리 후 수행한다.

### GREEN 공통 브로슈어와 스키마

- [x] 3.15 새 정식 2종 자료 경로에 version·PDF SHA·검증 파일을 필수로 검사한다. 팩 preview·단위 fixture와 구분한다.
- [x] 3.16 source·renderer·PDF·cache·pin 오류 코드와 messages를 준비 결과에 보존한다.
- [x] 3.17 공통 자료 오류는 profile 재작성으로 되돌리지 않고 공유 예외로 보류한다.
- [x] 3.18 6p profile 경로의 DB 최소 스키마를 006 적용 상태로 검사한다. 시작 중 자동 운영 migration은 수행하지 않는다.
- [x] 3.19 필수 파일 누락·잘못된 MIME·PDF 수·PNG 순서·상대 경로와 실제 pack URL을 검사한다.

### GREEN 긴 작업과 fence

- [x] 3.20 오래 실행되는 앱 도구에 owner·fence·lease 조건의 내부 heartbeat를 연결한다.
- [x] 3.21 lease·fence를 잃은 작업은 저장을 확정하거나 다음 claim을 발급하지 않는다.
- [x] 3.22 성공·오류·취소·프로세스 종료에서 heartbeat를 정리한다. 새 MCP renew 도구를 만들지 않는다.
- [x] 3.23 만료·재점유·중지 중 진행된 외부 요청은 기록된 요청 상태를 대조한다. 불확실 호출을 실패로 추정하지 않는다.

### Gate 3

T10~T24와 기존 동결·claim·브로슈어·budget·migration 시험이 통과해야 한다. 오류 처리의 목표 결과는 다음과 같다.

| 발견 시점 | 상태·예산·파일의 기대 결과 |
|---|---|
| claim 전 공유 입력 오류 | claim 0, owner/attempt/fence 점유 없음, 단계 예산 추가 예약 없음, 원인 조회 가능 |
| claim 뒤 콘텐츠 오류 | 해당 작업 보류 또는 명확한 거부, 새 IR·새 render·발송 준비로 진행하지 않음 |
| 외부 호출 뒤 lease 상실 | 확정 쓰기·무조건 재호출 없음, 미확인 요청의 대조 근거 유지 |
| 승인된 기존 파일 재사용 | 저장된 SHA 검증 후 재사용, 깨진 키를 덮어쓰지 않음 |

## 9. 4단계 일치하는 runtime 시험 구성

**목표:** 실제 MCP 실행 파일이 새 캠페인과 같은 파일·DB를 읽게 한다. **선행:** Gate 3.

### 변경 범위

- packages/runtime/bootstrap.mjs의 createServiceFromEnv.
- scripts/mcp-server.mjs의 main과 옵션 전달.
- 새 packages/runtime/booklet-fixture.mjs의 시험 데이터 factory.
- 새 scripts/prepare-booklet-mcp-fixture.mjs의 안전한 준비 entry.
- scripts/coldcall-preview.mjs의 중복 fixture 설정·업체 생성 부분.
- tests/runtime-booklet-fixture.test.mjs와 필요한 helpers.

새 파일 이름은 계획된 산출물이다. 현재 존재하는 실행 명령으로 표시하지 않는다.

### GREEN 설정 우선순위

- [x] 4.1 명시 config와 기본 자동 fixture loader를 구분한다.
- [x] 4.2 명시 release·accounts 파일과 config의 참조가 맞는지 검증한다.
- [x] 4.3 MCP main에서 기존 CLI와 같은 release/accounts 인자를 bootstrap에 전달한다.
- [x] 4.4 명시 파일 누락·mode 충돌·지원하지 않는 포맷은 명확하게 실패시킨다.
- [x] 4.5 fixture에서도 real provider를 선택하지 않으며 예약된 수신자와 synthetic 표식을 검증한다.
- [x] 4.6 기존 no-config legacy·multi-industry·monthly fixture 결과와 공개 웹 fixture 금지를 유지한다.

### GREEN 공유 데이터 factory

- [x] 4.7 master·승인 카드·승인 장면·현재 고정 브로슈어로 6개 업종과 CR1의 같은 릴리스를 만든다.
- [x] 4.8 mode=fixture, executor=hermes_mcp, monthly research 비활성, 해당 카드·업종·같은 PDF pin을 구성한다.
- [x] 4.9 fixture 발신·reserved example 수신자, 명확한 role·subsegment·합성 사실·기준일·색·관찰을 준비한다.
- [x] 4.10 숫자·관점이 맞아야 한다. 예를 들어 독립 운영자에 기존 HQ 32개점 사실을 복사하지 않는다.
- [x] 4.11 임의 run 폴더에 config·release·accounts·synthetic-facts·manifest를 저장한다. 같은 folder의 명시 파일은 재실행 시 조용히 바꾸지 않는다.
- [x] 4.12 해당 설정으로 초기화·배치·enrich만 실행하고 DB를 닫는다. 준비 entry가 Hermes 단계를 대신 완료하지 않는다.
- [x] 4.13 preview는 같은 factory에 executor=fixture를 명시적으로 선택해 기존 역할을 유지한다. 보고서에 executor를 남긴다.

정상 모의 접수 사례는 fixture에 한해 initial_user_check_sends=0을 명시한다. 별도 안전 사례는 10을 사용해 승인 전 호출 0을 검증한다. 실제 운영 설정의 10을 바꾸지 않는다. 시험 날짜·달력과 후속 시점의 근거 유효성은 각 사례에 명시하며, 정책 검사를 끄는 방식으로 follow-up을 통과시키지 않는다.

### fixture 안전 조건

운영 DATABASE_URL·Resend 키를 주입하지 않는다. 외부 메일 공급자 객체를 만들거나 계정 설정을 live로 바꾸는 동작이 없다. factory의 날짜·예산·달력은 합성 시험 값이며 실제 운영 정책으로 복사하지 않는다. 원래 설치된 Hermes 홈·인증은 이 단계에서 수정하지 않는다.

factory는 승인된 version·SHA와 현재 manifest를 대조한다. 검증 파일을 다시 만들었거나 pin이 달라졌다는 이유로 현재 PDF SHA를 새 승인 값으로 자동 채택하지 않는다.

### Gate 4

T01·T02·T25~T28과 기존 bootstrap·fixture 시험이 통과해야 한다. 새 설정의 identity·release·pack fingerprint·brochure pin을 실제 MCP에서 조회하고, next_work 뒤 get_account가 정상 업체 상태를 반환해야 한다. 단순 tool 목록 통과는 불충분하다.

## 10. 5단계 실제 stdio와 모의 게시·발송

**목표:** 모델을 사용하지 않는 자동 클라이언트로 실제 서버와 앱의 연결을 모든 대상에서 검증한다. **선행:** Gate 4.

### 테스트 구조와 변경 범위

새 tests/helpers/mcp-stdio.mjs로 기존 browser/mcp-preview.test.mjs의 실제 child·JSON-RPC 패턴을 재사용한다. 새 tests/browser/mcp-coldcall-flow.test.mjs에 실제 렌더링을 사용하는 검증을 둔다. 공통 renderer를 fakeRenderer로 바꾸지 않는다. 보조 도구가 필요해도 실제 business stage는 기존 API·MCP만 호출한다.

```mermaid
sequenceDiagram
  participant S as 시험 준비
  participant M as 실제 MCP child
  participant C as JSON RPC 시험 클라이언트
  participant W as 모의 작업자
  S->>S: 같은 config와 release로 seed 및 enrich
  S->>S: DB close
  C->>M: initialize 및 tools list
  C->>M: 업체별 research부터 mark ready
  M-->>C: 실제 렌더와 검토와 준비 결과
  C->>M: stdin end
  M-->>C: 종료와 DB 잠금 해제
  W->>W: 같은 설정으로 DB open
  W->>W: publish 및 fixture provider 접수
  W->>W: 회신과 후속 중지와 집계
```

### 실제 서버 클라이언트 조건

- [x] 5.1 process.execPath와 scripts/mcp-server.mjs를 실제 child로 시작한다. cwd·인자·env를 기록한다.
- [x] 5.2 initialize를 완료한 뒤 요청하고, stdout의 모든 비어 있지 않은 줄이 JSON-RPC인지 검사한다.
- [x] 5.3 각 request에 유한 timeout을 적용하고 exit·EOF·parse 실패·isError를 구분한다.
- [x] 5.4 timeout은 프로세스 종료 증거가 아니다. 같은 child 상태를 확인하며 재시작·중복 호출을 하지 않는다.
- [x] 5.5 요청 ID별 응답을 연결하고 종료 때 listeners·pending promises·process·DB를 정리한다.
- [x] 5.6 Hermes가 받는 inputSchema와 structuredContent를 사용한다. 테스트에서 prep 함수를 직접 호출해 단계를 건너뛰지 않는다.

### 업체별 MCP 실행 순서

1. next_work(research)로 claim을 발급하고 get_account·get_master를 읽는다.
2. 해당 합성 근거를 record_facts로 저장하고 final=true를 보낸다.
3. classify에 일치하는 세부 업종을 제안하고 앱이 계산한 역할·규모를 확인한다.
4. run_orchard의 fixture 계획과 draft.profile을 받는다. 실제 OpenAI 실행이라고 기록하지 않는다.
5. save_booklet_profile로 근거 있는 값을 저장하고 render_booklet을 실행한다.
6. PNG·맞춤 PDF·공통 10쪽 연결·QA를 확인하고 record_review를 기록한다.
7. save_email_draft와 mark_ready를 호출한다.
8. status와 개선 제안을 통해 같은 card_ref가 연결되는지 확인한다.

protocol 시험의 합성 검토 verdict는 도구 계약 검증이다. 실제 Agent가 네 관점·이미지를 검토했다는 증거는 7단계에서 별도로 확보한다.

### 결과와 후속 검증

- [x] 5.7 GCAF·GRET·GFIT·GBEA·GEDU·GHOM의 실제 stdio 준비를 각각 완료한다.
- [x] 5.8 CR1은 독립 운영자 카드와 다른 franchisee 사실·역할로 추가 완료한다.
- [x] 5.9 실제 이미지 6장·맞춤 PDF 1개·고정 PDF 1개·layout/check·파일 SHA를 검사한다.
- [x] 5.10 source·card_ref·booklet version·검토·초안·manifest가 같은 결과를 가리키는지 확인한다.
- [x] 5.11 MCP child를 완전히 종료한 뒤 같은 DB를 worker로 열어 publish와 mock 접수를 확인한다.
- [x] 5.12 provider는 기존 fixtureProvider이고 메시지는 simulated=true·reserved recipient·mock receipt여야 한다.
- [x] 5.13 최초 HTML의 순서 있는 6개 PNG URL·텍스트의 두 링크·수신거부·회신 연결을 검사한다.
- [x] 5.14 반복 batch·재실행은 동일 완료 작업·메시지를 재사용하고 추가 모의 접수를 만들지 않는다.
- [x] 5.15 연관 reply를 ingest하고 분류 전에 pause, 중복 대조, 후속 중지와 지표 의미를 확인한다.
- [x] 5.16 실제 getArtifact의 바이트를 manifest와 대조한다. 정적 export·HTTP 라우팅·메일 프로그램 검증의 범위를 구분한다.
- [x] 5.17 Desktop 1440·Mobile 390의 자료·메일 미리보기를 재확인한다. 이미지 로드·넘침·존재하는 링크만 제공하는지 검사한다.

제품 PDF 직접 링크뿐 아니라 catalogue HTML을 제공하는 경우 그 경로의 상대 링크도 확인한다. 로컬 export에서 URL을 바꾼 결과를 원래 공개 HTTP 주소가 유효하다는 증거로 사용하지 않는다. 실제 웹 라우팅은 기존 app을 별도 단일 소유 단계로 열어 pack header·응답 MIME·바이트 SHA를 대조한다.

### Gate 5

7개 업체가 오류 없는 실제 stdio 준비와 모의 worker 연결을 완료해야 한다. 필수 browser 시험은 skip 0이고 mock renderer 사용 0이다. 실제 mail provider 호출은 0이다. 객체·DB·tool transcript와 report가 일치해야 하며 수동 DB verdict 삽입은 허용하지 않는다.

## 11. 6단계 Skills와 예약과 실패 복구

**목표:** 정상·중단·공유 오류에서 Agent가 같은 절차를 수행하게 한다. **선행:** Gate 5.

### 대상 위치

[agentSchedules](../../integrations/hermes/sync.mjs) 61행, integrations/hermes/skills/의 research·brand·opportunity·build·review·outreach·reply·learn·pack-author, [engine feedback](../../packages/core/engine.mjs) 370행, [lease·완료·복구](../../packages/core/store.mjs) 172·179·220행과 관련 기존 테스트.

### GREEN 다업종 절차

- [x] 6.1 prospect-research와 opportunity-match에서 메뉴 전제 대신 업종별 공식 운영 근거를 사용한다.
- [x] 6.2 get_master·get_card의 실제 새 응답·card_ref와 Skill의 기대 필드를 맞춘다.
- [x] 6.3 6p에서 save_booklet_profile만 사용하고 카드 고정 문구·IR·10쪽 자료는 다시 쓰지 않는다.
- [x] 6.4 공통 지문·PDF·readiness 오류는 profile repair와 구분해 운영 예외로 보고한다.
- [x] 6.5 네 관점·이미지 검토와 수정 2회 뒤 profile_diff 검토의 전제를 명시한다.
- [x] 6.6 campaign-learn에 새 카드·버전·지표 의미·제안 중복과 근거를 반영한다.

### GREEN 예약과 큐 복구

- [x] 6.7 research 예약이 research뿐 아니라 미처리·복구된 classify도 조회한다.
- [x] 6.8 build가 분석·작성·render를, 다른 예약이 review·outreach를 독립적으로 회수한다.
- [x] 6.9 claim_next=false·다음 claim 예산 부족·Agent 종료 뒤에도 다음 단계가 고립되지 않는다.
- [x] 6.10 한 실행에서 처리한 서로 다른 업체 수를 한도와 대조한다. 같은 업체의 여러 단계로 한도를 오판하지 않는다.
- [x] 6.11 기존 예약 ID·사용자 pause·다른 Skill과 일정은 보존한다. Windows에서 실제 운영 cron을 활성화하지 않는다.

### GREEN 피드백의 책임 경계

- [x] 6.12 booklet-6p feedback은 기존 카드·세그먼트의 집계와 제안함을 사용한다.
- [x] 6.13 이전 createPack 기반 자료 후보·자동 material pointer 승격을 새 6p 승인 팩·10쪽 PDF에 적용하지 않는다.
- [x] 6.14 이전 캠페인 실험·정책·통계 시험은 유지한다. 새 형식의 반복 feedback에서 master·PDF·pointer가 그대로인지 검사한다.

### 실패 복구 시험

- [x] 6.15 classify·booklet_write·render·review·outreach 경계에서 Agent 종료를 재현한다.
- [x] 6.16 완료 checkpoint를 재사용하고 미완료 claim은 정책에 따라 만료·재점유한다.
- [x] 6.17 장시간 실행의 갱신·fence 손실·재점유 충돌을 검사한다.
- [x] 6.18 같은 campaign의 잘못된 형식 및 다른 campaign·mode의 유효 claim도 거부한다.
- [x] 6.19 새로운 claim은 pause에서 발급되지 않는다. 이미 실행 중 결과는 기존 pause·fence 정책과 일치하고 새 다음 claim·전송을 시작하지 않는다.
- [x] 6.20 첫 10건 확인·일 한도·영업일·자격 만료·회신·거부·반송·unknown send를 각각 검사한다.
- [x] 6.21 공통 오류·불확실 외부 호출에서 반복 비용을 숨기거나 예약을 임의로 해제하지 않는다.

### Gate 6

T15~T24·T35~T45와 기존 Hermes sync·delivery·fencing·feedback 회귀가 통과해야 한다. source 변경을 profile repair로 해결했다고 보고하거나 unknown send를 새 키로 재전송하면 실패다.

## 12. 7단계 실제 Windows Hermes 검증

**목표:** 실제 모델이 최신 도구·자료·Skills로 작업했음을 확인한다. **선행:** Gate 6. 이 단계의 모델 호출은 계획 작성 중 실행하지 않는다.

### 호출 전 확인

- [x] 7.1 기존 전용 Hermes home·CLI 버전·프로필·제공자·모델을 관찰하고 유지한다. 자동 업그레이드·재로그인·토큰 복사는 하지 않는다.
- [x] 7.2 설치 CLI의 help로 지원 옵션·toolset·timeout 의미를 확인한다. run-budget 같은 값을 금액 상한으로 추정하지 않는다.
- [x] 7.3 실제 이미지 분석과 하위 검토 기능을 사용할 수 있는 허용 범위를 확인한다. CAL-only preview를 전체 검토로 세지 않는다.
- [x] 7.4 합성 시험 DB·factory 파일·모의 provider·생성 근거·같은 브로슈어 핀을 확인한다.
- [x] 7.5 계정·실제 수신자·운영 예약·외부 mail provider가 연결되지 않았음을 확인한다.
- [x] 7.6 외부 모델 비용·실행 시간·최대 turn과 시도 한도를 기록한다. 정확한 비용을 알 수 없으면 과금 보장을 주장하지 않는다.

### 연결과 실행

- [x] 7.7 승인한 CAL 소유 Skill만 기존 안전 설치 경로로 동기화하고 다른 파일을 보존한다.
- [x] 7.8 실제 Hermes mcp test에서 서버·도구 22종을 확인한다. 이것은 연결 확인으로만 기록한다.
- [x] 7.9 GCAF와 CR1의 분리된 합성 사례를 각각 준비하고, 실제 모델에 해당 처리권과 근거를 사용하도록 요청한다.
- [ ] 7.10 실제 모델이 record_facts·classify·run_orchard·save_booklet_profile·render_booklet·record_review·save_email_draft·mark_ready를 호출했는지 확인한다.
- [x] 7.11 이미지·세 관점 하위 검토를 사용할 수 있는 실제 도구를 확인하고 검토 이력을 기록한다. 사용할 수 없으면 완전 검토로 합격 처리하지 않는다.
- [ ] 7.12 최신 승인 버전의 같은 사례에서 status와 propose_improvement를 호출해 실제 DB 저장까지 확인한다. 이전 GCAF v1~v3·CR1 v1~v3 저장은 보존했지만 최신 GCAF v4 실행은 미완료다.
- [ ] 7.13 종료 후 해당 DB를 worker로 열어 모의 게시·접수·reply pause까지 확인한다.
- [x] 7.14 모델의 최종 텍스트와 실제 DB·파일·MCP 이력이 다르면 실제 상태를 기준으로 실패·부분 완료를 보고한다.

### 금지와 중단 조건

인증·모델 호출 문제가 있으면 해결되지 않은 상태를 기록하고, 코드·stdio 검증을 모델 완료로 바꾸지 않는다. 이미 시작된 모델 세션의 timeout만 보고 같은 작업을 새 세션으로 반복하지 않는다. 실제 세션·child·DB 상태를 확인한 뒤 미완료 단계만 정책 안에서 재개한다.

브랜드 자산 생성이나 승인 도구·운영 권한이 필요하다는 이유로 native terminal·임의 파일 쓰기를 영업 프로필에 추가하지 않는다. 고객의 실제 운영 자료와 인증정보는 프롬프트·보고서에 넣지 않는다.

### Gate 7

GCAF 독립 운영자와 CR1 가맹점주가 각각 실제 Hermes로 준비·검토·개선 제안을 완료해야 한다. 모델 출력만이 아니라 실제 도구 호출, DB 버전·검토·초안·제안, 파일 SHA와 모의 결과가 연결돼야 한다. 사용된 Orchard가 fixture이면 그 제한을 보고한다. 실제 전송은 0건이다.

## 13. 8단계 전체 회귀와 배포 준비와 인수인계

**목표:** 로컬 목표의 전체 증거를 확인하고 다음 구현자·운영자가 재실행할 수 있게 한다. **선행:** Gate 7.

- [x] 8.1 Node 24의 scripts/check.mjs로 문법·JSON·단위·통합·참조 Harness 전체를 실행한다.
- [x] 8.2 기존 browser와 새 실제 stdio browser 시험을 순차 실행한다. 필수 새 시험의 skip은 0이어야 한다.
- [x] 8.3 일반 6p·booklet-v1·legacy·다업종·월간 조사·소매 팩 저작·배포 회귀의 보존을 확인한다.
- [ ] 8.4 새 6p 실제 stdio·실제 Hermes·mock worker·실패 복구의 증거를 요구사항 R01~R24와 대조한다.
- [x] 8.5 보호한 승인 원고·scene·PDF가 요청 없는 변경 없이 유지됐는지 baseline SHA와 비교한다. 승인된 현재 카드 경로 2개 변경과 역사적 원문 보존을 구분한다.
- [x] 8.6 테스트와 도구가 기존 사용자 변경을 되돌리거나 test-only 예외로 안전 검사를 생략하지 않았는지 검토한다.
- [x] 8.7 승인 PDF·manifest·검사 기록·원고·렌더러의 최소 파일 묶음을 배포 입력으로 식별하고 누락 시 readiness 실패를 검증한다.
- [x] 8.8 Git archive는 추적한 커밋 파일만 포함한다는 기존 계약과 실제 필수 파일 추적·패키징 상태를 대조한다. 계획 작성·로컬 시험만으로 push·배포하지 않는다.
- [x] 8.9 환경 의존 doctor 항목과 롤백·기존 pause·클라우드 수신 보존 절차를 갱신한다.
- [x] 8.10 아래 문서를 현재 증거에 맞춰 갱신하고 완료·미검증 상태를 구분한다.

갱신 문서: 본 계획, PLAN_cal-booklet-mcp.md, HANDOFF_cal-booklet-mcp.md, system-design-v0.8.md의 현재 판정, runbooks/hermes-windows-local.md, runbooks/coldcall-two-materials.md, 제품 브로슈어 QA와 필요한 README 연결.

8.1~8.3·8.5~8.10의 기계 검사·문서·배포 입력은 Gate 7과 독립적인 선행 작업으로 검증했다. 8.4와 Gate 8 전체는 미완료다. 최신 로컬 bundle은 필수 5종·R6·새 승인 이력을 포함한 523개 파일·미추적 입력 34개이며 정식 Git 릴리스가 아니다. 실제 Hermes 전 단계·성공 자료 모의 접수가 빠져 있으므로 전체 요구사항 인수로 승격하지 않는다.

### Gate 8와 Windows 완료 감사

체크된 모든 요구사항은 실제 생성물·DB·명령 결과·transport·model과 맞아야 한다. 전체 455 또는 그 이상의 숫자만으로 감사하지 않는다. 여러 실패를 서로 다른 환경 탓으로 덮거나 과거 preview·fixture 성공을 재사용해 미검증 항목을 체크하지 않는다.

0~8단계가 통과하면 Windows 개발 목표의 완료를 기록한다. 9단계의 운영 완료나 실제 전달률을 같이 주장하지 않는다.

## 14. 9단계 별도 운영 전환

**선행:** Windows Gate 8, 실제 호스트·계정·채널 정보와 별도 운영 실행 승인.

- [ ] 9.1 Mac mini의 사용자·Hermes home·기존 모델·Gateway·Node·브라우저·폰트·StoreManager 경로를 확인한다.
- [ ] 9.2 승인된 non-fixture 제품·팩·브로슈어·정책·모델·예산을 실제 운영 설정에 등록한다.
- [ ] 9.3 PostgreSQL·저장소·공개 HTTPS·웹훅·수신거부·발신·회신 도메인의 실제 연결을 확인한다.
- [ ] 9.4 secrets와 운영 설정을 Git·공개 파일·stdout에 포함하지 않는다. 기존 파일·프로필을 덮어쓰지 않는다.
- [ ] 9.5 host readiness·schema·릴리스 SHA·필수 파일·클라우드 이벤트 수신을 확인한다.
- [ ] 9.6 Mac에서 실제 MCP·Hermes·렌더·복구를 다시 검증한다. Windows PDF를 재생성할 필요가 없으면 승인 파일을 그대로 사용한다.
- [ ] 9.7 사용자 pause를 유지한 상태로 예약·서비스의 소유와 중복 방지를 확인한다.
- [ ] 9.8 실제 연락 자격·수신자·처음 10건 확인을 승인한 뒤에만 제한된 전송을 진행한다.
- [ ] 9.9 실제 채널의 접수·회신·중지·반송·불확실 응답과 상담 인계를 기록한다.
- [ ] 9.10 실패한 배포·롤백·재부팅·Mac 중단 중 클라우드 수신 보존을 운영 계약에 맞춰 확인한다.

이 단계의 정보 부족은 0~8단계의 코드 작업을 막는 이유가 아니다. 반대로 정보가 없는 실제 값을 만들어 운영 gate를 통과시키지 않는다.

## 15. 상세 테스트 목록

T 번호는 계획의 검증 식별자이며 테스트 개수를 고정하는 뜻이 아니다. 같은 핵심 반례를 데이터 기반으로 묶을 수 있다. 신규 파일 이름은 계획이며 기존 파일에 적절히 추가할 수 있다. 각 양성·음성 대조에서 상태·예산·파일·외부 호출의 부작용을 함께 확인한다.

### 15.1 설정과 카드와 성과

| ID | 입력·상황 | 기대 결과 | 계획 위치 |
|---|---|---|---|
| T01 | 명시한 6p fixture config·release·accounts | 요청 identity·pin 보존, get_account 정상 | runtime-booklet-fixture.test.mjs |
| T02 | 형식만 6p로 바꾼 이전 release | claim 전 readiness 실패, 처리권·reserve 없음 | runtime-booklet-fixture.test.mjs |
| T03 | 6p·일부 approved_cards·릴리스 | get_master가 실제 허용 교집합과 같은 버전 반환 | mcp-6p.test.mjs |
| T04 | GPRO·EB1/B3 초안·타 역할 | 자동 후보·계획에서 제외, 저작 조회와 구분 | mcp-6p.test.mjs |
| T05 | GCAF·CR1 개선 제안 | 새 ID와 기준 문맥 저장, master·PDF 불변 | mcp.test.mjs |
| T06 | 미등록·초안·타 캠페인·모호 버전 | 제안 거부와 원인, 행·pointer 변경 없음 | mcp.test.mjs |
| T07 | GCAF의 provided 사용 기능 | features_used 유지, planned IDs·metrics 비어 있음 | review-metrics.test.mjs |
| T08 | 실제 planned 기능이 포함된 frozen 입력 | 해당 기능만 planned 집계되는 양성 대조 | review-metrics.test.mjs |
| T09 | 이전 잘못된 manifest·여러 버전·중복 이벤트 | frozen 상태 기준 집계, 공개 파일 불변·합계 보존 | review-metrics.test.mjs |

### 15.2 동결과 준비와 처리권

| ID | 입력·상황 | 기대 결과 | 계획 위치 |
|---|---|---|---|
| T10 | 승인 카드 문구 변경 | PACK_RELEASE_CHANGED, 새 IR·준비 없음 | booklet-pack-freeze.test.mjs |
| T11 | 출력에 사용하는 pack metadata 변경 | 지문 불일치와 같은 차단 | booklet-pack-freeze.test.mjs |
| T12 | 같은 경로의 scene 바이트 변경·삭제 | 바이트 SHA 오류·차단, mtime와 무관 | booklet-pack-freeze.test.mjs |
| T13 | 해시에 포함하지 않는 초안 추가·열거 순서·절대 경로 | 기존 입력 지문 동일 | booklet-pack-freeze.test.mjs |
| T14 | 승인 record와 파일 불일치·부분 지문 old6p | 신규 작업 보류, old 조회·이미 게시 파일 유지 | booklet-pack-freeze.test.mjs |
| T15 | 검증과 실제 읽기 사이의 변경 | 승인된 동일 입력 사용 또는 차단, 혼합 출력 없음 | booklet-pack-freeze.test.mjs |
| T16 | 브로슈어 version·pin 변경 | 정확한 오류 보존, claim 전 또는 준비 전 거부 | coldcall-contract.test.mjs |
| T17 | brochure source·renderer·PDF·cache·파일 누락 | 해당 오류와 공유 보류, 무조건 재생성 없음 | coldcall-contract.test.mjs |
| T18 | DB 006 미적용 | 6p profile 시작 전 SCHEMA_UPGRADE_REQUIRED | runtime-booklet-fixture.test.mjs |
| T19 | 다른 campaign·mode의 실제 유효 claim | 읽기·쓰기 거부, 상대 lease·결과·budget 불변 | prep.test.mjs |
| T20 | 서버와 동결 job의 format 불일치 | 점유·잘못된 저장 도구 사용 거부 | mcp-6p.test.mjs |
| T21 | 만료·완료·위조·잘못된 단계 claim | 기존 CLAIM/FENCE/STAGE 검사가 유지됨 | mcp.test.mjs·prep.test.mjs |
| T22 | lease보다 오래 걸리는 도구 | 서버 갱신 후 같은 owner/fence로 결과 저장 | prep.test.mjs |
| T23 | 긴 작업 중 fence 상실·프로세스 종료 | 늦은 결과 쓰기·다음 claim 없음, timer 정리 | prep.test.mjs |
| T24 | shared readiness 실패·budget 부족·pause | active claim·추가 reserve 없음 또는 기존 보존 계약 일치 | mcp.test.mjs |

### 15.3 실제 stdio와 산출물

| ID | 입력·상황 | 기대 결과 | 계획 위치 |
|---|---|---|---|
| T25 | no-config legacy·multi-industry·monthly | 기존 fixture 모드와 데이터 보존 | runtime·기존 fixture 시험 |
| T26 | config/env mode 충돌·명시 파일 누락 | 초기 실패, 다른 기본 값 대체 없음 | runtime-booklet-fixture.test.mjs |
| T27 | CLI와 MCP의 같은 explicit 인자 | 같은 campaign·release·accounts·data-dir 읽기 | runtime-booklet-fixture.test.mjs |
| T28 | fixture의 운영 URL·provider·실제 수신자 혼입 | 모의 경계 거부 또는 시험 시작 금지 | runtime fixture·안전 시험 |
| T29 | 6개 독립 운영자 실제 stdio 작업 | 각 7단계 준비·same version·실제 files·QA 통과 | browser/mcp-coldcall-flow.test.mjs |
| T30 | CR1의 franchisee facts | 같은 서버에서 역할 구분·정확한 카드·전체 준비 | browser/mcp-coldcall-flow.test.mjs |
| T31 | 모든 고객의 common PDF | 현재 pin과 같은 바이트, 파일 10쪽·6p PNG 6장 | browser/mcp-coldcall-flow.test.mjs |
| T32 | stdout 잡음·tool error·child exit·request timeout | 프로토콜 순수성·유한 대기·올바른 오류·중복 restart 없음 | mcp-stdio helper 시험 |
| T33 | MCP 종료 후 worker open·publish·접수 | PGlite 단일 소유·mock receipts·동일 pack manifest | browser/mcp-coldcall-flow.test.mjs |
| T34 | 첫·후속·재실행·public files·local preview | 첫 6img·후속 0img·링크·SHA·중복 전송 없음 | 6p-flow·browser 시험 |

### 15.4 복구와 발송과 개선

| ID | 입력·상황 | 기대 결과 | 계획 위치 |
|---|---|---|---|
| T35 | research 종료 뒤 classify 중단·claim_next=false | 다음 예약이 classify를 독립적으로 회수 | hermes.test.mjs·prep.test.mjs |
| T36 | write·render·review·outreach 경계 종료 | 저장된 단계부터 재개, 완료 외부 호출 대조 | prep·booklet-flow 시험 |
| T37 | 최초 두 검토와 수정 2회 뒤 diff | 정확한 관점 요구, 고정 입력 변화 시 축소 검토 불가 | booklet-6p-flow.test.mjs |
| T38 | 초기 10건 확인·사용자 거절 | awaiting_user_check, 승인 전 provider 호출 0 | calibration·delivery 시험 |
| T39 | pause·한도·영업일·자격·TTL·만료 | 기존 defer·hold·cancel과 예약 보존 | delivery·core 시험 |
| T40 | 회신 ingest 뒤 분류 대기 | 즉시 reply pause·예정 후속 취소 | delivery 시험 |
| T41 | 같은 회신·거부·반송 반복 | 중복 상태·후속·성과를 만들지 않음 | delivery·metrics 시험 |
| T42 | 전송 unknown·프로세스 종료 | read lookup·대조, 새 요청 키로 blind resend 없음 | delivery-fencing 시험 |
| T43 | Orchard 응답 불확실 | 이전 요청 결과 대조, 중복 유료 호출 없음 | orchard-booklet 시험 |
| T44 | 6p feedback 반복과 기존 형식 실험 | 새 형식은 집계·제안, 승인 팩·PDF·pointer 불변 | feedback 시험 |
| T45 | 예약 sync 반복·다른 Skill·사용자 pause | 소유 예약 중복 없음·외부 파일 보존·재활성화 없음 | hermes.test.mjs |

### 15.5 모델과 배포 증거

| ID | 입력·상황 | 기대 결과 | 계획 위치 |
|---|---|---|---|
| T46 | 실제 Hermes GCAF | 최신 2종 자료·네 관점·초안·mark_ready 이력과 DB 일치 | 단계7 실행 기록 |
| T47 | 실제 Hermes CR1 | franchisee 역할·실제 단계·자료·개선 제안 완료 | 단계7 실행 기록 |
| T48 | 모델 최종 완료 주장과 DB·도구 불일치 | 완료 감사 실패, 부족한 단계 식별 | 증거 검증 |
| T49 | model tool·native vision/delegation 미제공·인증 실패 | 부분 완료로 보고, full review·full Hermes 합격 아님 | 단계7 사전 점검 |
| T50 | 최소 배포 자료 누락·다른 PDF pin | 배포·readiness 실패, 런타임 재생성 없음 | 배포·doctor 시험 |
| T51 | secret·실제 source·미추적 출력 의존 | private 증거 분리와 필수 추적·package 검사 | 단계8 감사 |
| T52 | 금지 MCP 도구·22종 외 도구 호출 | 노출 없음·거부, 파일·상태 부작용 없음 | mcp.test.mjs·stdio 시험 |

## 16. 검증 명령과 실행 구분

### 16.1 현재 사용할 수 있는 명령

저장소 루트의 PowerShell에서 번들 Node를 사용한다. 아래는 계획의 검증 명령이며 이번 문서 작성 중 다시 실행하지 않았다.

```powershell
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' scripts/check.mjs
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' --test --test-concurrency=1 tests/mcp.test.mjs tests/mcp-6p.test.mjs tests/runtime-booklet-fixture.test.mjs tests/coldcall-contract.test.mjs tests/booklet-6p-flow.test.mjs tests/review-metrics.test.mjs
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' --test --test-concurrency=1 'tests/browser/*.test.mjs'
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' scripts/master.mjs check
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' scripts/master.mjs docs --check
git diff --check
```

`scripts/coldcall-preview.mjs`는 보조 fixture 확인이다. 이 명령이 성공해도 Gate 5·7은 완료되지 않는다. 고정 PDF를 변경하는 booklet:product-brochure 명령은 이 작업의 일반 회귀 명령에 넣지 않는다.

### 16.2 신규 준비·stdio 검증 명령

다음 준비 파일과 실제 stdio 시험은 구현·실행했다. prepare는 선택 사례의 조사 대기까지만 만들며 기존 폴더를 덮어쓰지 않는다.

```powershell
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' scripts/prepare-booklet-mcp-fixture.mjs --case GCAF
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' --test --test-concurrency=1 tests/booklet-pack-freeze.test.mjs tests/browser/mcp-coldcall-flow.test.mjs
```

prepare 명령은 종료한 뒤 manifest의 실제 config·release·accounts·data-dir 경로를 Hermes의 CAL 설정에 연결한다. stdio entry의 `--config`, `--release`, `--accounts`, `--data-dir` 전달을 실제 서버와 CLI에서 검증했다.

실제 Hermes 명령은 설치된 help·모델·허용 toolset을 확인한 뒤 기존 [Windows 런북](../runbooks/hermes-windows-local.md)에 기록한다. `npm run hermes:sync -- --dry-run`처럼 현재 Windows 진입점에 검증되지 않은 플래그를 성공 명령으로 제시하지 않는다.

## 17. 증거 형식과 기록 위치

시험마다 독립된 `runtime/cal-mcp-v0.8/<run-id>/`를 사용한다. 원본 모델 로그·DB·생성 자료는 private 또는 무시되는 runtime에 보관한다. 문서에는 마스킹한 결과와 재실행 절차·해시를 남긴다.

| 증거 | 필수 내용 |
|---|---|
| run manifest | 날짜·host·Node·code HEAD와 dirty 상태·실제 검증 파일 해시, test/mode/executor/transport/model |
| input manifest | config·product/master·pack 입력 집합과 지문·brochure pin·synthetic account refs |
| stdio trace | request ID·tool·stage·버전·응답·isError·시간, stdout 잡음 0 여부 |
| DB 확인 | batch/member/job·booklet versions/reviews·pack·outbox·receipt·reply pause·proposal refs |
| files 확인 | 실제 6 PNG·맞춤 PDF·고정 PDF·QA·각 파일 SHA·브라우저 캡처 |
| Hermes 확인 | 관찰한 provider/model·session·실제 tool/native review 호출·최종 텍스트와 상태 대조 |
| failure/replay | 실패 전후 상태·reserve·fence·호출 수·재사용·취소·추가 전송 0 |
| 최종 report | R01~R24의 합격·실패·미검증과 근거 위치, external_delivery=false |

HEAD SHA만으로 dirty 작업 트리 전체를 검증했다고 기록하지 않는다. 증거의 source hash·config hash와 현재 결과가 다르면 해당 gate를 다시 확인한다. 실제 토큰·키·비밀 URL·사용자 연락처를 원본 stdout이나 공개 보고서에 넣지 않는다.

## 18. 위험과 중단과 복귀

### 18.1 주요 실패 시나리오

| 위험 | 발생 징후 | 방지·대응 |
|---|---|---|
| 모의 결과를 Hermes 완료로 오인 | executor=fixture인데 full Hermes로 표시 | transport·model·executor를 증거의 필수 필드로 검사한다. |
| 옛 해시 fallback으로 동결을 우회 | scene 변경이 old6p hash에서 통과 | 새 작업은 완전한 입력 지문 요구, 과거 파일은 read-only 제공 |
| 검증 후 파일이 바뀜 | metadata 검사와 compose/render 입력이 다름 | 같은 읽기 snapshot·verified bytes, 동시 변경 반례 |
| 전체 pack.cards를 hash해 무관한 초안에 중단 | draft 추가만으로 모든 batch 불일치 | release 입력 집합과 pack projection 제한 |
| PGlite 소유 경합 | child MCP와 worker가 같은 DB를 동시에 open | seed close → MCP close → worker open 순서 |
| 공통 자료 오류가 profile repair로 반복 | 같은 PDF 오류로 여러 booklet version·budget 소모 | 구체 code 보존·공유 보류·기존 파일 복구 |
| 데이터 수정으로 테스트 통과 | get_master 검사에 B3만 사용·실제 row를 pass로 주입 | 새 GCAF/CR1·실제 표준 도구 호출·DB 감사 |
| 승인 근거와 파일 불일치 | status만 approved, scene/card SHA가 다름 | 릴리스 준비에 실제 approval 바이트·실행 근거 검증 |
| 업체 준비에 없는 native 검토 도구 | CAL-only로 review pass 보고 | Gate 7의 실제 vision/delegation 확인, 미제공은 부분 완료 |
| 배포에서 PDF 누락 | 로컬 output만 존재, Git 대상에 없음 | 최소 bundle·추적/packaging·호스트 readiness 검사 |
| 지표의 성과 인과를 과장 | planned interest를 기능 원인·열람으로 표현 | 지표 정의·version·표본·관찰 기간 보존 |

### 18.2 중단 조건

운영 데이터·실제 수신자·비밀값·외부 mail provider가 필요한 자동 시험, 승인 콘텐츠의 무단 수정, 금지 MCP 권한 추가, 불변 release/DB migration의 덮어쓰기는 중단하고 설계를 확인한다. 불명확한 모델·전송 결과를 종료로 추정해 재실행하지 않는다.

기존 변경과 충돌하면 원인을 읽고 함께 적용할 수 있는 범위를 정한다. git reset·checkout으로 기존 작업을 되돌리지 않는다. 실패한 시험을 삭제·skip하거나 assert를 약화해 gate를 통과시키지 않는다.

### 18.3 복귀와 데이터 보존

각 단계의 새 변경·증거·인터페이스를 기록한다. 원래의 승인 자료와 운영 상태는 보존한다. 코드 복귀가 필요해도 업무 DB·수신·Outbox를 지우지 않는다. schema 변경은 필요한 경우 추가 전용으로 진행하고 down migration을 자동 실행하지 않는다.

모델 세션·child·timer·DB가 종료됐는지 확인한 뒤 해당 실행이 소유한 격리 폴더만 정리한다. Windows의 재귀 정리는 절대 경로가 의도한 시험 루트 안인지 확인하고, 종료되지 않은 프로세스가 보유한 파일을 삭제하지 않는다.

## 19. 실행 인수인계와 최종 체크

구현자는 이 문서와 v0.8 설계를 읽고 0단계부터 시작한다. 1단계의 RED와 2~4단계의 원인 수정 후 실제 stdio·Hermes 검증으로 진행한다. 기존 초안·디자인·브로슈어를 새로 만드는 작업으로 목표를 바꾸지 않는다.

- [ ] 단계 gate의 실행 명령·실패·수정·재검증을 본 계획과 기존 인계 문서에 기록했다.
- [ ] 요구사항 R01~R24 각각의 실제 증거가 있고 부족한 범위를 숨기지 않았다.
- [ ] 필수 새 시험은 skip 없이 통과하고 전체 기존 회귀도 통과했다.
- [ ] 실제 stdio의 6개 업종과 CR1, 실제 Hermes의 GCAF·CR1이 최신 자료를 사용했다.
- [ ] 실제 모의 게시·접수·회신 중지·새 카드 개선 제안까지 DB와 파일로 확인했다.
- [ ] 제품 코드·승인 원고·운영 설정의 변경과 보존을 구분했다.
- [ ] Windows 완료와 Mac·실제 운영 완료를 따로 표시했다.

### 2026-09-30 실행 기록

0단계: Node 24.21.0 사용(기본 Node 22.20.0), 소스 257개와 보호 입력 73개의 SHA를 baseline.json에 기록했다. 기존 전체 455건·브라우저 18건은 실패·skip 없이 통과했다. Hermes 관찰 버전은 v0.21.5+3698.g6f7a799다.

1단계: 기존 공개 함수·MCP 경로에 9개의 의도한 RED를 남겼다(17건 중 기존 양성 8건 통과). 실제 stdio에서도 도구 22개·claim 1건 뒤 get_account=MASTER_CHANGED를 확인했다. 이후 실제 팩 복사본에서 YAML 카드·출력용 메타데이터·장면 바이트를 변경한 3개 반례도 거부 누락으로 실패했다. 동시 변경과 나머지 안전 대조는 3단계의 필수 검증이다.

2단계: CARD_ID를 기존 순수 도메인에서 공용화하고 MCP·팩 도구·저장·계획·승인·운영 설정에서 사용한다. 승인 팩·캠페인·동결 릴리스의 교집합을 같은 booklet service로 읽는다. GCAF·CR1, 과거 파일 부재, 다른 릴리스·역할, 다중 버전의 card_ref 요구, 중복과 50건 한도를 확인했다. 제공 기능과 예정 기능은 동결 제품 기준으로 분리하며 과거 오분류 manifest를 수정하지 않고 지표에서 제외한다. 카드 버전별 집계와 총계 대조도 추가했다.

3단계 진행: card_ref의 실제 버전 근거 때문에 릴리스 metadata 추가와 기본 snapshot은 2단계 변경과 함께 연결했다. pack_fingerprint_version=cal-booklet-pack-inputs/v1, pack_inputs, 새 pack_content_hash와 새 product·material·industry ID가 생성된다. 승인 기록의 YAML SHA·장면 SHA, 출력용 pack projection을 대조한다. 원문과 장면 바이트를 같은 snapshot으로 조립·렌더에 전달하고 새 6p에는 고정 10p pin을 요구한다. 구형 부분 지문은 새 처리권을 받지 못한다.

3단계 검증: 파일 변조, 무관한 초안·열거 순서·체크아웃 위치, 검증 뒤 원문 변경, 다른 캠페인·모드·형식의 유효 claim, 느린 렌더의 heartbeat와 fence 상실을 검사했다. 공통 자료 오류는 원인을 보존해 보류하며 profile 재작성으로 돌리지 않는다. pin·006 스키마·제품/자료 불일치는 claim과 claim budget 예약 전에 거부한다. 검사 파일 I/O는 전역 claim 잠금 밖에서 수행하고 잠금 안에서 점유 참조를 대조한다.

현재 관련 회귀 59건과 추가 팩·MCP 검증 28건, 최신 안전 묶음 32건, 마지막 처리권 준비 10건이 실패·skip 없이 통과했다. 각 실행은 포함 범위가 달라 단순 합산한 전체 통과 숫자로 표현하지 않는다. 승인 보호 파일 73개는 변경되지 않았다. B3 golden/profile 단위 시험의 renderer·verifyFrozen 포트는 명시적인 stand-in이며 실제 6p/MCP 완료 근거로 사용하지 않는다.

위 3단계 진행 기록은 첫 구현 회차의 상태이며 아래 후속 실행으로 갱신한다. 증거는 무시되는 runtime/cal-mcp-v0.8/20260930-implementation/에 보관한다.

3단계 gate 완료: 준비 오류와 회복은 배치별 preparation_readiness 관찰로 status에 보관한다. 원래 HTTP의 catalogue 상대 링크, MIME, PNG 쪽 순서, 실제 6p·10p PDF와 SHA를 검증했다. 긴 도구의 성공·오류·pause·fence 손실에서 timer 정리를 검사하고 실제 MCP renderer 프로세스를 종료해 갱신 중단·미완료 render만의 재점유를 확인했다. 불확실 Orchard는 예약을 보존하고 다시 호출하지 않는다.

4단계 gate 완료: explicit config 덮어쓰기를 수정하고 release/accounts CLI 전달과 identity 검사를 추가했다. no-config legacy·multi-industry·monthly는 유지한다. 공유 booklet-fixture가 승인 카드·실제 pin·합성 업체·역할·기간·예약 주소를 준비한다. 기존 폴더는 거부하고 재시작은 변경된 연락 자격·회신 상태를 원본 파일로 되돌리지 않는다. preview도 같은 factory를 fixture executor로 사용한다.

5단계 gate 완료: 실제 child scripts/mcp-server.mjs에서 6개 독립 업종과 CR1이 research부터 mark_ready까지 실행됐다. PNG 6장·고객 PDF 6p·고정 PDF 10p·same version/ref·DB 검토·초안·제안·실제 HTTP header/MIME/SHA와 desktop/mobile 메일·자료 28개 검사를 통과했다. MCP 종료 뒤 DB를 worker로 열어 mock 접수 7건·reply ingest 즉시 중지·중복·후속 링크·재실행 접수 0·batch 재사용을 검사했다. 합성 protocol verdict는 native 검토가 아니다. 증거: runtime/cal-mcp-v0.8/fixture-Tc5lCV/stdio-report.json 및 stdio-trace.json. 이후 6단계 코드 변경분은 최종 gate에서 같은 경로를 다시 검증한다.

실제 경로에서 CR1의 page2 근거 부족을 발견해 기록된 business_hours를 opening_hours 슬롯과 연결했다. 제공한 합성 사실도 실제 inputSchema의 business_hours를 사용한다. 상충하는 최신 값은 자동 선택하지 않는다. 승인 문구나 장면을 수정하지 않았으며 GCAF·CR1 overview도 시각 확인했다.

6단계 진행: Skills의 다업종 조사·실제 draft 필드·card_ref·공통 예외·실제 native 검토·변경 값 재검토를 갱신했다. research 예약은 classify부터 독립 회수하고 서로 다른 업체 수를 센다. 새 6p feedback은 지표와 승인함만 사용하며 이전 실험 배정·후보 생성·승격을 차단한다. 기존 실험 규칙과 예약 ID·사용자 pause·타 파일 보존 시험은 유지했다. separate MCP runs에서 classify·booklet_write·review·outreach의 종료·재점유를 각각 통과했다. 증거: fixture-nYrVyv·St18Fc·SrfLC8·P1OnH7의 stage-recovery.json, fixture-q8PYvg의 process-recovery.json.

최신 전체 회귀: 첫 전체 실행은 component용 B3 대역의 verifyFrozen 미지원 1건(489/490)으로 실패했다. 해당 계획 전달 시험을 실제 승인 GCAF와 완전한 릴리스 입력으로 바꾸고 전체 490/490·fail 0·skip 0을 다시 확인했다. 단계 6의 발송 안전 통합 감사와 실제 Hermes GCAF·CR1, 최종 browser 전체·배포 묶음·인수인계·Mac 실제 운영은 아직 남아 있다. 기존 전용 Hermes의 CLI help는 HERMES_HOME·HERMES_RUNTIME_DIR 설정에서 정상 관찰했으며 모델·인증·예약을 변경하거나 모델을 호출하지 않았다.

## 20. 현재 기준과 실행 우선순위

### 20.1 이번 개정의 범위

이하 내용은 기존 0~9단계의 상세 실행 명세다. 별도의 v0.9 프로젝트나 두 번째 체크리스트를 만들지 않는다. 완료 체크의 정본은 5~14장, 요구사항의 정본은 R01~R24, 시험 식별자는 T01~T52를 유지한다. 이번 개정에서는 완료 체크를 추가하지 않는다.

2026-09-30의 소스와 기존 실행 요약 `runtime/cal-mcp-v0.8/20260930-implementation/stage-03-06-progress.json`을 읽어 아래 상태를 구분했다. 해당 기록은 이전 실행의 결과이며 이번 계획 작성에서 시험을 재실행한 결과가 아니다.

| 범위 | 현재 근거 | 계획상 처리 |
|---|---|---|
| 기준선·진단·카드·동결·runtime, Gate 0~4 | 구현 체크와 반례·회귀 기록 존재 | 재구현하지 않는다. 수정이 영향을 주는 계약만 재검증한다. |
| 실제 stdio, Gate 5 | 합성 업체 7곳, 실제 렌더·HTTP·모의 접수, browser 검사 28개 | 실제 MCP 증거로 보존한다. 이후 소스 변경을 포함한 최종 실행은 Gate 8에서 다시 수행한다. |
| Skills·예약·복구·feedback, Gate 6 일부 | 6.1~6.19 체크, 실제 단계·프로세스 복구 기록 | 6.20~6.21의 정책별 안전·예약 감사를 마친 뒤 Gate 6를 판정한다. |
| 실제 Hermes, Gate 7 | 기존 연결·모델 관찰과 과거 CR1 미리보기 | 최신 GCAF·CR1 전체 흐름과 실제 native 검토 증거는 미완료다. |
| 최종 인수·배포 준비, Gate 8 | 전체 회귀 490건의 이전 실행, 로컬 필수 출력 존재 | 현 소스 통합·최소 배포 파일·요구사항 감사는 미완료다. |
| Mac·실제 전송, Gate 9 | 별도 환경·채널·승인 필요 | Windows 완료와 분리한다. 조건을 확보하기 전 실행하지 않는다. |

**실행 재개 시 우선순위는 Gate 6 잔여 감사 → Gate 7 실제 Hermes → Gate 8 최종 통합 → 별도 Gate 9다.** 이번 요청은 계획 우선이므로 이 순서를 자동 실행하지 않는다.

후속 구현 지시: 사용자가 '이 계획대로 구현 진행하자'로 재개했다. 위 계획 우선·미실행 문장은 계획 개정 당시 이력이며, 현재는 단계별 gate에 따라 실행한다.

### 20.2 구현 원칙과 선택 이유

1. 영업 업무 상태는 CAL DB, 콘텐츠 승인은 팩·릴리스, 절차는 Hermes Skills에 둔다. Agent 기억에만 상태를 보관하지 않는다.
2. 기존 준비 서비스·렌더러·Outbox·예약·저장소를 연결한다. 동일 역할의 새 실행 엔진을 추가하지 않는다.
3. 원본 승인 콘텐츠는 보호하고, 고객별 변경은 검증된 profile 범위로 제한한다.
4. 유료 호출과 전송은 실행 전에 검증하고, 불확실한 결과는 대조한다. 성공을 추정해 다음 단계로 진행하지 않는다.
5. 모의 모델·실제 모델, 자료 생성·검토·준비·게시·접수를 서로 다른 증거로 기록한다.

독립 브로슈어 앱을 주 제품으로 만드는 안은 MCP 업무 루프라는 목적과 맞지 않는다. Hermes에 발송·승인·마스터 편집 권한을 주는 안은 기존 안전 경계를 깨뜨린다. 새 프레임워크나 DB로 다시 만드는 안은 현재 구조로 해결 가능한 계약 문제에 불필요한 이전 부담을 추가한다. 따라서 현재 CAL 구조를 보완하는 안을 선택한다.

### 20.3 작업 단위의 완료 규칙

작업 단위는 다음 네 가지가 모두 있어야 완료다: 구현 또는 기존 구현 확인, 양성·반례 실행 결과, 상태·파일·비용·외부 호출의 부작용 확인, 해당 소스 지문과 연결된 증거. '코드가 있다', '도구가 보인다', '모델이 완료라고 말했다'는 각각 일부 증거일 뿐이다.

완료한 단계 전체를 매번 재작성하지 않는다. 관련 코드가 변경되면 영향받는 요구사항의 증거를 갱신하고, 최종 Gate 8에서 전체를 재검증한다. 실패를 발견하면 그 원인을 가진 기존 함수와 호출자를 수정하며, 합격을 위해 별도 테스트 전용 우회 경로를 만들지 않는다.

## 21. 설계별 작업 명세

각 WP는 작업 묶음의 식별자다. 별도의 DB 엔터티나 실행 스케줄이 아니다. 파일 경로와 함수명은 이번 개정에서 읽은 현재 소스 기준이며, 상세 데이터 구조는 실제 MCP inputSchema와 도메인 검증기를 정본으로 삼는다.

### WP01 설정과 캠페인 정합성

**설계:** 14장. **단계:** 4. **위치:** [createServiceFromEnv](../../packages/runtime/bootstrap.mjs), [MCP main](../../scripts/mcp-server.mjs), [시험 factory](../../packages/runtime/booklet-fixture.mjs).

- 입력: 명시 config·release·accounts·data-dir와 제한된 환경값.
- 작업: 명시 파일의 우선순위, mode·format·campaign·release identity를 대조한다. 기본 fixture loader는 no-config 경로에서만 사용한다.
- 결과: 요청한 캠페인·업체·동결 입력으로 연결된 서비스. 파일 누락은 초기 실패이며 기본 업체로 대체하지 않는다.
- 검증: T01·T02·T25~T28. 최초 실행뿐 아니라 재시작 시 연락 자격·회신 중지 상태를 원본 fixture 값으로 되돌리지 않는지 검사한다.
- 완료 기준: 같은 manifest의 CLI와 실제 MCP가 같은 release를 읽고, 정상 get_account와 불일치 claim 0을 함께 증명한다.

### WP02 카드 조회와 후보 선택

**설계:** 5.1~5.2장. **단계:** 2~3. **위치:** [MCP tools](../../packages/mcp/tools.mjs) `masterView/createCalTools`, [prep](../../packages/prep/service.mjs) `campaignCards`, [booklet service](../../packages/booklet/infrastructure/booklet-service.mjs).

- 입력: 승인 팩, 캠페인 approved_cards, 동결 릴리스, 업종·세부 업종·역할·규모.
- 작업: 교집합을 읽고 ID·version·segment_variants·perspective·features_used·slots·card_ref를 반환한다. 역할은 ID 접두어로 추론하지 않는다.
- 결과: 조회와 Orchard 선택, profile 조립에 같은 카드 참조가 사용된다. 저작용 초안 목록과 영업용 승인 후보를 구분한다.
- 검증: T03~T04와 기존 booklet-v1. GCAF·CR1을 실제 사용하고 GPRO·EB1·B3 초안은 영업 후보에서 제외한다.
- 완료 기준: 새 형식의 임의 IR 작성 권한을 추가하지 않고 기존 13+9 도구 계약을 유지한다.

### WP03 승인 입력 동결과 변경 차단

**설계:** 6장. **단계:** 3. **위치:** [masterRelease](../../packages/master/release.mjs), [YamlPackRepository.snapshot](../../packages/booklet/infrastructure/yaml-pack-repository.mjs), [verifyFrozen](../../packages/booklet/infrastructure/booklet-service.mjs), [prep context](../../packages/prep/service.mjs).

- 입력: 릴리스에 포함한 승인 카드 집합, 출력용 pack projection, 카드 원문·parsed 값, 승인 기록, 선택 scene 바이트.
- 작업: 정렬·상대 경로·SHA로 pack_inputs와 지문을 만들고 같은 읽기 snapshot을 조립·렌더에 전달한다. 승인 근거의 SHA와 실제 파일을 대조한다.
- 결과: 새 지문 형식과 새로운 불변 release identity. 원본 변경은 새 IR·새 준비 완료를 차단한다.
- 검증: T10~T15. 무관한 초안·mtime·체크아웃 경로는 무영향, 승인 문구·장면·출력 메타데이터는 영향, 검증 뒤 파일 변경은 혼합 출력 금지다.
- 완료 기준: old6p 부분 지문을 새 작업의 fallback으로 사용하지 않는다. 과거 조회와 이미 게시한 불변 파일은 유지한다.

### WP04 처리권과 예산과 긴 작업

**설계:** 8.4·12장. **단계:** 3·6. **위치:** [prep](../../packages/prep/service.mjs) `nextWork/resolveJob/checkpoint/withLease/finish`, [store](../../packages/core/store.mjs), [budget](../../packages/core/budget.mjs).

- 입력: 서버 campaign·mode·format, job 참조, owner·fence·lease, 단계·업체·월간 예산.
- 작업: 공유 입력 검사를 점유 전에 수행하고, 짧은 점유 트랜잭션 안에서는 동일 job 참조와 상태를 대조한다. 단계마다 범위를 다시 검사한다.
- 결과: 유효한 처리권 또는 구조화 not_ready. 오래 걸리는 Orchard·렌더는 서버가 갱신하고 fence 손실 후 확정 쓰기와 다음 claim을 금지한다.
- 검증: T18~T24·T43. 다른 캠페인의 실제 유효 claim을 사용해 lease조차 갱신되지 않는지 확인한다.
- 완료 기준: 공유 오류 전 claim·추가 reserve 0, 불확실 외부 호출 뒤 예약 보존, timer와 DB 소유 종료가 확인된다.

### WP05 고객 사실과 개인화

**설계:** 5.3·7·10장. **단계:** 2~5. **위치:** [prep](../../packages/prep/service.mjs) `recordFacts/classify/draftCustomerProfile/saveBookletProfile`, [profile draft](../../packages/booklet/application/draft-profile.mjs), [6p plan](../../packages/orchard/six-page-plan.mjs).

- 입력: 출처 URL·인용·수집 시각·기준일을 가진 facts, 앱 분류, 카드 슬롯, Orchard 계획.
- 작업: 최신의 명확한 근거만 개인화 값으로 연결한다. missing·available_evidence·색 후보는 draft의 실제 구조대로 읽는다.
- 결과: 승인 카드 1개와 사실 참조를 가진 profile, 새 booklet_version, 승인 문구로 조립된 IR.
- 검증: 미등록 fact ID, 역할 충돌, 업종 충돌, 상충하는 최신 값, 근거 없는 색·숫자를 거부한다. CR1은 business_hours를 opening_hours 슬롯에 연결한다.
- 완료 기준: 독립 운영자에게 본부 규모 사실을 복사하지 않고, 예시 장면과 고객 실제 관측이 구별된다. page2 고객 사실 검사를 통과한다.

### WP06 두 자료 렌더와 버전 일치

**설계:** 5.3~5.4·11.2장. **단계:** 3·5. **위치:** [prep render](../../packages/prep/service.mjs) `renderSixPageStage/markReady`, [renderer](../../packages/booklet/infrastructure/playwright-renderer.mjs), [고정 PDF adapter](../../packages/booklet/product-brochure/render.mjs).

- 입력: 저장된 profile·IR·booklet_version, 검증된 scene 바이트, 고정 제품 원고·renderer·PDF·manifest·검사 기록과 캠페인 pin.
- 작업: 맞춤 PNG 6장과 PDF 6쪽을 실제 렌더하고, 제품 PDF 10쪽은 검증된 동일 바이트를 재사용한다. 파일명·종류·MIME·SHA를 기록한다.
- 결과: 고객 자료 files, layout/check 결과, 고정 catalogue 연결. 고객마다 제품 PDF를 새로 만들지 않는다.
- 검증: T16~T17·T29~T34. 실제 이미지 로드·크기·PDF 쪽 수·HTML 상대 링크·HTTP SHA를 확인한다.
- 완료 기준: 렌더·최종 검토·메일 초안·pack manifest가 같은 booklet_version이며, 모든 제품 PDF SHA가 승인 pin과 같다.

### WP07 검토와 준비 완료

**설계:** 10장. **단계:** 5~7. **위치:** [recordReview/saveEmailDraft/markReady](../../packages/prep/service.mjs), [booklet-review Skill](../../integrations/hermes/skills/booklet-review/SKILL.md), [형식 계약](../../packages/prep/booklet-formats.mjs).

- 입력: 최신 렌더 결과와 앱 검사, 세 관점 위임 검토, PNG의 실제 이미지 검토, 고정 입력 지문.
- 작업: 최초 두 검토에 industry·concept·customer·image를 요구한다. 수정 2회 뒤 축소 검토는 고정 입력이 그대로이고 profile 변경이 있는 경우에만 허용한다.
- 결과: 같은 버전의 pass·repair·hold 기록. pass 이후에만 메일 초안과 준비 완료를 허용한다.
- 검증: T37·T46~T49. 이전 버전 검토, 누락 관점, 검사 실패, 미수행 native 검토를 전체 합격으로 취급하지 않는다.
- 완료 기준: 모델의 verdict와 별도로 앱의 근거·파일·발신·버전 조건도 통과한다. mark_ready는 전송 승인이나 provider 접수가 아니다.

### WP08 메일과 게시와 회신 중지

**설계:** 11장. **단계:** 5~6. **위치:** [delivery](../../packages/core/delivery.mjs), [calibration](../../packages/core/calibration.mjs), [engine](../../packages/core/engine.mjs), [portal routes](../../apps/portal/app.mjs).

- 입력: 준비 완료 pack, 앱이 붙인 주소·자료 URL·수신거부, 동결 payload, 최신 계정·정책·발송 용량.
- 작업: 첫 메일에 순서 있는 PNG 6장과 두 자료 링크, 후속에는 이미지 없이 링크를 넣는다. 게시 후 Outbox를 등록하고 접수 직전 다시 검사한다.
- 결과: private→published 자료, 확인 대기 또는 pending 메시지, mock/live를 구분한 접수 기록, 회신·거부·반송의 중지 상태.
- 검증: T33~T34·T38~T42. 최종 gate 직전 연락처·중지 상태가 바뀐 경쟁 조건도 검사한다.
- 완료 기준: 미승인 최초 전송 0, 중지 뒤 추가 전송 0, 반복 처리 추가 접수 0, unknown의 blind resend 0이다.

### WP09 Skills와 예약과 단계 복구

**설계:** 9장. **단계:** 6~7. **위치:** [agentSchedules/HermesSync](../../integrations/hermes/sync.mjs), [Skills](../../integrations/hermes/skills/client-acquisition-loop/SKILL.md), [reconcileJobs](../../packages/core/store.mjs).

- 입력: 승인한 CAL 소유 Skills, 현재 대기 단계와 claim_next 정책, 기존 예약·사용자 pause.
- 작업: research 예약은 classify도 찾고, build·review·outreach는 자기 큐를 독립 회수한다. 한도는 서로 다른 업체 수로 센다.
- 결과: 정상 연결과 중단 후 재점유. 실행 중단 때문에 특정 단계가 예약에서 영구 누락되지 않는다.
- 검증: T35~T36·T45. 완료 checkpoint 보존, 만료 후 같은 버전 재개, 기존 파일·예약 ID·사용자 pause 보존을 확인한다.
- 완료 기준: Windows 시험에서 운영 cron을 활성화하지 않는다. 실제 Hermes에 설치된 Skill의 SHA가 검증한 소스와 같다.

### WP10 지표와 승인형 개선 Flywheel

**설계:** 13장. **단계:** 2·6·7. **위치:** [campaignMetrics](../../packages/core/metrics.mjs), [recordProposal](../../packages/prep/campaign.mjs), [feedback](../../packages/core/engine.mjs), [campaign-learn](../../integrations/hermes/skills/campaign-learn/SKILL.md).

- 입력: 실제 사용 card_ref, 동결 제품 기능 상태, 준비·접수·회신·상담·파일럿 결과와 관찰 기간.
- 작업: used와 planned를 구분하고, 카드 버전별로 집계한다. 작은 표본과 미확인 결과를 숨기지 않고 근거 있는 제안만 저장한다.
- 결과: 기존 improvement_proposals에 중복 없는 open 제안과 card_ref. 승인 전 카드·제품 PDF·material pointer는 불변이다.
- 검증: T05~T09·T44·T47. 과거 오분류 manifest는 읽기 집계에서 바로잡으며 공개 원본을 수정하지 않는다. 실제 Hermes 제안 호출과 DB 행을 연결한다.
- 완료 기준: 자동으로 돌아가는 범위는 관측·준비·허용된 업무·집계·개선 제안이다. 승인 콘텐츠와 발송 권한의 무승인 자기 변경은 포함하지 않는다.

### WP11 실제 실행 증거와 배포 준비

**설계:** 14~16장. **단계:** 5·7~9. **위치:** [실제 stdio 시험](../../tests/browser/mcp-coldcall-flow.test.mjs), [stdio client](../../tests/helpers/mcp-stdio.mjs), [배포 준비](../../scripts/mac/deployment.mjs), [doctor](../../scripts/mac/cli.mjs), [Windows 런북](../runbooks/hermes-windows-local.md).

- 입력: 격리 시험 manifest, 실제 소스 지문, 실제 child·Hermes 로그, DB·files, 배포할 코드와 승인 자산.
- 작업: 실행 차원을 분리해 증거를 수집하고 R01~R24를 감사한다. 배포 파일이 로컬 미추적 출력에만 존재하는지 검사한다.
- 결과: 재실행 가능한 Windows 인수 기록, 부족한 운영 조건 목록, 검증한 최소 배포 입력.
- 검증: T29~T34·T46~T52. 깨끗한 추출 환경에서 승인 PDF 누락·잘못된 pin·필수 자산 누락을 차단한다.
- 완료 기준: 테스트 숫자나 HEAD만으로 dirty 소스·실제 모델·운영 환경의 성공을 주장하지 않는다.

## 22. 업체별 입출력과 상태 전이

### 22.1 준비 단계의 계약

아래 번호는 업체 1곳의 실행 순서다. 저장 필드는 기존 DB·JSON을 사용한다. 이름을 설명하기 위한 새 테이블이나 새 MCP 도구는 추가하지 않는다. 공통 전제는 유효한 claim, 같은 campaign·mode·format, 동결 입력, pause·budget 조건이다.

| 순서·job stage | 도구와 입력 | 저장·응답에서 확인할 것 | 다음 조건 |
|---|---|---|---|
| 1 research | next_work, get_account, get_master, record_facts | 실제 claim_id, facts ID·출처·시간·원문, final 완료와 facts_hash | 공식·합성 구분과 입력 검증 통과 후 classify |
| 2 classify | classify와 허용 subsegment_id | 앱이 판단한 industry·entity_role·size_band·evidence_ids | 지원 승인 후보가 있을 때 orchard_analysis, 없으면 hold |
| 3 orchard_analysis | run_orchard | 카드 1개, plan_hash, email_hook 근거, commit·model_calls·재사용 표식 | 확인된 계획일 때 booklet_write, 불확실 호출은 hold·대조 |
| 4 booklet_write | get_account의 draft, save_booklet_profile | 검증된 profile, booklet_version, ir_hash, 선택 카드 | render. 수정은 새 버전이며 기존 버전 덮어쓰기 금지 |
| 5 render | render_booklet | 실제 6 PNG·6p PDF·10p PDF 연결, checks·layout·SHA | pass면 review, 수정 가능 실패면 booklet_write, 공통 오류는 hold |
| 6 review | record_review와 같은 booklet_version | 필요한 lenses·notes·instructions·iteration | pass면 outreach, repair면 booklet_write, hold/한도 초과면 보류 |
| 7 outreach | save_email_draft, mark_ready | 같은 버전 초안, 파일 SHA 재검사, pack_id와 manifest | 앱 작업자의 게시·Outbox 단계로 인계 |
| 8 집계·제안 | status, propose_improvement | 같은 campaign의 결과, 실제 card_ref, proposal_id | 승인함에 저장. 콘텐츠·발송 권한 자동 변경 없음 |

`claim_next=false` 또는 다음 단계 예산 부족은 앞 단계 완료를 취소한다는 뜻이 아니다. 응답의 completed·next_stage·next_claim·budget_exhausted·not_ready를 각각 읽고, 다음 단계 큐를 독립 예약에서 회수한다. `mark_ready`는 별도 여덟 번째 Hermes job stage가 아니라 outreach 완료 동작이다. 실제 stage 정본은 [HERMES_STAGES](../../packages/core/store.mjs)다.

### 22.2 필드 사용과 자료 연결

- facts wire 입력은 [createCalTools의 fact schema](../../packages/mcp/tools.mjs)를 따른다. fixture 내부 synthetic 속성, 개인 연락처, 조사 대상 개인의 민감 정보를 추가 필드로 보내지 않는다.
- `get_account.draft.profile`만 쓰는 것으로 충분하지 않다. draft의 missing·available_evidence·brand_color_candidates·brand_roles_required를 함께 보고 부족한 값을 확인한다. 존재하지 않는 필드 구조를 Skill에서 가정하지 않는다.
- 새 6p 카드 읽기는 `features_used/perspective/slots/card_ref`다. 이전 카드의 `features/role/personalization` 응답 구조와 섞지 않는다.
- card_ref는 release_id·card_version·pack_content_hash를 가진다. 여러 사용 버전 중 하나를 임의로 선택하지 않는다. 현재 단일 문맥이면 서버가 채울 수 있다.
- 메일 초안은 subject·summary 3줄·pilot_line·call_to_action·followup_subject·followup_opening을 저장한다. 최초 opening은 계획의 email_hook에서 앱이 가져오고, 주소·링크·이미지·수신거부는 앱이 붙인다.
- 동일 버전 연결은 `profile → IR → render → review → email_draft → pack manifest` 전부를 확인한다. 파일 이름이 같다는 이유만으로 같은 버전이라고 판단하지 않는다.

### 22.3 업무 상태와 시험 소유 순서

job의 queued·retry_wait·실행 중·완료·held를 메시지의 awaiting_user_check·pending·deferred·dispatching·accepted·send_unknown·cancelled와 혼동하지 않는다. 자료의 private·published도 별도 상태다. [store](../../packages/core/store.mjs), [calibration](../../packages/core/calibration.mjs), [delivery](../../packages/core/delivery.mjs)의 실제 상태 값을 기준으로 검사한다.

Windows PGlite 소유는 **prepare가 DB를 닫음 → 실제 MCP가 소유 → MCP 종료·잠금 해제 → worker/HTTP 검증이 소유** 순이다. 병렬 위임 검토자는 CAL DB를 직접 열지 않는다. 모델 로그가 필요하다는 이유로 두 번째 MCP 프로세스를 같은 폴더에 시작하지 않는다. 운영 PostgreSQL의 병행 가능성을 이 시험에 그대로 적용하지 않는다.

## 23. 오류와 재시도 결정표

오류의 code·발생 단계·외부 호출 전후·claim 상태를 함께 기록한다. 아래 처리 방침은 기존 코드의 구체 오류를 유지하는 것이며, 모든 오류를 새로운 공통 enum으로 다시 만드는 계획이 아니다.

| 오류·상황 | Agent가 할 일 | 앱·운영자가 할 일 | 자동 재실행 |
|---|---|---|---|
| INVALID_ARGUMENTS·INVALID_FACTS·profile 입력 검사 | 응답에 있는 실제 schema·근거를 확인해 허용 필드만 수정 | 저장 전 거부, 변경된 행·파일·비용 여부 검사 | 원인이 수정된 입력만 허용 |
| NO_ALLOWED_CARDS·역할·세부 업종 불확실 | 없는 카드로 대체하지 않고 보류 사유 전달 | 근거 보완 또는 대상 제외 | 동일 입력 반복 금지 |
| MASTER_CHANGED·RELEASE_MISSING·MATERIAL_RELEASE_MISMATCH | profile를 바꾸지 않고 공유 입력 문제 보고 | 원래 release 복구 또는 새 배치 명시 결정 | 복구·새 입력 검증 전 금지 |
| PACK_RELEASE_INVALID·PACK_RELEASE_CHANGED | 승인 원문·장면 재작성 금지 | 승인 기록·SHA·배포 입력 대조, 필요시 기존 파일 복구 | 부분 해시 fallback 금지 |
| PRODUCT_BROCHURE_REQUIRED·MISSING·INVALID | 공통 자료 보류, 고객 원고 수정 금지 | version·pin·manifest·pdf-check·파일 포함 확인 | 실행 중 재생성 금지 |
| PRODUCT_BROCHURE_STALE·VERSION_CHANGED·ARTIFACT_CHANGED | 구체 code 보존, 무조건 render 반복 금지 | 원고·renderer·PDF·cache·검토 후 SHA 대조 | 같은 키 덮어쓰기 금지 |
| SCHEMA_UPGRADE_REQUIRED | 영업 작업 중지, 자동 migration 금지 | DB preflight와 별도 migration 절차 | schema 확인 전 금지 |
| 만료·위조·타 범위 claim, fence 손실 | 해당 claim 사용과 다음 호출 중지 | reconcile 후 정책에 따른 미완료 작업만 재점유 | 이전 owner 결과 쓰기 금지 |
| layout 검사 실패·REVIEW_CRITERIA·repair | 제공된 지시와 개인화 값 범위만 수정 | 버전·수정 한도 검사, 한도 초과 hold | 허용된 수정 횟수 안에서만 |
| 공통 readiness 실패·pause·예산 부족 | 새 고객·새 유료 호출을 시작하지 않음 | not_ready와 예약·대기 상태 보존 | 원인 해소 후 정상 큐에서 |
| Orchard·모델 외부 요청 결과 불확실 | 실패·0원으로 추정하지 않음 | 기존 요청·checkpoint·예약으로 결과 대조 | 새 요청 키로 반복 금지 |
| send_unknown·접수 기록 저장 중 종료 | 직접 전송·새 키 생성 금지 | read lookup·검증 이벤트로 대조, 용량 유지 | blind POST 금지 |
| 확정 not_accepted·retryable | provider 오류의 확실성 근거 유지 | 기존 logical touch와 제한된 attempts 재사용 | 기존 전송 정책 범위만 |
| 실제 Hermes 인증·vision·delegation 미제공 | 결과를 부분 검증으로 보고 | 기존 설치·모델·권한 확인, 필요할 때만 사용자에게 묻기 | 재로그인·다른 모델로 몰래 대체 금지 |

재실행 전에 마지막 확정 checkpoint, 이전 요청 ID, 사용 입력 해시, spent·reserved, owner·fence를 확인한다. 외부 호출 여부를 모르면 '실행되지 않았다'고 처리하지 않는다. 고정 자료 오류가 발생했는데 booklet_version과 model_calls만 계속 증가하면 공유 오류 분류가 잘못된 것이다.

## 24. Gate 6 발송 안전 감사 실행안

### 24.1 감사 방식

6.20~6.21을 닫는 감사는 현재 test 파일에서 실제 다루는 반례를 먼저 매핑한다. 커버하는 검사는 재사용하고, 누락된 정책·경쟁 조건 또는 새 6p 연결만 추가한다. 새 delivery 프레임워크나 운영자 UI를 만드는 작업이 아니다.

주 확인 위치는 [core](../../tests/core.test.mjs), [초기 확인·지표](../../tests/review-metrics.test.mjs), [prep](../../tests/prep.test.mjs), [agent journal](../../tests/agent-workflow.test.mjs), [providers](../../tests/providers.test.mjs), [runtime](../../tests/runtime.test.mjs), [2종 자료](../../tests/booklet-6p-flow.test.mjs)다. 이름만 비슷한 존재하지 않는 delivery-fencing.test.mjs를 성공 명령에 넣지 않는다. 추가 대상도 이 경계에 가까운 기존 파일을 우선한다.

일반 정책 시험은 고정 시각·모의 provider를 사용한다. non-fixture 전용 검사(calendar·inbox·worker role)는 해당 경로의 순수 검사·주입 포트 또는 모의 provider를 사용하고, 실제 provider·운영 DB·실제 주소를 로드하지 않는다. 최소 1개의 새 6p Outbox 통합 대조는 실제 준비 완료 산출물을 사용한다.

### 24.2 정책별 검사표

S 번호는 이 감사에서 결과를 구별할 행 ID이며 신규 요구사항·테스트 개수는 아니다.

| ID·연결 T | 입력·경계 | 반드시 확인할 결과 |
|---|---|---|
| S01 T38 | initial_user_check_sends=10, 첫 업체들이 준비 완료 | 확인 대기 목록과 provider 호출 0. 정상 전송 시험의 0 설정과 분리 |
| S02 T38 | 확인 대기 1건의 승인 또는 거절, 같은 결정 반복 | 승인만 기존 메시지 전송 가능. 거절 사유·상태 보존, 새 touch·pack·메일 생성 없음 |
| S03 T39 | global/campaign pause, 점유·전송 예약 직전과 직후 | 신규 claim·provider 호출 차단. 이미 시작된 외부 결과는 fence·대조 규칙 준수 |
| S04 T39 | 일 한도 경계와 동시 reservation, KST 날짜 경계 | accepted+reserved가 한도를 초과하지 않음. unknown이 용량을 조용히 반환하지 않음 |
| S05 T39 | 영업시간 밖·비영업일·휴일·후속 최소 간격 | outside_window/follow_up_not_due 등 현재 정책 결과와 run_after. 창을 임의로 끄지 않음 |
| S06 T39 | non-fixture 달력 검증 기한 만료, inbox freshness 부재·미래·오래됨 | calendar_expired/inbox_unverified와 호출 0. fixture 면제만으로 합격하지 않음 |
| S07 T39 | identity·eligibility 철회, valid_until·policy_version 불일치 | eligibility_missing_or_expired 등 취소/보류, 이전 snapshot으로 권한 복원 없음 |
| S08 T39 | 업체 근거 TTL 만료·미래 시각, 발송 주소 변경 | evidence_expired/contact_changed와 provider 호출 0 |
| S09 T40 | 연관 회신 ingest 뒤 아직 triage 없음 | 즉시 reply_paused, 대기 후속 취소·추가 발송 0 |
| S10 T41 | 중복 회신·거절·수신거부·반송 이벤트 | 같은 논리 이벤트의 중지·outcome 효과 1회, 다음 연락 차단. 공개 optout GET 자체는 변경 없음 |
| S11 T39~T41 | capacity 예약 뒤 최종 gate 전에 회신·거부·주소·generation 변경 | 두 번째 gate에서 호출 차단. 현재 취소 이유와 예약 해제/보존 정책 대조 |
| S12 T42 | call_intent 저장 뒤 provider timeout 또는 접수 뒤 DB 저장 실패 | send_unknown 또는 기존 accepted, read 대조만 허용, 신규 POST 0 |
| S13 T42 | call_intent 저장 전 프로세스 종료 | 외부 미호출 근거가 있을 때만 같은 logical touch로 1회 안전 재개 |
| S14 T42 | 확정 transient not_accepted | 동일 message·idempotency key로 정책 횟수 내 재시도, active 용량 예약 중복 없음 |
| S15 T43 | Orchard 응답 불확실 뒤 재점유·반복 run_orchard | model 호출 수 증가 없음, 기존 요청·stage/account/month 예약 보존 |
| S16 T16~T17·T24 | 공통 PDF·팩 오류 뒤 반복 claim/status·정상 입력 복구 | 오류 원인 조회, 새 claim·예산 예약·booklet version 증가 없음. 복구 후 정상 readiness |
| S17 T44 | 이전 실험이 active인 상태에서 6p batch·feedback 반복 | legacy 실험 배정·후보·pointer 승격 없음, 승인 pack·PDF SHA 불변 |
| S18 T52 | 금지 MCP 도구 호출, 다른 캠페인의 유효 claim | unknown tool 또는 범위 거부, 행·lease·file·reserve·provider 부작용 0 |

초기 확인은 '첫 10개 업체의 기록이 있다'만 확인하지 않는다. 대기→승인/거절→반복 dispatch의 실제 상태 전이까지 확인한다. 발송 창·후속 시점 시험은 frozen 날짜와 현재 시각을 구분하고, 날짜를 바꿔 근거를 새로 수집한 것처럼 처리하지 않는다.

### 24.3 실행 묶음과 합격 증거

```powershell
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' --test --test-concurrency=1 tests/core.test.mjs tests/review-metrics.test.mjs tests/prep.test.mjs tests/agent-workflow.test.mjs tests/providers.test.mjs tests/runtime.test.mjs tests/booklet-6p-flow.test.mjs tests/feedback.test.mjs tests/mcp.test.mjs tests/hermes.test.mjs
```

이 명령은 계획된 다음 실행이며 이번 개정에서 실행하지 않았다. 파일별 통과만으로 S01~S18 전부를 체크하지 않는다. 실제 test 제목·assert·입력 조건을 연결하고, 누락은 `missing`으로 남긴 뒤 해당 반례를 구현한다.

감사 결과에 각 S의 실행 위치·전후 message/job·reserved/spent·provider.send/read 수·중복 여부를 적는다. 기존 근거의 source hash와 다르면 현재 실행을 남긴다. S01~S18의 필수 대조와 관련 회귀에 fail·필수 skip 0, 외부 mail 호출 0일 때만 6.20·6.21과 Gate 6를 체크한다.

## 25. Gate 7 실제 Hermes 검증 실행안

### 25.1 검증하려는 것과 검증하지 않는 것

검증 대상은 **실제 Hermes의 주 모델이 CAL 도구를 사용해 최신 준비 흐름을 수행하고 실제 이미지·위임 검토를 했는가**다. 메일 provider와 업체는 여전히 모의다. 현재 fixture의 Orchard 계획도 모의이며, 실제 Orchard 공급자·실제 고객 사이트 수집·실제 외부 발송의 합격 증거로 사용하지 않는다.

따라서 보고서에는 하나의 simulated 값만 넣지 않고 실행 차원을 나눠 기록한다: transport=stdio, executor=hermes_mcp, 실제 parent provider/model, 실제 native vision·delegation 여부, orchard_fixture 여부, accounts_synthetic=true, mail_provider=fixture, external_delivery=false. 모델이 실제라는 이유로 나머지 모의 경계를 live로 표현하지 않는다.

### 25.2 사전 연결과 권한 확인

1. 기존 전용 홈 `C:/Users/aquap/hermes-cal`과 관리 runtime을 사용한다. auth 파일 존재·CLI help·현재 provider/model만 확인하며 인증 본문을 읽어 공개하지 않는다.
2. 기존 CAL 연결 블록과 CAL 소유 Skill SHA, 예약 활성 상태를 마스킹해 기록한다. 전체 config를 공개 증거에 복사하지 않는다.
3. 최신 승인 입력으로 GCAF·CR1을 각각 빈 격리 폴더에 준비한다. prepare는 enrich 뒤 research 대기까지만 만들고 DB를 닫아야 한다.
4. 새 fixture manifest의 Node 절대 경로·MCP entry·config/release/accounts/data-dir를 사용한다. `CAL_FIXTURE_PROPOSAL_FORMAT`만 바꾼 이전 연결을 재사용하지 않는다.
5. 설치 CLI가 실제 지원하는 설정 변경 방식으로 CAL 블록만 연결한다. 인증·모델·다른 MCP·사용자 예약을 보존하고 복원할 방법을 먼저 확인한다.
6. parent에 필요한 CAL·vision·delegation을 제공한다. 표준 영업 도구 allowlist는 22종이고 terminal·임의 파일 쓰기·발송 도구는 필요하지 않다. CAL의 초안 저작 기능이 노출돼도 이번 검증에서는 사용하지 않는다.
7. 위임 검토자의 허용 도구와 상속을 실제 설치 버전에서 확인한다. claim·credentials를 전달하지 않고 읽기 입력만 전달한다. 도구 제한이 기술적으로 불가능하다면 제한됐다고 주장하지 않고 잔여 위험과 실제 호출 이력을 기록한다.
8. 실제 model request를 보내기 전에 bounded 실행 조건·종료·재개 방법을 기록한다. 인증이 없다면 조용히 재로그인·키 생성·모델 변경을 하지 않는다.

GCAF를 먼저 마치고 CR1을 별도 실행한다. 두 parent가 같은 PGlite를 병렬 소유하지 않는다. GCAF 성공을 CR1의 역할·슬롯·근거 합격으로 대체하지 않는다.

### 25.3 실행 상한의 계획값

| 항목 | 최초 실행안 | 초과·미확인 시 처리 |
|---|---|---|
| 업체 수 | parent 실행당 합성 업체 1곳 | 다음 업체는 별도 manifest와 실행 |
| parent 최대 turn | 사례당 40 turn 이내의 계획값 | 설치 help의 지원 옵션으로 지정, 제한 후 DB 대조. 완료라고 추정하지 않음 |
| parent 최대 실행 시간 | 사례당 1,800초 이내의 계획값 | wall-clock 한도이며 금액 상한 아님. 실제 종료 확인 후 미완료 단계부터 재개 |
| 위임 검토 | industry·concept·customer 각각 1개 작업, 작업당 8 iteration 이내의 계획값 | 실제 도구가 지원하는 제한을 확인. 무제한 재귀 위임 금지 |
| 이미지 검토 | 해당 최신 버전의 PNG 6장 전부 | 텍스트 설명만 보거나 image_url 반환만 있는 경우 미완료 |
| 재실행 | 첫 실행 뒤 원인 분석과 checkpoint 대조를 거친 재개 1회 | 같은 실패의 세 번째 유료 시도는 상한·계획 재검토 전 시작하지 않음 |
| 비용 | 기존 CAL 단계/account/month 예약과 native 사용량 별도 기록 | parent·child 비용을 누락하지 않음. OAuth·provider 사용량이 없으면 actual cost를 unknown으로 표시 |

숫자는 운영 정책 변경이 아니라 Windows 검증의 최초 실행안이다. 실제 설치 옵션의 의미를 확인한 뒤 실행 manifest에 확정값을 기록한다. CAL budget이 Hermes parent·delegation의 실제 청구를 모두 강제 제한한다고 가정하지 않는다. 임의 API 가격이나 예상 과금을 사실로 넣지 않는다.

**2026-10-01 상한·계획 재검토:** 이전 GCAF·CR1 실행과 이 날의 GCAF v2 두 입력 방식·CR1 v2·GCAF v3 실행은 모두 실제 업무 보류로 남았으며 실패 로그를 보존한다. 동일 실패의 무제한 재호출을 중단한다. 마지막 검토에서 `get_master`가 기존 ONB의 evidence/screens/limits와 pilot agreement/report를 생략해 검토자에게 근거가 도달하지 않은 실제 입력 결함을 확인했다. 기존 마스터를 수정하지 않고 조회 projection을 보완했다. GCAF의 교대 빈도 단정은 사용자 승인 범위의 v4 조건부 문구로 보완한다. 이 두 변경을 확인한 뒤 **GCAF v4 한 사례와 CR1 v3 한 사례, 각각 1회만** 마지막 검증 창으로 실행한다. 각 사례는 같은 parent session의 준비 16 turn/600초와 완전한 실제 입력 전달 후 검토 24 turn/1,200초로 분리하며 합계 40 turn/1,800초 계획값을 지킨다. 실제 하위 검토 3개와 최신 이미지 6장을 유지한다. 추가 보류·시간 초과·입력 손실이면 새 유료 시도를 자동 시작하지 않고 미완료 사유와 사용량을 기록한다. OAuth 실제 비용은 확인되지 않아 unknown이며 금액 상한을 강제했다고 주장하지 않는다. staged 실행은 완전 무인 단일 질의 성공으로 표시하지 않는다.

같은 창의 실행 제한 보완: GCAF v4의 CLI run-budget은 진행 중 호출을 즉시 중단하지 못했다. 실제 검토는 1,200초를 초과했고 완결 전에 정확한 fixture query와 부모 PID를 확인해 해당 Python/Hermes만 종료했다. 원래 CAL·delegation·다른 설정·auth는 모두 복원/보존됐다. 이는 초과·미완료이며 계획 상한 준수나 review pass/hold로 표시하지 않는다. GCAF를 재호출하지 않는다. 아직 실행하지 않은 CR1 v3 1회에는 CLI 상한 외에 해당 execFile PID 트리를 종료하는 controller watchdog을 추가하며 각 단계 30초의 종료 유예를 별도 기록한다(600+30, 1,200+30초). 준비된 전체 IR·facts·규칙·파일럿은 그대로 전달하고, 기능 대장은 실제 사용 ID의 전체 근거/제한만 읽기 전용으로 선별해 위임 입력의 불필요한 반복을 줄인다. 기능을 감추거나 false pass를 주입하지 않는다. 마지막 실패도 기록하고 유료 재시도 없이 인계한다.

### 25.4 parent와 위임 검토자의 업무

parent는 도구의 현재 schema를 읽고 next_work→get_account→record_facts→classify→run_orchard→save_booklet_profile→render_booklet을 수행한다. 손으로 만든 최종 IR·검토 DB row·완성 메일을 미리 주입하지 않는다. draft에 부족한 근거가 있으면 실제 facts와 연결하거나 hold 사유를 남긴다.

| 검토자·관점 | 제공 입력 | 판단 대상 | 금지하는 대체 |
|---|---|---|---|
| industry 하위 검토 | 카드, 분류, 고객 facts와 실제 조립 결과 | 업종·역할·규모·업무 용어·근거 적합성 | 메뉴 중심 카페 지시를 다른 업종에 복사 |
| concept 하위 검토 | 승인 헌장·기능·파일럿, 카드와 결과 | 제품 가치·Agentic 개선·주장·권한 경계 | 미제공 기능·가격·검증되지 않은 효과 확약 |
| customer 하위 검토 | 독자 역할, 사실, 최종 문구·흐름 | 대표·점주가 이해할 수 있는 구체 업무와 다음 행동 | 모델 추정 내부 Painpoint를 고객 관측으로 표시 |
| image 실제 native 검토 | 최신 PNG 6장, 쪽 번호·기대 역할 | 읽힘·겹침·잘림·장면 로드·예시 표기·시각 흐름 | 파일 존재·생성기 layout pass만으로 이미지 pass 생성 |

위임자는 업체 상태를 저장하거나 record_review를 대신 호출하지 않는다. parent가 실제 반환 판단을 취합해 같은 booklet_version의 record_review를 호출한다. repair가 나오면 실패 이유와 실제 수정·새 버전·재검토를 보존한다. 합격시키기 위해 검토자를 다시 호출해 pass만 골라 남기지 않는다.

이후 parent는 save_email_draft·mark_ready·status·propose_improvement를 수행한다. 개선 제안은 오류나 개선 여지가 보이는 근거에 한정한다. 합성 업체 1곳을 다룬 결과를 고객 반응 통계나 검증된 영업 성과로 꾸미지 않는다.

### 25.5 실제 모델 증거와 종료 후 감사

- GCAF·CR1 각각 parent 세션 식별자, provider/model, 시작·종료, 실제 MCP call 순서·오류·version을 기록한다.
- industry·concept·customer의 실제 delegate_task 입력·반환·하위 모델 식별 정보를 가능한 범위에서 남긴다. 단순한 parent의 '검토 완료' 텍스트는 대체 증거가 아니다.
- 이미지 검토는 실제 native tool 호출과 pixels가 모델에 전달된 근거, 최신 6개 파일의 SHA와 판단을 연결한다. tool name만 호출됐다고 pixels가 전달됐다고 추정하지 않는다.
- 모델 최종 텍스트를 jobs·booklet_versions·booklet_reviews·packs·email_draft·improvement_proposals와 대조한다. 모델 주장과 저장 상태가 다르면 DB 기준으로 미완료를 표시한다.
- parent와 MCP가 실제 종료한 뒤만 DB를 읽고 worker를 열어 모의 게시·접수·회신 중지를 확인한다. 같은 작업·touch 재실행의 추가 접수 0을 확인한다.
- CAL 연결과 이번 실행이 변경한 설정만 복원한다. 임의로 auth·사용자 pause·다른 서버·예약 전체를 이전 config로 덮어쓰지 않는다. 복원한 연결의 identity를 확인한다.
- 필요한 native 검토가 없거나 실제 모델이 도구를 호출하지 못하면 T49를 부분/실패로 남긴다. stdio protocol의 합성 verdict로 부족분을 채우지 않는다.

**Gate 7:** 두 사례 모두 최신 버전의 전체 준비·native 네 관점·같은 카드 개선 제안·DB/files 대조가 있어야 한다. 연결 테스트만 성공, 한 사례만 성공, 실제 리뷰 없는 준비 완료는 Gate 7 합격이 아니다.

## 26. Gate 8 최종 통합과 배포 준비

### 26.1 현재 소스의 통합 재검증

1. 시험 전 dirty 파일·code/Skill/config hash와 보호 자산 SHA를 기록한다. 이전 HEAD만으로 실행 입력을 식별하지 않는다.
2. scripts/check.mjs와 master check/docs 검사를 수행한다. 이전 490건을 고정 예상 개수로 강제하지 않고 실제 실행 결과의 fail·skip·범위를 기록한다.
3. 전체 browser를 순차 수행하고 최신 실제 stdio 7곳의 결과·role/card·6p/10p·HTTP·desktop/mobile·회신 중지까지 다시 연결한다.
4. 실제 Hermes 증거 이후 관련 실행 코드를 바꿨다면 영향을 판단한다. 도구 schema·Skill·렌더 입력·검토·scope를 바꾼 경우 해당 Gate 7 사례를 다시 확인한다. 문서만 바뀐 것으로 모델 실행을 불필요하게 반복하지 않는다.
5. R01~R24의 최종 증거를 27장과 연결하고, 기존 booklet-v1·월간·legacy·다업종·저작·배포 회귀의 보존을 확인한다.

브라우저 성공은 실제 메일 클라이언트 호환성·전달률·고객 반응을 입증하지 않는다. 실제 사이트·provider가 없는 Windows 모의 환경의 한계를 최종 보고서에 유지한다.

### 26.2 최소 배포 입력과 누락 검사

| 묶음 | 필수 입력 | 확인 방법 |
|---|---|---|
| 실행 코드 | 잠금 dependency, MCP entry, runtime/prep/booklet/core/master, Hermes Skills·연결 코드 | 실제 배포 snapshot과 source hash. 미추적 코드 누락 검사 |
| 승인 마스터 | 기존 마스터·기능 근거와 승인 업종 pack/card/approval | 새 릴리스 pack_inputs에 포함한 파일·원문·승인 SHA 대조 |
| 6쪽 시각 자산 | 선택 scene, AssetResolver의 font·R6와 선언된 자산 | [doctorBookletAssets](../../scripts/mac/cli.mjs)와 실제 읽기/렌더. 승인 필수 scene SHA 대조 |
| 10쪽 원고·렌더러 | fixtures/booklet/product-brochure/content.json, packages/booklet/product-brochure/html.mjs 및 연결 adapter | PDF manifest의 source_sha256·renderer_sha256과 실제 소스 대조 |
| 10쪽 승인 출력 | output/pdf/product-brochure/product-brochure.pdf, manifest.json, pdf-check.json | 실제 10p·passed·pin·SHA, 누락 시 readiness 실패 |
| 호스트 전제 | Node 24, 브라우저, 별도 StoreManager 자산 경로 등 실제 asset 설정 | 호스트 doctor·실제 resolved path, 로컬 사용자 절대 경로를 운영값으로 복사하지 않음 |
| private 운영 입력 | host campaign config·secrets·DB/storage·발신·채널 정책 | Git·공개 bundle 제외, 운영 gate에서 존재·연결 검사 |

55MB HTML·모든 preview PNG·이전 디자인 비교 PDF·합성 DB·원본 모델 로그는 기본 운영 bundle의 필수 파일이 아니다. 필요한 승인 PDF·검사 기록·원고·renderer·선택 장면은 제외하지 않는다. 경량화가 승인 검증 입력을 없애는 이유가 돼서는 안 된다.

현재 [prepareRelease](../../scripts/mac/deployment.mjs)는 Git commit을 archive해 검증한다. 따라서 로컬 미추적 필수 파일이 존재한다는 사실과 배포 commit에 포함됐다는 사실은 다르다. 계획에는 두 상태를 따로 기록한다. 사용자 승인 없이 commit·push·실제 deploy를 수행하지 않는다.

검증용 추출·package는 기존 배포 manifest/hash 방식을 재사용한다. 선택된 방식으로 코드·승인 파일이 모두 들어가고, private 자료가 제외됐음을 증명한다. 사용자 홈의 기존 output이나 승인 파일을 암묵적으로 참조하면 배포 준비에 합격하지 않는다. doctor가 PDF 포함을 아직 검사하지 않는 경우 기존 doctor/adapter 경로의 최소 보완을 하고, 정상·누락·pin 불일치 반례를 추가한다.

### 26.3 최종 실패 기준

필수 시험 skip, source mismatch, 승인 자산 SHA 변경, 배포 입력 누락, 금지 도구 노출, private 자료 공개, 실제 Hermes 부족 중 하나라도 남으면 Windows 전체 완료가 아니다. 기능상 완료·증거 미완료·운영 미검증을 별도로 표시한다.

정상 소스 통합 후 배포 가능한 snapshot을 만드는 데 사용자 commit 승인이 아직 없다면, '로컬 bundle 검증 완료, 정식 Git 릴리스 미확정'으로 구분한다. 이를 Mac 배포 완료로 체크하지 않는다. Gate 8의 합격 범위는 필요한 입력·패키징 방식을 증명한 개발 인수다.

## 27. 요구사항별 완료 판정표

아래 상태는 이번 개정에서 읽은 기존 기록을 분류한 것이다. 새로운 완료 체크나 새 시험 합격이 아니다. `현재 근거 있음`도 마지막 소스 변경 이후 최종 재검증이 필요한 요구사항은 Gate 8에서 다시 확인한다.

| 요구사항 | 현재 판정 | 필수 시험·확인 | 최종 증거와 잔여 작업 |
|---|---|---|---|
| R01 설정 보존 | 현재 근거 있음 | T01·T25~T27 | runtime 시험 + 실제 stdio manifest identity |
| R02 claim 전 불일치 | 현재 근거 있음 | T02·T16~T18·T24 | active claim·reserve 0, readiness 관찰과 정상 회복 |
| R03 동일 승인 카드 | 현재 근거 있음 | T03~T04 | tools/cards·plan/profile·frozen card_ref 일치 |
| R04 새 카드 제안 | pass: 실제 저장·역사적 GCAF 및 최신 CR1 근거 있음, 최신 양쪽 인수는 R14 미완료 | T05~T06·T47 | get_master frozen card_ref와 실제 proposal row |
| R05 팩·문구·장면 동결 | 현재 근거 있음 | T10~T12·T14~T15 | 변조 복사본 거부·동일 snapshot·실제 scene bytes |
| R06 무관 입력 무영향 | 현재 근거 있음 | T13 | projection·순서·체크아웃 위치·draft 대조 |
| R07 고정 10p 바이트 | pass: stdio·실제 Hermes 렌더 입력/파일·원본 SHA 보존 | T16~T17·T31·T46~T47 | 실제 파일 SHA·10p·source/renderer pin |
| R08 공유 오류 보류 | 근거 있음, 통합 감사 대기 | T17·T24, S16 | 구체 code 보존·version/call/reserve 무증가·복구 |
| R09 실제 6 PNG·PDF | stdio 근거 있음 | T29~T31 | 실제 bytes·PNG 크기·6p·layout·browser |
| R10 최초 이미지·후속 링크 | stdio 근거 있음 | T34 | touch별 HTML/text, ordered 6/0 images·두 링크 |
| R11 used/planned 구분 | 현재 근거 있음 | T07~T09 | frozen product·과거 manifest 불변·by_card_version |
| R12 실제 stdio 전 단계 | 현재 근거 있음 | T29~T33 | child transcript·7곳 jobs/versions/pack, 현 소스 최종 재실행 |
| R13 실제 Hermes 전 단계 | fail/미완료: 최신 두 사례에 검토 기록·메일·ready 없음 | T46~T49 | fixture-y261Nf·fixture-cMC5uR native-audit-proof.json |
| R14 실제 Agent 개선 제안 | unverified/미완료: 최신 CR1 v3 저장, 최신 GCAF v4 미호출 | T47~T48 | CR1 proposal-39389df4-f3bf-4794-a6c0-43f1573e65cb·이전 GCAF 제안 보존 |
| R15 scope 격리 | 현재 근거 있음 | T19~T21, S18 | 타 유효 claim 거부·상대 lease·rows·reserve 불변 |
| R16 장시간 claim 유지 | 현재 근거 있음 | T22~T23 | heartbeat/fence/timer, 실제 process recovery |
| R17 단계 중단 복구 | 현재 근거 있음 | T35~T36 | classify/write/render/review/outreach 재점유와 checkpoint 재사용 |
| R18 승인·최신 정책 | pass: Gate 6 핵심 소스 보존·최신 회귀와 초기 확인 대조 | T38~T39, S01~S08·S11 | preserved_gate6_policy·fixture-66GsSc/calibration-proof.json |
| R19 회신·거부 중지 | pass: stdio·정책 회귀, 실제 Hermes 성공 자료는 R13 미완료 | T40~T41, S09~S11 | 최신 stdio-report·중복/후속 취소·Gate 6 소스 보존 |
| R20 불확실 호출 비반복 | pass: Gate 6 핵심 소스 보존·최신 전체 반례 통과 | T42~T43, S12~S15 | call_intent·read/call·예약·반복 금지 반례의 최신 check.log |
| R21 legacy 자동 실험 제외 | 현재 근거 있음 | T44, S17 | feedback·batch·pointer·approval·PDF 불변 |
| R22 금지 도구 없음 | pass: stdio 22종·실제 parent 허용 도구 및 child 호출 이력, 기술적 child 권한 격리는 과장하지 않음 | T52 | 실제 CAL/vision/delegation·child tool_trace·금지 도구 거부 |
| R23 배포 승인 파일 | 로컬 bundle·누락/pin 거부 검증, 정식 Git 릴리스 미확정 | T50~T51 | 8.7~8.9·19장 최신 기록, 실제 Mac 배포와 구분 |
| R24 실행 범위 지문 | 부분 인수: 최신 지문·설정 복원·소스/kit/문서 감사 완료, native 불합격은 보존 | T32·T48~T51 | 20261001-card-revision/progress-report.json·native 감사·원본 로그 |

각 행의 최종 결과는 pass·fail·unverified 중 하나로 기록하고 증거 경로를 붙인다. '부분 근거'를 pass로 변환하려면 빠진 실제 실행·assert를 명시적으로 채워야 한다. R18~R20의 정책 시험이 기존 suite에 있다는 이유로 미확인 연결을 자동 체크하지 않는다.

### 27.1 gate 기록 양식

기존 run manifest/report에 다음 정보를 담는다. 새 증거 DB나 전용 대시보드는 추가하지 않는다.

```json
{
  "gate": 6,
  "status": "unverified",
  "run_id": "<isolated-run-id>",
  "source_hash_manifest": "<private-evidence-path>",
  "input_manifest": "<private-fixture-manifest>",
  "requirements": ["R18", "R19", "R20"],
  "scenarios": ["S01", "S02"],
  "commands": [],
  "observed": {},
  "failures": [],
  "unverified": [],
  "external_delivery": false
}
```

이 예시는 계획 양식이며 실제 결과가 아니다. observed에는 해당 실행의 test count·skip·provider calls·model/native 여부·DB/files 요약을 실제 값으로 채운다. command의 arguments에 비밀값이 있으면 기록 전에 마스킹한다. 실패한 실행도 같은 원인 분석 기록으로 보존한다.

## 28. 운영 인수와 복구 절차

### 28.1 사람과 Agent의 책임

| 시점 | 구현 담당자가 수행할 일 | 사람이 결정·제공해야 하는 일 |
|---|---|---|
| 계획·로컬 코드 감사 | 현재 소스·계약·테스트·실패 대조와 문서 기록 | 기본적으로 추가 정보 불필요 |
| Windows 실제 Hermes | 기존 설치·로그인·모델을 보존해 합성 검증 | 기존 인증을 사용할 수 없는 경우에만 사용 계정·접속 결정 |
| 콘텐츠 새 승인 | 초안·미리보기·scene·근거·새 버전 검증 준비 | 승인 주체와 승인 사유. 위임 판단은 사용자 직접 검수로 표시하지 않음 |
| 운영 연결 | host·DB·storage·HTTPS·webhook·sender 검증 절차 수행 | 실제 Mac 접속, 운영 계정·도메인·채널 자격, 정확한 발신 정보 |
| 첫 실제 전송 | 승인 대기 목록·자료·대상·정책을 제공 | 처음 10건 승인 또는 거절. '내 정보'만으로 회사·연락처를 추정하지 않음 |
| 관심 회신 | 즉시 중지·분류·질문·상담 인계 | 상담 진행과 고객 약속·견적·파일럿 확정 |

일반 업체 준비에 매번 수작업 입력을 요구하지 않는다. 다만 운영 권한·실제 신원·발송 승인·상담 판단을 Agent의 추정으로 대신하지 않는다. Gate 9 정보 부족 때문에 완료 가능한 로컬 구현을 중단하지 않는다.

### 28.2 재개·롤백 순서

1. 실패 원인과 실제 실행 범위를 기록하고, 해당 캠페인의 새로운 영업 작업을 멈춘다. 사용자가 이미 설정한 pause는 유지한다.
2. 실행 중 parent·MCP·worker·heartbeat가 종료했는지 확인한다. timeout만으로 프로세스 종료를 단정하지 않는다.
3. 마지막 확정 job/checkpoint와 외부 요청·Outbox·budget/capacity를 대조한다. unknown 기록과 회신·수신거부를 삭제하지 않는다.
4. 공통 입력 문제면 원래 승인 파일·release를 복구하거나 새 릴리스·새 배치를 결정한다. 같은 release ID와 게시 객체 키를 덮어쓰지 않는다.
5. 코드 복귀는 기존 release의 호환 preflight와 배포 상태 기록으로 수행한다. 업무 DB·수신 이벤트·예약을 과거 snapshot으로 복원하지 않는다. 추가 migration을 자동 down하지 않는다.
6. 이전 owner가 쓰지 못하는 fence를 확인한 뒤, 미완료 작업만 현재 정책으로 재점유한다. 성공한 유료 호출·렌더·접수를 다시 수행하지 않는다.
7. 영향받은 요구사항의 회귀와 공개 자료·수신 경계를 확인한다. 이번 작업이 소유한 deployment pause만 해제하며 사용자 pause·연락 중지는 유지한다.

Windows 격리 폴더의 정리가 필요해도 실패 증거를 먼저 보존하고, 실제 절대 경로가 해당 시험 루트 안인지 확인한다. `git reset --hard`·기존 변경 되돌리기·사용자 Hermes 홈 전체 삭제를 복구 수단으로 사용하지 않는다.

### 28.3 완료 문서와 인수 기준

- 본 계획: 단계별 실제 결과와 R01~R24 판정·근거를 갱신한다. 문서 분량이나 체크 비율을 완료 기준으로 삼지 않는다.
- 전체 설계: 진단 당시 사실과 현재 계약·현재 판정을 구분해 갱신한다. 과거 미완료 설명이 최신 결론처럼 보이지 않게 한다.
- 기존 계획·인계: 현재 다음 작업과 검증 위치를 맨 위에 표시하고, 상세 정본은 본 문서 하나로 유지한다.
- Windows·2종 자료 런북: 실제 성공한 연결 인자·지원 CLI·DB 소유 순서·복원·재개를 기록한다. 미검증 플래그나 비밀값은 넣지 않는다.
- 제품 QA: 고정 PDF의 승인 version·SHA와 현재 적용 범위를 유지한다. 구현 계획 변경만으로 디자인·원고를 재승인하지 않는다.
- 최종 인수: Windows 개발 완료, 정식 릴리스 준비, Mac 검증, 외부 전송을 각각 별도 판정한다. 미확인 항목과 사람이 제공할 값을 남긴다.

### 28.4 이번 계획 개정 기록

이번 개정은 현재 상태와 진단 이력을 분리하고, 설계별 WP01~WP11, 단계 입출력, 오류 결정표, Gate 6의 S01~S18, Gate 7의 native·모의 경계와 실행 상한, Gate 8의 배포 파일·source 일치, R01~R24 추적, 사람의 책임·복구 순서를 추가했다. 기존 구현 체크·승인 콘텐츠·runtime·테스트·모델 설정·실행 증거는 변경하지 않았다. 문서 링크와 변경 범위를 검증하고 구현 실행은 재개하지 않는다.

문서 검증 결과: 상세 명세의 로컬 참조 누락 0, 목차 anchor 누락 0, WP 11개·S 18개·R 24개 연결, 코드 블록 fence 정상이다. 완료 102개·미완료 43개의 기존 체크를 보존했다. 이전 실행 요약의 source 253개와 보호 입력 73개를 SHA로 대조해 변경 0을 확인했다. 소프트웨어 회귀 시험·모델 호출·외부 전송은 이번 개정에서 실행하지 않았다.

### 2026-09-30 구현 재개 기록

사용자의 재개 지시에 따라 Gate 6의 검사 누락을 보완했다. tests/core.test.mjs에 발송 정책 25개 반례, KST 영업 창·휴일·후속 간격·touch 한도, 날짜 경계의 unknown 예약 보존, 회신·반송·불만·수신거부의 semantic 중복, 예약 뒤 최종 gate의 계정 변경·pause 검사를 추가했다. 최초 touch 한도 반례는 확인되지 않은 첫 접수 검사에 먼저 걸렸다. 기대값을 낮추지 않고 첫 접수를 확인한 후속 경로에서 한도 반례를 분리해 통과했다.

tests/mcp-6p.test.mjs의 공유 readiness 오류는 3회 반복에도 claim·예산·booklet version이 늘지 않는지 확인하도록 확장했다. 핵심 관련 묶음 134/134, 팩·공통 자료·MCP 묶음 23/23이 fail·skip 없이 통과했다. 합산해 전체 회귀 수로 표현하지 않는다.

실제 stdio·실제 renderer의 GCAF·CR1 두 자료 초기 확인 시험도 통과했다. initial_user_check=10에서 준비·게시 후 provider 접수 0, 승인 1건만 mock 접수 1, 거절·결정 반복·dispatch 반복은 추가 접수 0이다. 새 pack·version을 만들지 않는다. 증거: runtime/cal-mcp-v0.8/fixture-epX4Wa/calibration-proof.json 및 stdio-trace.json. native_vision=false이며 실제 Hermes 증거가 아니다.

전체 회귀는 runtime/cal-mcp-v0.8/20260930-gate6/check.log에 실행 중이다. Gate 7용 GCAF 격리 입력은 fixture-uzTWOM에 준비했고 research 대기에서 DB를 닫았다. 기존 Hermes의 native schema를 읽어 위임의 caller max_iterations는 무시되고 delegation 설정이 권위값이며 oneshot 기본 위임 한도는 2개라는 점을 확인했다. 모델 호출 전 3개 검토·8 iteration의 한정 설정과 원래 CAL 연결 복구를 검증해야 한다.

Gate 6 완료: 위 전체 회귀는 529/529·fail 0·skip 0으로 종료했다. safety-report.json에 현 source 253개 SHA, 보호 입력 73개 변경 0, 관련 묶음과 실제 초기 확인 증거를 기록했다. 근거: runtime/cal-mcp-v0.8/20260930-gate6/safety-report.json 및 check.log. S01~S18은 24장 정책별 표와 실제 core·review-metrics·prep·mcp·feedback·공통 자료/팩·실제 stdio 검사로 대조했다. 외부 메일·실제 모델 호출은 이 gate에서 0이다. 실제 Hermes·최종 browser/배포 인수는 미완료로 유지한다.

Gate 7 진행: 기존 전용 홈의 CAL Skill 10종을 ownedWrite로 동기화하고, GCAF 격리 manifest의 네 인자로 실제 Hermes MCP 22종을 연결했다. CLI mapping 섹션 설정 거부를 모델 호출 전에 발견해 delegation leaf 키를 사용했다. 3개·8 iteration·depth 1·auto-approve false로 한정한 뒤 원래 값을 모두 복원했다. 인증·모델·다른 설정은 변경하지 않았다.

실제 GCAF 세션 20260930_214143_ee92af는 research부터 실제 6p/10p render까지 완료했고, 실제 하위 검토 3개와 native PNG 6장을 수행했다. 고객 관점은 5쪽 대안 비교를 부족하다고 판단했다. 고정 승인 문구를 profile로 우회 수정하지 않고 review held·제안 open으로 종료했다. pack/outbox 0, outreach/mark_ready 미실행이다. 실제 모델의 보류 경로·개선 제안은 증명됐지만 T46·R13의 전체 준비는 불합격/미완료다. 사용자에게 새 승인 카드 버전 보완 여부를 요청했으며 다른 구현은 계속한다.

GCAF 근거: fixture-uzTWOM의 hermes.jsonl·hermes-database-proof.json·hermes-session-proof.json·connection-restored.json. 하위 검토는 각각 model=gpt-6-sol·api_calls=1·tool_trace=[]이며 이미지 호출은 6개의 실제 multimodal payload와 native 로드 기록으로 대조했다. stream-json의 5,000자 출력 축약과 실제 model-facing 응답은 구분한다. OAuth included 메타데이터를 실제 비용 0으로 가정하지 않는다. CR1은 별도 fixture-ljqVSK에서 실제 모델 검증 중이며 같은 DB를 동시에 열지 않는다.

CR1 실제 검증 종료: 세션 20260930_215919_52c7e2는 사실 6건·convenience_store/franchisee/L1 분류·profile·실제 render를 완료했다. 실제 하위 3개(model=gpt-6-sol·api_calls=1·tool_trace=[])와 PNG 6장 native 검토를 수행했다. 컨셉 관점에서 1·3·4쪽의 예상 인건비 차이 설명과 예시 화면 불일치, 고객 관점에서 5쪽 대안 설명을 지적해 review hold로 종료했다. 새 제안 proposal-1be4f31a-5535-40cc-8d04-4b94864fd609는 open이다. 실제 PNG 6장·6p PDF·공통 10p PDF와 SHA를 대조했으며 pack/outbox 0·email_draft 없음이다. 준비 완료·게시·접수를 성공으로 표시하지 않는다. CR1 새 버전 보완의 사용자 결정을 별도로 요청했다.

두 실제 세션의 model exit 0과 업무 hold를 구분했다. 원래 CAL·delegation·다른 config·auth 바이트는 모두 보존됐다. 종료 후 worker를 별도 소유로 열어 held 자료의 게시·dispatch 0을 확인했다. native proof와 database proof는 각 실행 폴더에 보관한다. 7.10의 outreach/mark_ready와 7.13의 성공 자료 모의 게시·접수는 아직 완료하지 않았다. GCAF 초기 위임 문맥은 요약이라 재검증 때 정확한 입력 전달도 강화한다.

최신 전체 browser는 22/22·fail/skip 0으로 종료했다. 실제 stdio 7곳·28개 viewport 검사는 fixture-jL7Vpk/stdio-report.json, 초기 확인은 fixture-P335p8/calibration-proof.json으로 갱신됐다. 전체 로그·요약은 20260930-gate6/browser.log·progress-report.json이다. source 253개와 승인 보호 입력 73개가 현재 증거와 일치하고 외부 전송 0이다. 이는 현재 소스의 기계적 회귀 증거이며 두 실제 모델의 고정 콘텐츠 보류를 없애는 근거로 사용하지 않는다. Gate 7·8 전체 완료와 Gate 9 운영은 미완료로 유지한다.

2026-10-01 배포 입력 보완: 고정 10p adapter의 읽기 전용 verifyFixedProductBrochure를 재사용해 doctor가 후보 root의 원고·renderer·PDF·manifest·pdf-check와 캠페인 pin을 검사한다. 누락·변조·다른 pin·잘못된 JSON은 재생성이나 cache 작성 없이 거부한다. prepareRelease의 기존 캐시·동시 확정 재사용, rollback, switching_worker/verified recovery에도 같은 후보 검사를 적용했다.

독립 코드 검토가 잘못된 후보 거부 전에 deployment ledger가 기록되는 HIGH를 발견했다. cached deploy·rollback·초기 준비 실패·recovery의 rows 불변 반례 중 3개가 RED였고, 후보 검증을 db.acquire/save 앞으로 이동해 관련 27/27·fail/skip 0으로 수정했다. 기존 중지·pointer·service도 불변이며 genuine acquisition 직후 중단의 복구 시험은 유지한다. 독립 code-reviewer의 후속 APPROVE와 architect WATCH를 합성한 이번 변경의 판정은 COMMENT다. WATCH는 긴 후보 준비가 단일 호스트 잠금 아래 있고 DB에는 검증 이후 기록된다는 전제이며, 여러 배포 controller의 준비 단계 조율은 이번 범위가 아니다. 전체 목표 승인과는 별개다.

최신 로컬 bundle 근거: runtime/cal-mcp-v0.8/20260930-packaging/kit-YWAgtq/package-proof.json. 수정한 guard를 포함한 선택 파일 506개·미추적 입력 17개와 별도 R6를 manifest로 검증했고, 저장소 밖 깨끗한 임시 경로의 npm ci·build·읽기 전용 doctor·실제 stdio 22개 도구와 research/get_account, tar 추출 후 전체 SHA 대조를 통과했다. archive SHA는 be096916ebf60ae6e4c11945c918c1f122fc7e1ecf5715707e33dd857a86445d다. kind=local_verification_not_git_release·formal_git_release=false이며 npm 11.19.0은 관찰 버전으로 기록해 Mac의 pinned npm 10.9.3 검증을 대신하지 않는다. private 설정·모델 로그·DB·모듈·55MB HTML·전체 PNG는 archive에서 제외했다. 정식 commit·push·Mac 배포·실제 메일은 하지 않았다.

위 guard 순서 변경을 포함한 최신 전체 회귀는 532/532·browser 22/22·fail/cancel/skip/todo 0으로 종료했다. 문법 243개·JSON 11개, 실제 stdio 7곳·28개 viewport 검사는 fixture-Q2xjLt, 실제 초기 사용자 확인은 fixture-cBUrQK로 갱신됐다. runtime/cal-mcp-v0.8/20261001-release-inputs/progress-report.json에 source 253개 SHA·보호 입력 73개 변경 0·bundle의 현재 소스 일치와 로그 SHA를 기록했다. 마스터 check는 valid이며 비-fixture 승인 정책의 hold는 유지했고 docs --check는 written=[]이다. 문서 5개의 상대 파일 링크 137개 누락 0·fence 정상·git diff --check 통과도 확인했다. 모든 관련 시험·package·MCP 프로세스와 DB는 종료했다. 이번 실행에서 실제 Hermes는 재호출하지 않았다. 두 기존 실제 Hermes 보류·새 카드 승인 대기·Gate 7/8 전체 미완료는 그대로다.

### 2026-10-01 보완 승인 반영과 최종 제한 실행

사용자의 새 버전 보완 승인을 반영했다. 현재 [GCAF v4 카페 6쪽](../../output/pdf/catalogue-revisions/GCAF-v4.pdf)·[CR1 v3 편의점 6쪽](../../output/pdf/catalogue-revisions/CR1-v3.pdf)은 각각 가상 고객 3종의 실제 미리보기와 운영자 시각 검토 뒤 기존 승인 API로 승격했다. 대안 비교·조건부 문제 표현·문구와 예시 일치·초대 링크와 자료 보관 합의를 보완했다. GCAF v1~v3·CR1 v1~v2 원문을 기존 승인 SHA로 이력에 보존했고 scene SHA 3개씩도 유지했다. 보호 입력 73개의 원래 바이트는 보존됐으며, 현재 카드 경로 2개만 승인 범위에서 변경했다. 고정 제품 브로슈어 v2.0 SHA `a8d616dd11bd2125a84582ca46af2ddef429cecec22ebb240f4dd1a01ef3866a`와 원고·HTML renderer·폰트·R6는 그대로다. 카드 보완 승인은 사용자 직접 시각 검수나 발송 승인으로 기록하지 않았다.

실제 승격에서 기존 scene을 재사용하면 승인 record의 scene 목록이 비는 문제를 발견해 보존된 file/SHA도 기록하도록 수정했다. 이전 승인 원문은 wx 이력으로 보존하며 충돌은 거부한다. 여러 파일 승격은 트랜잭션이 아니므로 중단 시 운영자 복구가 필요한 WATCH를 남겼다. 또 get_master의 기존 feature evidence/screens/limits와 pilot agreement/report 생략을 읽기 전용 projection에서 보완했다. 필수 서비스 설명·기능 상태·마스터 원문·도구 개수·발송 권한은 변경하지 않았다.

현재 기계적 회귀는 문법 244개·JSON 11개·전체 535/535, browser 22/22이며 fail/cancel/skip/todo 모두 0이다. 실제 stdio 7곳의 역할·자료·28개 viewport·모의 접수·회신 중지와 두 자료 초기 확인도 최신 소스로 통과했다. 이는 실제 Agent 준비 완료가 아니다. kit-Gg5MW1의 523개 파일·미추적 입력 34개·R6를 깨끗한 임시 경로의 npm ci/build/doctor/실제 stdio 22종·research/get_account·tar 추출 후 SHA로 대조했다. archive SHA는 `c04d990d6612cd623b190f3db3d01cb62f903e67ebd9da4e0e3569440e5f0e0c`다. kind=local_verification_not_git_release이며 실제 Node v24.21.0/npm 11.19.0을 기록했다. Mac의 pinned npm 검증이나 정식 Git 릴리스로 표시하지 않는다.

| 최신 실제 사례 | 실제 수행·결과 | 미완료·모의 worker |
|---|---|---|
| GCAF v4, session 20261001_125744_2a1d39, fixture-y261Nf | 실제 research부터 render, native 하위 검토 3개(repair/repair/pass), 이미지 6개 로드. CLI review run-budget 초과를 확인해 정확한 해당 프로세스만 종료 | record_review·메일·mark_ready·제안 미호출, review row 0. 검토 hold가 아니라 incomplete_runtime_failure. 게시·접수 0 |
| CR1 v3, session 20261001_132839_a557d7, fixture-cMC5uR | 실제 research부터 render, 업종 검토 1개 repair, 이미지 6개 로드. 현재 card_ref의 제안 proposal-39389df4-f3bf-4794-a6c0-43f1573e65cb 저장 | 나머지 검토 2개·record_review·메일·mark_ready 미수행, review row 0. exit 0이지만 incomplete_required_steps. 게시·접수 0 |

원래 CAL·delegation·다른 설정·auth 바이트는 두 최신 사례 모두 복원/보존했고 CAL 소유 Skill 10종의 source/home SHA를 대조했다. 기존 실패와 초안 검사 실패 로그도 보존했다. 실제 비용은 unknown이다. 원본 로그의 image base64는 5,000자 preview로 축약되므로 native 로드 기록·정확한 파일 SHA·payload prefix를 연결하고, JPEG는 설치된 Hermes의 실제 정규화 함수로 대조했다. 전체 model request 바이트를 보존했다고 주장하지 않는다. controller가 제공한 전체 입력과 parent가 child에 전달한 정확한 입력은 별도 감사하며, 자유 텍스트의 구조적 동등성을 검증하지 못한 경우는 fail-closed로 남긴다.

독립 감사에서 child 작업이 completed인 것만으로 pass를 인정할 수 있는 HIGH를 찾아 수정했다. 명시적 child verdict 3개 pass·실제 저장된 네 lens pass·정확한 최신 입력/이미지·필수 call 이력이 모두 충족돼야 worker 게시/접수를 진행한다. unknown/repair/hold는 성공 인수로 승격하지 않는다. 실제 과거 repair 사례로 worker 0을 재확인했고, 9개 parser assertion과 모델 호출 없는 PID-tree watchdog smoke를 통과했다. 코드 검토의 해당 수정 APPROVE, architect WATCH를 기록했으며 전체 목표 합격으로 합성하지 않았다.

최신 통합 근거는 runtime/cal-mcp-v0.8/20261001-card-revision/progress-report.json이다. 패키지 JS 252개·owned Skill 10개·검증 스크립트·현재 카드/승인/이력·원본 73개·실제 생성물·설정 복원·문서 SHA와 source mismatch 0을 연결했다. Gate 6의 core/prep/bootstrap 핵심 소스도 기존 감사 SHA와 동일하다. **승인 보완은 완료했지만 R13·최신 양쪽 R14와 7.10·7.12·7.13·8.4가 남아 Gate 7·8 전체는 미완료다.** 추가 유료 시도를 자동 시작하지 않는다. 다음 검토는 위임 입력의 정확한 전달·세 관점 실행과 honest review 기록, 고정 문구 지적의 실제 기준상 hard/soft 구분을 먼저 설계/상한 재검토한다. 성공 시에만 새 최신 사례의 메일·ready·worker 접수·reply stop을 다시 검증한다. 실제 메일·Mac·운영 DB·commit/push는 하지 않았다.

### 2026-10-01 Pull 후 MCP 연결을 위한 패키징

- [x] 기존 R6 PNG의 동일 SHA 원본을 vendor/storemanager에 포함하고 기본 AssetResolver 경로를 배포 복사본으로 연결했다. 명시한 CAL_STOREMANAGER_ROOT는 계속 우선한다. 전체 StoreManager 소스 사본은 필요하지 않으며 원본 PNG/폰트/scene/고정 PDF는 변경하지 않았다.
- [x] npm run mcp:setup은 Chromium 설치 확인·기존 factory의 7개 합성 고객·첫 10건 확인·실제 MCP doctor를 수행하고 mcp-client.json과 Hermes YAML을 생성한다. 현재 Hermes config/auth/model/schedule은 바꾸지 않고 선택한 home의 CAL-owned Skill만 기존 API로 설치할 수 있다.
- [x] npm run mcp:doctor와 직접 Node serve는 같은 기존 서버·명시한 입력 파일을 사용한다. fixture 전용·환경 allowlist·폴더 보존·변경된 연결 파일 보존·stdout 순수 JSON-RPC·단일 DB 소유를 검사한다. 실제 모드의 기존 mcp-server 엔트리는 유지했다.
- [x] npm run mcp:pack은 lockfile·코드·승인 이력/장면·R6/폰트·고정 PDF를 포함한 tar.gz와 SHA manifest를 만든다. runtime·DB·secrets·.env·local config·node_modules·모델 로그·대형 preview를 제외하고 추출 뒤 전체 hash를 대조한다. Windows 대소문자 경로와 실제 폴더 별칭도 source 안으로 재귀 복사하지 못하도록 거부한다.
- [x] 깨끗한 별도 임시 경로(공백 포함)에서 npm ci와 신규 Chromium 다운로드/launch·setup/doctor·다른 cwd에서 생성한 직접 Node 연결·22종 도구·7개 업체 42쪽 실제 PNG와 7개 PDF를 검증했다. 사용 모델 호출과 외부 전송은 0이다. 기존 StoreManager checkout·node_modules·인증·브라우저 사본에 의존하지 않았다.
- [x] 처음 깨끗한 설치에서 기존 Playwright CLI의 비공개 subpath 문제가 재현돼 scripts/setup-browser.mjs를 exported package.json의 bin.playwright로 수정했다. 실패 로그는 보존했고 수정 후 새 설치를 재검증했다. 전체 회귀 540/540·browser 22/22·fail/cancel/skip/todo 0, 마지막 output 경로 guard는 추가 targeted 재검증했다. 이 수치들은 native Hermes gate 합격이 아니다.
- [x] 독립 code-reviewer APPROVE·architect CLEAR는 이번 fixture MCP 패키징 범위에 한한다. 실제 Windows Node24에서 검증했으며 Mac/Linux 물리 호스트·실제 Orchard/메일·운영 인수는 별도다.
- [x] 원격 게시 승인: 2026-10-01 사용자가 push를 요청했다. 검증된 패키지 입력을 claude/cal-booklet-mcp 브랜치에 게시하며 master 병합·운영 배포·실제 발송은 하지 않는다. Git의 줄바꿈 변환으로 고정 브로슈어 검증 입력이 바뀌지 않도록 원본 바이트를 보존한다.
- [x] 원격 commit/push 완료: 구현 커밋 770e2854ce08d5a64b5ffbc08c4bd6f1f60fdb71을 origin/claude/cal-booklet-mcp에 게시했다. 원격 ref와 GitHub의 새 shallow clone HEAD가 일치하고, Node 24.21.0/npm 11.19.0의 npm ci·새 Chromium 설치·mcp:setup·22종 도구·다른 cwd의 연결·7개 업종 42쪽 PNG/7개 PDF·관련 검사 13/13이 통과했다. 원격 source 599개를 대조했고 일반 텍스트 19개만 Git의 LF 정규화 차이가 있으며 고정 브로슈어·승인 master 바이트는 같다. 근거: runtime/mcp-packaging/remote-pull-proof.json, remote-clone/setup/tests.log. DB·인증·모델 로그·대형 미리보기는 게시하지 않았다. master 병합·Mac 배포·실제 모델/발송과 native Gate7 완료는 별도다.

게시 전 파일 감사에서 docs 아래의 Git-ignored .omc 상태 8개가 기존 로컬 source archive에 포함된 것을 발견했다. 해당 archive는 원격에 게시하지 않았으며 새 패키지는 .omc/.omx를 모든 하위 폴더에서 제외한다. 회귀 검사는 실제 중첩 상태 파일을 생성해 압축에 없음을 확인한다. 앞의 607개 로컬 archive 검증은 이 수정 이전의 역사적 근거이며, 게시 대상 패키지와 새 Git checkout은 별도로 검증한다.

재현 절차는 [MCP Quick Start](../runbooks/mcp-quickstart.md), 실행 로그와 source/package 지문은 runtime/mcp-packaging에 보관한다. 소스 패키지의 무결성 검사는 npm 설치 이전의 순수 source/extraction에 적용한다. 설치 이후에는 추가된 node_modules/runtime을 원본 파일 변조로 간주하는 검사를 사용하지 않고, manifest에 기록한 모든 원본 파일이 동일함을 별도로 대조한다. 운영 릴리스용 strict verifyRelease는 완화하지 않았다.
