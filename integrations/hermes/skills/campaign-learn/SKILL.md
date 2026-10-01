---
name: campaign-learn
description: 카드별 결과로 근거가 있는 개선 제안을 남긴다
version: 0.7.2
metadata:
  hermes:
    tags: [client-acquisition, booklet-v1, booklet-6p, learning]
    category: sales
---
<!-- cal-owned:client-acquisition-loop -->

# campaign-learn

## 목적

대표 카드와 세그먼트별 결과, 검토 대기 사유, 사용자가 거절한 사유, 회신을 보고 카드 문구, 카드 선택 규칙, 조사 방식의 개선 제안을 남긴다. 마스터 콘텐츠는 사용자가 승인해야 바뀐다. 이 Skill은 제안함에 기록만 한다.

## 입력

- `mcp__cal__status`의 대표 카드 현황, 단계별 작업 수, 검토 대기 업체와 사유, 최근 회신, 열린 제안 수.
- 같은 결과의 `metrics`. 대표 카드(`by_card`)와 세그먼트(`by_segment`)별로 준비, 발송, 데모 방문, 회신, 시연 요청, 파일럿 합의, 관심 업체 수를 세고, 개발 예정 기능(`planned_features`)마다 제안한 업체와 관심을 보인 업체 수를 센다. 모든 값은 업체 수다.
- 같은 결과의 `user_rejections`. 초기 사용자 확인에서 사용자가 발송을 거절한 사유다.
- `metrics.by_card_version`의 release_id, card_version, pack_content_hash. 같은 카드 ID의 다른 버전을 한 결과로 비교하지 않는다. 사용 기능과 예정 기능은 별개이며, planned_features는 동결 제품이 planned로 선언한 기능만 센다. unverified_planned_features는 개발 예정으로 추정하지 않는다.

## 사용하는 도구

- `mcp__cal__status`, `mcp__cal__propose_improvement`.

## 순서

1. `mcp__cal__status`를 호출한다.
2. 같은 사유로 반복되는 검토 대기와 사용자 거절, 발송 대비 데모 방문이나 회신이 낮은 대표 카드와 세그먼트, 관심이 모이는 개발 예정 기능, 자주 나온 질문을 찾는다.
3. 근거가 두 건 이상인 문제만 제안으로 만든다.
4. `mcp__cal__propose_improvement`로 제안마다 한 번 기록한다.

GCAF·CR1 등 새 ID도 그대로 사용한다. 카드의 실제 기준을 card_ref={release_id, card_version, pack_content_hash}로 전달한다. 여러 사용 버전이면 기준을 생략하지 않는다. 같은 제안을 다시 호출한 reused 결과는 새 제안으로 세지 않는다. 신규 6쪽의 피드백은 집계와 승인 대기 제안만 남기며, 승인 카드·장면·10쪽 PDF·material pointer를 자동 수정하거나 이전 자료 실험으로 승격하지 않는다.

## 출력

제안함의 새 제안. 보고에는 제안 수와 요약만 적는다.

## 근거 규칙

- 작은 표본을 성공이나 실패로 확정하지 않는다. 발송 20건 미만인 카드는 '관찰'로만 적는다.
- 근거(`evidence`)에는 지표, 검토 기록, 회신 중 무엇을 봤는지 적는다.
- 개인 이름과 연락처를 제안에 넣지 않는다.

## 보류와 오류

- `PROPOSAL_LIMIT`: 열린 제안이 많다. 새 제안을 멈추고 사용자에게 검토를 요청한다.
- `UNKNOWN_CARD`: 카드 ID를 `mcp__cal__status`의 대표 카드 목록에서 다시 확인한다.
- `CARD_REFERENCE_REQUIRED`, `CARD_REFERENCE_INVALID`: 실제 사용 릴리스·카드 버전과 관점을 대조한다. 임의의 다른 릴리스를 지정해 우회하지 않는다.

## 비용과 작업 한도

- 한 번 실행에서 제안 5건까지 남긴다.

## 검토 기준

- 제안마다 바꿀 내용과 이유가 한 문단씩 있다.
- 같은 내용의 열린 제안이 이미 있으면 새로 남기지 않는다.

## 예시

```json
{
  "source": "campaign-learn",
  "card_id": "B3",
  "segment": { "industry_id": "cafe_restaurant", "entity_role": "franchise_headquarters", "size_band": "S2" },
  "proposal": { "summary": "B3 장면의 SV 인원 표현을 규모별로 나눈다", "change": "20~49개점 본사의 장면에서 SV 인원을 2명으로 둔다.", "reason": "검토에서 인원이 많다는 수정 지시가 두 번 나왔다." },
  "evidence": [{ "kind": "review", "ref": "검토 대기 2건", "note": "고객 관점 수정 지시" }]
}
```
