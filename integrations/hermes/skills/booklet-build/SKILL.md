---
name: booklet-build
description: Orchard 계획으로 책자 IR 또는 고객 정보를 저장하고 렌더링한다
version: 0.7.2
metadata:
  hermes:
    tags: [client-acquisition, booklet-v1, booklet-6p, booklet]
    category: sales
---
<!-- cal-owned:client-acquisition-loop -->

# booklet-build

## 목적

원본 Orchard로 업체별 책자 계획을 만들고, 앱이 승인된 카드로 조합한 6쪽 책자 IR을 저장한 뒤 렌더링한다. 책자 문장은 승인된 카드와 책자 문구에서 온다. 이 Skill은 문장을 새로 쓰지 않는다.

캠페인 형식은 `mcp__cal__get_account`의 `booklet.format` 또는 `draft.profile.schema`로 확인한다. `booklet-v1`은 IR을, `booklet-6p`는 고객 정보 프로필을 저장한다. 두 형식의 저장 도구를 섞지 않는다.

## 입력

- orchard_analysis, booklet_write, render 단계의 처리권.
- `mcp__cal__run_orchard` 결과의 책자 계획과 책자 IR 초안(`draft.ir`) 또는 고객 정보 초안(`draft.profile`).
- 이전 형식의 `draft.review_criteria`, 또는 6쪽 저장·렌더 뒤 `booklet.review_criteria`. 6쪽은 pain 쪽의 고객 근거와 reassure 쪽의 질문·병행 설명을 확인한다.
- 수정 단계면 `mcp__cal__get_account`의 `draft.repair`(레이아웃 수정 지시, 검토 수정 지시).

## 사용하는 도구

- `mcp__cal__next_work`, `mcp__cal__get_account`, `mcp__cal__run_orchard`, `mcp__cal__save_booklet_ir`(`booklet-v1`), `mcp__cal__save_booklet_profile`(`booklet-6p`), `mcp__cal__render_booklet`.

## 순서: booklet-v1

1. `mcp__cal__next_work`를 `{"stage": "orchard_analysis"}`로 호출한다.
2. `mcp__cal__run_orchard`를 호출한다. 결과의 `booklet_plan`에서 대표 카드, 보조 카드, 개인화 값을 확인한다. `next_claim`과 `draft.ir`이 함께 온다.
3. `draft.ir`을 확인한다. 바꿀 것이 없으면 `mcp__cal__save_booklet_ir`에 `ir`로 초안을 그대로 보낸다. 바꿀 것이 있으면 `changes`로 허용된 변경만 보낸다. 바꿀 수 있는 것은 아래 근거 규칙의 두 가지뿐이다. `draft.review_criteria`에 `PAGE2_FACT`가 있으면 2쪽 장면 한 곳을 사실로 조정한다.
4. 저장 결과의 `next_claim`으로 `mcp__cal__render_booklet`을 호출한다. 예약 작업이 claim_next를 false로 보내라고 했으면 그대로 따른다.
5. 레이아웃 문제가 있으면 업체가 booklet_write 단계로 돌아간다. `mcp__cal__next_work`를 `{"stage": "booklet_write"}`로 호출하고, `mcp__cal__get_account`의 `draft.repair.layout_instructions`에 맞춰 `changes.headlines`로 제목 줄바꿈을 조정해 다시 저장하고 렌더링한다.
6. 지시받은 업체 수가 남았으면 `{"stage": "booklet_write"}`와 `{"stage": "render"}` 처리권도 가져와 같은 방식으로 처리한다. 검토에서 돌아온 업체는 `draft.repair.review_instructions`를 반영한다.

## 순서: booklet-6p

1. `mcp__cal__next_work`에서 `orchard_analysis` 처리권을 받고 `mcp__cal__run_orchard`를 호출한다. 계획의 `hero_card_id`는 승인된 업종 팩 카드 1개이며 보조 카드는 없다.
2. 반환된 `draft.profile`과 별도 `draft.missing`, `draft.available_evidence`, `draft.brand_color_candidates`, `draft.brand_roles_required`를 확인한다. 각 개인화 값의 `fact_ids`는 기록된 사실 ID만 사용한다. CR1의 opening_hours 값은 business_hours 사실과 그 인용 문장을 사용한다. 숫자와 업체명은 근거 없이 만들지 않는다.
3. 공식 브랜드 색 사실이 2개 이상이면 `brand_design.colors`에서 주 색과 보조 색의 역할을 명시한다. 각 색의 `fact_ids`는 해당 색 값의 공식 사이트 `brand_color` 사실을 가리켜야 한다. 색을 새로 추정하거나 상태 색을 고객 브랜드 색으로 기록하지 않는다.
4. `mcp__cal__save_booklet_profile`에 처리권과 완성한 `profile`을 보낸다. 앱은 기록된 사실과 승인된 카드를 다시 조합하므로 완성 IR을 직접 보내지 않는다. 발신 정보와 자료 URL도 앱이 넣는다.
5. 다음 `render` 처리권으로 `mcp__cal__render_booklet`을 호출하고 PNG 6장, PDF, 결정적 검사 결과를 확인한다. 문제가 있으면 `booklet_write` 처리권으로 돌아가 `mcp__cal__get_account`의 `draft.repair`와 직전 `previous_profile`을 참고해 고객 정보 값만 고친다. 카드 고정 문구나 장면 이미지는 고객별 프로필에서 바꾸지 않는다.
6. 카드 고정 문구가 업체와 맞지 않거나 근거가 부족하면 보류 사유를 기록한다. 카드 승인을 우회하거나 `save_booklet_ir`을 호출하지 않는다.

