# 로컬 개발 → Git → Mac mini 운영 — 배포 설계 v0.2

작성일: 2026-09-22 · 대상: 사용자가 확인한 Apple Silicon Mac mini · 상태: 구현 전 설계

## 1. 확정한 운영 형태

**로컬 PC에서 개발·검증한 코드를 Git에 push하고, Hermes가 동작하는 Mac mini에서 pull한 뒤 배포 명령 한 번으로 같은 버전을 운영한다.**

Git은 코드 전달 수단이다. pull 자체가 의존성 설치·DB 변경·서비스 재시작·실운영 전환을 수행하지는 않는다. 이 작업을 검증 가능한 배포 명령으로 묶는다. 최초 한 번의 호스트 설정 후에는 같은 절차를 반복한다.

현재 작업 환경인 Windows에서 개발할 수 있도록 업무 코드는 Node.js로 이식 가능하게 작성한다. 운영 작업자는 macOS/arm64에서 검증한다. Hermes는 별도 설치된 런타임이며 이 프로젝트의 node_modules 또는 Python 가상환경에 함께 복제하지 않는다. Apple Silicon macOS는 확인 당시 Hermes의 공식 지원 대상이다. [S1]

```mermaid
flowchart LR
    DEV["로컬 PC<br/>개발·fixture·테스트"] -->|push| G["Git 원격 저장소"]
    G -->|pull| SRC["Mac mini<br/>소스 체크아웃"]
    SRC -->|배포 명령| REL["검증된 불변 코드 릴리스"]
    REL --> RUN["launchd<br/>Hermes + 작업 서비스"]
    RUN -->|외부로 연결| DB[("관리형 PostgreSQL")]
    RUN --> OBJ["객체 저장소"]
    WEB["Vercel<br/>고객 페이지·Webhook"] --> DB
    WEB --> OBJ
```

## 2. 어디서 무엇을 실행하는가

| 위치 | 실행·보관 | 개발 PC가 꺼졌을 때 |
|---|---|---|
| 로컬 개발 PC | 소스 수정, fixture·테스트, Git commit·push | 운영에 영향 없음 |
| Mac mini | Hermes 예약, Node worker, JEV·주 모델 API 호출, 수집·PDF·데모 설정 제작 | 독립적으로 계속 동작 |
| Vercel | 고객 자료·데모, 운영 화면, 발송사 Webhook, 수신거부 처리 | 계속 동작 |
| 관리형 PostgreSQL | 고객·배치·작업·발송·회신·비용·배포 상태의 정본 | 계속 동작 |
| 객체 저장소 | 외부 전달 자료와 비공개 근거의 버전 파일 | 계속 동작 |

운영 DB를 Mac 내부에 두고 Vercel에서 집의 Mac으로 접속하는 구조를 기본으로 하지 않는다. Mac의 전원·인터넷 상태와 무관하게 외부 회신을 받아야 하기 때문이다. 개발용 DB는 로컬 또는 별도 테스트 인스턴스이며 운영 DB와 자격증명을 공유하지 않는다.

Mac은 DB·API로 나가는 연결만 사용한다. Vercel Webhook이 Mac의 localhost나 사설 IP를 호출하지 않는다. 포트포워딩·공개 터널·고정 공인 IP는 기본 요구사항이 아니다.

운영 화면의 명령도 Vercel에서 인증·검증해 DB의 durable command로 기록하고 Mac이 가져간다. Mac 내부 CLI의 직접 명령과 같은 권한·멱등·업무 계약을 사용하며, 같은 명령의 결과는 request_id로 조회한다.

## 3. Git에 넣는 것과 Mac에 남기는 것

| Git으로 배포 | Mac 또는 관리형 저장소에 별도 보관 |
|---|---|
| 업무 소스, CLI, 렌더러, 템플릿, 테스트 | API 키, DB 비밀번호, Git·Vercel 인증 |
| package.json·package-lock.json, 런타임 버전 명세 | Mac에서 설치한 node_modules·브라우저·가상환경 |
| DB migration, 인터페이스 스키마 | 운영 DB와 백업, 실제 고객·회신 |
| Hermes 스킬·명령 래퍼의 원본과 예약 명세 | Hermes 프로필의 비밀값·메모리·세션·예약 ID |
| launchd 템플릿, 설치·업데이트·점검 도구 | 실제 설치한 서비스 파일·호스트별 절대 경로 |
| 비밀값이 없는 설정 예시와 릴리스 호환성 명세 | 운영 설정, 생성 파일, 로그, 배포 이력 |

