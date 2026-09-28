# 인계 문서: CAL MCP 서버와 업종별 6쪽 책자 파이프라인

작성일: 2026-09-27 · 작성: Claude · 대상: 4단계부터 구현을 이어서 진행하는 에이전트 · 작업 브랜치: `claude/cal-booklet-mcp`

진행 갱신(2026-09-28): 4단계는 커밋 `8171093`, 5단계는 커밋 `5333604`, 6단계는 커밋 `4c65041`로 완료했다. 7단계는 Windows Hermes 모델 실연동과 위임 검토에 따른 C-R1 승인까지 진행했다. 아래 2~5장의 '3단계 완료'와 '다음 작업: 4단계'는 인계 당시 기록이다. 현재 상태와 검증 근거는 [구현 계획](PLAN_cal-booklet-mcp.md)의 4~7단계 및 10장을 따른다.

## 현재 작업: 7단계

새로운 관점 D/E/F(2026-09-28): 사용자가 이전 안으로 판단하기 어려워 전혀 다른 VIEW를 요청했다. 운영의 하루·운영의 지도·도입 전 대화를 각 3쪽으로 제작했고, `output/pdf/product-marketing-perspectives/`에 3종 PDF·비교 9쪽·열람을 저장했다. 기존 캐릭터와 기능 근거는 유지하고 원고·서사·이미지 표현을 새로 구성했다. 지도 일러스트 1개는 내장 이미지 생성으로 만들어 원본·프롬프트·해시를 기록했다. 관련 시험 22/22, 독립 시각·주장 검토 GO다. [새 관점 QA](../product-detail/marketing-perspectives-qa.md)를 따른다. 선택과 최종 10쪽 적용은 아직 별도다.

세 디자인 비교(2026-09-28): 사용자의 세 버전 제작 요청에 따라 A 에디토리얼·B 타이포그래피·C 인포그래픽을 각각 대표 3쪽으로 생성했다. 총 9쪽이며 각 방향의 PDF, 같은 종류의 쪽을 모은 비교 PDF, `output/pdf/product-marketing-variants/index.html`을 제공한다. 동일 원문·기능·R6를 유지하고 배치를 구분했다. 관련 시험 15/15, 원문 누락·본문 겹침·페이지 넘침 0, 독립 시각·내용 검토 GO다. [비교 QA](../product-detail/marketing-variants-qa.md)에 B안 라벨 수리를 기록했다. 최종 10쪽 선택·적용은 별도다.

마케팅 대표 쪽 제작(2026-09-28): 토의 후 진행 요청에 따라 표지·근무 계획·플라이휠 3쪽의 시안을 `output/pdf/product-marketing-proof/`에 생성했다. 기존 R6를 그대로 사용하고 화면을 제외했다. PDF·PNG·정적 열람, 관련 시험 10/10, 독립 시각·사실 검토 GO다. 상세는 [시안 검증 기록](../product-detail/marketing-proof-qa.md)을 따른다. 최종 10쪽 전체 적용은 아직 하지 않았으며 기존 제품 상세 PDF의 해시도 유지했다.

제품 자료 디자인 재검토(2026-09-28): 사용자는 제품 상세 자료를 더 마케팅 자료답게 표현하되 화면은 제외하고 기존 6쪽의 R6 캐릭터를 사용하도록 정했다. 대표·점주와 본사 의사결정자를 한 버전으로 포괄하며, 독자별 콘텐츠 분기가 아니라 표현 방법·시각 디자인을 비교하는 요청이다. 유명 디자인 인사의 관점에 기반한 토의와 서브에이전트 활용을 요청했다. [마케팅 디자인 방향 탐색](PLAN_product-marketing-design.md)에 탐색안을 기록했다. 기존 10쪽 PDF·렌더러는 보존했고 새 디자인은 미확정이다.

