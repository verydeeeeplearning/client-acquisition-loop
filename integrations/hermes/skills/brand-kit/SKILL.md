---
name: brand-kit
description: 공식 사이트의 고객 브랜드 색을 근거와 함께 기록한다
version: 0.7.1
metadata:
  hermes:
    tags: [client-acquisition, booklet-v1, booklet-6p, brand]
    category: sales
---
<!-- cal-owned:client-acquisition-loop -->

# brand-kit

## 목적

고객사 공식 사이트의 대표 색상을 확인해 책자의 고객 브랜드 층에 쓸 사실을 남긴다. 로고와 사진은 사용 권리를 확인하기 전이므로 책자에 넣지 않는다.

## 입력

- prospect-research가 쓰고 있는 research 처리권과 공식 URL.

## 사용하는 도구

- 브라우저, 이미지 분석.
- `mcp__cal__get_account`, `mcp__cal__record_facts`.

## 순서

1. `mcp__cal__get_account`로 이미 `brand_color` 사실이 있는지 확인한다. 현재 공식 사이트의 주 색과 보조 색이 충분히 기록되어 있으면 끝낸다.
2. 공식 도메인의 첫 화면을 열고 로고, 머리글, 주요 버튼의 색을 본다.
3. 흰색, 검정, 회색 계열과 플랫폼 색(배달앱, SNS, 지도 서비스)을 빼고 고객 브랜드의 주 색을 #RRGGBB로 정한다. 분명한 보조 색이 있으면 함께 기록한다. 거의 같은 색은 한 색으로 합치고, 확인한 위치를 각각 구분한다.
4. `mcp__cal__record_facts`로 색마다 `kind: "brand_color"` 사실을 기록한다. `final`은 넣지 않는다. research 단계는 prospect-research가 끝낸다.

## 출력

공식 브랜드 색 사실 1~2개. 보고에는 주 색과 보조 색의 후보, 색상 값과 확인한 위치를 적는다. `booklet-6p`의 최종 역할 지정은 `save_booklet_profile`의 `brand_design.colors`에서 수행한다.

## 근거 규칙

- 공식 도메인 페이지에서 확인한 색만 쓴다.
- `quote`에는 확인 위치를 적는다(예: "머리글 로고 배경색 #7A4E2D").
- 색 역할을 확신할 수 없으면 추측하지 않는다. 실제 업체의 `booklet-6p` 시안은 공식 브랜드 색이 없으면 결정적 검사에서 막힌다.

## 보류와 오류

- `INVALID_FACTS`: 값이 #RRGGBB 형식인지 확인하고 다시 보낸다.
- 사이트를 열 수 없으면 기록하지 않고 끝낸다.

## 비용과 작업 한도

- 페이지 3개, 이미지 분석 3회 이내.

## 검토 기준

- 값이 흰색, 검정, 회색 계열이 아니다.
- 출처가 공식 도메인이다.

## 예시

```json
{ "claim_id": "claim-2f1c7c7e-6c1b-4f0e-9d7a-1b2c3d4e5f60", "facts": [{ "id": "F9", "kind": "brand_color", "value": "#7A4E2D", "text": "공식 사이트의 대표 색상은 갈색 #7A4E2D다.", "source_url": "https://sodam.example.com/", "quote": "머리글 로고 배경색 #7A4E2D", "collected_at": "2026-09-28T10:12:00+09:00" }] }
```
