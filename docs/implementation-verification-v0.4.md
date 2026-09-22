# v0.4 월간 조사 구현 검증

2026-09-22, Windows 개발 환경, Node 24.21.0에서 확인했습니다. 실제 업체·모델·메일 API 호출은 수행하지 않았습니다.

## 실행한 검사

| 검사 | 결과 |
|---|---|
| `node scripts/check.mjs` | 모듈 71개 문법·JSON 9개 검사, 테스트 154/154 통과 |
| `npm run test:browser`와 동등한 Node 24 테스트 실행 | Chromium 테스트 4/4 통과 |
| `node scripts/cli.mjs verify-monthly --data-dir runtime/research-v0.4` | 합성 업체 9개, 평가 역할 9회, 업종 가설 역할 4회 |
| 같은 달 재실행 | 수집·모델 역할 추가 실행 0회 |
| 가중치 미리보기 | 모델 추가 실행 0회, 기존 운영 점수 유지 |
| 월간 결과의 주간 배치 연결 | 4개 업체 선정, 점수 버전·업종별 가설 고정 |
| 해당 배치 `service.drain({maxJobs:100})` | 작업 단계 32개 성공, 4개 업체 자료 생성·모의 발송 완료 |

월간 합성 보고서는 [monthly-research.md](../runtime/research-v0.4/reports/monthly-research.md), 항목별 값·근거·가중 기여는 [monthly-research.json](../runtime/research-v0.4/reports/monthly-research.json), 후속 실행 결과는 [weekly-continuation.json](../runtime/research-v0.4/reports/weekly-continuation.json)입니다. 이 로컬 runtime 파일은 Git에 포함하지 않으며 `fixture:research`로 재생성할 수 있습니다. 기본 재생성 경로는 `runtime/research`입니다.

## 주요 동작 증거

- 총점 72/B, 서비스 적합성 1/5인 업체는 후보에서 제외합니다. 34/D·근거 충족 45%인 업체는 추가 조사로 표시합니다.
- 수신거부 업체의 서비스 적합도 점수는 81/A로 유지하지만 주간 연락 대상에서는 제외합니다.
- KST 월 경계에서 새 조사 1개를 만들고, 늦게 마친 이전 월은 최신 운영 포인터를 덮어쓰지 않습니다.
- 재점수 미리보기는 기본 조회나 주간 배치의 점수 버전을 바꾸지 않습니다. 적용 후에도 이미 생성된 배치는 고정됩니다.
- 업종 가설 작성 중 일시정지하면 다음 역할 호출이 시작되지 않습니다. 마지막 역할 직후 정지해도 결과 발행이 중단되고, 재개하면 저장된 결과를 재사용합니다.
- lease 충돌·만료·소유권 교체를 주입해 중복 완료를 거부합니다. 독립 월간 작업도 Mac 배포 대기 대상에 포함됩니다.
- 월간·실행·업체별 비용 예약을 검사하며, 예산 초과는 모델 호출 전에 차단합니다. 불확실한 비용은 예약으로 보존합니다.
- API 페이지/커서, 행 상한, 중간 실패, 인증 환경변수 참조, DNS/리다이렉트/시간 제한을 대체 전송으로 검증했습니다.
- 기본 가설 파일은 7개 업종 × 3개 가설입니다. 합성 업체가 속한 4개 업종은 실제 월간 실행에서 구조화된 문서로 저장했습니다.

## 남은 운영 연결

실제 수집원 API 인증/데이터 품질, 승인된 판매 제품과 목표 고객 규모, 실제 Hermes/JEV 응답 품질, Mac의 launchd/Hermes 예약 실행은 운영 환경에서 확인해야 합니다. 원격 저장소는 [client-acquisition-loop](https://github.com/verydeeeeplearning/client-acquisition-loop)이며 실제 Mac 배포는 수행하지 않았습니다.

DB 검증은 실제 SQL을 실행하는 PGlite를 사용했습니다. 여러 PostgreSQL 네트워크 세션의 동시성·장애 주입을 입증한 것은 아닙니다. 부분 수집·실패 수집은 표시한 상태로 그 달에 재사용하며, 같은 달의 강제 재수집 운영 기능은 포함하지 않았습니다. 운영 연결 방법과 파라미터는 [월간 조사 설명서](monthly-research-v0.4.md)에 있습니다.