이번 변경에서 루트 .gitignore와 .gitattributes를 추가했다. 비밀값·생성물·플랫폼 의존 파일은 제외하고 소스 줄바꿈은 LF로 맞춘다. references 스냅샷은 Git 줄바꿈 변환도 제외한다. 이미 Git에 추가된 비밀값을 .gitignore가 제거해 주는 것은 아니므로 최초 push 전 추적 대상 검사를 구현한다.

### Mac의 경로 예시

```text
~/Projects/client-acquisition-loop/                  Git 소스 체크아웃
~/Library/Application Support/ClientAcquisitionLoop/
  config/host.production.json                       호스트 설정
  config/campaign.production.json                   검증된 운영 캠페인 설정
  secrets/runtime.env                               키·접속 정보, 제한된 파일 권한
  staging/<git-sha>-<deployment-id>/                  고유 후보 설치·검증 경로
  releases/<git-sha>/                                해당 커밋의 코드·설치·빌드 결과
  current                                           활성 릴리스를 가리키는 포인터
  state/                                            배포 이력·로컬 실행 보조 상태
  logs/                                             구성 요소별 운영 로그
  tmp/                                              생성 중인 임시 파일
```

홈 경로는 실제 Mac 사용자 기준으로 해석한다. repo 안에 Windows의 사용자명·드라이브·절대 경로를 하드코딩하지 않는다. 경로를 문자열로 이어 셸에 넣는 방식 대신 Node 경로 API와 인자 배열을 사용한다.

Hermes 프로필의 실제 home은 설치 시 공식 CLI에서 확인하고 따로 기록한다. 기본적으로 client-acquisition 프로필을 사용하되 기존 설정을 발견하면 이름만 보고 초기화하지 않는다.

## 4. 같은 코드가 다른 OS에서 동작하는 조건

- Node 24 LTS 계열을 기준으로 잡되 최초 구현에서 정확한 Node·npm 버전을 고정한다. null 버전의 예시는 실운영 준비 완료로 인정하지 않는다. [S2]
- 의존성은 lockfile을 Git에 넣고 Mac에서 npm ci로 설치한다. 이 명령은 lockfile과 package.json이 다르면 실패하도록 설계되어 있다. 실행 중인 릴리스의 node_modules에서 실행하지 않고 새 릴리스 디렉터리에서 수행한다. [S3]
- Playwright와 해당 브라우저, 필요한 네이티브 모듈은 Mac에서 설치한다. Windows의 node_modules나 실행 파일을 복사하지 않는다.
- 업무 CLI는 Windows와 macOS에서 같은 인자·출력 계약을 사용한다. macOS 서비스 등록처럼 OS에 의존하는 부분만 어댑터로 둔다.
- 한국어 폰트와 템플릿 자산의 버전을 명시한다. 시스템 기본 폰트 차이에 의존하지 않고 최종 PDF·넘침·링크는 Mac에서 검사한다. OS가 다른 PDF의 바이트 해시가 같다는 것은 합격 기준이 아니다.
- 모델·도구·브라우저 실행 경로는 launchd가 읽는 명시적 설정에 둔다. 터미널에서만 설정된 PATH·셸 초기화 파일에 의존하지 않는다.
- Mac의 호스트 설정·비밀값은 새 코드 배포 시 보존한다. 새 설정 스키마가 필요하면 명시적 변환·검증을 수행하며 live 플래그·예산·중지 상태를 예시 파일로 덮어쓰지 않는다.

## 5. Hermes와 작업 서비스의 상시 실행

Hermes는 공식 프로필 Gateway 서비스를 사용하고 worker는 별도 launchd 서비스로 등록한다. 동일 프로필을 Hermes Desktop과 별도 서비스가 동시에 소유하지 않도록 최초 설정에서 현재 프로세스·서비스 소유자를 확인한다. Hermes 문서는 macOS의 launchd 서비스 설치와 프로필별 서비스 이름을 설명한다. [S4][S5]

