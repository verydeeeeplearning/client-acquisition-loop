# 제품 상세 자료의 근거

기준 커밋은 `2fb2894e37c73446129f5a00a3304fd9831323e3`이다. 아래 제품 경로의 루트는 `runtime/content-ideation-storemanager/`다. 이 사본은 Git 추적 대상이 아니며 원본은 기능 대장에 지정된 StoreManager 저장소다.

## 주장과 근거

| ID | 본문 주장 | 제품 소스·검증 근거 |
|---|---|---|
| F01 | 운영 신호의 규칙 기반 우선순위 | `src/infrastructure/api/manager.py::_briefing_order`, `test/integration/test_briefing_projection_pg.py` |
| APR | 제안 채택과 실행 승인·완료 구분 | `src/infrastructure/api/main.py::_approval_decision`, `test/integration/test_product_approval_bridge.py` |
| AST | 매장 숫자 계산·읽기 전용 질문 | `src/application/use_cases/answer_store_query.py`, `test/security/test_assistant_scope.py` |
| F02 | 점검·사진 기록과 사람 판정 | `src/infrastructure/api/operations.py::judge_manual_check`, `test/integration/test_manual_check_judgment_pg.py` |
| HQ | 기준 작성·검토·배포, 수신과 수행 구분 | `src/infrastructure/api/operation_standards.py`, `declaration_inbox.py`, `test/security/test_declaration_distribution_authority.py` |
| F03 | 규칙 기반 근무 초안·미충족 자리 | `src/application/use_cases/generate_schedule.py`, `test/integration/test_schedule_api_pg.py` |
| F04 | 출퇴근·정정·근태 검토 | `src/infrastructure/api/operations.py`, `test/integration/test_employee_operations_api_pg.py` |
| TSK | 담당·기한 배정과 완료 상태 | `src/infrastructure/api/operations.py::create_staff_task`, `update_staff_task`, 위 직원 운영 테스트 |
| F05 | 직접원가 기준 마진·같은 사업자 매장 중앙값 | `src/infrastructure/api/finance.py::margins`, `_baseline_from`, `test/integration/test_margin_peer_baseline_pg.py` |
| F06 | 공고 매칭과 준비, 운영자 직접 신청 | `src/infrastructure/api/grants.py`, `test/security/test_no_auto_submit.py` |
| F07 | 재고와 발주안·CSV, 외부 주문 없음 | `src/infrastructure/api/internal_operations.py::create_order_recommendation`, `test/integration/test_f07_inventory_proposal_api_pg.py` |
| F08 | 문의·사실 확인·초안 저장·처리 기록 | `src/infrastructure/api/customer_cases.py`, `test/integration/test_customer_case_api_pg.py` |
| F09 | 사고·고장 접수·확인·조치·종결 | `src/infrastructure/api/incidents.py`, `test/security/test_incident_forbidden_actions.py` |
| F10 | 캠페인 발송안, 직접 외부 발송 없음 | `src/infrastructure/api/growth.py`, `test/security/test_campaign_direct_dispatch_forbidden.py` |
| ONB | 매장 등록·직원 초대, 링크 직접 전달 | `src/infrastructure/api/onboarding.py`, `invitations.py`, `test/integration/test_staff_invitations_pg.py` |
| SUP | 역할별 문의, 승인 범위 JSON 자료 반환 | `src/infrastructure/api/governance.py`, `src/infrastructure/governance/return_artifact.py`, `test/integration/test_governance_return_artifact_pg.py` |

본문 원본은 `fixtures/booklet/product-detail/content.json`이며 기능 ID와 수록 쪽을 가진다. `screens.json`은 캡처의 경로·역할·범위·데이터 출처·시점·해시를 기록한다. 화면은 원본 React UI에 가상 upstream 응답을 공급한 결과다. 실제 백엔드 계산·승인·외부 연동의 종단 검증이 아니다.

## Agentic 근거와 한계

- 제품 기획서 3.3장과 Agentic 상세 기획 5.6장의 감지·목표·계획·승인·실행·모니터링·피드백이 전체 설계의 근거다.
- `improve_scheduling.py`, `improve_matching.py`는 직접 변경 없이 개선 제안 콜백을 호출한다.
- `test/harness/test_declared_surface_has_a_runtime_path.py`는 두 개선 함수와 `detect_repeat_miss`의 자동 소비자·배치 학습 주기가 미연결임을 명시한다.
- 평가 런타임 자체가 전혀 없는 것은 아니다. `src/infrastructure/api/eval_promotion.py`, `runtime/canary.py`, `evaluation/runtime_eval.py`와 `test/integration/test_runtime_trajectory_eval_canary_pg.py`가 있다.
- 전체 업무의 자동 개선 완성, 모델 자동 재학습, 무승인 정책·권한 변경, 성과 수치를 주장하지 않는다.

## 사전 평가 반영

근거 검토 에이전트 `product_claim_review`는 2026-09-28 정적 검토 후 NEEDS REPAIR를 제시했다. 자동 개선 로직의 미연결, 승인함의 두 종류, JSON 반환 범위의 세 지적을 콘텐츠 원본에 반영했다. 제품 테스트를 이 작업에서 실행했다는 뜻은 아니다.

## 시각 참조

`growth-transformers-playbook-r.pdf` 5쪽의 논지·근거·비교표 계층과 `ai-dossier-r.pdf` 6쪽의 중심 개념·영역 연결 도식을 확인했다. 시장 수치·사례·그림은 복제하지 않았다. 참조 캡처는 `tmp/product-detail/reference/`에 있으며 디자인 선택은 `artifact_specs.md`, `diagram-style.md`에 기록한다.