제품 상세 자료 구현·검증 완료(2026-09-28): 후속 요청에 따라 고정 10쪽 제품 공통판을 구현했다. 다양한 도식과 기존 제품 스타일을 적용했으며 출력은 `output/pdf/product-detail/`의 PDF·PNG 10장·SVG 도식 9개·정적 열람 화면이다. 중립 UI 16종은 웹 원본 639개 파일을 대조한 캡처이며 운영 실연동 증거는 아니다. 선택형 `productDetailRenderer`로 6쪽 묶음에 공통 PDF·HTML을 연결할 수 있고 기본 파이프라인·역할별 카탈로그는 보존했다. 전체 시험 430/430, 책자 브라우저 시험 9/9, PDF 전 쪽 시각 검토와 1440·390px 열람 검사를 통과했다. 자료의 운영 승인과 실제 발송은 별개다. 현재 검증 결과는 [제품 상세 기획·구현 기록](PLAN_product-detail-10p.md) 10장과 [제작 검증 기록](../product-detail/qa_record.md)에 있다. 아래 기획 갱신 3개 문단은 구현 전의 이력이다.

후속 기획(2026-09-28): 사용자는 고정 디자인의 제품 상세 기능 10쪽 자료를 기획부터 진행하도록 요청했다. [제품 상세 10쪽 기획안](PLAN_product-detail-10p.md)에 공통판 1종, 10쪽 목차, 기술 설명 수준, A4 가로 판형 제안과 실제 화면 준비 계획을 기록했다. 이번 단계는 기획 문서 작성이며 렌더러·제품 화면·PDF 구현은 시작하지 않았다.

기획 갱신(2026-09-28, v0.2): 사용자는 데이터 플라이휠과 사업 운영 전반의 개선을 제품 도입의 핵심 장점으로 정했다. 이에 따라 1쪽 가치 정의, 2쪽 데이터 플라이휠, 3~8쪽 기능별 결과 재사용, 10쪽 기준선·조치·재측정을 연결했다. 현재 기능, 사람의 운영 절차와 후속 자동화를 구분하며, 데이터 축적을 모델 재학습·권한 자동 승급·검증된 성과로 표현하지 않는다. 10쪽 분량과 기능 대장 29개 상태는 유지한다. 이번 변경도 기획만 진행했다.

기획 갱신(2026-09-28, v0.3): 사용자는 에이전트가 운영을 자동으로 개선해 가는 Agentic 특성도 포함하도록 했다. 중심 메시지를 감지·계획·허용된 실행·결과 평가·다음 계획 개선의 자동 순환으로 구체화하고, 2쪽과 기능별 환류에 Agent·사람의 역할을 표시했다. 5.3장에는 목표·도구·추적·평가·재계획과 승인·중단 조건을 추가했다. 전체 루프는 현재 부분 구현이므로 목표 설계와 제공 범위를 구분하며, 정책·권한·지속 메모리의 무승인 변경을 뜻하지 않는다. 분량·기능 대장·구현 보류는 유지한다.

추가 요청(2026-09-28): 업종별 공통 6쪽 책자 7종을 작성했다. GCAF·GRET·GFIT·GBEA·GEDU·GHOM은 제공 중 기능만 사용하는 독립 운영자용 승인 카드다. GPRO는 고객 업무를 제외한 내부 운영 검토용 초안이며 영업 대상 보류를 유지한다. 기존 EB1/B3/CR1은 보존했다. 출력은 `output/pdf/smb-general/`의 PDF 7개, 42쪽 합본과 `index.html`이다. 원본과 재현 방법은 [업종 공통 책자](../../fixtures/booklet/general/README.md)에 있다.