v0.2의 기본 운영은 **전용 운영 사용자 로그인 세션의 서비스**이다. launchd의 사용자 에이전트는 로그인 시 시작하고 로그아웃 시 종료되므로, 부팅 직후 로그인 전에도 자동 실행된다고 보장하지 않는다. 화면 잠금과 사용자 로그아웃도 구분한다. 로그인 전 무인 시작이 필요하면 별도 부팅 서비스 설계·검증이 필요하다. [S6]

Hermes 예약은 짧은 시작·대조 명령을 호출하고, 긴 수집·모델 호출·PDF 작업은 독립 worker가 처리한다. Linux systemd의 작업 생존 기능을 Mac에도 있다고 가정하지 않는다. Mac에서의 복구 근거는 업무 DB의 단계 결과·lease·outbox이다. [S7]

서비스 launcher는 시작할 때 current를 한 번 해석해 **실제 불변 릴리스 경로**에서 프로세스를 실행한다. 실행 중인 프로세스가 파일을 읽을 때마다 변경될 수 있는 current 경로를 다시 따라가게 하지 않는다.

Hermes의 관리 대상 스킬·래퍼·예약 명세는 Git에 두고 등록본은 프로필에 설치한다. Cron의 안정된 namespace와 저장된 ID로 이 프로젝트가 소유한 작업만 갱신한다. 배포 때마다 같은 예약을 새로 만들거나 사용자의 다른 Hermes 작업을 삭제하지 않는다.

Hermes 런타임은 애플리케이션 배포와 함께 자동 업데이트하지 않는다. 호환 버전 검증·갱신은 별도 변경으로 다룬다.

## 6. 사용자에게 제공할 명령 계약

아래 프로젝트 명령은 **구현 예정**이며 현재 실행 가능한 package.json 스크립트가 아니다.

| 시점 | 예정 명령 | 수행할 일 |
|---|---|---|
| 로컬 최초 준비 | npm ci / npm run dev:setup | 개발 의존성, fixture·테스트 설정 |
| 로컬 검증 | npm run check | 타입·계약·테스트·빌드·추적 파일 점검 |
| Mac 최초 준비 | npm run setup:mac | arm64·버전·경로 검사, 호스트 설정, 서비스·Hermes 도구 등록 |
| Mac 업데이트 | git pull --ff-only 후 npm run deploy:mac | 커밋 고정 → 설치·빌드·검증 → 작업 정리 → 호환 전환 |
| Mac 상태 | npm run status:mac | 코드 SHA·Hermes·worker·DB·예약·수신·예외 상태 |
| 이전 코드 복귀 | npm run rollback:mac -- <release-id> | 호환하는 이전 코드·웹 조합으로 복귀, 운영 기록 유지 |

Git의 배포 브랜치는 실제 저장소를 연결할 때 정하고 Mac에서 추적 브랜치로 연결한다. 태그는 검증한 커밋을 식별하는 보조 수단이다. Mac의 변경된 추적 파일을 자동 stash·reset·덮어쓰기하지 않고 pull·배포를 중단하여 수정 사항을 보고한다. 배포 스냅샷은 해당 커밋에 포함된 파일만 사용하며 미추적 로컬 파일은 포함하지 않는다. 운영 Mac에서 업무 코드를 직접 수정·commit하는 흐름은 기본으로 두지 않는다.

deploy 명령 자체는 현재 서비스의 구현에 기대지 않는 작은 독립 배포 도구로 둔다. 새 후보 코드의 설치·검증이 실패해도 기존 current와 서비스는 유지된다.

## 7. 평상시 업데이트 절차

