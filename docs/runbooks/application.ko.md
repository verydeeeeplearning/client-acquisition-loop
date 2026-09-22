# 애플리케이션 설정과 운영

이 문서는 v0.2의 연결 세부사항을 보존합니다. 현재 설치·운영 기준은 [v0.3 배치 Agentic workflow](agentic-workflow.ko.md)입니다. 아래 단일 fitness 템플릿 제한은 v0.3에서 제거됐으며 다업종 데이터 팩을 사용합니다. 일상 배치에서 Git 업데이트나 로컬 웹 UI는 필요하지 않습니다.

운영 설정은 호스트 외부 파일, 업무 상태는 PostgreSQL, 자료는 private S3 호환 저장소, 실행 코드는 Git 릴리스로 구분합니다. 예시 ID와 주소는 실제 제품 승인이나 연락 권한을 뜻하지 않습니다.

## 실행 모드

| 모드 | 모델 | 자료 | 발송 |
|---|---|---|---|
| fixture | 합성 규칙 | 로컬 HTML/PDF·loopback 포털 | 모의 접수 |
| dry_run | 설정한 Hermes/JEV | private 저장·qa_passed | dry_run outbox만 기록 |
| live | 설정한 Hermes/JEV | QA와 포털 실링크 검사 | Mac 워커에서 최종 검사 후 발송 |

dry_run에서도 모델 비용은 발생할 수 있습니다. 외부 호출 없는 개발은 fixture를 사용합니다. dry_run 자료 공개는 `publication.enabled`와 `allow_public_pack_in_dry_run`을 모두 켠 경우만 허용합니다.

## 최초 등록

1. 캠페인 예시를 Git 밖의 `campaign.production.json`으로 복사합니다. 제품·업종 팩 ID, 수집원, 정책·영업일·공휴일·유효기한, 예산, 모델을 채웁니다.
2. `fixtures/product-release.json` 구조로 실제 승인 제품 JSON을 만듭니다. 기능별 제공 상태와 근거, 시나리오, 업종 팩, 자료 ID를 기입합니다. 같은 릴리스 ID의 내용은 변경할 수 없습니다. 현재 nonfixture 데모는 fitness 업종의 `demo_template: "fitness-pt-followup-v1"`만 지원합니다.
3. PostgreSQL, private S3, Vercel 포털, Resend 발신·수신 도메인과 서명 웹훅을 연결합니다. 수신 도메인은 `reply+<opaque-token>@CAL_REPLY_DOMAIN`을 받아야 합니다.
4. `.env.example`을 참고해 Mac의 `secrets/runtime.env`를 작성하고 권한을 0600으로 설정합니다. CAL_MODE는 캠페인과 일치해야 합니다. 초기에는 dry_run으로 연결을 검증할 수 있습니다.

```sh
node --env-file=/absolute/runtime.env scripts/cli.mjs migrate
node --env-file=/absolute/runtime.env scripts/cli.mjs init \
  --config /absolute/campaign.production.json \
  --release /absolute/product.production.json \
  --accounts /absolute/approved-accounts.json
node --env-file=/absolute/runtime.env scripts/cli.mjs readiness \
  --config /absolute/campaign.production.json \
  --release /absolute/product.production.json
```

`--accounts`는 초기 등록 선택사항입니다. 이후 수집원과 연락 자격 원장으로 자동 갱신할 수 있습니다. 수신거부·회신 중지는 재등록으로 해제되지 않습니다. readiness는 설정 검사이며 실제 외부 연결이나 발송 성공을 증명하지 않습니다.

## 수집원과 연락 자격

`discovery.sources`는 공용 JSON API 또는 호스트에서 갱신되는 JSON 파일을 지원합니다. 인증이 필요한 수집원은 별도 어댑터/사전 동기화가 필요합니다. 예시:

```json
{
  "id": "configured-source", "approved": true, "type": "file",
  "path": "/absolute/franchises.json", "records_path": "records",
  "fields": {
    "id": "headquarters_id", "name": "headquarters_name", "industry_id": "industry",
    "website": "website", "email": "email", "store_count": "stores", "as_of_date": "reference_date"
  }
}
```

`delivery.eligibility_registry_path`에는 정책 관리 절차에서 갱신하는 JSON 배열의 경로를 설정합니다. 공개 이메일 발견이나 모델 응답이 연락 자격을 만들지는 않습니다.