- 6쪽 형식은 승인된 업종 카드 1개를 선택하고, 기록된 근거로 프로필을 저장하며, PNG 6장과 PDF의 동일 버전 검토 뒤 Outbox로 넘긴다. 발신 회사와 연락처가 비어 있으면 `mark_ready`에서 멈춘다. 업체별 자료 링크와 QR은 앱이 생성한다.
- 형식별 후보 카드, 검토 기준, 메일 숫자 근거, 준비 완료 조건은 `packages/prep/booklet-formats.mjs`에 있다. `booklet-v1`과 `booklet-6p`의 공통 계약 테스트를 추가했다. Hermes Skills 3종을 두 형식에 맞게 갱신했다.
- 사용자는 Mac mini 배포 전에 이 Windows PC에 Hermes를 설치해 로컬로 실행하기를 원한다. Windows Hermes `v0.21.5+3698.g6f7a799`를 별도 홈에 설치했고, 합성 fixture MCP의 업체 처리 13종과 팩 9종을 조회했다. 추가 판단 위임에 따라 기존 Codex 로그인을 연결한 뒤 `gpt-6-sol`이 CAL 도구 5종을 직접 호출해 승인된 CR1의 책자 PDF와 PNG 6장을 생성했다. CLI에서는 `--toolsets cal`, 모델에는 `mcp__cal__<도구>`를 사용한다. 실제 발송과 Mac mini 배포는 수행하지 않았다. [Windows 런북](../runbooks/hermes-windows-local.md)에 재실행 절차가 있다.
- EB1/B3는 여전히 초안이다. C-R1은 사용자의 판단 위임에 따라 에이전트가 문구와 장면을 검토하고 `master/packs/retail/`에 승인했다. 승인 기록은 `approvals/CR1-v1.json`, 최신 근거 초안은 `draft-f9c57dbf-74b5-4047-b122-1e9ada83e62e` 버전 4다. 5쪽의 YAML 문구 누락을 수정한 뒤 가상 고객 3곳을 다시 렌더링했고 오류가 모두 0건이다. 승인 사유는 에이전트 검토이며 사용자의 직접 시각 검수로 표시하지 않았다. 실제 발신 정보는 여전히 추정하지 않는다. CU 후보 2곳은 가맹점주 운영 여부가 미확인이므로 실제 고객 프로필로 쓰지 않았다. [후보 조사](../../fixtures/booklet/drafts/retail/CR1/candidate-stores.md)에 남은 사실 확인 항목이 있다.
- 최신 Node 24.21.0 `npm run check`는 제품 상세 자료를 포함해 430건 모두 통과했다. 이번 책자 브라우저 시험 9건도 통과했다. 앞선 업종 공통본 작업은 고객 정보 3종씩 21개 실행과 PDF 42쪽, 관련 렌더링·MCP 브라우저 시험 7건을 검증했다. 이전 전체 브라우저 검사는 15건 모두 통과했다. Hermes 모델은 Node 24에서도 가상 고객의 PNG 6장과 PDF를 생성했다. 동시 게시 중 불완전한 로컬 아티팩트 파일을 읽는 경합은 6단계에서 원자적 게시로 수정했다.

## 1. 먼저 읽을 문서

다음 순서로 읽는다. 이 문서와 결정 기록은 다른 문서에 남아 있는 '사용자 결정 전' 표시보다 우선한다.

1. 이 문서
2. [구현 계획](PLAN_cal-booklet-mcp.md): 작업 규칙(문서 첫 부분), 1장 목표, 2장 설계 결정, 5장 4단계, 8장 결정 요약
3. [위임 결정 기록](DECISIONS_cal-booklet-mcp.md): 결정 ID(`D-*`), 8장 반영 현황, 7장 사용자만 제공할 수 있는 항목
4. 필요할 때 읽는 문서: [6쪽 구성안](../customer-booklet-6p-structure-v0.1.md) 8장, [업종 프레임 종합](../customer-booklet-6p-industry-frames-v0.1.md), 업종 프레임(`docs/master/frames/`), 팩 형식(`master/packs/README.md`), 기준 자료(`fixtures/booklet/README.md`), [시스템 설계 v0.7](../system-design-v0.7.md) 8.1장(업체 처리 도구)

