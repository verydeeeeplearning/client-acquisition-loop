# 업종 팩 원본

이 디렉터리는 6쪽 고객 책자의 업종 팩 원본을 보관한다. 업종 팩은 업종별 카드 문구, 제품 화면 데이터, 장면 이미지, 사업장 낱말, 승인 값을 담고, 고객 책자는 승인된 카드에 고객 정보를 적용해 조립한다. 반면 `industry-packs/`는 v0.6 흐름의 합성 시험 자료이며, 이 디렉터리와 관계가 없다. 구현 계획은 [PLAN_cal-booklet-mcp.md](../../docs/plans/PLAN_cal-booklet-mcp.md)를 따른다.

## 1. 구성

| 경로 | 내용 |
|---|---|
| `<industry_id>/pack.yaml` | 업종 정보: 사업장 낱말 기본값, 수량 단위, 서비스 설명 낱말, 카드 목록 |
| `<industry_id>/cards/<card_id>.yaml` | 카드 원본: 고객 정보 항목, 파생 값, IR 템플릿 |
| `<industry_id>/scenes/<card_id>/` | 카드의 장면 이미지. 고객마다 새로 만들지 않고 모든 고객에게 재사용한다. |

마스코트와 글꼴 같은 공통 자산은 이 디렉터리에 두지 않는다. 마스코트는 브랜드 가이드 확정 전 시안이며 StoreManager 저장소 소유이므로, 조립할 때 설정된 공통 자산 경로(`assets.shared`)에서 읽는다.

## 2. 카드 형식 (`cal-booklet-card/v0.1`)

| 필드 | 내용 |
|---|---|
| `id`, `industry_id`, `segment_id`, `perspective` | 카드 식별 정보. `perspective`는 `franchise_headquarters`, `franchisee`, `independent_business` 가운데 하나다. |
| `status`, `version` | `draft` 또는 `approved`. `approved`는 승인 권한을 가진 운영자가 명령줄 승인으로 설정한다. 위임 검토는 승인 사유에 구분해 기록한다. |
| `features_used` | 기능 대장 ID 목록 |
| `scenes` | 장면 이름과 팩 안의 이미지 경로 |
| `slots` | 고객 정보에서 읽는 값. `label`, `required`, `type: integer`, `requires`(함께 있어야 하는 값), `needs_text`(책자에 인용할 문장 필요)를 지정한다. |
| `derive` | 허용 함수나 템플릿으로 계산하는 값. 선언 순서대로 계산한다. |
| `ir` | 책자 IR 템플릿 |

고객 정보(`cal-booklet-profile/v0.1`)의 값은 모두 사실 ID를 근거로 가져야 한다. 따라서 조립 전에 근거가 없는 값, 없는 사실 ID, 형식이 틀린 브랜드 색을 거부한다. 또한 카드가 선언한 값이 고객 정보에 없으면, 카드의 대체 문구를 사용하고 결과의 `fallbacks`에 기록한다.

## 3. 템플릿 문법

| 표기 | 의미 | 예 |
|---|---|---|
| `{이름}` | 값을 글자로 넣는다. 값이 없으면 오류로 처리한다. | `'{brand} 본사 제안'` |
| `{이름\|count}` | 수량 단위를 붙인다. | `'{site_total\|count}'` → '47곳' |
| `{이름\|이/가}` | 받침에 맞는 조사를 붙인다. `이/가`, `은/는`, `을/를`, `과/와`, `으로/로`를 지원한다. | `'{SITE\|이/가} 처리합니다.'` |
| `{=이름}` | 값을 원래 형태(숫자, 목록, 객체)로 넣는다. | `'{=pending_cells}'` |
| `$if`, `$then`, `$else` | 값이 있으면 `$then`, 없으면 `$else`를 쓴다. `$else`가 없으면 해당 필드나 항목을 생략한다. | `{$if: $site_total, $then: ..., $else: ...}` |
| `$slot` | 개인화 기록 `{slot, value, evidence_ids}`를 만든다. 값이 없으면 생략한다. | `{$slot: course_name, label: 과정 이름}` |

템플릿에서 쓸 수 있는 값은 카드가 선언한 고객 정보 값, `derive`의 파생 값, `pack.*`(`site_default`, `count_unit`, `descriptor_noun`), `card.*`, `sender.*`, `assets.*`, `slots.<이름>`(값, 문장, 사실 ID), `facts`, `brand_colors`, `is_fictional`이다. 또한 `derive`에서 쓸 수 있는 함수는 `coalesce`, `and`, `not`, `gte`, `minus`, `grid_positions`, `pick`, `without`로 제한한다. 새 계산이 필요하면 카드가 아니라 도메인 함수(`packages/booklet/domain/derive.mjs`)에 추가한다.

## 4. 작성 규칙