1. **로컬 검증·push:** 같은 fixture와 계약 테스트를 통과한 커밋을 전달한다. 개발 자격증명은 테스트 환경만 가리킨다.
2. **Mac pull·대상 고정:** 변경 없는 소스 체크아웃에서 fast-forward로 받는다. 배포 시작 시 커밋 SHA를 고정하며 이후 원격 변경을 따라 움직이지 않는다.
3. **후보 준비:** 먼저 미완료 deployment가 있으면 아래 복구 계약으로 대조한다. 이미 확정된 같은 SHA의 릴리스는 manifest·파일 해시·플랫폼·런타임을 검증해 재사용하며 npm ci·빌드로 수정하지 않는다. 새 후보는 staging/<sha>-<deployment-id>에서 설치·빌드·브라우저·폰트·fixture 검사를 하고, SHA별 확정 잠금 아래 releases/<sha>로 원자 확정한다. 다른 후보가 먼저 확정했으면 그것을 검증해 재사용한다. 검증 실패한 기존 경로를 덮어쓰지 않는다. 브라우저도 릴리스별 경로로 설치해 다른 버전 설치가 rollback용 브라우저를 제거하지 않게 한다.
4. **배포 잠금:** Mac의 프로세스 소유 로컬 배포 잠금과 DB의 deployment lease·generation을 확보한다. 이전·후보 조합과 기존 운영 중지 상태를 기록하고 이 배포가 소유하는 일시 중지 토큰으로 신규 배치·작업 점유·발송 시작을 막는다. 수신·수신거부는 계속 기록한다.
5. **drain:** 진행 중인 단계가 체크포인트에 도달하도록 기다린다. 기본 15분 내 안전한 경계에 도달하지 못하면 활성화를 취소하고 배포 소유 중지만 해제한다. 이미 기록된 send_unknown을 억지로 accepted나 failed로 바꾸지 않는다.
6. **호환·migration:** 남은 job 계약·단계 구현 버전과 outbox·Webhook 계약을 후보가 지원하는지 확인한다. 지원하지 않으면 기존 버전을 유지한다. 호환 가능한 추가형 migration만 먼저 적용하고 변경 이력을 기록한다.
7. **웹 조합 준비:** 웹 코드가 변경됐다면 이전 worker도 지원하는 Vercel 버전을 먼저 준비·검증한다. Webhook 수신은 계속돼야 한다.
8. **worker 전환:** switching_worker 의도를 먼저 저장한다. 플랫폼 어댑터가 이 프로젝트 worker의 launchd 등록·감독을 명시적으로 중지하여 KeepAlive가 구 프로세스를 되살리지 못하게 하고, 구 PID·시작 식별자의 종료를 확인한다. current를 후보로 원자 전환한 뒤 서비스 등록·시작을 명시적으로 수행한다. 새 PID가 실제 불변 경로와 기대 SHA·계약 버전을 보고해야 전환 완료로 인정한다. 다른 Hermes 프로필과 서비스는 건드리지 않는다.
9. **Hermes 등록 동기화:** 소유한 스킬·래퍼·예약을 멱등 갱신한다. 전체 Hermes 프로필을 덮어쓰거나 다른 프로젝트를 재시작하지 않는다.
10. **health·대조·재개:** 수신 누락·기존 미확정 전송을 대조하고 readiness를 확인한다. 배포 전부터 있던 운영자 중지는 보존하고 이 배포의 중지만 해제한다. 운영 이력에 활성 코드·웹·스키마 조합을 기록한다.

drain 시간 초과 때는 진행 중인 기존 프로세스를 강제 종료하지 않고 기존 버전 운영을 유지한다. 장애 복구가 필요해 강제 종료한 경우에는 별도 incident로 처리하며 공급자 호출 의도가 기록된 미확정 건은 send_unknown 규칙을 적용한다.

### 배포 명령 자체의 중단·재부팅 복구

deployment는 preparing → prepared → quiescing → drained → schema_ready → web_ready → switching_worker → verified → completed의 진행 상태를 영속 저장한다. 각 외부 효과의 의도와 관측 결과, 소유자·lease·generation, 이전·후보 worker와 Vercel 조합, migration 목록, current 관측값, 이 배포가 소유한 중지 토큰을 포함한다.

재실행 또는 Hermes의 reconcile은 새 배포를 시작하기 전에 미완료 deployment를 대조한다. 소유자가 살아 있고 lease가 유효하면 중복 실행하지 않는다. 소유자가 사라진 경우에만 새 generation으로 인계하며, DB lease 만료만으로 살아 있는 Mac 배포 프로세스의 로컬 잠금을 무시하지 않는다.

복구는 DB 기록과 실제 current·launchd 등록·PID/SHA·migration·Vercel 상태를 비교한다. 완료가 입증된 단계는 반복하지 않고, 검증된 후보로 마무리하거나 이전 호환 조합으로 복귀한다. 부분 적용 또는 외부 상태가 불명확하면 배포 중지를 유지하고 incident로 남긴다. 토큰을 시간 만료만으로 제거하지 않는다.