## 2. 목표와 현재 상태

이 작업의 목표는 개별 고객 책자를 만드는 것이 아니라, SMB 업종별 맞춤 콘텐츠와 디자인을 만들어 재사용하는 파이프라인을 구현하는 것이다. 결과물은 Hermes Agent가 사용하는 MCP 형태의 플러그인이며, 서버는 CAL 앱 전체를 담당하는 `cal` MCP 서버 1개다. 따라서 문구와 디자인의 문제는 고객별 책자가 아니라 업종 팩(카드, 장면 그림, 사업장 낱말)이나 공통 템플릿에서 고쳐야 한다. 예를 들어 EB1 검토의 지적 18건 가운데 고객별 문구 수정이 필요한 지적은 0건이었다.

구현 계획 7단계 가운데 3단계를 마쳤다(약 43%). 먼저 1단계는 카드 YAML과 고객 정보로 IR을 조립하는 도메인을 구현했고, 2단계는 렌더러와 결정적 검사를 포트 뒤로 옮겼다. 다음으로 v0.7 구현 브랜치를 master에 병합했고(`88869ce`), 3단계에서 MCP 서버에 팩 도구 5종(`list_packs`, `get_card`, `validate_profile`, `preview_booklet`, `get_run`)을 추가했다. 마지막으로 2026-09-27에 남은 결정을 위임 결정으로 정하고, 3단계까지의 작업을 `claude/cal-booklet-mcp` 브랜치에 커밋했다. 원격 저장소에는 push하지 않았다.

검증 상태는 다음과 같다. 전체 테스트(`npm test`)는 337건 가운데 332건이 통과하고, 실패 5건은 3장의 알려진 실패다. 또한 브라우저 테스트 7건이 통과하고, 책자 도메인과 응용 계층의 커버리지는 줄 100%, 분기 90.7~100%다.

## 3. 작업 환경

| 항목 | 내용 |
|---|---|
| 작업 폴더 | `C:\Users\aquap\Documents\ChatGPT\Client Acquisition Loop` (Windows 11 개발 PC) |
| 브랜치 | `claude/cal-booklet-mcp`. master에는 병합 커밋 `88869ce`까지만 있다. |
| Node | 개발 PC 22.20.0, 프로젝트 요구 24(`package.json`의 `engines`). 따라서 `npm run check`와 배포 시험 일부는 개발 PC에서 실행되지 않는다. |
| 브라우저 | Playwright 1.63.0의 Chromium. 설치는 `npm run setup:browser`, 다른 실행 파일은 `CAL_BROWSER_EXECUTABLE`로 지정한다. |
| 마스코트 | 개발 PC는 `runtime/content-ideation-storemanager/`(Git 추적 제외)의 StoreManager 사본을 사용한다. 다른 위치는 `CAL_STOREMANAGER_ROOT`로 지정하며, 사본이 없으면 브라우저 테스트는 건너뛴다. |
| Hermes | 개발 PC에는 설치되어 있지 않다. Hermes 호스트는 Mac mini이며, 연결 시험은 7단계에서 한다. |

알려진 테스트 실패 5건은 모두 배포 시험이며, 원인은 Windows `tar`의 한글과 공백 경로 처리와 Node 24 요구 조건이다. 새 작업 뒤에도 실패는 이 5건만 남아야 한다.

1. `real Git archive excludes untracked files; same SHA is reused without installation; tampering rejected`
2. `deploy preserves operator pause; rollback never migrates database`
3. `drain timeout keeps old service and releases only deployment token`
4. `partial handoff stays paused and recovers using authoritative ledger without reinstallation`
5. `bootstrap apply discovers existing profile and versions without installing Hermes`

## 4. 저장소 구조

