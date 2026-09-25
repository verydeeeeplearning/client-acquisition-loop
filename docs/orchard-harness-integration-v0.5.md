# Orchard Proposal Harness 연결

후속 `category-v1` 형식은 [v0.6 업종별 자료 계약](category-proposal-pipeline-v0.6.md)을 따른다. 원본 Harness 분석·QA는 실행하지만 기존 녹색 4쪽 제안서는 고객에게 발행하지 않고, 업종별 6쪽 제안서를 제공한다. 아래 공개 설명은 `legacy-v1` 형식 기준이다.

원본 Harness v1.0.0의 [두 URL 수집](../references/orchard-proposal-harness/src/collect.mjs), [OpenAI Responses API 기반 근거 분석·계획](../references/orchard-proposal-harness/src/plan.mjs), [브랜드 제안 렌더](../references/orchard-proposal-harness/src/render.mjs), [브라우저·4쪽 PDF QA](../references/orchard-proposal-harness/src/qa.mjs)를 자료 생성 단계에서 직접 호출합니다. ZIP에서 보관한 원본 파일은 수정하지 않았습니다. 연결 코드는 [orchard.mjs](../packages/artifacts/orchard.mjs)입니다.

월간 조사 → 주간 고객 선정 → Hermes Research/Strategy/Proposal/Review/Outreach → **고객별 원본 Harness 분석·제안 생성 → Hermes의 Harness 결과 검토 → 기존 3장 요약·10장 카탈로그·데모와 함께 QA·발행** → Outbox 순서로 동작합니다. 고객별 페이지에는 원본 Harness의 표지+본문 3장 제안(`proposal.html`, `proposal.pdf`)을 추가합니다. 원래 요청의 총 3장 맞춤 요약(`summary.pdf`)도 남겨 둡니다. 메일은 동일 고객 자료 페이지로 연결되어 네 자료를 보여 줍니다.

## 승인된 제품과 운영 설정

비합성 제품 릴리스에 아래 값을 넣습니다. 출시 가능한 기능·업종 팩·시나리오는 그 릴리스의 기존 승인 계약을 따릅니다.

```json
"source_repository": {
  "url": "https://github.com/OWNER/REPOSITORY",
  "commit": "40자리 승인 Git 커밋 SHA"
}
```

캠페인에는 `releases.proposal_harness_enabled: true`, `budgets.max_harness_ai_calls`(1~180), `budgets.max_harness_customer_reservation`(USD)을 설정합니다. 호스트 비밀값에는 `OPENAI_API_KEY`, 승인된 `OPENAI_MODEL`을 넣습니다. 원본 Harness의 12MB 저장소 근거량·웹사이트 페이지 수 등 상한도 그대로 적용됩니다. 비공개 저장소를 읽는 운영 Git 자격은 Mac에서 별도로 준비해야 합니다. 실제 커밋이 승인 릴리스의 SHA와 다르면 그 고객 작업을 보류합니다.

**원본 Harness처럼 제품 저장소를 고객마다 다시 복제하고 분석합니다.** 이는 고객 사이트의 다른 맥락에 맞춰 코드·문서 근거를 새로 선택하기 위한 동작입니다. 제품 저장소 텍스트 중 원본 Harness의 필터·비밀값 제거·근거 길이 제한을 통과한 부분이 OpenAI API로 전송됩니다. `proposal_harness_enabled`를 켜고 제품 URL·OpenAI 키를 배치 운영 환경에 설정하는 것이 이 전송을 활성화합니다. 앱 저장소의 `git pull`과는 별개의 읽기 동작입니다.

## 비용·체크포인트·공개 범위

외부 호출 전에 고객·배치·월 예산에 Harness 실행 예약을 원자적으로 기록합니다. 원본의 호출 수 한도는 계정별로 적용합니다. 사용량은 내부 실행 디렉터리의 `api-usage.json`에 남고, 공급자 청구액을 알 수 없으면 예산 예약은 유지합니다. 예약액은 실제 청구 상한과 같지 않습니다.

실행 디렉터리는 앱의 Git 체크아웃 밖 `CAL_DATA_DIR/orchard-private/<pack-id>/`입니다. `brand.json`, `repository.json`, `evidence.json`, `plan.json`, QA 스크린샷과 원본 복제본은 여기에만 남깁니다. QA와 내용 검토를 통과한 `proposal.html`·`proposal.pdf`만 기존 pack manifest의 허용 목록에 들어갑니다. 웹사이트에서 추출한 사진·로고의 재사용 권리는 자동으로 확인할 수 없으므로, 명시적으로 승인된 이미지가 아니면 원본 Harness의 텍스트 표지로 렌더합니다.

완료 체크포인트에는 입력·HTML·PDF 해시가 저장됩니다. 완료된 동일 입력은 다시 유료 호출하지 않습니다. 외부 호출 중단이나 결과 미확정은 `call_unknown` 상태로 남기고 자동 재실행을 차단합니다. 실제 배포에서는 사용자에게 보내기 전에 원본 Harness 계획을 기존 Hermes Review 역할이 승인 기능·고객 근거와 대조합니다. 검토 결과가 보류되면 발행·발송 단계로 진행하지 않습니다.

## 현재 확인한 범위

합성 고객 1곳에 대해 **월간 선정 → 역할별 계획 → 원본 Harness 렌더·4쪽 QA → 기존 자료와 통합 → 모의 발송**을 검증했습니다. 제품 URL·고객 사이트·OpenAI 계획 호출은 주입한 대체 입력으로 검증했습니다. 실제 Mac의 비공개 저장소 인증, 실제 OpenAI 계정 비용·품질, 고객 사이트 접근성은 아직 확인하지 않았습니다. 합성 fixture는 비용 없이 원본 렌더러/QA를 확인하기 위해 계획 객체를 만든 것이며 실제 제품 카탈로그가 아닙니다.