## 출력

저장된 책자 버전과 렌더링 결과(쪽별 PNG 경로, 레이아웃 통과 여부). 보고에는 업체 이름, 대표 카드, 책자 버전, 레이아웃 결과를 적는다.

## 근거 규칙

- 바꿀 수 있는 것은 두 가지다. 1쪽부터 3쪽 제목의 줄바꿈 위치(글자와 띄어쓰기는 그대로)와 장면 조정이다.
- 제목 줄바꿈은 `changes.headlines`에 쪽(`cover`, `pain`, `workflow`)별 줄 목록으로 보낸다. 한 쪽은 1~2줄이다.
- 장면 조정은 `draft.allowed_changes.scene_adjustment_targets`의 위치만 바꾼다. `changes.scene_adjustments`에 대상, 문장, 사실 ID를 넣는다. 이 목록은 책자의 장면 조정 전체다. 초안의 `scene_adjustments`를 유지하려면 함께 보낸다. 앱이 계획과 변경으로 IR을 조합하므로 쪽 문장과 사실 목록은 직접 고치지 않는다.
- 2쪽에는 고객사 사실이 1개 이상 보여야 검토를 통과한다. 대표 카드의 2쪽 장면에 개인화 칸이 없는 카드(예: 가맹점주 카드)는 `pain.timeline` 위치의 장면 조정으로 사실을 넣는다. 넣을 사실이 없으면 조정을 지어내지 말고 보고에 적는다.
- 장면 조정 문장에는 인용한 사실에 있는 숫자만 쓴다. 인원, 빈도, 매출을 지어내지 않는다.
- 카드 문장이 고객사와 맞지 않으면 고치지 말고 보고에 적는다. 검토 단계가 판단한다.
- 위 두 가지 변경 제한은 `booklet-v1`에만 해당한다. `booklet-6p`는 카드가 요구하는 고객 정보 값과 근거 ID만 수정한다.

## 보류와 오류

- `BOOKLET_IR_INVALID`: `details`의 코드별로 처리한다. `IR_FIELD_LOCKED`와 `HEADLINE_TEXT_CHANGED`는 초안의 값으로 되돌린다. `UNGROUNDED_NUMBER`는 그 숫자를 뺀다. `ADJUSTMENT_EVIDENCE`는 사실 목록에 있는 ID로 고친다. 같은 처리권에서 두 번 거부되면 멈추고 보고한다.
- `ORCHARD_PLAN_INVALID`, `ORCHARD_CALL_UNRESOLVED`, `SEGMENT_MISMATCH`, `NO_ALLOWED_CARDS`: 앱이 업체를 사용자 검토 대기로 보냈다. 다시 호출하지 않는다.
- `ORCHARD_REPOSITORY_BUSY`: 다른 업체가 저장소 분석을 쓰고 있다. 이번 실행에서는 그 업체를 두고 끝낸다.
- `LAYOUT_LIMIT`: 수정 한도를 넘어 사용자 검토 대기다.
- `PROFILE_INVALID`, `PROFILE_VALUE_UNRECORDED`, `PROFILE_COLOR_UNRECORDED`: `booklet-6p` 고객 정보의 필수 값, 숫자 근거 또는 색 근거를 확인한다. 사실을 새로 지어내지 않는다.
- `READINESS_FAILED`, `PACK_RELEASE_INVALID`, `PACK_RELEASE_CHANGED`, `MASTER_CHANGED`, `PRODUCT_BROCHURE_REQUIRED`, `PRODUCT_BROCHURE_STALE`, `PRODUCT_BROCHURE_VERSION_CHANGED`, `PRODUCT_BROCHURE_MISSING`, `ARTIFACT_CHANGED`: 공통 승인 입력·버전 오류다. profile 재작성이나 자료 재생성으로 해결하지 않는다. status의 preparation_readiness와 원인 코드를 보고하고 운영자 확인을 기다린다.

## 비용과 작업 한도

- `mcp__cal__run_orchard`는 업체당 한 번만 부른다. 커밋의 첫 업체는 저장소 분석 때문에 수십 분 걸릴 수 있다. 결과가 올 때까지 다른 도구를 부르지 않는다.
- 렌더링은 업체당 세 번을 넘기지 않는다.
- 중단 뒤 orchard_analysis, booklet_write, render 큐를 각각 회수한다. 한도는 서로 다른 account.id 수다. 이미 완료한 외부 요청이나 미확인 요청을 새 호출로 반복하지 않는다.

## 검토 기준

- 렌더링 결과가 6쪽이고 레이아웃 검사를 통과했다.
- 저장한 IR이 초안과 다르면 그 차이가 줄바꿈이나 근거 있는 장면 조정뿐이다.
- 저장한 책자가 앱 검토 기준을 맞춘다(`mcp__cal__get_account`의 `booklet.review_criteria`).

## 예시

```json
{
  "claim_id": "claim-5d6e7f80-91a2-4b3c-8d4e-5f60718293a4",
  "changes": {
    "headlines": { "cover": ["내 매장 단골의 방문 공백을 본사 기준에", "맞춰 관리합니다."] },
    "scene_adjustments": [
      { "target": "pain.timeline.1.what", "text": "소담커피 본사 멤버십에서 볼 수 있는 자료가 월간 매출 합계뿐이라 단골 감소를 확인하지 못합니다.", "evidence_ids": ["F1"] }
    ]
  }
}
```