| 위치 | 역할 | 다음 단계와의 관계 |
|---|---|---|
| `packages/booklet/domain/` | 순수 도메인: 조립(`compose.mjs`), 템플릿, 조사, 파생 값, 고객 정보 검증, 브랜드 색(`brand.mjs`), 검사 규칙(`rules/`) | 4단계 4.0(D-P1, D-P2), 5단계 보류 문구 검사 |
| `packages/booklet/application/` | 기능 단위 처리: 팩 조회, 카드 조회, 고객 정보 검증, 미리보기, 실행 조회, 렌더링, 검사 | 4단계 `draft-profile.mjs` 추가 |
| `packages/booklet/infrastructure/` | YAML 팩 저장소, 파일 실행 기록 저장소, Playwright 렌더러(`renderer/html.mjs`, `metrics.mjs`), 자산 경로, 기능 대장 어댑터, 구성 루트(`booklet-service.mjs`) | 4단계 렌더러 CSS 수정 |
| `packages/mcp/` | 자체 JSON-RPC stdio 서버(`protocol.mjs`), 업체 처리 도구 13개(`tools.mjs`, `TOOL_NAMES`), 팩 도구 5개(`pack-tools.mjs`, `PACK_TOOL_NAMES`), 서버 구성(`index.mjs`) | 4단계 `save_booklet_profile`과 형식별 도구 목록 |
| `packages/prep/service.mjs` | 브랜치의 업체 처리 흐름(처리권, 단계, 책자 버전, 렌더링) | 4단계 형식별 처리 |
| `packages/core/config.mjs` | 캠페인 설정 검증(`booklet-v1`은 81행에서 발신 정보를 요구한다) | 4단계 `booklet-6p` 검사 |
| `packages/orchard/plan.mjs` | Orchard 책자 계획(대표 카드와 보조 카드 2장, 카드 ID 3자) | 6단계 6쪽 계획 계약(D-P8) |
| `packages/booklet/*.mjs`(`compose.mjs`, `checks.mjs`, `render.mjs`, `catalogue.mjs`, `demo.mjs`) | 브랜치의 이전 형식(`booklet-v1`) | 기존 테스트를 계속 통과시켜야 한다. |
| `master/packs/<업종>/` | 팩 원본: `pack.yaml`, `cards/*.yaml`, 장면 그림. 현재 교육 EB1과 카페·음식점 B3 | 5단계 팩 작성 기능 |
| `master/*.yaml` | 마스터 콘텐츠 원본. `docs/master/*.md`는 `node scripts/master.mjs docs`로 생성하므로 직접 고치지 않는다. | 마스터 수정 뒤 `npm run master:check` |
| `fixtures/booklet/` | 고객 정보, 골든 IR, 렌더링 기준 자료 4종 | 4단계 4.0c에서 기준 자료 갱신 |
| `db/migrations/` | 마이그레이션 001~005. 새 마이그레이션은 006부터 사용하고, `release.contract.json`의 스키마 범위를 함께 올린다. | 4단계 4.7(필요한 경우) |
| `integrations/hermes/` | Hermes 설정 생성(`sync.mjs`, 85행의 도구 포함 목록은 아직 `TOOL_NAMES`뿐)과 Skills | 7단계 |
| `scripts/mcp-server.mjs` | stdio 서버 실행 파일(`--config`, `--data-dir`) | 브라우저 테스트 `tests/browser/mcp-preview.test.mjs`가 사용 |

## 5. 인계 당시 다음 작업: 4단계(완료)

4단계의 목표는 `booklet-6p` 캠페인에서 업체 1곳이 책자 작성과 렌더링 단계를 통과하게 하는 것이다. 작업 순서와 세부 항목은 계획서 5장 4단계의 체크 목록을 따르며, 요점은 다음과 같다.

