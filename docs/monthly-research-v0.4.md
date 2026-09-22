# 월간 SMB 조사·분류·점수화 v0.4

Mac mini의 기존 Hermes 예약과 Node 워커에 월간 조사 단계를 추가했습니다. 월간 수집·업체 평가·카테고리별 문제 가설을 DB에 저장하고, 주간 영업 배치는 그 결과에서 적합 업체를 선정합니다. Git 업데이트는 코드가 바뀔 때만 수행합니다.

## 실행 순서

1. 매월 1일 00:10 KST: 설정된 API/JSON 수집원에서 여러 업종의 업체를 읽고 ID 중복·충돌을 검사합니다. API는 페이지 수·행 수·시간 상한 안에서 수집합니다.
2. 공식 사이트의 업체 식별 정보와 관측을 보완하여 월간 스냅샷을 저장합니다. 원본 기준일과 실제 수집일을 구분합니다.
3. `lead_assessment` Hermes 역할이 분류표 안의 업종, 신뢰도, 평가 항목별 0~5 또는 미확인 값, 사실·제품 기능 참조를 반환합니다. 합계는 코드가 계산합니다.
4. `category_brainstorm` 역할이 같은 업종의 관측 표본과 초안 가설을 검토해 구조화된 업종별 Pain Point 문서를 만듭니다.
5. 점수 버전을 운영에 적용합니다. 주간 배치는 점수·제품 준비·업종별 한도·연락 자격을 검사하고 월간 점수/가설을 배치에 고정합니다. 기존 Research → Strategy/JEV → Proposal/Review → 자료·데모 → Outreach → 회신·개선 흐름으로 이어집니다.

캠페인·KST 월 조합은 한 번만 생성합니다. 같은 달의 반복 명령은 완료된 수집·평가를 다시 호출하지 않습니다. 주간 실행 시 그 달 조사가 없으면 먼저 보완합니다. 주간 업체별 근거 최신성 확인은 기존 정책대로 유지합니다.

## 점수와 선정 파라미터

기본 파일은 [scoring.default.json](../config/scoring.default.json), 상세 해설은 [scoring-policy.ko.md](scoring-policy.ko.md)입니다. 실제 판매 제품과 우선 고객 규모가 확정되기 전의 초안입니다.

| 항목 | 가중치 | 근거 |
|---|---:|---|
| 서비스 적합성 `service_fit` | 35 | 관측된 요구와 승인된 기능의 대응 |
| 업무 부담 `workflow_burden` | 25 | 반복·수작업·담당자 인계·누락 |
| 디지털 간극 `digital_gap` | 15 | 확인된 도구와 업무 요구의 차이 |
| 운영 복잡성 `operational_complexity` | 10 | 역할·지점·예외 처리의 복잡성 |
| 사업 규모 `business_scale` | 10 | 출처가 있는 점포/직원 수와 목표 고객 규모 |
| 변화 계기 `change_trigger` | 5 | 명시된 도입·확장·업무 변경 |

합계는 `Σ(가중치 × 확인된 평가값 / 5)`입니다. 가중치 합은 100이며 A ≥ 75, B ≥ 60, C ≥ 40입니다. 미확인은 `null`로 보존하고 보수적인 현재 점수에는 0만 기여합니다. 함께 제공하는 `evidence_coverage`와 `score_range`를 봐야 합니다. 웹사이트에 문제나 도구 설명이 없다고 낮은 디지털 수준을 가정하지 않습니다.

기본 후보 조건은 총점 ≥ 60, 서비스 적합성 ≥ 3/5, 근거 가중치 충족 ≥ 60%, 분류 신뢰도 ≥ 70%입니다. 미분류·폐업/비활성·핵심 적합성 부족을 별도로 처리합니다. 높은 총점만으로 필수 조건을 통과할 수 없습니다. 수신거부·기존 회신·연락 정책은 점수와 독립적으로 검사합니다.

