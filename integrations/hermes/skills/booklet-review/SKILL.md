---
name: booklet-review
description: 렌더링한 책자를 네 관점으로 검토하고 판단을 기록한다
version: 0.7.4
metadata:
  hermes:
    tags: [client-acquisition, booklet-v1, booklet-6p, review]
    category: sales
---
<!-- cal-owned:client-acquisition-loop -->

# booklet-review

## 목적

렌더링한 책자를 업종, 컨셉, 고객, 이미지 네 관점으로 검토하고 판단과 수정 지시를 기록한다. 이 검토는 발송 승인이 아니다. 발송 자격과 한도는 앱이 따로 검사한다.

## 입력

- review 처리권.
- `mcp__cal__get_account`의 최신 책자 버전, IR, 쪽별 PNG 경로, 사실, 세그먼트, 책자 계획, 이전 검토.
- 같은 결과의 `booklet.review_criteria`. `booklet-v1`은 2쪽 고객사 사실과 6쪽 질문 4개 주제, `booklet-6p`는 `pain` 쪽의 관찰 근거와 `reassure` 쪽의 설치·병행·대안·자료 보관 항목을 검사한다.
- `mcp__cal__get_master`의 규칙, 기능, 카드.

## 사용하는 도구

- `mcp__cal__next_work`, `mcp__cal__get_account`, `mcp__cal__get_master`, `mcp__cal__record_review`.
- 하위 작업 위임(`delegate_task`)으로 업종, 컨셉, 고객 관점을 따로 검토한다. 이미지 분석으로 PNG를 확인한다.

## 순서

1. `mcp__cal__next_work`를 `{"stage": "review"}`로 호출한다.
2. `mcp__cal__get_account`와 `mcp__cal__get_master`로 검토 자료를 모은다.
3. 업종, 컨셉, 고객 관점을 하위 작업 3개로 나눠 맡긴다. `delegate_task`는 호출마다 `tasks` 1개를 보내고 결과를 받은 뒤 다음 관점을 호출한다. 각 `context`에는 최신 `booklet.ir` 전체 JSON, 사실 목록 전체, 관련 규칙·기능 근거와 해당 관점의 기준을 빠짐없이 복사한다. 요약이나 부모의 응답·파일 경로만 전달하지 않는다. 도구 응답의 JSON이 `result` 문자열 안에 있으면 그 안의 실제 IR과 사실을 확인하며, 불완전한 자료로 검토를 시작하지 않는다. 처리권 ID는 전달하지 않고, 하위 작업의 CAL 호출·쓰기·재위임을 금지한다. 각 작업은 판단(pass, repair, hold), 근거 메모, 수정 지시를 돌려준다. 입력 누락이면 원고 결함과 구분해 보고하고 pass를 기록하지 않는다.
4. 이미지 관점은 직접 본다. 6쪽 PNG에서 제목 위계, 글자 잘림, 겹침, 대비, '예시 화면 · 가상 데이터' 표시를 확인한다.
5. 네 관점이 모두 pass이고 `review_criteria.passed`가 true면 pass로 기록한다. 줄바꿈이나 근거 있는 장면 조정으로 고칠 수 있는 문제가 있으면 repair로 기록하고 쪽과 위치를 적은 수정 지시를 넣는다. 2쪽에 고객사 사실이 없으면(`PAGE2_FACT`) 사실 ID를 적어 장면 조정을 지시한다. 카드 문장 자체가 문제면 hold로 기록하고 메모에 이유를 적는다.
6. `mcp__cal__record_review`에 검토한 `booklet_version`을 그대로 넣는다. 예약 작업이 claim_next를 false로 보내라고 했으면 따른다.

이미지 분석과 하위 검토 도구가 실제로 제공되지 않으면 네 관점 pass를 꾸며 기록하지 않는다. CAL 미리보기나 결정적 layout 통과는 실제 이미지·세 관점 위임의 증거가 아니다. 원고·카드·팩·고정 10쪽 지문이 바뀌면 축소 검토로 통과시키지 않고 공통 입력 오류로 보고한다. 두 번 수정 뒤 concept_diff는 앱이 확인한 동일 고정 입력의 고객 값 변경에만 적용한다.

