# Mac mini 배치 Agentic Workflow v0.7

이 저장소의 실행 대상은 Hermes가 있는 Mac mini입니다. 개발 PC의 웹 화면은 필수 구성 요소가 아닙니다. 운영 DB와 산출물 저장소는 실행 프로세스와 분리하며, 코드 업데이트 때도 처리 이력을 보존합니다.

## 최초 설치와 이후 반복 실행

최초에는 원격 저장소를 clone하고 `node scripts/mac/bootstrap.mjs --profile 기존프로필 --apply`를 실행합니다. bootstrap은 Hermes를 재설치하지 않고 기존 실행 파일·프로필·버전을 확인하여 외부 runtime 디렉터리에 설정 틀을 만듭니다. Node 24와 PostgreSQL이 필요합니다. PostgreSQL은 관리형 서비스 또는 Mac에서 접근할 수 있는 별도 서버를 사용할 수 있습니다.

제품·업종 팩, 데이터 수집원, 연락 정책, 모델·예산과 환경값을 채운 다음 `install:mac`과 `schedules-on:mac`을 실행합니다. [구체적인 명령](mac-mini.md)을 참고하세요. 최초 설정 이후 정상 배치는 사람의 업체별 승인 없이 계속 진행합니다.

Hermes 예약은 실행 명령을 DB에 적재하고 launchd 워커가 이를 처리합니다. 예약을 추가 실행하거나 프로세스가 다시 시작되어도 같은 주차 배치를 중복 생성하지 않습니다. **예약·작업·에이전트 실행에는 git pull이 없습니다.** 코드가 바뀔 때만 운영자가 `update:mac`을 실행하며, 이미 pull했다면 `deploy:mac`으로 적용합니다.

## 실제 에이전트 역할

| 역할 | 입력과 결정 | 다음 단계 |
|---|---|---|
| Lead Assessment | 월간 수집 사실과 제품 기능을 이용해 업종·6개 평가값·근거를 작성 | 코드가 가중 합산하고 조사 부족·적합 후보를 분리 |
| Category Brainstorm | 같은 업종의 관측과 업종별 초안을 검토해 Pain Point·검증 질문·반증 조건 작성 | 월간 업종 문서를 고정해 주간 Research/Proposal에 전달 |
| Research | 공식 사이트 관측과 사실 ID에서 고객의 문제 가설·근거 부족을 구분 | 근거 부족이면 해당 업체 보류 |
| Strategy | 문제 가설과 업종 팩에서 승인된 시나리오 선택; JEV typed 판단과 대조 | 선택한 시나리오를 고정 |
| Proposal | 업종의 세 Pain Point 중 승인 시나리오와 맞는 영역의 회사별 제목·맥락·행동 제안 작성 | Review로 전달; 6장 렌더에서 나머지 둘은 검증 질문으로 표시 |
| Review | 기능·근거·문구 및 메일을 검토해 pass/repair/hold 결정 | 제한 횟수 안에서 재작성 |
| Outreach | 최초 메일과 후속 메일의 제목·문구 작성 | 재검토 후 불변 outbox로 확정 |
| Feedback | 최근 회신·행동과 승인된 변경 후보를 분석 | QA·사전 실험 정책을 통과한 변경만 다음 배치 적용 |

각 역할은 versioned prompt를 가진 별도 Hermes CLI 세션입니다. 역할별 `profile`과 `model`을 다르게 지정할 수 있습니다. `agents.roles.<role>.reservation_usd`는 역할별 비용 예약액입니다. 지정하지 않으면 공통 `budgets.max_generation_call_reservation`을 사용합니다. JEV를 enabled로 쓰면 선택 기준과 신뢰도 정책을 적용하며 shadow 결과는 판단 이력으로만 저장합니다.

```json
{
  "agents": {
    "enabled": true,
    "workflow_version": "smb-acquisition-v1",
    "roles": {
      "research": {}, "strategy": {}, "proposal": {},
      "review": {}, "outreach": {}, "feedback": {},
      "lead_assessment": {}, "category_brainstorm": {}
    }
  }
}
```

