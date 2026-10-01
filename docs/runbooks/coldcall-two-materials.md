# 맞춤 카탈로그와 고정 브로슈어 메일 루프

2026-10-01. 사용자 보완 승인은 GCAF v4·CR1 v3에 반영했다. 기존 원문/승인·장면·고정 10쪽 PDF를 보존했고 전체 회귀 535/535·fail/cancel/skip/todo 0이다. Windows 실제 stdio·모의 발송과 배포 입력 검증은 진행됐지만 전체 인수는 별도다. 실제 Hermes의 최신 결과는 [v0.8 정본](../plans/PLAN_v0.8_cal-mcp.md)의 최종 실행 기록을 따른다. 실제 외부 발송과 Mac mini 배포는 수행하지 않았다.

최종 결과: browser 22/22·fail/skip 0, kit-Gg5MW1 로컬 bundle의 523개 파일·미추적 입력 34개와 실제 stdio/doctor/SHA도 검증했다. 그러나 최신 실제 GCAF v4·CR1 v3는 검토 기록/메일/ready를 완료하지 못해 두 실제 Agent 사례의 worker 접수는 0이다. 이는 과거 콘텐츠 review hold와 구분되는 단계 미완료이며 추가 유료 재시도는 중단했다. 정본 Gate 7·8 전체는 미완료다.

## 전달 구성

| 자료 | 생성·전달 방식 |
|---|---|
| 업종별 맞춤 카탈로그 | 승인 카드 1장에 기록된 고객 사실을 적용한다. 첫 메일 본문에 PNG 6장을 순서대로 표시하고 고객별 자료 페이지와 6쪽 PDF도 제공한다. |
| 공통 제품 브로슈어 | 승인된 고정 10쪽 PDF를 변경 없이 재사용한다. 첫 메일·후속 메일·자료 페이지에 직접 열기 링크를 제공한다. |

후속 메일에는 6장 이미지를 다시 넣지 않는다. 맞춤 자료와 공통 브로슈어 링크는 유지한다. 이미지는 게시된 파일 URL로 표시하며 PDF를 대용량 메일 첨부로 전환하지 않는다. 메일 프로그램이 외부 이미지를 표시하지 않아도 텍스트의 자료 링크로 열 수 있다.

현재 자동 처리 범위는 카페·음식점 GCAF, 소매 GRET, 피트니스 GFIT, 뷰티·웰니스 GBEA, 교육 GEDU, 생활 서비스·세탁 GHOM이다. 편의점 가맹점주 CR1도 승인 카드이며 역할·세부 업종이 일치해야 한다. 전문 서비스 GPRO와 미승인 본부용 카드는 자동 처리하지 않는다. 세부 적용 범위는 [업종 공통 카드](../../fixtures/booklet/general/README.md)를 따른다.

## 기존 루프 연결

대상 선정 → 근거 조사 → 역할·세부 업종 분류 → 승인 카드 선택 → 고객 프로필 저장 → 맞춤 6쪽과 고정 10쪽 묶음 생성 → 동일 버전 검사·검토 → 메일 초안 → Outbox → 게시·발송 → 회신 대조·후속 중지 순서다.

Hermes는 기존 CAL MCP 처리권과 Skills로 조사·작성·검토·초안을 진행한다. 앱이 이미지와 자료 링크를 붙이며 실제 전송은 기존 발송 작업자가 담당한다. MCP에 직접 발송 도구는 추가하지 않았다. 첫 발송 확인, 연락 가능 근거, 수신거부, 예산, 한도와 중복 전송 방지 규칙은 유지한다. 회신은 분류가 끝나기 전에도 후속 연락을 중지한다.

## 고정 제품 틀

- 원고: `fixtures/booklet/product-brochure/content.json`, 버전 `2.0`.
- PDF: `output/pdf/product-brochure/product-brochure.pdf`, A4 세로 10쪽.
- 디자인: Deline one-pager 구조, 기존 R6·Pretendard, 업무 도식. 화면과 개발 상태 설명은 포함하지 않는다.
- 제품 브로슈어는 고객별 원고 수정이나 캠페인 자동 개선 대상으로 삼지 않는다.
- 캠페인은 `booklet.product_brochure_version`과 `booklet.product_brochure_sha256`으로 PDF를 고정한다. 생성 당시 설정은 기존 배치 스냅샷에 보관한다.
- 소스·렌더러가 검증 이후 바뀌거나 PDF·캐시가 변조되면 준비를 보류한다. 제품 자료를 개정할 때는 재생성·검증 후 새 캠페인의 버전과 PDF 해시를 명시적으로 갱신한다.
- 기존 콘텐츠 주소 기반 저장소를 재사용한다. 고객 묶음에는 `catalogue.pdf`와 간단한 `catalogue.html`로 게시한다.