재부팅 후 launchd가 worker를 시작해도 미완료 deployment가 있으면 health 상태만 보고하고 작업 점유·발송을 시작하지 않는다. 기존 reconcile 경로 또는 deploy 명령의 복구 진입점이 안전한 조합을 확정한 뒤 이 배포가 소유한 중지만 해제한다. 배포 실패 때문에 운영자의 별도 중지가 풀리는 경로는 없다.

배포 복구 진입점은 정지된 일반 worker 큐에 작업을 넣어 기다리지 않는다. Hermes의 짧은 래퍼가 호스트 배포 CLI를 직접 호출해 DB·서비스를 대조하도록 한다. 이 관리 명령은 배포 소유자의 유효 lease를 존중하며, 업무 발송 중지 상태에서도 실행할 수 있다.

## 8. 세 종류의 버전과 진행 중 작업

| 버전 | 변경 시점 | 고정·호환 규칙 |
|---|---|---|
| 애플리케이션 코드 | Git 배포 | commit SHA와 런타임·의존성·migration·API 계약을 기록 |
| Hermes 런타임 | 별도 도구 업데이트 | 확인된 호환 버전, 프로필·예약 상태 보존 |
| 상품·자료·질문 | 제품 확정 또는 자동 개선 승격 | 배치·pack에 불변 ID로 고정; 코드를 pull했다고 변경되지 않음 |

애플리케이션 release manifest는 git_sha, Node·npm·Hermes 버전, 지원 job_contract_versions, 지원 stage_implementation_versions, DB 스키마 범위, Webhook/API 범위, 템플릿 범위, Vercel deployment_id, 검증 기록을 가진다.

새 worker는 기존 job의 입력 해시·implementation_version을 새 값으로 조용히 고치지 않는다. 명시적으로 지원하는 버전의 handler로 이어가며, 지원할 수 없는 대기·재시도·보류 작업이 있으면 활성화를 보류한다. 오래된 작업을 포기하거나 새 revision으로 다시 만드는 행위는 별도 감사되는 업무 명령이다.

기존 발송·후속은 불변 payload·자료 링크를 사용한다. 웹·DB 변경은 그 payload와 공급자 대조 계약을 계속 지원해야 한다. ‘새 코드가 켜졌다’는 이유로 옛 메일을 새 템플릿으로 바꾸지 않는다.

## 9. Vercel 배포와 Mac 배포의 순서

같은 Git push로 Vercel production이 먼저 바뀌어 Mac의 이전 worker와 충돌하지 않도록 한다. Git push의 자동 배포는 preview 검증으로 사용하고, production 승격은 위 배포 계약에 맞춰 조정한다. 실제 Vercel 프로젝트의 Git 설정과 배포 권한은 구현 때 연결한다.

웹·worker 변경이 함께 있으면 추가형 DB migration → 이전 worker와도 호환되는 웹 → 새 worker → 동작 검증 순서로 진행한다. 삭제·이름 변경 같은 파괴적 schema 정리는 과거 코드·대기 작업·롤백 기간이 끝난 후 별도 릴리스로 수행한다.

개발·Preview는 별도 DB·저장 경로·비밀값을 사용한다. preview가 운영 inbox에 이벤트를 쓰거나 실제 메일을 발송하지 못하게 한다.

새 웹이 정상이고 worker 전환만 실패했다면 이전 worker와의 호환성이 검증된 웹은 유지할 수 있다. rollback manifest는 ‘직전 SHA’ 하나가 아니라 검증된 worker·웹·DB 호환 조합을 선택한다.

## 10. 코드 롤백과 운영 기록 보존

- 이전 릴리스의 코드·의존성·manifest를 유지한다. 기본 최근 3개를 보관하되 현재·롤백 대상·미완료 또는 보류 작업·제공 중인 파일이 실제 의존하는 릴리스는 수와 무관하게 삭제하지 않는다. 완료된 감사 기록에 SHA가 남아 있다는 이유만으로 모든 과거 실행 디렉터리를 영구 보관하지는 않는다.
- 롤백에도 신규 발송 중지·drain·호환 검사·서비스 전환·health·재대조 절차를 적용한다.
- 코드 롤백은 DB·inbox·outbox·수신거부·발송 기록을 과거 백업으로 되돌리지 않는다. 새로 받은 회신을 없애면 재발송 위험이 생긴다.
- 자동 down migration은 하지 않는다. 호환 schema가 없으면 이전 코드 활성화를 거절하고 현재 상태를 보존한 채 복구 대상으로 남긴다.
- Mac의 비밀값·운영 설정·Hermes 메모리·예약 ID를 코드와 함께 되돌리지 않는다.
- DB 복원은 코드 rollback과 다른 재해 복구 절차다. 실제 수행 시 공급자의 발송·회신 내역과 복원 시점 이후 이벤트를 먼저 재대조해야 한다.

