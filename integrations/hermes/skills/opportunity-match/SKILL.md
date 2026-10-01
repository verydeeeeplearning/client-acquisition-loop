---
name: opportunity-match
description: 사실로 세부 업종을 제안하고 앱의 세그먼트 분류를 확인한다
version: 0.7.2
metadata:
  hermes:
    tags: [client-acquisition, booklet-v1, booklet-6p, segment]
    category: sales
---
<!-- cal-owned:client-acquisition-loop -->

# opportunity-match

## 목적

research에서 기록한 사실로 세부 업종을 제안하고, 앱이 계산한 역할과 규모 구간, 그 세그먼트에 쓸 수 있는 해결책 카드를 확인한다. 역할과 규모 구간은 앱이 규칙으로 계산하므로 이 Skill이 제안하지 않는다.

## 입력

- classify 처리권. prospect-research가 받은 `next_claim`이나 `mcp__cal__next_work`의 결과다.
- `mcp__cal__get_account`의 사실 목록.

## 사용하는 도구

- `mcp__cal__next_work`, `mcp__cal__get_account`, `mcp__cal__get_master`, `mcp__cal__get_card`, `mcp__cal__classify`.

## 순서

1. `mcp__cal__get_account`로 사실을 읽는다.
2. `mcp__cal__get_master`를 `{"section": "segments"}`로 호출해 세부 업종 목록, 별칭, 정보공개서 업종 대응표를 확인한다.
3. 정보공개서 업종(ftc_category) 사실이 있으면 대응표로 세부 업종을 고른다. 없으면 업종별 공식 운영 정보와 허용 별칭으로 판단한다. 대표 메뉴·메뉴 카테고리는 음식점에만 사용한다. 판단할 근거가 없으면 세부 업종을 비워 둔다.
4. `mcp__cal__classify`를 호출한다. 예약 작업이 claim_next를 false로 보내라고 했으면 그대로 따른다.
5. 결과가 보류(`held`)면 그 업체는 사용자 검토 대기다. 더 처리하지 않는다.
6. 통과했으면 `mcp__cal__get_master`의 `cards`에서 결과 세그먼트(역할, 규모 구간)에 맞는 카드를 확인하고 보고에 적는다.

연결된 처리권이 없어도 `mcp__cal__next_work`의 classify 큐에서 중단·복구된 업체를 가져온다. `booklet-6p` cards는 id, version, industry_id, segment_id, segment_variants, perspective, features_used, slots, card_ref를 제공한다. 이전 role·size_bands 응답과 섞지 않는다. get_card로 같은 카드 버전의 요구 값을 확인한다. 승인·캠페인·릴리스의 교집합 밖 카드는 선택하지 않는다.

## 출력

앱에 세그먼트가 저장되고 업체가 orchard_analysis 단계로 넘어간다. 보고에는 업체 이름, 역할, 규모 구간, 세부 업종, 근거 사실 ID, 쓸 수 있는 카드 ID를 한 줄로 적는다.

## 근거 규칙

- 세부 업종은 허용 목록의 ID나 별칭만 쓴다.
- 정보공개서 업종과 다른 세부 업종을 제안하지 않는다. 앱이 `SUBSEGMENT_CONFLICT`로 거부한다.
- 매장 수, 역할, 규모 구간을 사실 없이 바꾸려 하지 않는다. 사실이 틀렸다고 판단하면 보고에 적고 사용자 판단을 기다린다.

## 보류와 오류

- `ROLE_CONFLICT`, `ROLE_UNDETERMINED`, `SIZE_OUT_OF_RANGE`, `NO_ALLOWED_CARDS`: 앱이 업체를 사용자 검토 대기로 보냈다. 다시 시도하지 않는다.
- `INVALID_SUBSEGMENT`, `SUBSEGMENT_CONFLICT`: 허용 목록과 정보공개서 업종을 다시 보고 한 번만 다시 보낸다. 그래도 거부되면 세부 업종 없이 보낸다.
- `CLAIM_INVALID`, `PAUSED`: 그 업체 작업을 멈춘다.

## 비용과 작업 한도

- 업체 하나에 도구 호출 5회 이내로 끝낸다. 웹 조사는 prospect-research가 끝냈으므로 다시 하지 않는다.

## 검토 기준

- 제안한 세부 업종마다 근거 사실 ID가 보고에 있다.
- 보류된 업체는 보류 코드와 함께 보고한다.

## 예시

```json
{ "claim_id": "claim-8a0c1d2e-3f40-4b5c-8d6e-7f8091a2b3c4", "subsegment_id": "coffee_beverage", "claim_next": false }
```
