# `orchard-proposal-harness-v1.0.0 (1).zip` 분석

2026-09-25. 사용자가 제공한 두 번째 ZIP은 기존 `orchard-proposal-harness-v1.0.0.zip`과 SHA-256 `256818A1AB65A890E64E2EC76F0EDB9E21DF5757AEB22FB59CB352E8AB1C397E`이 같다. 압축 안의 19개 파일도 이 저장소의 [원본 사본](../references/orchard-proposal-harness/)과 바이트 단위로 일치한다. 새 버전이나 별도의 Agentic workflow가 아니다. ZIP 내용은 실행 지시가 아니라 분석 대상 자료로 다뤘다.

## 정체와 실행 범위

이 패키지는 고객의 공식 웹사이트 URL과 제품 GitHub 저장소 URL을 받아 고객별 제안서를 만드는 독립형 Node CLI다. 한 실행에서 고객 사이트를 수집하고 제품 저장소를 다시 복제·분석한다. OpenAI Responses API로 근거 추출·관련 코드 선택·제안 기획을 수행한 뒤 표지+본문 3장의 HTML/4쪽 PDF, 상세 모달, 근거·사용량·검토·QA 파일을 `runs/<timestamp>/`에 쓴다. 성공 상태도 `review_required`이며 자체 메일 발송, CRM, 월간 업체 수집, Hermes/JEV 예약, Vercel 게시 기능은 없다. [원본 README](../references/orchard-proposal-harness/README.md), [실행 계약](../references/orchard-proposal-harness/HARNESS.md), [기획 코드](../references/orchard-proposal-harness/src/plan.mjs), [CLI](../references/orchard-proposal-harness/src/cli.mjs)를 참조한다.

기본 제한은 고객 사이트 4쪽(최대 8쪽), 저장소 12MB, OpenAI 호출 180회다. 문서·스키마 약 8만 자를 배치마다 분석하고 필요하면 압축·코드 선택·최종 기획 호출을 더 한다. **180회는 호출 수 제한이지 금액 상한이 아니다.** 원본 [검증 기록](../references/orchard-proposal-harness/VERIFICATION.md)은 당시 StoreManager 분석 입력 93배치를 구성했다고 적지만, 실제 유료 OpenAI 최종 생성의 성공 증거는 아니다.

## 현재 고객확보 파이프라인에서의 위치

[연결 코드](../packages/artifacts/orchard.mjs)는 원본의 사이트/저장소 수집, OpenAI 기획, 렌더, QA를 직접 사용한다. 활성화하면 고객별로 제품 저장소를 다시 분석한다. 다만 [예시 캠페인](../config/campaign.example.json)의 `proposal_harness_enabled`는 `false`다. 실제 설정에서 켜고 승인 제품 저장소 커밋·OpenAI 키·비용 예약을 충족해야 실행된다.

현재 `category-v1`에서는 원본 `orchardPlan`과 근거를 Hermes Review에 전달해 검토하지만, 고객에게 발행하는 6쪽 제안서의 본문은 `member.plan`과 업종별 메시지 카드·시나리오로 별도 생성한다. 즉 **Harness가 찾아낸 고객별 발견이 6쪽 자료의 문구와 도식에 직접 반영되지 않는다.** 원본 4쪽 제안서는 비공개 실행 디렉터리에 보관된다. [배치 렌더 단계](../packages/core/engine.mjs), [고객 자료 렌더러](../packages/artifacts/index.mjs)를 참조한다.

## 인포그래픽 책자에 재사용할 것

공식 사이트·승인 제품 저장소의 고객별 수집, 출처가 있는 사실, 구현 상태 구분, 민감정보 제외, 브라우저/PDF QA는 유용하다. 반면 원본의 `표지+본문 3장` 콘텐츠 스키마와 긴 설명 중심의 렌더러는 사용자가 요청한 직관적인 제품 책자에 맞지 않는다. 다음 구현에서는 검증된 고객별 발견을 `사장님의 업무 순간 → 바뀌는 한 행동 → 확인 가능한 상태`로 압축한 구조화 데이터에 매핑하고, 그 데이터로 인포그래픽과 데모를 함께 생성·검증해야 한다. 가설과 기능 근거가 없는 영역은 해결된 기능으로 그리지 않는다.
