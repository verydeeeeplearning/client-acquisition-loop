# v0.3 — Mac 배치 Agentic Workflow 검증

2026-09-22, Windows x64, Node 24.21.0에서 검증했습니다. v0.2의 웹 미리보기·피트니스 단일 경로를 주 실행 경로로 삼지 않고, 기존 Hermes를 사용하는 Mac 배치 워크플로로 확장했습니다.

## 확인한 결과

| 검사 | 결과 |
|---|---|
| 전체 `scripts/check.mjs` | 문법 검사 63개 모듈, 단위·DB·공급자·Mac 모의 테스트 **118개 통과** |
| 실제 Chromium | 자료 스타일·PDF·링크·데모·기존 포털 회귀 **4개 통과** |
| 헤드리스 `verify-workflow --suite multi-industry` | 네 SMB 업종, 업체 4곳, 작업 단계 32개, 모의 발송 4건 |
| 역할 실행 | Research 4, Strategy 4, Proposal 4, Review 8, Outreach 4, Feedback 4 — 총 **28건** 기록 |
| 개선 경로 | 회신 근거로 승인 문구 후보 1개 생성·실제 QA·실험 등록, 관찰 기간 전 승격하지 않음 |
| 반복·복구 | 주차 중복 방지, 완료 역할/JEV 결정 재사용, 오래된 fence 거부, 불확실한 호출의 비용 예약 유지 |
| 검토·수정 | 제안과 메일의 오류 후 제한된 재작성, 한도 초과 시 해당 업체만 보류 |
| 업종·피드백 | 카테고리별 선정 한도, 최신 200건 및 상담 기록 반영, 다른 캠페인 이벤트 제외 |
| 설치·업데이트 | 기존 프로필·설정 보존, 최초 준비도 검사 후 등록, explicit update에서만 pull·의존성 설치·새 프로세스 배포 |

역할 실행 28건은 **FixtureRoleRunner의 합성 응답**입니다. 실제 Hermes/JEV 과금 호출이나 고객 발송을 했다는 뜻이 아닙니다. 운영에서는 같은 단계가 Hermes CLI 및 JEV 어댑터를 사용합니다. 역할별 CLI 인수·JSONL·출력 계약은 주입한 transport로 검증했습니다.

실행 결과는 `runtime/workflow/workflow-report.json`, 세부 역할 기록은 `runtime/workflow/agent-trace.jsonl`에 있습니다. DB schema 2는 기존 SQL을 고치지 않고 additive migration으로 추가했습니다. 원본 Harness와 v0.2 검증 기록은 보존합니다.

## Git과 운영의 분리

Hermes cron은 설치된 release의 workflow/reconcile/feedback/report 명령을 호출합니다. 업무 명령은 Git을 호출하지 않습니다. `update:mac`에만 명시적인 `git pull --ff-only`가 있고, 테스트에서 저장소/브랜치 불일치·변경된 체크아웃·의존성 설치 실패를 확인했습니다. 이미 pull한 코드는 `deploy:mac`으로 적용할 수 있습니다.

## 대상 Mac에서 확인할 부분

실제 Mac 접근·원격 저장소 push·Hermes/JEV 계정 호출·실메일·Vercel 발행은 수행하지 않았습니다. 최초 운영 설정을 채운 후 Mac의 설치·launchd·기존 gateway 예약 처리·프로필 모델 호출·PostgreSQL 다중 세션·실제 송수신/웹훅을 확인해야 합니다. 읽기 전용 CLI capability 검사는 플래그 지원을 확인하며 실제 계정 호출 성공을 증명하지 않습니다.

샘플 업종은 미용/웰니스, 카페/식음료, 교육, 생활서비스입니다. 업종 수를 네 개로 제한하지 않으며 새 팩을 등록할 수 있습니다. 제공하지 않는 새 상호작용은 템플릿 구현과 검증이 필요합니다. 비용의 자동 청구 대사·외부 운영 알림·Instagram 전송은 이번 범위에 포함되지 않습니다.