1. **공통 표현 수정(4.0a~4.0c):** D-P1(어두운 브랜드 색의 `tint` 강조)과 D-P2(세 요소 26px)를 먼저 처리한다. 이 수정은 렌더링 기준 자료 4종의 HTML을 모두 바꾸고(CSS가 HTML에 들어 있으므로), 외대HS어학원의 `theme.json`과 검사 결과도 바꾼다. 기준 자료 갱신 스크립트는 아직 없으므로, 새 렌더러로 골든 IR을 렌더링한 뒤 `normalizeHtml`(`tests/booklet-html.test.mjs:12`) 결과, `metrics.json`, `theme.json`, `check.json`을 저장하는 스크립트를 함께 만드는 것이 좋다. 또한 바뀐 이유를 `fixtures/booklet/README.md` 3장에 기록한다.
2. **고객 정보 초안(4.1):** 기록된 사실과 대표 카드로 `cal-booklet-profile/v0.1` 초안을 만들고, 빠진 항목과 사용할 수 있는 근거 ID를 표시한다. 또한 업체의 세부 업종이 카드의 `segment_id`나 등록 변형과 다르면 초안을 만들지 않는다(D-HO1). 세부 업종을 어디에 기록할지(사실 종류 또는 분류 결과)는 기존 `record_facts`와 `classify` 흐름을 확인한 뒤 정한다.
3. **고객 정보 저장(4.2):** `save_booklet_profile`은 처리권(`claim_id`)과 단계를 검사하고, 기록되지 않은 근거 ID와 기록된 사실과 다른 색 값을 거부한다. 저장할 때마다 `booklet_versions`에 새 버전을 만들고, IR은 항상 승인된 카드로 다시 조립한다. 6쪽 형식에는 IR을 직접 저장하는 도구를 두지 않는다.
4. **렌더링 연결(4.3):** `render_booklet`은 형식에 따라 처리한다. `booklet-6p` 버전은 렌더러 포트와 결정적 검사를 실행하고, 오류나 레이아웃 문제가 있으면 수정 지시와 함께 책자 작성 단계로 돌려보낸다. `booklet-v1`의 기존 테스트는 그대로 통과해야 한다.
5. **설정(4.4):** 운영 모드의 `booklet-6p`는 업종별 승인 팩과 `booklet.sender.company`, `booklet.sender.contact`를 요구한다(D-P5). 발신 정보의 실제 값은 사용자에게 받아야 하며, 추정해 채우지 않는다.
6. **재사용 확인(4.5, 4.8):** EB1 카드를 고객 3곳(외대HS어학원, 두 번째 실제 고객, 가상 고객)에 적용해 결정적 검사 오류가 0건인지 확인한다. 두 번째 실제 고객은 `runtime/pipeline-test-v0.7/eb1/candidates.md`의 후보(예: 아발론잉글리쉬, JLS정상어학원)에서 고르고, 공정위 정보공개서와 공식 사이트만 사용한다.
7. **마이그레이션(4.7):** 저장 열이 부족할 때만 추가 전용 마이그레이션 `006`을 작성한다. 운영 DB에는 7단계 전까지 적용하지 않는다.

4단계의 품질 게이트를 통과하면 계획서의 체크 표시, 최종 수정일, 10장 메모를 갱신하고 커밋한다. 이어서 5단계부터 7단계는 계획서와 결정 기록 8장의 반영 항목을 따른다.

계획과 다른 상태가 1가지 있다. 계획서 2.2장은 장면 그림을 가로 1400px JPEG로 저장한다고 정했지만, 1단계에서 시안에서 옮긴 장면 그림 6장(`master/packs/*/scenes/`)은 각 약 2MB의 PNG다. 렌더러는 이 그림을 축소해 사용하므로 결과에는 문제가 없다. 반면 저장소 용량이 늘어나므로, 5단계의 등록 도구(1400px JPEG 변환)를 구현할 때 기존 6장도 변환하고 카드의 경로와 골든 IR을 함께 갱신할지 판단한다.

## 6. 검증 명령