`booklet-6p`에서 두 번의 `repair` 뒤 다시 검토할 때는 `mcp__cal__get_account`의 `review_mode: "concept_diff"`와 `profile_diff`를 확인한다. 이때는 바뀐 고객 정보 값만 컨셉 관점으로 재확인하고 `lenses.concept`만 기록한다. 통과하지 못하면 앱이 사용자 확인 대기로 보낸다. 첫 두 검토는 위 네 관점을 모두 기록한다.

## 출력

관점별 판단과 수정 지시가 앱에 기록된다. 통과하면 outreach 단계로, 수정이면 booklet_write 단계로 간다. `booklet-v1`은 두 번째 검토까지, `booklet-6p`는 수정 2회와 변경 값 컨셉 재확인까지 진행한다.

## 근거 규칙

| 관점 | 통과 기준 |
|---|---|
| 업종 | 장면의 인원, 빈도, 용어가 세부 업종 실무와 맞다. 가맹사업법, 개인정보, 광고성 정보 발송과 관련된 위험 표현이 없다. |
| 컨셉 | 모든 기능이 기능 대장 ID로 연결되고, 개발 예정 기능을 제공 중처럼 쓰지 않았으며, 승인하지 않은 수치가 없다. |
| 고객 | `booklet-v1`은 2쪽 고객사 사실과 6쪽 질문을 확인한다. `booklet-6p`는 `pain` 쪽의 고객사 관찰 사실과 `reassure` 쪽의 설치 부담, 기존 도구 병행, 대안, 자료 보관 내용을 확인한다. |
| 이미지 | 제목 위계와 가독성이 유지되고, 예시 화면 표시와 가상 업체 표시가 보인다. |

- 판단마다 IR의 경로나 쪽 번호를 근거로 적는다.
- 사실 목록에 없는 고객 정보를 근거로 삼지 않는다.
- 고객 역할은 `company.entity_role`·세그먼트와 고객에게 보이는 인물 이름/행동을 기준으로 판단한다. `actor_kind`는 아이콘 선택값이며 `hq`라는 내부 키만으로 사장님이나 점주를 가맹본부라고 단정하지 않는다. 서비스 설명의 제품 전체 대상과 이번 고객 역할도 구분한다.
- 실행 구성이 fixture이고 자료에 가상 업체·예시가 명시된 검증에서는 제공한 합성 사실과 예시를 그 검증 범위에서 평가한다. 이를 실제 고객 조사·관찰 증거로 보고하지 않는다. live 자료에서는 확인하지 않은 일을 실제 고객의 관찰 사실로 단정하면 보류하며, 확인 전 장면은 예시·조건문으로 표현한다.

## 보류와 오류

- `VERSION_CONFLICT`: 검토하는 사이 새 버전이 저장됐다. `mcp__cal__get_account`로 최신 버전을 다시 읽고 검토한다.
- `INVALID_REVIEW`: 모든 관점이 pass일 때만 pass를 쓰고, repair에는 수정 지시를 넣는다.
- `REVIEW_CRITERIA`: pass를 기록했지만 앱 기준을 통과하지 못했다. `details`의 코드(`PAGE2_FACT`, `FAQ_TOPICS`)를 보고 repair나 hold로 다시 기록한다.
- `REVIEW_LIMIT`, `REVIEW_HELD`: 업체가 사용자 검토 대기로 갔다.

## 비용과 작업 한도

- 업체당 하위 작업 3개, 이미지 분석 6쪽까지.
- `booklet-v1`은 두 번까지다. `booklet-6p`는 수정 두 번 뒤 변경 값에 대한 컨셉 재확인 한 번을 허용한다.

## 검토 기준

- 수정 지시는 쪽, 위치, 바꿀 내용을 한 문장으로 적는다.
- hold의 메모는 사용자가 카드를 고칠 수 있을 만큼 구체적이다. 통과하지 못한 관점의 메모는 사용자 검토 대기 사유에 그대로 보인다.

## 예시

```json
{
  "claim_id": "claim-9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  "booklet_version": 1,
  "verdict": "repair",
  "lenses": {
    "industry": { "verdict": "pass", "notes": ["20~49개점 본사의 SV 2명 장면이 실무와 맞다."] },
    "concept": { "verdict": "pass", "notes": [] },
    "customer": { "verdict": "repair", "notes": ["2쪽 첫 장면에 고객사 사실이 없다."] },
    "image": { "verdict": "pass", "notes": [] }
  },
  "instructions": ["2쪽 첫 장면의 '무엇을'을 F3(밤라떼 출시) 사실로 장면 조정해 주세요."],
  "claim_next": false
}
```
