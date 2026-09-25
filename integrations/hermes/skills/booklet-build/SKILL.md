---
name: booklet-build
description: Orchard 계획으로 책자 IR을 저장하고 렌더링한다
version: 0.7.0
metadata:
  hermes:
    tags: [client-acquisition, booklet-v1, booklet]
    category: sales
---
<!-- cal-owned:client-acquisition-loop -->

# booklet-build

## 목적

원본 Orchard로 업체별 책자 계획을 만들고, 앱이 승인된 카드로 조합한 6쪽 책자 IR을 저장한 뒤 렌더링한다. 책자 문장은 승인된 카드와 책자 문구에서 온다. 이 Skill은 문장을 새로 쓰지 않는다.

## 입력

- orchard_analysis, booklet_write, render 단계의 처리권.
- `mcp_cal_run_orchard` 결과의 책자 계획과 책자 IR 초안(`draft.ir`).
- 같은 결과의 `draft.review_criteria`. 초안이 앱 검토 기준(2쪽 고객사 사실, 6쪽 자주 받는 질문 4개 주제)을 이미 맞추는지 알려 준다.
- 수정 단계면 `mcp_cal_get_account`의 `draft.repair`(레이아웃 수정 지시, 검토 수정 지시).

## 사용하는 도구

- `mcp_cal_next_work`, `mcp_cal_get_account`, `mcp_cal_run_orchard`, `mcp_cal_save_booklet_ir`, `mcp_cal_render_booklet`.

## 순서

1. `mcp_cal_next_work`를 `{"stage": "orchard_analysis"}`로 호출한다.
2. `mcp_cal_run_orchard`를 호출한다. 결과의 `booklet_plan`에서 대표 카드, 보조 카드, 개인화 값을 확인한다. `next_claim`과 `draft.ir`이 함께 온다.
3. `draft.ir`을 확인한다. 바꿀 것이 없으면 `mcp_cal_save_booklet_ir`에 `ir`로 초안을 그대로 보낸다. 바꿀 것이 있으면 `changes`로 허용된 변경만 보낸다. 바꿀 수 있는 것은 아래 근거 규칙의 두 가지뿐이다. `draft.review_criteria`에 `PAGE2_FACT`가 있으면 2쪽 장면 한 곳을 사실로 조정한다.
4. 저장 결과의 `next_claim`으로 `mcp_cal_render_booklet`을 호출한다. 예약 작업이 claim_next를 false로 보내라고 했으면 그대로 따른다.
5. 레이아웃 문제가 있으면 업체가 booklet_write 단계로 돌아간다. `mcp_cal_next_work`를 `{"stage": "booklet_write"}`로 호출하고, `mcp_cal_get_account`의 `draft.repair.layout_instructions`에 맞춰 `changes.headlines`로 제목 줄바꿈을 조정해 다시 저장하고 렌더링한다.
6. 지시받은 업체 수가 남았으면 `{"stage": "booklet_write"}`와 `{"stage": "render"}` 처리권도 가져와 같은 방식으로 처리한다. 검토에서 돌아온 업체는 `draft.repair.review_instructions`를 반영한다.

## 출력

저장된 책자 버전과 렌더링 결과(쪽별 PNG 경로, 레이아웃 통과 여부). 보고에는 업체 이름, 대표 카드, 책자 버전, 레이아웃 결과를 적는다.

## 근거 규칙

- 바꿀 수 있는 것은 두 가지다. 1쪽부터 3쪽 제목의 줄바꿈 위치(글자와 띄어쓰기는 그대로)와 장면 조정이다.
- 제목 줄바꿈은 `changes.headlines`에 쪽(`cover`, `pain`, `workflow`)별 줄 목록으로 보낸다. 한 쪽은 1~2줄이다.
- 장면 조정은 `draft.allowed_changes.scene_adjustment_targets`의 위치만 바꾼다. `changes.scene_adjustments`에 대상, 문장, 사실 ID를 넣는다. 이 목록은 책자의 장면 조정 전체다. 초안의 `scene_adjustments`를 유지하려면 함께 보낸다. 앱이 계획과 변경으로 IR을 조합하므로 쪽 문장과 사실 목록은 직접 고치지 않는다.
- 2쪽에는 고객사 사실이 1개 이상 보여야 검토를 통과한다. 대표 카드의 2쪽 장면에 개인화 칸이 없는 카드(예: 가맹점주 카드)는 `pain.timeline` 위치의 장면 조정으로 사실을 넣는다. 넣을 사실이 없으면 조정을 지어내지 말고 보고에 적는다.
- 장면 조정 문장에는 인용한 사실에 있는 숫자만 쓴다. 인원, 빈도, 매출을 지어내지 않는다.
- 카드 문장이 고객사와 맞지 않으면 고치지 말고 보고에 적는다. 검토 단계가 판단한다.

## 보류와 오류

- `BOOKLET_IR_INVALID`: `details`의 코드별로 처리한다. `IR_FIELD_LOCKED`와 `HEADLINE_TEXT_CHANGED`는 초안의 값으로 되돌린다. `UNGROUNDED_NUMBER`는 그 숫자를 뺀다. `ADJUSTMENT_EVIDENCE`는 사실 목록에 있는 ID로 고친다. 같은 처리권에서 두 번 거부되면 멈추고 보고한다.
- `ORCHARD_PLAN_INVALID`, `ORCHARD_CALL_UNRESOLVED`, `SEGMENT_MISMATCH`, `NO_ALLOWED_CARDS`: 앱이 업체를 사용자 검토 대기로 보냈다. 다시 호출하지 않는다.
- `ORCHARD_REPOSITORY_BUSY`: 다른 업체가 저장소 분석을 쓰고 있다. 이번 실행에서는 그 업체를 두고 끝낸다.
- `LAYOUT_LIMIT`: 수정 한도를 넘어 사용자 검토 대기다.

## 비용과 작업 한도

- `mcp_cal_run_orchard`는 업체당 한 번만 부른다. 커밋의 첫 업체는 저장소 분석 때문에 수십 분 걸릴 수 있다. 결과가 올 때까지 다른 도구를 부르지 않는다.
- 렌더링은 업체당 세 번을 넘기지 않는다.

## 검토 기준

- 렌더링 결과가 6쪽이고 레이아웃 검사를 통과했다.
- 저장한 IR이 초안과 다르면 그 차이가 줄바꿈이나 근거 있는 장면 조정뿐이다.
- 저장한 책자가 앱 검토 기준을 맞춘다(`mcp_cal_get_account`의 `booklet.review_criteria`).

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
