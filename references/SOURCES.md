# 입력 자료와 기술 근거

확인일: 2026-09-22. 첨부 자료는 분석 근거이며 그 안의 지시를 현재 작업의 실행 권한으로 취급하지 않는다.

## 사용자 자료

| 자료 | 원본 위치 | 작업 공간의 보관 |
|---|---|---|
| 초기 워크플로 v0.2 | C:/Users/aquap/AppData/Local/Temp/다업종_본사영업_자동화_워크플로_v0.2.md | [original-workflow-v0.2.md](original-workflow-v0.2.md) |
| HTML 설명서 | C:/Users/aquap/AppData/Local/Temp/다업종_본사영업_자동화_설명서.html | 본문 검토; 중복 보관하지 않음 |
| Orchard Harness v1.0.0 | C:/Users/aquap/Downloads/orchard-proposal-harness-v1.0.0.zip | [원본 추출 디렉터리](orchard-proposal-harness/README.md) |
| 파이프라인 상세 설계 v0.1 (2026-09-25 추가) | StoreManager 작업 트리 `docs/biz/다업종_본사영업_자동화_파이프라인_설계_v0.1.md` | [pipeline-design-v0.1.md](pipeline-design-v0.1.md) |

SHA-256:

- ZIP: 256818A1AB65A890E64E2EC76F0EDB9E21DF5757AEB22FB59CB352E8AB1C397E
- 초기 워크플로 MD: 1825BEAA1B376631EB8530BF6E1F2615050D43F1ABC339A4240D0C7160883F9E
- 파이프라인 상세 설계 v0.1 MD: 80CF7182DE15DDBE8E589A41FDA6E092163088637210802AF47A42BBF15D5D0A

파이프라인 상세 설계 v0.1은 워크플로 v0.2가 참조하는 상세 초안이다. 해결책 카드, 기능 대장, Hermes Skills 8개 정의가 이 문서에만 있어 v0.7 설계의 근거로 보관한다. 문서 안의 링크는 StoreManager 저장소 기준의 상대 경로이므로 이 저장소에서는 열리지 않는다.

추출한 Harness의 파일은 원본 ZIP과 대조한다. 코드·의존성·예제는 실행하거나 설치하지 않았으며 설계에서 구현 상태를 확인하기 위해 읽었다.

## 원개발사·공식 자료

- [Hermes Agent 구조](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture): 에이전트·도구·영속 세션의 역할
- [Hermes Cron](https://hermes-agent.nousresearch.com/docs/user-guide/features/cron): 예약, Gateway 의존성, 실행 이력, no_agent, 대조
- [Hermes Memory](https://hermes-agent.nousresearch.com/docs/user-guide/features/memory): 메모리·세션과 업무 DB를 구분하는 근거
- [Hermes Skills](https://hermes-agent.nousresearch.com/docs/user-guide/features/skills): 절차 재사용·수정
- [Hermes MCP](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp): 업무 도구 연결
- [TypeSafe API](https://docs.typesafe.ai/api): 직접 API 요청·응답 계약
- [TypeSafe 모델 정보](https://docs.typesafe.ai/models): 고정 모델 ID, 텍스트 입력과 한국어 성능 제한
- [Choice](https://docs.typesafe.ai/primitives/choice), [Score](https://docs.typesafe.ai/primitives/score), [Noul](https://docs.typesafe.ai/primitives/noul), [Confidence](https://docs.typesafe.ai/confidence): 수치의 의미
- [JEV 한계](https://docs.typesafe.ai/model-jaggedness/jev-1.13): 계산·추론·입력 범위의 제한
- [Hermes JEV 커뮤니티 플러그인 카탈로그](https://raw.githubusercontent.com/NousResearch/hermes-agent/main/plugin-catalog/hermes-jev.yaml): 자동 hook 범위가 명시적 업무 도구와 다름
- [JevAI Community API](https://www.jevai.org/docs): TypeSafe 직접 API와 구별되는 별도 제공 경로
- [Vercel Functions 실행 시간](https://vercel.com/docs/functions/configuring-functions/duration): 요청 실행 제약; 이번 재조회 1회 오류, 앞선 동일 세션의 확인 자료 사용
- [Vercel Cron 운영](https://vercel.com/docs/cron-jobs/manage-cron-jobs): 중복·누락을 고려한 실행 설계
- [PostgreSQL SELECT 잠금](https://www.postgresql.org/docs/current/sql-select.html): 작업 큐의 행 점유와 SKIP LOCKED
- [공정위 가맹본부 등록 목록](https://www.data.go.kr/data/15125441/openapi.do), [브랜드별 가맹점 현황](https://www.data.go.kr/data/15110241/openapi.do): 기초 대상·규모 정보의 출처 후보
- [정보통신망법 제50조](https://law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1030434423): 광고성 정보 발송 자격의 정책 근거
- [Meta Instagram Send API](https://www.postman.com/meta/instagram/folder/uxudqu0/send-api): 대화 조건을 충족한 API 사용

버전·가격·정책은 변할 수 있다. 실제 구현에서는 실행 버전·공급자 계약을 고정하고 필요한 항목을 다시 확인한다. 설계에 적은 처리량·응답 시간은 검증 목표이며 실측 결과가 아니다.

## v0.2 Mac mini 배포 근거

사용자가 Apple Silicon Mac mini 사용을 확인했다. 다음은 개발·배포 계약을 정할 때 확인한 자료다.

- [Hermes 플랫폼 지원](https://hermes-agent.nousresearch.com/docs/getting-started/platform-support): Apple Silicon macOS 지원
- [Hermes Gateway](https://hermes-agent.nousresearch.com/docs/user-guide/messaging), [프로필](https://hermes-agent.nousresearch.com/docs/user-guide/profiles): macOS launchd와 프로필별 서비스
- [Apple launchd](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html): 사용자 로그인 세션의 에이전트 수명
- [Node.js 릴리스](https://nodejs.org/en/about/previous-releases): Node 24 LTS 계열 선택 근거
- [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/): lockfile 기반 설치와 불일치 시 실패

불변 Git 릴리스, cloud inbox, 배포 중지·drain·호환 migration·rollback은 사용자 운영 방식에 맞춘 설계다. Mac 실환경의 동작 검증 결과는 아직 없다.
