# 마이파이소 마케팅 디자인 시안

표지, 근무 초안과 확정, 데이터 플라이휠로 구성한 **3페이지 디자인 검토용 픽스처**다. 대표·점주와 본사 의사결정자가 같은 운영 흐름을 읽는 공통판이며, 전체 10페이지 PDF나 제품 런타임 구현을 뜻하지 않는다.

`content.json`은 `cal.product-marketing-proof/v1` 형식을 사용한다. 제목은 줄 단위 배열이며, 본문과 함께 `boundary`를 눈에 보이게 출력한다. 실제 화면·가짜 화면·화면 목업을 넣지 않는다. 브랜드 자산은 기존 6페이지 책자의 R6 캐릭터 원본과 마이파이소 제품명이며, 새 로고나 캐릭터를 만들지 않는다.

## 렌더링

이 픽스처가 대상으로 하는 렌더러 실행 명령은 다음과 같다.

```powershell
node scripts/booklet-product-marketing.mjs
```

출력 위치는 `output/pdf/product-marketing-proof/`다. 기존 `fixtures/booklet/product-detail/` 원본과 `output/pdf/product-detail/` 결과물은 별도로 유지한다.

## 근거와 범위

| 시안 쪽 | 기존 제품 상세 원본 | 핵심 범위 |
|---|---|---|
| 1. 표지 | 1쪽 | 운영 기록·판단과 Agentic 개선의 제품 방향 |
| 2. 근무 초안과 확정 | 5쪽, F03·F04 | 규칙 기반 초안, 미충족 자리, 예상 인건비, 사람의 확정과 근태 검토 |
| 3. 데이터 플라이휠 | 2쪽 | 일부 구현된 개선 제안·평가와 전체 자동 환류의 목표 설계 |

근거 기준 커밋은 `2fb2894e37c73446129f5a00a3304fd9831323e3`이다. 주장의 출처는 각 쪽의 `source`에 기록했으며, 상세 경로와 구현 한계는 [`source_pack.md`](../../../docs/product-detail/source_pack.md)를 따른다. 편집 방향은 [`PLAN_product-marketing-design.md`](../../../docs/plans/PLAN_product-marketing-design.md)를 따른다.

문구는 검증되지 않은 성과 수치나 전체 자동 개선의 완성을 주장하지 않는다. 근무 초안은 규칙 기반이며 근태 정정 확정·급여 지급의 자동 처리를 뜻하지 않는다. 근태 기록의 다음 근무표 자동 반영, 개선 제안의 자동 호출과 재적용 연결은 개발 범위로 명시한다.

사용자는 디자인 작업의 진행을 승인했다. 이 픽스처의 `design-proof` 상태는 디자인 검토를 뜻하며, 전체 10페이지 최종 승인이나 고객 발송·배포 승인을 자동으로 부여하지 않는다. 제품 기능의 존재는 자료에 적힌 목표 흐름의 완성을 뜻하지 않는다.

## 세 가지 디자인 비교

같은 원문으로 에디토리얼·타이포그래피·인포그래픽 세 버전을 생성한다. 각 버전은 대표 3쪽이며 총 9쪽이다. 비교 PDF는 표지 A/B/C, 상세 A/B/C, 플라이휠 A/B/C 순서다. 디자인을 비교하기 위해 제목·본문·조건은 바꾸지 않는다.

```powershell
npm run booklet:product-marketing-variants
```

출력은 `output/pdf/product-marketing-variants/`다. `index.html`에서 같은 쪽을 나란히 보고, 각 방향의 3쪽 PDF와 `marketing-variants.pdf`를 열 수 있다. 생성에는 Node 24, 기존 Playwright Chromium, R6 사본, Python의 `pypdf`가 필요하다. `CAL_PYTHON`을 설정하면 해당 Python 실행 파일을 사용하며 없으면 `python`을 사용한다. 추가 자산을 다운로드하지 않는다.

각 버전의 편집 코드는 `packages/booklet/product-marketing/variants/`에 있다. 기존 단일 시안과 제품 상세 10쪽은 덮어쓰지 않는다. 원문 누락·원본 이미지·겹침·PDF 텍스트·페이지 순서·모바일 열람 검사를 함께 실행하고 결과를 manifest에 남긴다.
