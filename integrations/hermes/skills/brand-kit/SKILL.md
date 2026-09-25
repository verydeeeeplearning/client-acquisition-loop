---
name: brand-kit
description: 공식 사이트에서 대표 색상을 확인해 사실로 남긴다
version: 0.7.0
metadata:
  hermes:
    tags: [client-acquisition, booklet-v1, brand]
    category: sales
---
<!-- cal-owned:client-acquisition-loop -->

# brand-kit

## 목적

고객사 공식 사이트의 대표 색상을 확인해 책자 표지 배지 색으로 쓸 사실을 남긴다. 로고와 사진은 사용 권리를 확인하기 전이므로 책자에 넣지 않는다.

## 입력

- prospect-research가 쓰고 있는 research 처리권과 공식 URL.

## 사용하는 도구

- 브라우저, 이미지 분석.
- `mcp_cal_get_account`, `mcp_cal_record_facts`.

## 순서

1. `mcp_cal_get_account`로 이미 brand_color 사실이 있는지 확인한다. 있으면 끝낸다.
2. 공식 도메인의 첫 화면을 열고 로고, 머리글, 주요 버튼의 색을 본다.
3. 흰색, 검정, 회색 계열과 플랫폼 색(배달앱, SNS, 지도 서비스)을 뺀 가장 많이 쓰인 색 하나를 #RRGGBB로 정한다.
4. `mcp_cal_record_facts`로 `kind: "brand_color"` 사실을 기록한다. `final`은 넣지 않는다. research 단계는 prospect-research가 끝낸다.

## 출력

대표 색상 사실 하나. 보고에는 색상 값과 확인한 위치를 적는다.

## 근거 규칙

- 공식 도메인 페이지에서 확인한 색만 쓴다.
- `quote`에는 확인 위치를 적는다(예: "머리글 로고 배경색 #7A4E2D").
- 색이 여러 개로 갈리거나 확신이 없으면 기록하지 않는다. 앱이 기본 색을 쓴다.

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