빈 역할 설정은 Mac의 지정 Hermes 프로필과 `models.primary_generation_model`을 상속합니다. 코드에서 임의 유료 모델을 선택하지 않습니다. [공식 CLI](https://hermes-agent.nousresearch.com/docs/reference/cli-commands)의 stdin·one-shot·JSONL 응답을 사용하며 역할에는 임의 시스템 명령 도구를 주지 않습니다. 수집·렌더·발송은 검증된 도구 코드가 담당합니다. [Hermes 스킬](../../integrations/hermes/skills/client-acquisition-loop/SKILL.md)은 운영 명령을 연결하고, 예약은 [공식 script-only cron](https://hermes-agent.nousresearch.com/docs/guides/cron-script-only)으로 안정적으로 시작합니다.

## v0.7 책자 흐름 (`booklet-v1`)

캠페인 설정의 `releases.proposal_format`을 `booklet-v1`로, `summary_total_pages`를 6으로 바꾸면 그 뒤에 만든 배치부터 업체마다 6쪽 인포그래픽 책자, 장면 데모, 역할별 카탈로그를 보냅니다. 이미 만든 `category-v1`, `legacy-v1` 배치는 원래 형식으로 끝까지 진행합니다. 설계는 [시스템 설계 v0.7](../system-design-v0.7.md), 구현 순서와 결정 기록은 [구현 계획](../plans/PLAN_v0.7_booklet_hermes.md), 검증 결과는 [구현 검증](../implementation-verification-v0.7.md)에 있습니다.

### 필요한 설정

| 설정 | 값 |
|---|---|
| `agents.executor` | 운영은 `hermes_mcp`입니다. `fixture`는 fixture 모드에서만 씁니다. |
| `budgets.hermes_stage_reservation` | Hermes 단계 처리권 1개마다 예약하는 금액(USD) |
| `budgets.max_harness_customer_reservation` | 고객별 Orchard 분석 예약 |
| `orchard.repository_analysis` | `per_commit`(기본, 커밋별 재사용) 또는 `per_customer` |
| `booklet.sender` | 책자에 넣을 발신 회사와 연락처 |
| `delivery.initial_user_check_sends` | 사용자가 먼저 확인할 첫 메일 수. 첫 캠페인은 10, 확인 없이 보내려면 0을 넣습니다. |
| `agents.companies_per_run`, `schedules.booklet_preparation_interval_minutes` | 예약 실행 한 번에 처리할 업체 수(기본 3)와 실행 간격(기본 60분) |
| `runtime.max_booklet_reviews`, `runtime.max_booklet_versions`, `runtime.hermes_claim_lease_seconds` | 검토 반복(기본 2), 책자 버전(기본 4), 처리권 임대(기본 1800초) |
| `master.directory` | 마스터 콘텐츠 폴더. 비우면 설치된 릴리스의 `master/`를 씁니다. |

준비도 검사는 OpenAI 키와 모델, 제품 릴리스의 저장소 URL과 40자리 커밋, 발신자, 초기 확인 건수를 확인합니다. 단계 예약 7회와 Orchard 예약의 합이 업체 예산(`budgets.max_account_ai_spend`)을 넘으면 준비 상태가 아닙니다.

### 마스터 콘텐츠 승인

책자 문장은 저장소 `master/`의 YAML에서 옵니다. 헌장, 기능 대장, 세그먼트, 파일럿 조건, 책자 틀, 카드, 카드별 책자 문구, 장면 데모가 사용자 승인 대상입니다. 지금은 모든 항목이 `draft`라서 dry_run과 live 모드에서 쓸 카드가 없습니다. `npm run master:check`가 모드별로 쓸 수 있는 카드와 막힌 이유를 보여 줍니다. 승인한 항목의 `approval.status`를 `approved`로 바꾼 뒤 `npm run master:docs`로 검토 문서(`docs/master/`)를 다시 만듭니다. 배치는 만들 때의 마스터 콘텐츠 해시를 고정하므로 바뀐 내용은 다음 배치부터 적용됩니다.

### 단계와 실행 주체

enrich, publish, outbox는 워커가 실행합니다. research부터 outreach까지 7단계는 Hermes가 CAL MCP 도구로 처리하고, 워커는 이 작업을 가져가지 않습니다. Hermes 예약 실행은 `next_work`로 처리권을 받아 한 단계씩 결과를 기록합니다. 처리권마다 단계 예산을 예약하고, 임대가 끝난 처리권은 대조 작업이 대기열로 돌립니다.

| Hermes 예약 | Skills | 맡는 단계 |
|---|---|---|
| `booklet-research` | prospect-research, brand-kit, opportunity-match | research, classify |
| `booklet-build` | booklet-build | orchard_analysis, booklet_write, render |
| `booklet-review` | booklet-review | review |
| `booklet-outreach` | outreach-plan | outreach |
| `reply-triage` | reply-triage | 회신 정리(메일을 보내지 않음) |
| `campaign-learn` | campaign-learn | 주간 개선 제안 |

설치와 업데이트 때 실행되는 Hermes sync가 Skills 8개를 설치하고 위 예약을 일시 정지 상태로 만듭니다. 프로필에 `mcp_servers.cal` 설정 블록이 없거나 다르면 붙여 넣을 블록을 보여 주고 멈춥니다. 블록은 운영자가 프로필 설정에 붙여 넣은 뒤 sync를 다시 실행합니다. sync는 Hermes 설정 파일을 직접 고치지 않습니다.

### 검토와 보류

앱은 책자 IR을 저장할 때 스키마, 기능 ID, 금지 표현, 숫자 출처, 잠금 필드를 검사합니다. Hermes가 바꿀 수 있는 것은 제목 줄바꿈과 사실 근거가 있는 장면 조정뿐입니다. 검토를 통과하려면 네 관점(업종, 컨셉, 고객, 이미지)이 모두 통과하고 앱 기준 두 가지를 맞춰야 합니다. 2쪽에 고객사 사실이 1개 이상 보여야 하고, 6쪽이 자주 받는 질문 4개 주제에 답해야 합니다. 두 번 검토해도 통과하지 못하거나 분류, 계획, 레이아웃이 한도를 넘으면 업체는 사용자 검토 대기(`held`)로 갑니다. 보류 사유는 `status` 명령과 MCP `status` 도구의 `waiting_for_review`에서 봅니다.

### 초기 사용자 확인

캠페인의 첫 메일 `delivery.initial_user_check_sends`건은 발송 대기열에 들어가지 않고 `awaiting_user_check` 상태로 기다립니다. 사용자는 책자 링크와 메일 본문을 보고 한 건씩 결정합니다. 명령은 설치된 릴리스 폴더(런타임 루트의 `current`)에서 실행합니다.

```sh
node --env-file=/absolute/runtime.env scripts/cli.mjs calibration-list --config /absolute/campaign.production.json
node --env-file=/absolute/runtime.env scripts/cli.mjs calibration-approve --message-id <ID> --note "확인 내용" --config /absolute/campaign.production.json
node --env-file=/absolute/runtime.env scripts/cli.mjs calibration-reject --message-id <ID> --reason "거절 사유" --config /absolute/campaign.production.json
```

승인한 메일은 기존 발송 검사(발송 시간대, 연락 자격, 일일 한도)를 모두 거쳐 나갑니다. 거절한 메일과 업체는 취소되고, 사유는 campaign-learn이 읽는 `user_rejections`에 남습니다. 거절한 건과 확인을 기다리는 동안 회신, 수신 거부, 결과 기록으로 취소된 건은 확인 건수에서 빠지므로 다음 메일이 그 자리를 채웁니다.

### 결과 기록과 성과 집계

회신은 기존 경로가 분류하고 후속 메일을 멈춥니다. 상담 예약, 파일럿 합의 같은 결과는 운영자가 기록합니다.

```sh
node --env-file=/absolute/runtime.env scripts/cli.mjs outcome --account-id <ID> --status pilot_agreed --note "3개 매장 8주 합의" --config /absolute/campaign.production.json
node --env-file=/absolute/runtime.env scripts/cli.mjs metrics --config /absolute/campaign.production.json
```

결과 상태는 `interested`, `consultation_booked`, `consultation_completed`, `pilot_agreed`, `won`, `lost`, `nurture`입니다. 앞의 다섯 가지는 후속 메일을 멈춥니다. `metrics`는 대표 카드, 세그먼트, 제안한 개발 예정 기능별로 준비, 발송, 데모 방문, 회신, 시연 요청, 파일럿 합의, 관심 업체 수를 셉니다. 모든 값은 업체 수이고, 데모 방문은 첫 메일을 보낸 뒤의 기록만 셉니다.

## 업종 추가

실행 엔진에는 특정 업종을 고정하지 않습니다. [업종 팩 계약](../../industry-packs/README.md)에 맞춰 다음 데이터를 준비합니다.

1. 업종 ID·표시명과 사용할 기능·시나리오 ID.
2. 시나리오의 문제 가설과 공개 가능한 제품 기능.
3. `demo_template` 및 실제 개인정보를 포함하지 않는 `demo_data`.
4. 해당 업종의 수집원과 캠페인 선정 한도.

기본 템플릿은 `followup-v1`, `booking-v1`, `inquiry-triage-v1`입니다. 용어·합성 대상·처리 문구·단계명은 데이터로 바꿉니다. 임의 JS·HTML·CSS는 팩으로 실행하지 않습니다. 샘플 미용/식음료/교육/생활서비스는 가상 예시이며, 업종을 이 네 개로 제한하지 않습니다.

팩은 제품 릴리스의 `industry_packs`에 넣거나, 최초 등록할 때 `releases.industry_pack_files`에 호스트 JSON 파일 경로를 지정합니다. 등록 후 변경하려면 새 제품/팩 ID를 사용합니다. 기존 배치의 제품·팩·자료와 모델 설정은 고정되어 있습니다.

`audience.allocation: "balanced"`는 업종별로 번갈아 선정합니다. 각 업종의 점수 순서는 유지하며, `category_limits.<industry>.max_per_batch`와 주간 전체 한도를 함께 적용합니다. 사업체 ID가 같은 브랜드를 중복 접촉하지 않습니다. 기존 프랜차이즈 본사 데이터도 동일 사업체 구조로 받을 수 있습니다.

## 수집·연락·발행 정책

수집원은 설정한 JSON 파일 또는 JSON API를 사용합니다. 월간 수집은 페이지 번호·커서 기반 페이지네이션과 환경변수 참조 방식의 헤더·쿼리 인증을 지원합니다. 공식 사이트는 DNS·리다이렉트·본문 크기·시간을 제한하여 수집하고, 웹 문구는 근거 데이터로 다룹니다. 등록되지 않은 공급자 엔드포인트를 추측해서 호출하지 않습니다. [월간 파이프라인 설정](../monthly-research-v0.4.md)을 참고하세요.

연락 자격은 별도 정책 원장의 이메일·정책 버전·근거·기한으로 결정합니다. 공개 주소를 찾았다는 이유만으로 자격을 만들어내지 않습니다. 실제 회신은 모델 분류보다 먼저 후속 연락을 중지하고, 불확실한 발송은 재전송 대신 공급자 기록을 대조합니다.

`publication.target: "local"`인 dry_run은 Mac에 자료만 만들므로 S3나 공개 웹사이트 없이 배치·에이전트·QA를 실행할 수 있습니다. 이 모드도 실제 모델을 사용하면 비용이 발생합니다. `fixture`는 외부 호출이 없습니다.

`releases.proposal_format: "category-v1"`과 `summary_total_pages: 6`이면 [업종별 3개 Pain Point 자료](../category-proposal-pipeline-v0.6.md)를 생성합니다. 제품 릴리스에서 선택한 업종 시나리오에는 세 영역 중 하나의 `pain_area`와 사용 가능한 기능이 필요합니다. 승인된 한 시나리오만 고객 데모에 연결하고 나머지는 확인 질문으로 둡니다. 기존 설정을 `legacy-v1`/3장으로 유지하면 기존 형식을 사용합니다.

`releases.proposal_harness_enabled: true`이면 자료 생성 작업에서 [Orchard Harness](../orchard-harness-integration-v0.5.md)의 두 URL 수집·OpenAI 계획·브랜드 렌더·QA가 고객별로 실행됩니다. 기존 Hermes 제안 검토 후 Harness 결과도 별도 Hermes Review로 확인합니다. 새 `category-v1` 형식에서는 원본의 4쪽 디자인은 내부 검토 자료로 남기고 고객에게는 6쪽 제안서를 제공합니다. Harness의 모델 호출은 예산 예약에 포함되며 이미 시작한 불확실한 호출을 자동으로 재생하지 않습니다. 실제품 릴리스에는 `source_repository.url`과 승인된 40자리 Git 커밋을 명시합니다.

live 발송은 `publication.target: "cloud"`, 공개 자료 URL, private 저장소, Resend 발신·수신 도메인/서명 웹훅이 필요합니다. 고객 데모는 Vercel 등 공개 호스트의 산출물이며, Mac에서 관리 화면을 열어둘 필요는 없습니다. 클라우드 웹훅은 Mac이 중단된 동안에도 회신과 거부를 DB에 저장합니다.

## 개선 루프

Feedback Agent는 최신 이벤트와 제공된 승인 변형만 선택합니다. `material.variants`는 `approved_copy_variant`, `layout_token`, `scenario_order` 같은 허용 변경과 실제 patch를 포함합니다. 색상·문구·순서는 렌더링 결과에 적용되고 PDF/브라우저 QA를 다시 거칩니다. 제품 가격·새 기능·성과 약속을 자율 생성하지 않습니다.

`improvement.experiment_policy`의 최소 표본·배정 기간·결과 관찰 기간·유의수준·최소 개선폭을 사전에 정합니다. 본사/사업체 단위로 배정하고 관찰이 끝난 뒤 promote/keep/stop을 결정합니다. 같은 근거·후보를 무한 반복 평가하지 않습니다. 정책이 없거나 표본이 모자라면 현행 자료를 유지합니다. 최초 설정 예시는 정책을 비워 두며 운영자가 정한 기준을 넣습니다.

## 실행 이력과 복구

`trace --batch-id ID`에서 각 역할의 입력 해시, prompt 버전, 출력, 모델·프로필·사용량, 수정 회차와 성공/실패 상태를 확인합니다. JEV 결정도 조회할 수 있습니다. 완료된 역할/JEV 결과는 재실행 시 재사용합니다. 응답이 불확실했던 모델 호출은 성공으로 처리하지 않고 비용 예약과 호출 상태를 남깁니다.

`runtime.max_content_repairs`는 제안과 메일 각각의 최대 수정 횟수입니다. 예산도 재시도를 포함합니다. 연구 보류, 반복 검토 실패, 미지원 팩은 해당 업체만 보류하며 다른 업체는 계속 진행합니다. 현재는 프로세스 로그와 명령 결과/보고서를 통해 예외를 확인합니다. 외부 알림 채널의 실제 연결은 별도 설정·구현 대상입니다.

코드 업데이트, DB migration, worker 교체는 배포 소유 중지·작업 대기·호환성 확인을 거칩니다. 설치/업데이트는 현재 코드의 체크섬을 검증하며, 업무 DB를 코드와 함께 되돌리지 않습니다. v0.7은 DB schema 5(`004_booklet_pipeline.sql`, `005_calibration.sql`)를 씁니다. schema 5에 맞지 않는 이전 릴리스는 rollback 시 거부합니다.
