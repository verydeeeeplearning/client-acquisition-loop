# 구현 검증 기록 — 2026-09-22

설계 v0.2의 첫 실행 버전을 Windows x64, Node 24.21.0에서 확인했습니다. 로컬 미리보기는 fixture 모드이며 실제 고객·제품·연락 권한을 사용하지 않습니다.

| 검증 | 결과 |
|---|---|
| `node scripts/check.mjs` | 모듈 50개 문법, JSON 6개, 테스트 87개 통과 |
| `node --test --test-concurrency=1 tests/browser/*.test.mjs` | 실제 Chromium 통합 테스트 2개 통과 |
| `node scripts/build.mjs` | native ESM entry 및 릴리스 계약 검사 통과 |
| `node scripts/cli.mjs fixture` | 가상 원본 6개 → 본사 5개 → 적격 2개, 자료 2세트, 모의 접수 2건 |
| 반복 실행 | 동일 주차 배치 재사용, 회신 이벤트 중복 제거, 회신·수신거부 후 후속 차단 |
| 자료 | 요약 PDF 3장·카탈로그 PDF 10장, 한국어 글꼴, 공통 PDF 바이트 재사용, 고객별/공통 데모 링크 |
| 화면 | 데스크톱·모바일, 데모 실행·초기화, 실제 폼 중지·재개·수신거부, 이벤트 저장·상관관계 |
| 원본 보존 | Orchard Harness ZIP의 파일 19개와 reference 파일 SHA-256 일치 |

DB 테스트는 실제 PGlite에서 SQL과 트랜잭션을 실행합니다. 별도 PostgreSQL 네트워크 세션 사이의 경쟁 조건을 실제 운영 DB에서 시험했다는 의미는 아닙니다. 공급자 테스트는 HTTP/프로세스 transport를 주입하며 실제 과금 API와 메일을 호출하지 않았습니다.

독립 검토와 통합 테스트에서 발견한 캠페인 간 작업 혼입, 조사 단계의 오래된 연락 권한 복원, dry_run 자료 공개, 연락 기한 기준, 수신함 대조 범위, 운영 폼 Origin 오류, Mac 환경변수 전달, 배포 중 실행 명령 대기, 최초 준비 실패 복구를 수정하고 관련 회귀 검사를 통과했습니다.

현재 기준 샘플 화면은 `runtime/qa/dashboard.png`, `runtime/qa/demo.png`, 전체 실행 결과는 `runtime/dev/fixture-report.json`입니다. 이 파일들은 Git에서 제외됩니다. 기존 개발 도중 생성한 fixture는 삭제하지 않고 runtime 아래 별도 디렉터리에 보존했습니다.

## 대상 환경에서 남은 검증

실제 승인 제품·업종 팩·자료와 연락 정책, managed PostgreSQL, private 저장소, Hermes 프로필, JEV/Resend 계정, Vercel 프로젝트가 필요합니다. Mac mini 설치·launchd PID/SHA 확인·로그인 후 재기동·네트워크 단절·실제 rollback, 운영 DB 잠금, 실제 송수신·웹훅·수신함 대조를 확인한 후 예약을 활성화합니다.

이번 구현은 fitness/PT 데모를 포함한 실행 가능한 첫 경로입니다. 다른 업종 템플릿, Instagram 전송, 운영 알림·보존 기간별 삭제, 모델 청구액 자동 대사는 후속 작업입니다. 개선 엔진은 제한된 색상 후보를 실험하며, 기본 예시처럼 사전 실험 정책이 없으면 현행 자료를 유지합니다.

실제 배포·발송, Git push, Mac 서비스·예약 등록은 이 작업에서 수행하지 않았습니다.