| 설정 | 기본값 | 용도 |
|---|---:|---|
| `monthly_research.max_accounts` | 200 | 한 달에 평가할 업체 상한; 잘린 건수는 summary에 기록 |
| `monthly_research.max_age_days` | 45 | 주간 배치가 사용할 수 있는 조사 완료 시점의 최대 경과일 |
| `monthly_research.category_sample_size` | 8 | 카테고리 가설 작성 시 참고할 업체 표본 수 |
| `monthly_research.lease_seconds` | 300 | 중복 실행 방지 소유권 기한; 실행 중 갱신 |
| `monthly_research.scoring_policy` | 기본 JSON | 호스트별 가중치·임계값·규모 기준 전체 객체 |
| `monthly_research.taxonomy` | 기본 JSON | 카테고리·동의어·원천 업종코드 매핑 전체 객체 |
| `audience.allocation` | balanced | 업종별 점수순 후보를 번갈아 선정 |
| `audience.category_limits.<id>.max_per_batch` | 미설정 | 업종별 주간 선정 상한 |
| `budgets.max_research_ai_spend` | 운영 설정 필요 | 월간 조사 실행의 모델 비용 예약 한도 |
| `budgets.max_research_account_ai_spend` | 공통 업체 한도 상속 | 개별 업체 평가의 예약 한도 |

월간 전역 예산도 함께 적용합니다. 알려지지 않은 비용은 예약 상태로 남겨 반복 호출에 의한 초과를 방지합니다. 가격·실제 청구 상한을 추정하는 기능은 아닙니다.

`business_scale`/`operational_complexity`의 `numeric_bands`로 실제 목표 규모를 명시할 수 있습니다. 예를 들어 `store_count`의 0/2/5개 구간에 0/2/4를 줄 수 있지만, 규모가 크면 무조건 적합하다는 가정은 제품 정의에 맞춰 바꿔야 합니다. 해당 숫자와 일치하는 출처 사실이 있어야 적용됩니다.

## 카테고리와 Pain Point

[taxonomy.default.json](../config/taxonomy.default.json)은 조사 분류표이고, 제품 업종 팩은 제안·데모를 만들 수 있는 준비 상태입니다. 제품 팩이 없는 업종도 조사·가설 작성은 가능합니다. 해당 업종의 제안·발송은 제품 준비가 끝난 뒤 주간 대상으로 선정합니다.

[pain-hypotheses.default.json](../config/pain-hypotheses.default.json)에 총 21개 초기 가설을 넣었습니다.

| 카테고리 | 초기 토론 주제 |
|---|---|
| 미용·웰니스 | 예약 변경 전달, 상담 인계, 소모품 준비 |
| 카페·식음료 | 교대 인계, 단체 주문 변경, 재료 발주 |
| 교육 | 보강 일정, 학습 상담 인계, 신규 수강 준비 |
| 생활서비스 | 방문 전 현장 정보, 작업 범위 변경, 재방문 인계 |
| 피트니스 | 체험 후 상담, 트레이너 인계, 시설 점검 |
| 소매 | 재입고 문의, 온라인/매장 재고 확인, 교환 인계 |
| 전문서비스 | 상담 자료 준비, 검토 의견 취합, 업무 범위 합의 |

생성 문서는 문제 제목·담당자·업무·발생 계기·가설·관측 신호·영향 가설·관련 기능/시나리오·사실 참조·근거 수준·신뢰도·확인 질문·반증 조건·우선순위를 저장합니다. 모델 프롬프트는 서로 다른 가설 3~8개를 요구합니다. 초기 가설 자체는 업체의 문제를 입증하지 않으며, 근거가 없으면 `hypothesis/low`로 남깁니다. 관련 없는 기능이나 다른 업종의 사실을 연결할 수 없습니다.

## 수집원 연결

`discovery.sources`에 사용할 데이터 수집원과 필드 매핑을 넣습니다. 아래는 호스트가 보유한 JSON 내보내기를 연결하는 예입니다. API 키나 실제 업체 목록을 Git에 저장하지 않습니다.

```json
{
  "id": "smb-directory",
  "approved": true,
  "type": "file",
  "path": "/absolute/runtime/imports/smb-directory.json",
  "records_path": "businesses",
  "fields": {
    "id": "business_id",
    "name": "business_name",
    "website": "official_website",
    "email": "official_email",
    "source_category_code": "category_code",
    "source_category_name": "category_name",
    "business_description": "description",
    "store_count": "stores",
    "employee_count": "employees",
    "business_status": "status",
    "as_of_date": "updated_at"
  }
}
```