| 목적 | 명령 | 참고 |
|---|---|---|
| 책자와 MCP 단위 테스트 | `node --test tests/booklet-*.test.mjs tests/mcp*.test.mjs` | 1분 안에 끝난다. |
| 책자 브라우저 테스트 | `node --test tests/browser/booklet-render.test.mjs tests/browser/mcp-preview.test.mjs` | Chromium과 마스코트가 필요하다. 미리보기 시험 1건은 약 10초 걸린다. |
| 전체 브라우저 테스트 | `npm run test:browser` | |
| 전체 테스트 | `npm test` | 개발 PC에서 약 4분 걸리고, 3장의 알려진 실패 5건이 남는다. 오래 걸리므로 출력을 파일로 저장하고 결과 줄(`# tests`, `# pass`, `# fail`, `not ok`)을 확인한다. |
| 커버리지 | `node --test --experimental-test-coverage tests/booklet-*.test.mjs` | 도메인 90% 이상, 응용 계층 80% 이상 |
| 도메인 순수성 | `grep -rnE "from '(yaml\|playwright\|@modelcontextprotocol\|node:)" packages/booklet/domain` | 결과가 없어야 한다. |
| 계층 의존성 | `grep -rnE "from '(\.\./)+(mcp\|prep\|core)/" packages/booklet/domain packages/booklet/application packages/booklet/infrastructure` | 결과가 없어야 한다. 응용 계층은 인프라 계층도 가져오지 않는다. |
| 문법 확인 | `node --check <파일>` | 새 파일마다 실행한다. |
| 마스터 콘텐츠 | `npm run master:check`, `node scripts/master.mjs docs --check` | `master/*.yaml`을 고친 경우 |

## 7. 지켜야 할 제약

아래 제약은 사용자가 정했거나 제품 설계가 정한 것이며, 위임 결정으로 바꾸지 않았다.

**콘텐츠**

- 성과 수치, 사례, 고객 수, 가격을 만들어 쓰지 않는다. 승인된 가격 관련 값은 '무상 · 가맹점주 부담 없음'뿐이며, 독립 점주 자료에는 '무상'만 쓴다.
- 컨셉에 맞는 개발 예정 기능은 판매 자료에서 소개할 수 있다. 반면 파일럿의 대표 문제는 제공 중 기능으로 운영할 수 있어야 한다.
- 제품 화면에는 '예시 화면 · 가상 데이터', 장면 그림에는 '예시 장면' 표시를 붙인다(헌장 9장).
- 사업장 낱말은 고객사가 공식으로 쓰는 낱말(예: '브랜치')을 1쪽 서비스 설명 밖의 모든 자리에 쓴다.
- 고객 브랜드 색은 공식 자료에서 확인한 색만 쓰고, 제품 화면 밖의 자료 층에만 적용한다. 고객 로고는 쓰지 않는다(D-P10).
- 서비스 이름은 '마이파이소'다. 마스코트는 R6만 쓰고, 2쪽과 데이터·승인 화면 안에는 두지 않는다.
- 메일 초안은 발송할 수 없는 상태로 저장하고, 첫 캠페인의 처음 10건은 사용자가 확인한다.

**안전과 외부 행위**

- 조사 작업에서 양식 제출, 로그인, 회원 가입, 문의를 하지 않고, 개인 이름과 연락처를 수집하지 않는다.
- 봇 확인이나 CAPTCHA가 나오면 통과하거나 우회하지 않고 조사를 멈춘다.
- 브랜드 가이드 확정 전 마스코트 원본과 고객사의 공식 사진을 외부 이미지 생성 도구에 입력하지 않는다.
- Codex OAuth 토큰을 출력하지 않는다. 또한 Mac mini의 Codex CLI는 사용자 확인 없이 업그레이드하지 않는다.
- 카드 승인, 마스터 콘텐츠 수정, 발송, 한도 변경, 연락 중지 해제는 MCP 도구로 제공하지 않는다.

