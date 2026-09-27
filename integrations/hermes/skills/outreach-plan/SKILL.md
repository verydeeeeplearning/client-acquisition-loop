---
name: outreach-plan
description: 통과한 책자로 메일 초안을 저장하고 발송 준비를 마친다
version: 0.7.0
metadata:
  hermes:
    tags: [client-acquisition, booklet-v1, outreach]
    category: sales
---
<!-- cal-owned:client-acquisition-loop -->

# outreach-plan

## 목적

검토를 통과한 책자로 첫 메일 초안을 쓰고, 책자와 초안이 같은 버전인지 앱이 확인하게 한 뒤 게시와 발송 대기로 넘긴다. 메일은 직접 보내지 않는다. 발송 시각, 한도, 수신 자격은 앱의 발송 단계가 정한다.

## 입력

- outreach 처리권.
- `mcp__cal__get_account`의 책자 계획(메일 첫 문장 `email_hook` 포함), 통과한 책자 IR, 사실.

## 사용하는 도구

- `mcp__cal__next_work`, `mcp__cal__get_account`, `mcp__cal__save_email_draft`, `mcp__cal__mark_ready`.

## 순서

1. `mcp__cal__next_work`를 `{"stage": "outreach"}`로 호출한다.
2. `mcp__cal__get_account`로 `booklet_plan.email_hook`과 책자 IR을 읽는다.
3. 초안을 쓴다. 첫 문장은 앱이 `email_hook`으로 넣으므로 초안에 다시 쓰지 않는다.
4. `mcp__cal__save_email_draft`로 저장한다. 거부되면 `details`대로 고쳐 다시 저장한다.
5. `mcp__cal__mark_ready`를 호출한다.

## 출력

메일 초안이 저장되고 업체가 게시(publish) 단계로 넘어간다. 캠페인의 처음 몇 건(`delivery.initial_user_check_sends`)은 사용자가 책자와 메일을 확인한 뒤에 발송 대기열로 간다. 초안 필드는 다음과 같다.

| 필드 | 내용 |
|---|---|
| `subject` | 60자 이내 제목. 고객사 이름과 대표 업무를 담는다. |
| `summary` | 책자 요약 3줄. 1쪽 제목, 보조 카드 두 장의 핵심을 한 줄씩 쓴다. |
| `pilot_line` | 파일럿 제안 1줄. 책자 6쪽의 범위와 기간을 그대로 쓴다. |
| `call_to_action` | 30자 이내 행동 문구(예: 제안 책자와 가상 체험 보기) |
| `followup_subject`, `followup_opening` | 두 번째 연락에 쓸 제목과 첫 문장 |

## 근거 규칙

- 짧고 직접적인 존댓말로 쓴다.
- 숫자는 책자와 사실에 있는 것만 쓴다. 가격, 할인, 성과 수치, 성과 보장, 도입 기간 약속을 쓰지 않는다.
- 링크, 이메일 주소, 전화번호를 쓰지 않는다. 책자 링크와 수신 거부 문구는 앱이 붙인다.
- 개발 예정 기능을 제공 중인 기능처럼 쓰지 않는다.

## 보류와 오류

- `EMAIL_DRAFT_INVALID`: `details`의 코드(FORBIDDEN_PHRASE, PRICE_CLAIM, UNGROUNDED_NUMBER, LINK_IN_TEXT 등)대로 문장을 고친다.
- `VERSION_CONFLICT`: 검토, 렌더링, 초안의 책자 버전이 다르다. `mcp__cal__get_account`로 상태를 다시 읽고, 풀리지 않으면 보고한다.
- `STAGE_ORDER`: 초안을 먼저 저장해야 한다.

## 비용과 작업 한도

- 업체당 초안 저장은 세 번까지 시도한다.

## 검토 기준

- 요약 3줄이 책자의 대표 장면과 보조 카드를 가리킨다.
- 초안에 앱이 붙일 링크와 수신 거부 문구가 없다.

## 예시

```json
{
  "claim_id": "claim-0a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d",
  "draft": {
    "subject": "소담커피 본사 제안 · 신메뉴 기준",
    "summary": ["신메뉴 기준은 한 번 배포하고, 연락은 미적용 매장에만 합니다.", "매출이 줄어든 매장의 원인을 회원 재방문율로 먼저 확인합니다.", "한 매장의 불만이 다른 매장에서 반복되기 전에 기준을 고칩니다."],
    "pilot_line": "매장 3곳에서 8주 동안 파일럿으로 먼저 확인합니다.",
    "call_to_action": "제안 책자와 가상 체험 보기",
    "followup_subject": "다시 안내드립니다 · 소담커피 제안",
    "followup_opening": "지난번 보내 드린 제안 책자를 한 번 더 안내드립니다."
  }
}
```