API는 `type: "api"`, 공급자의 실제 `url`, `records_path`, `query`를 지정합니다. `auth.headers`/`auth.query`의 값은 환경변수 이름입니다. 예: `"auth":{"headers":{"Authorization":"SMB_SOURCE_AUTH"}}`. 환경변수에는 공급자가 요구하는 전체 헤더 값을 넣습니다. 페이지형은 `pagination:{type:"page",page_param:"page",limit_param:"size",page_size:100,max_pages:10,max_rows:1000}`처럼 공급자 명세에 맞춥니다. 커서형은 `cursor_param`, `next_cursor_path`를 지정합니다.

원천의 안정적인 사업체 ID를 사용해야 합니다. 프랜차이즈 본사와 개별 매장의 ID 단위를 섞지 않습니다. 원천 분류코드는 taxonomy의 `source_codes`로 연결합니다. 누락되거나 충돌하면 미분류로 남깁니다. 원천의 기존 점수·발송 자격·업체 검증 플래그를 그대로 수입하지 않습니다.

API 요청 URL은 공개 제안의 근거 링크로 사용하지 않습니다. 실제 공개 출처가 있으면 `public_source_url`에 쿼리 없는 URL을 별도로 지정합니다. 없으면 수집원 내부 참조로 평가에만 사용합니다. 수집 실패·상한 도달은 `research_sources`의 상태/지표에 보존하며 성공으로 숨기지 않습니다. 현재 구현은 그 달 저장된 실패/부분 수집도 재사용하므로 수집원 오류 수정 후 같은 달 강제 재수집은 별도 운영 기능이 필요합니다.

## 운영 명령

아래 명령은 Mac의 운영 환경변수와 캠페인 설정을 로드한 상태에서 실행합니다. 설치된 Hermes 스킬에는 같은 명령의 Python 래퍼도 등록됩니다.

```sh
# 명령을 durable queue에 적재; Mac 워커가 실행
npm run research:monthly -- --config /absolute/campaign.production.json

# 현재 운영 점수와 카테고리 가설 조회
npm run research:scores -- --config /absolute/campaign.production.json --category education --min-score 60
npm run research:briefs -- --config /absolute/campaign.production.json --month 2026-09

# 기본 정책을 복사해 가중치/임계값을 변경한 후 미리보기
npm run research:rescore -- --config /absolute/campaign.production.json --policy /absolute/scoring.v2.json --preview --once
# 위 명령이 반환한 version_id로 미리보기 점수 조회
npm run research:scores -- --config /absolute/campaign.production.json --version-id scores-RETURNED-ID

# 적용: 다음에 생성되는 주간 배치부터 사용
npm run research:rescore -- --config /absolute/campaign.production.json --policy /absolute/scoring.v2.json
```

`--once`는 명령을 현재 프로세스에서 실행합니다. 미리보기는 운영 점수·기존 배치를 바꾸지 않습니다. 재점수는 동결된 평가값에 새 가중치·임계값·숫자 구간만 적용하며 API/모델을 호출하지 않습니다. 평가 기준의 의미(`rubrics`)를 바꾸려면 새 평가가 필요하므로 이 명령에서는 거절합니다. 다음 달에도 새 정책을 사용하려면 외부 캠페인 설정의 `monthly_research.scoring_policy`에 같은 객체를 반영합니다.

수집·평가·가설·점수는 migration 003의 `research_*` 테이블에 저장됩니다. 실행은 lease와 fence로 소유권을 확인하고, 일시정지 이후 새 월간 모델 호출과 운영 결과 발행을 중단합니다. 이미 시작한 호출의 결과는 보존하여 재개할 때 재사용합니다. 이전 달 작업이 늦게 끝나도 최신 월의 운영 포인터를 덮어쓰지 않습니다.

## 합성 예시와 적용 범위

```sh
npm run fixture:research
```

외부 호출 없이 업체 9개를 평가하고 4개 업종 문서를 생성합니다. 교육 86/A, 미용 81/A, 식음료 74/B, 생활서비스 71/B 업체가 주간 대상으로 선정됩니다. 72/B이지만 서비스 적합성 1/5인 업체, 34/D·근거 충족 45%인 업체, 미분류 업체, 수신거부 업체는 제외됩니다. 샘플 점수는 실제 업체의 평가나 전환 확률이 아닙니다.

실제 수집원, 제품 릴리스, 대상 규모·가중치, Hermes 모델/예산을 채워야 운영 조사 결과가 나옵니다. Windows에서 검증한 DB·모델 대체 응답·수집 대체 응답은 Mac의 launchd/Hermes 예약, 실제 API 인증, 실제 모델 품질을 검증한 결과와 구분합니다.