**Git**

- 작업은 `claude/cal-booklet-mcp` 브랜치에서 하고, 단계마다 품질 게이트를 통과한 뒤 커밋한다. push는 사용자 확인 후 실행한다.
- `runtime/`, `.omc/`, 데이터 폴더는 커밋하지 않는다(`.gitignore`).

**설계**

- Clean Architecture 계층 규칙을 따른다. 도메인은 외부 패키지와 `node:` 모듈을 가져오지 않고, 응용 계층은 포트에만 의존하며, 구현은 구성 루트(`booklet-service.mjs`, `packages/mcp/index.mjs`)에서 연결한다.
- 각 단계는 실패하는 테스트를 먼저 작성하고 실패를 확인한 뒤 구현한다.
- 파일을 교체하는 새 코드는 Windows의 `EPERM`, `EACCES`, `EBUSY` 경합을 처리하고(예: `replaceCacheFile`, `FileRunRepository.commit`), 병렬 조건에서 반복 시험한다.
- 문자열 정렬은 실행 환경의 언어 설정과 무관하게 `localeCompare(b, 'en')`처럼 기준을 고정한다.

## 8. 작업 방식

먼저 계획서 첫 부분의 작업 규칙(체크 표시 갱신, 품질 게이트 실행, 최종 수정일 갱신, 10장 메모 기록)을 단계마다 지킨다. 다음으로 단계를 마치면 코드 검토 에이전트로 변경 파일을 검토하고, 지적 사항은 실패하는 테스트로 재현한 뒤 수정한다. 3단계에서는 이 검토가 정규식 주입, 오래된 실행 결과 재사용, 준비 폴더 누수 같은 문제 5건을 찾았다. 또한 코드 주석과 커밋 메시지는 기존 코드와 같이 영어로 쓰고, 계획서와 결정 기록 같은 문서는 한국어로 쓴다.

한국어 문서는 사용자의 문체 규칙을 따른다. 문서는 평서체 '~다'로 쓰고, 줄표(—)와 2인칭 '당신', '우리'를 쓰지 않는다. 동작은 뜻이 드러나는 한자어 동사로 쓰고, 숫자는 아라비아 숫자로 쓰며, 인과와 대조는 '따라서', '반면', '또한', '예를 들어' 같은 접속사로 드러낸다. 마지막으로 비유와 경구를 쓰지 않고, 인용은 ' '로 표시한다.

## 9. 사용자에게 요청해야 하는 항목

결정 기록 7장의 항목(U1~U7)은 추정해 채우지 않고 필요한 시점에 확인한다. 2026-09-28의 추가 위임에 따라 C-R1의 검토·로컬 승인과 Windows 모델 인증 시험은 에이전트가 실행했다. 따라서 같은 항목을 다시 승인 요청하지 않는다. 발신 회사명과 연락처(U1)는 실제 발송 전, Mac mini 환경 정보는 배포할 때 필요하며 Windows 로컬 구현을 막지 않는다. 첫 캠페인 발송 10건의 사용자 확인과 원격 push 조건은 유지한다.

## 10. 시작 지시문 예시

다음 에이전트를 시작할 때 아래 문장을 사용할 수 있다.

> `C:\Users\aquap\Documents\ChatGPT\Client Acquisition Loop`의 `claude/cal-booklet-mcp` 브랜치에서 작업한다. 먼저 `docs/plans/HANDOFF_cal-booklet-mcp.md`를 읽고, 이 문서가 안내하는 순서대로 구현 계획과 위임 결정 기록을 읽는다. 이어서 구현 계획 4단계를 4.0a부터 TDD로 진행하고, 품질 게이트를 통과하면 계획서를 갱신한 뒤 커밋한다. 결정 기록 7장의 사용자 입력 항목이 필요해지면 추정하지 말고 질문한다.