## 11. Mac의 전원·절전·네트워크

정상 배치에는 Mac의 전원·네트워크와 운영 사용자 세션이 유지되어야 한다. 디스플레이 절전과 컴퓨터 절전을 구분해 운영 설정을 확인한다. 재부팅·전원 복귀 뒤 로그인·필요한 디스크 잠금 해제와 서비스 시작까지 실제 장비에서 시험한다. 디스크 보안이나 자동 로그인을 임의로 변경하는 것을 설계의 전제로 두지 않는다.

Mac이 내려가도 Vercel은 자료를 제공하고 서명된 회신·수신거부를 운영 DB에 기록한다. 작업 서비스 복귀 시에는 heartbeat → 미완료 배포 대조 → 스키마·코드 호환 확인 → 수신 대조 → lease·전송 불확실 대조 → 최신 발송 gate 순서로 복구한다.

놓친 여러 주의 배치를 한꺼번에 발송하지 않는다. 기존 catch_up 정책인 최신 누락 기간 하나만 편성한다. 인터넷 단절 중 실패한 공급자 호출은 네트워크 복구만으로 재발송하지 않는다.

## 12. 실제 구현에서 증명할 항목

1. Windows에서 검증·push한 같은 SHA가 Mac arm64에서 설치·빌드·fixture 완주된다.
2. 공백·한글이 포함된 사용자 경로에서도 스크립트가 동작한다.
3. 변경된 lockfile 또는 지원하지 않는 런타임에서는 후보가 활성화되지 않는다.
4. 같은 SHA 재배포가 서비스·예약·배치를 복제하지 않는다.
5. pull 도중에도 기존 프로세스가 불변 릴리스에서 정상 실행된다.
6. 배포 중 수신거부를 받아도 저장되고 재개 후 발송이 차단된다.
7. migration·웹 배포·worker 시작 실패 시 기존 호환 버전과 모든 운영 기록이 유지된다.
8. 다른 운영자가 중지한 캠페인을 배포 완료가 자동 재개하지 않는다.
9. 로그인 세션에서 터미널 창을 닫아도 서비스가 유지되고, 실제 재부팅·로그인·네트워크 복구 후 중복 없이 이어간다.
10. 코드 rollback 뒤에도 새로 받은 회신·거부·공급자 접수 내역이 남는다.
11. 같은 SHA를 동시에 준비하거나 재배포해도 활성 릴리스 파일·의존성은 수정되지 않는다.
12. 배포의 각 단계에서 프로세스를 종료·재부팅해도 실제 상태를 대조해 안전하게 마무리하거나 복귀하고, 불명확한 상태에서 발송을 재개하지 않는다.
13. 서비스 교체 중 구 worker의 자동 재기동과 신구 동시 작업 점유가 없고, 기대 PID/SHA를 확인한 뒤에만 재개한다.

## 공식 근거와 설계 판단

- [S1] [Hermes 플랫폼 지원](https://hermes-agent.nousresearch.com/docs/getting-started/platform-support)
- [S2] [Node.js 릴리스 현황](https://nodejs.org/en/about/previous-releases)
- [S3] [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/)
- [S4] [Hermes Gateway 서비스](https://hermes-agent.nousresearch.com/docs/user-guide/messaging)
- [S5] [Hermes 프로필과 서비스](https://hermes-agent.nousresearch.com/docs/user-guide/profiles)
- [S6] [Apple launchd의 사용자·시스템 서비스](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)
- [S7] [Hermes Cron과 실행 이력](https://hermes-agent.nousresearch.com/docs/user-guide/features/cron)

불변 릴리스 디렉터리, Git 배포 절차, 클라우드 inbox, 버전 호환·롤백 정책은 이 시스템의 설계 결정이다. 현재 설치·배포 도구는 구현하지 않았으며 Mac에 접속하거나 서비스를 변경하지 않았다.