배포에는 원고·renderer·승인 PDF·manifest·pdf-check 5종과 6쪽 장면·R6·font가 필요하다. Mac doctor는 실제 캠페인 pin을 후보 릴리스 root의 read-only verifyFixedProductBrochure로 검사하며, 캐시 재사용·rollback·중단 복구도 입력 검증을 생략하지 않는다. 잘못된 후보는 deployment ledger 변경 전에 거부한다. 로컬 bundle에 미추적 파일을 포함해 성공한 것과 정식 Git archive에 포함된 것은 별개이며, 검증 중 승인 PDF를 재생성하지 않는다.

## 로컬 재현

v0.8에서는 실제 MCP 시험과 preview가 같은 synthetic factory를 사용한다. 다음 준비는 배치·enrich 뒤 조사 대기까지만 진행하고 DB를 닫는다. 기존 폴더를 덮어쓰지 않는다.

```powershell
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' scripts/prepare-booklet-mcp-fixture.mjs --case GCAF,CR1
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' --test --test-concurrency=1 tests/browser/mcp-coldcall-flow.test.mjs
```

manifest가 반환한 config·release·accounts·data-dir을 그대로 실제 MCP의 해당 인자로 전달한다. PGlite 소유 순서는 prepare 종료 → MCP 종료 → worker 재개다. 새 6p는 완전한 pack_inputs 지문과 승인된 product brochure pin을 요구한다. 예전 카드 객체 해시만 있는 릴리스는 새 작업에 쓰지 않는다.

실제 stdio 검증은 7개 업종/역할, 실제 PNG·PDF, mock receipt, HTTP MIME/SHA/쪽 순서, 서로 다른 viewport 28개 검사와 프로세스·단계 복구를 포함한다. protocol 검토 verdict는 합성이며 실제 Hermes의 네 관점·이미지 위임 검토와 구분한다. 이번 승인 PDF의 SHA는 a8d616dd11bd2125a84582ca46af2ddef429cecec22ebb240f4dd1a01ef3866a다.

Node 24와 기존 Chromium, StoreManager 자산을 사용한다. 검증된 제품 PDF가 이미 있으면 다시 생성하지 않는다.

```powershell
npm run coldcall:preview
```

Windows의 프로젝트 전용 Node 24를 쓰려면 다음과 같이 실행한다.

```powershell
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' scripts/coldcall-preview.mjs
```

합성 업체와 예약된 `.example.invalid` 주소 6개만 사용한다. 기존 fixture 발송 공급자로 처리하므로 메일 서비스에 실제 전송하지 않는다. 생성 자료와 이메일은 `output/coldcall-preview/index.html`, 실행 증거는 같은 폴더의 `report.json`에 있다. 브라우저 검사 화면은 `output/playwright/coldcall/`에 있다. 정적 미리보기이므로 서버 없이 열린다. 미리보기의 수신거부 주소는 실제 운영 주소가 아니다.

검증은 6개 업종의 실제 이미지·PDF 렌더링, 검사·검토·게시·모의 접수, 같은 제품 PDF 해시, 회신 중지·중복 회신, PC 1440px·모바일 390px의 메일·자료 링크와 이미지 로드를 포함한다. 후속 메일의 이미지 미반복과 고정 PDF 불일치 거부는 `tests/booklet-6p-flow.test.mjs`로 확인한다.

최신 v0.8 로컬 품질 게이트(2026-10-01)는 Node 24.21.0의 문법 243개·JSON 11개·전체 회귀 532건·browser 22건 모두 fail/skip 0이다. 실제 stdio 7곳·viewport 28개와 초기 사용자 확인은 fixture-Q2xjLt·fixture-cBUrQK에 기록했다. 승인 보호 파일 73개는 불변이며 최신 kit-YWAgtq의 필수 파일·깨끗한 설치/빌드/MCP·archive SHA도 검증했다. 이전 preview의 별도 메일·자료·목록 검사는 26개였으며 서로 다른 검사 수를 합산하지 않는다. 실제 Hermes는 콘텐츠 hold 상태로 전체 인수 미완료이고, 다른 메일 프로그램의 이미지 차단 정책·실제 전달률·Mac 배포까지 확인한 결과는 아니다.

## 실제 운영 전

`config/campaign.example.json`은 `design_example`, 비활성·dry-run 상태다. 실제 발신 정보나 운영 승인을 추정해 채우지 않는다. 운영 시 승인된 비-fixture 제품·업종 릴리스, 발신 회사·연락처, 공개 HTTPS·클라우드 게시, 전송·회신 서비스 설정, 연락 가능 근거, 모델·예산과 첫 10건 사용자 확인이 필요하다. 기존 readiness를 통과하기 전에는 실행 모드를 live로 바꾸지 않는다.

새 업종 릴리스를 만들 때 YamlPackRepository.snapshot의 승인 입력을 `masterRelease(master, { mode, packInputs: snapshot.inputs })`에 전달한다. 출력용 팩 정보·카드 원문·승인·장면 바이트가 새 지문과 ID에 포함된다. sixPageCards만 전달하는 예전 해시는 과거 조회에만 쓰며 새 2종 자료 준비에는 불충분하다. 운영 릴리스 등록은 기존 명시적 초기화 절차를 사용하며 로컬 모의 실행이 운영 승인을 대신하지 않는다.