```json
[
  {
    "account_id": "actual-hq-id", "email": "contact@example.invalid", "allowed": false,
    "policy_version": "configured-channel-policy", "evidence_ref": "actual-evidence-record",
    "valid_until": "2026-12-31T00:00:00Z"
  }
]
```

본사·이메일·정책 버전이 일치하고 기한이 유효한 기록만 적용합니다. 거부 기록도 주간 갱신에 반영됩니다. 정상 적격 건은 업체별 승인 없이 진행합니다. 원장에 없는 신규 고객에게 연락 자격을 추정해 부여하지 않습니다.

## 모델·예산

Mac 호스트의 Hermes 실행 파일과 프로필이 워커 환경에 전달됩니다. 캠페인의 `primary_generation_model`을 고정하고 실제 연결을 먼저 확인합니다. CLI는 stdin 근거와 `--toolsets none --max-turns 1`을 사용합니다. JEV는 shadow/enabled/disabled를 지원하며 enabled는 결정 정책 버전과 시나리오 신뢰도 기준이 필요합니다.

계정·배치·월 한도 외에 `budgets.max_generation_call_reservation`, JEV 사용 시 `max_decision_call_reservation`, `cost_bound_evidence_ref`를 채웁니다. 후속 분류와 재시도 여유를 포함합니다. JEV 가격을 확인한 경우에만 `models.decision_pricing`에 `input_usd_per_million`, `output_usd_per_million`, `evidence_ref`를 설정합니다. 없으면 예약을 유지합니다. 코드에 임의 가격을 고정하지 않았습니다.

Hermes 청구 비용은 확정되지 않아 예약 상태로 남습니다. 공급자 지출 제한은 공급자 계정에서 별도로 설정합니다. CLI의 시간·턴 제한은 달러 상한이 아닙니다. 확정 비용의 자동 청구 대사는 후속 구현 범위입니다.

## 클라우드·Mac

Vercel은 저장소 루트의 `api/index.mjs`, `vercel.json`, Node 24를 사용합니다. 웹 환경변수는 CAL_MODE, CAL_DEPLOYMENT_ROLE=web, CAL_CAMPAIGN_ID, CAL_PUBLIC_BASE_URL, CAL_ADMIN_TOKEN, DATABASE_URL, RESEND_WEBHOOK_SECRET, S3 설정입니다. 웹은 등록된 캠페인을 DB에서 읽으며 모델 키나 Hermes 실행 파일이 필요하지 않습니다.

웹은 migration·실제 발송·생성을 실행하지 않습니다. 인증된 배치·대조·개선 명령을 DB에 적재하고 Mac 워커가 처리합니다. `/p/<token>`은 고객 자료, `/materials/<id>/catalogue`와 `/materials/<id>/demo`는 발행된 공통 자료, `/api/webhooks/resend`는 웹훅, `/api/health`는 배포 상태입니다.

[Mac runbook](mac-mini.md)에 따라 launchd와 Hermes 예약을 설정합니다. 주간 batch는 수집·정리 후 최신 주차를 생성합니다. 같은 주차는 재사용하며 누락된 과거 주차를 모두 재생하지 않습니다. worker는 지속적으로 명령과 due 작업을 처리하고, 실제 비즈니스 일정은 Hermes가 소유합니다.

## 장애·변경

운영 화면의 중지·재개는 DB에 반영됩니다. 중지 중에도 회신·수신거부는 기록됩니다. `send_unknown`은 다시 보내지 않고 공급자 ID 조회 또는 서명 이벤트로 대조합니다. ID도 없는 불확실한 발송은 공급자 원본 기록 조사가 필요합니다.

migration은 체크섬을 기록합니다. 배포한 SQL을 수정하지 말고 다음 번호의 additive migration을 추가합니다. 코드 롤백은 업무 DB와 발송 이력을 되돌리지 않습니다. fixture 잠금은 실제 종료를 확인한 이전 소유자만 회수합니다.

현재 개선 엔진은 승인된 두 색상의 후보를 QA하고 실험합니다. 기본 예시에는 실험 정책이 없어 KEEP이 정상입니다. 자동 승격에는 `improvement.experiment_policy_version` 및 `experiment_policy`의 min_per_variant, enrollment_days, outcome_window_days, alpha(0 초과 0.05 이하), min_absolute_lift가 필요합니다. 관찰 기간·표본·통계 기준을 통과하면 다음 배치부터 적용합니다. 불만·수신거부는 관찰 기간 이전에도 후보 배정을 중단합니다.