카드 문구는 업종 프레임(`docs/master/frames/`)과 컨셉 헌장 9장을 따른다. 먼저 고객사 사실은 사실 ID가 있는 값만 사용하고, 새 숫자, 성과, 가격은 카드에 쓰지 않는다. 다음으로 사업장 낱말은 `{SITE}`로 쓰며, 고객사가 공식으로 쓰는 낱말이 있으면 1쪽 서비스 설명을 제외한 모든 자리에 적용한다. 마지막으로 다른 업종 카드의 문장에서 낱말만 바꾸지 않고, 해당 업종의 실제 업무로 문장을 작성한다.

## 5. 현재 카드

| 업종 | 카드 | 관점 | 상태 | 비고 |
|---|---|---|---|---|
| 교육 | EB1 | 가맹본부 | 초안 | 기존 본부용 시안이다. 공통본 GEDU와 별도로 유지한다. |
| 카페·음식점 | B3 | 가맹본부 | 초안 | 커피니 시안 10회차에서 옮겼다. compare 장면은 커피니 신메뉴를 참고한 그림이므로, 다른 고객에게 쓰기 전에 교체해야 한다. |
| 소매 | CR1 | 가맹점주 | 승인 | 편의점 교대 근무표와 예상 인건비 |
| 카페·음식점 | GCAF | 독립 운영자 | 승인 | 개점·마감 점검 공통본 |
| 소매 | GRET | 독립 운영자 | 승인 | 교대 인계와 할 일 공통본 |
| 피트니스 | GFIT | 독립 운영자 | 승인 | 기구·시설 이상 접수와 조치 확인 공통본 |
| 뷰티·웰니스 | GBEA | 독립 운영자 | 승인 | 헤어·피부·네일의 도구·공간 점검 공통본 |
| 교육 | GEDU | 독립 운영자 | 승인 | 교실·교재·수업 준비 공통본 |
| 생활 서비스 | GHOM | 독립 운영자 | 승인 | 세탁 매장의 재처리 요청 공통본 |
| 전문 서비스 | GPRO | 독립 운영자 | 초안 | 내부 운영 검토용. 고객 업무와 자동 영업에서는 보류한다. |

2026-09-28 작성한 공통본의 원본, 적용 범위, 그림 프롬프트와 재현 방법은 [업종 공통 책자](../../fixtures/booklet/general/README.md)에 있다. 공통본 PDF에는 실제 고객명이나 연락처, 가짜 QR을 넣지 않는다. 실제 고객 자료로 조립할 때는 기존 사실·브랜드·발신 정보 검사를 적용한다.

## 6. 초안 작성과 운영자 승인

MCP의 `save_card_draft`는 카드와 가상 고객 정보 3종을 검사하고 `<data-dir>/pack-drafts/<draft_id>/v<version>.json`에 보관한다. 검사 오류에는 경로, 규칙, 예시를 반환한다. 승인 상태와 이 디렉터리의 원본은 바꾸지 않는다. `preview_booklet`에 `draft_id`를 넣으면 저장된 초안을 렌더링할 수 있다. 렌더러의 `RENDER_*` 오류는 도구 호출 결과에 그대로 전달한다.

`generate_scene_image`는 초안의 `generated/` 폴더에 있는 그림만 참조 이미지로 받는다. 따라서 마스코트 원본이나 고객의 공식 사진은 이미지 생성 입력에 전달할 수 없다. `register_scene_image`는 `<data-dir>/pack-uploads/`의 PNG, JPEG, WebP를 가로 1400px JPEG로 변환해 초안의 `registered/`에 저장한다. 생성과 등록 결과는 모두 사람 확인 대기 상태다. `propose_pack_change`는 근거가 있는 수정 제안을 `<data-dir>/pack-proposals/`에 보관한다.

운영자가 검토한 뒤에만 아래 명령으로 승인한다. `--reviewed-warnings` 파일은 유지할 업종 간 문장마다 `{path, text, other_card, reason}`을 담은 JSON 배열이다. `--preview-run-ids`는 결정적 검사 오류가 없는 미리보기 실행 ID를 쉼표로 구분한다. 명령은 카드 상태를 `approved`로 바꾸고 버전을 올리며, 승인 이력과 미리보기 근거를 별도 보관한다.

```powershell
node scripts/cli.mjs pack-proposals --data-dir <데이터 폴더>
node scripts/cli.mjs pack-approve --data-dir <데이터 폴더> --draft-id <초안 ID> --expected-version <버전> --note <승인 사유> --confirm-scenes --preview-run-ids <실행 ID> --reviewed-warnings <검토 기록 JSON>
```

기존 EB1과 B3 장면 6장은 원본 PNG로 유지한다. 이 파일을 변환하면 카드 자산 경로와 골든 IR을 함께 바꿔야 하므로, 이번 등록 기능에 소급 적용하지 않는다. 새 장면은 등록 시 1400px JPEG로 저장한다.
