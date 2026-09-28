# 구현 계획: CAL MCP 서버와 업종별 6쪽 책자 파이프라인

**상태**: 진행 중 (Windows Hermes 검증과 업종 공통 책자 7종 완료, Mac mini 배포와 실제 고객 2곳 적용은 남음)
**시작일**: 2026-09-27
**최종 수정일**: 2026-09-28 (기존 마케팅 A/B/C 및 새 관점 D/E/F 비교 시안 검증)
**관련 문서**: [인계 문서](HANDOFF_cal-booklet-mcp.md), [위임 결정 기록](DECISIONS_cal-booklet-mcp.md), [시스템 설계 v0.7](../system-design-v0.7.md), [6쪽 구성안](../customer-booklet-6p-structure-v0.1.md), [업종 프레임 종합](../customer-booklet-6p-industry-frames-v0.1.md), [업종 프레임 템플릿](../master/frames/_template-v0.2.md)

**작업 규칙**: 각 단계를 마친 뒤 아래 순서를 따른다.

1. 완료한 작업의 체크 표시를 갱신한다.
2. 품질 게이트의 검증 명령을 실행한다.
3. 품질 게이트의 모든 항목이 통과했는지 확인한다.
4. 최종 수정일을 갱신한다.
5. 10장 메모에 배운 점과 계획과 달라진 점을 기록한다.
6. 위 5개 항목을 마친 뒤에만 다음 단계로 진행한다.

품질 게이트를 건너뛰거나, 실패한 검사가 남은 상태로 다음 단계로 진행하지 않는다.

## 1. 개요

### 1.1 목표

이 계획은 SMB 업종별 맞춤 콘텐츠와 디자인을 생성하고 재사용하는 파이프라인을 CAL 앱의 MCP 서버로 구현한다. 사용자는 2026-09-27에 목표가 개별 책자 제작이 아니라 재사용 파이프라인이며, 결과물은 Hermes Agent가 사용하는 MCP 형태의 플러그인이라고 정했다. 또한 같은 날 서버 범위를 CAL 전체 MCP 서버로 정했으므로, 책자 도구와 시스템 설계 v0.7 8.1장의 업체 처리 도구를 서버 1개로 구성한다. 이어서 사용자는 v0.7 구현 브랜치(`claude/wizardly-turing-h5q3mf`)를 master에 병합하고(병합 커밋 `88869ce`), 3~7단계를 브랜치의 MCP 서버와 업체 처리 도구를 확장하는 방식으로 조정하기로 정했다. 따라서 이 계획은 업종 팩과 6쪽 책자 파이프라인을 구현하고, 브랜치가 구현한 서버, 처리권, 업체 처리 흐름은 재사용한다.

파이프라인은 2개 수준으로 구성한다. 먼저 업종 팩은 카드 문구, 제품 화면 명세, 장면 이미지, 아이콘, 사업장 낱말, 승인 값을 보관하며, 업종마다 1회 작성하고 사용자가 승인한 뒤 모든 고객에게 재사용한다. 다음으로 고객 책자는 승인된 카드에 고객 정보를 적용해 조립하며, 고객 정보는 근거 ID가 있는 사실, 공식 사이트의 브랜드 색, 공식 사업장 낱말로 구성한다. 따라서 업종별 디자인은 장면 이미지, 제품 화면 종류, 아이콘으로 구분하고, 고객별 디자인은 브랜드 색으로 적용한다.

### 1.2 사용자 결정

| 항목 | 결정 | 일자 |
|---|---|---|
| 목표 | 개별 책자 제작이 아니라 업종별 콘텐츠와 디자인을 재사용하는 파이프라인 | 2026-09-27 |
| 형태 | Hermes Agent가 사용하는 MCP 형태의 플러그인 | 2026-09-27 |
| 서버 범위 | 책자 도구와 v0.7 업체 처리 도구를 CAL 전체 MCP 서버 1개로 구성 | 2026-09-27 |
| 장면 이미지 | Mac mini에 설치된 Codex CLI의 이미지 생성을 사용한다. Hermes `image_generate`로 만든 이미지도 등록할 수 있게 한다. | 2026-09-27 |
| 진행 방식 | 이 계획서를 작성한 뒤 1단계부터 구현 | 2026-09-27 |
| 고객 브랜드 | 공식 자료에서 확인한 색을 제품 화면 밖 자료 층에만 적용 (구성안 결정 9) | 2026-09-27 |
| 사업장 낱말 | 고객사가 공식으로 쓰는 낱말을 1쪽 서비스 설명 밖의 모든 자리에 사용 | 2026-09-27 |
| v0.7 브랜치 | 브랜치 전체를 병합하고, 3~7단계는 브랜치의 MCP 서버에 팩 도구와 6쪽 책자 형식을 추가하는 방식으로 조정한다. 이전 형식의 책자 렌더러와 IR 저장 도구는 1~2단계의 조립 방식으로 교체한다. | 2026-09-27 |
| 결정 위임과 인계 | 4단계부터 다른 에이전트가 구현을 이어서 진행한다. 남은 결정은 Claude가 평가해 정하고 [위임 결정 기록](DECISIONS_cal-booklet-mcp.md)에 기록한다. 이 기록은 다른 문서의 '남은 결정'보다 우선한다. | 2026-09-27 |

### 1.3 성공 기준

- [x] 교육 EB1 카드와 카페·음식점 B3 카드가 YAML 원본으로 존재하고, 조립 결과가 현재 시안 IR과 일치한다(자산 경로 제외). (1단계)
- [ ] 카드 1장으로 고객 3곳 이상의 책자를 코드 변경 없이 생성하고, 결정적 검사 오류가 0건이다.
- [ ] 새 업종 팩 1개를 코드 변경 없이 추가하고 고객 2곳에 적용한다.
- [ ] Mac mini의 Hermes가 MCP 도구로 고객 책자 1건을 생성한다.
- [ ] 카드 승인, 마스터 콘텐츠 수정, 발송, 한도 변경은 MCP 도구로 실행할 수 없다.
- [ ] 검토 결과의 문구와 디자인 수정은 팩 수정 제안으로 기록되고, 고객별 수정은 개인화 값으로 제한된다.

## 2. 설계 결정

### 2.1 계층 구성

| 계층 | 위치 | 구성 요소 | 책임 |
|---|---|---|---|
| Domain | `packages/booklet/domain/` | 카드, 고객 정보, IR 모델, 템플릿 해석(슬롯, 조사, 조건, 파생 값), 표현 규칙(숫자 출처, 익명 표기, 사업장 낱말, 금지 표현, 글 예산), 브랜드 색 규칙 | 외부 의존성이 없는 순수 함수 |
| Application | `packages/booklet/application/` | 기능 단위 처리(조립, 렌더링, 검사, 고객 정보 초안 작성, 카드 초안 저장, 장면 이미지 생성과 등록, 미리보기, 수정 제안)와 포트 정의 | 흐름 조정. 포트에만 의존 |
| Infrastructure | `packages/booklet/infrastructure/` | YAML 팩 저장소, 파일 실행 기록 저장소, Playwright 렌더러와 레이아웃 측정, 기능 대장 어댑터, Codex CLI 이미지 생성 | 외부 입출력 |
| Interface | `packages/mcp/`, `scripts/mcp-server.mjs` | 브랜치의 MCP 서버(JSON-RPC stdio), 도구 스키마와 주석, 구성 루트 | 입력과 결과의 형식 변환 |

도메인 계층은 YAML 파서, Playwright, MCP 프로토콜 모듈을 가져오지 않는다. 또한 응용 계층은 포트(`PackRepository`, `RunRepository`, `Renderer`, `FeatureLedger`, `ImageGenerator`, `Clock`)에만 의존하고, 구현은 구성 루트에서 연결한다. 따라서 도메인은 모의 객체 없이 시험하고, 응용 계층은 메모리 포트 구현으로 시험할 수 있다. 반면 브랜치의 업체 처리 흐름(`packages/prep/service.mjs`)은 DB와 처리권을 직접 다루므로, 6쪽 형식은 이 흐름이 책자 응용 계층을 호출하는 방식으로 연결한다.

### 2.2 주요 결정

| 결정 | 이유 | 대가 |
|---|---|---|
| 카드는 YAML 데이터로 작성하고, 조립은 제한된 템플릿 문법으로 실행한다. | Hermes가 카드 초안을 작성하고 앱이 검증해야 하므로, 카드는 코드가 아니라 데이터여야 한다. | 템플릿 문법의 설계와 검증 비용 |
| 템플릿 문법은 `{값}` 치환, `{값\|이/가}` 조사, `{값\|count}` 형식, `{=값}` 원형 값, `$if`, `$then`, `$else` 조건, 허용 함수 목록의 파생 값으로 제한한다. | 화면 데이터(격자 위치, 합계)를 카드 안에서 계산해야 한다. | 새 계산이 필요하면 도메인 함수를 추가해야 한다. |
| 팩 원본은 `master/packs/<업종>/`에 둔다. | v0.7 설계 5.1장은 YAML을 원본으로, Markdown을 검토용으로 정했다. | v0.6 합성 자료인 `industry-packs/`와 구분하는 설명이 필요하다. |
| 글꼴은 저장소의 `assets/fonts/`에서 읽고, 마스코트는 StoreManager 사본의 설정 경로에서 읽는다. | 마스코트는 브랜드 가이드 확정 전 시안이며 StoreManager 저장소 소유다. 반면 글꼴은 v0.7 병합으로 사용 허가서와 함께 저장소에 들어왔고, StoreManager 사본과 SHA-256이 같다. | Mac mini에 마스코트용 StoreManager 사본이 필요하다. |
| 장면 이미지는 카드 단위로 1회 생성해 팩에 저장한다(가로 1400px JPEG). | 고객마다 이미지를 새로 만들지 않는다. | 저장소 용량이 늘어난다. |
| 이미지 생성은 Codex CLI 어댑터가 도구 호출 1회에 1장을 처리하고, 외부에서 만든 이미지는 등록 도구로 받는다. | EB1 장면 1장은 50~80초가 걸렸고, Hermes 도구 기본 제한 시간은 300초다. | Codex CLI 로그인과 버전에 의존한다. |
| 처리권 없는 미리보기 실행은 파일로 저장하고, 업체 처리 흐름의 책자 버전은 브랜치의 `booklet_versions` 표에 저장한다. | 팩 작성과 미리보기는 캠페인 없이 실행해야 하고, 업체 책자는 브랜치의 검토와 발송 준비 흐름을 따라야 한다. | 저장 방식이 2가지다. |
| 업체 단위 쓰기 도구는 브랜치의 처리권(`next_work`가 발급한 `claim_id`)을 받는다. | 브랜치가 처리권 발급, 단계 예산 예약, 다음 단계 처리권 발급을 이미 구현했다. | 팩 작성 도구는 처리권 대신 초안 버전으로 충돌을 검사한다. |
| 카드 승인, 마스터 수정, 발송은 명령줄로만 실행한다. | v0.7 원칙에 따라 마스터 변경은 사용자가, 발송은 앱이 담당한다. | 사용자가 명령을 실행해야 한다. |
| 고객별 수정은 고객 정보의 개인화 값만 변경하고, IR은 항상 다시 조립한다. | EB1 검토 지적 18건 가운데 고객별 문구 수정은 0건이다. | 고객 특화 문구가 필요하면 카드 변형을 만들어야 한다. |
| MCP 서버는 브랜치의 자체 구현(`packages/mcp/protocol.mjs`)을 확장하고, SDK를 추가하지 않는다. | 브랜치 서버는 initialize, ping, tools/list, tools/call만 처리하므로, 클라이언트가 도구 목록 밖의 기능에 접근할 수 없다. | 프로토콜 버전 대응을 직접 관리해야 한다. |
| 리소스와 프롬프트는 제공하지 않고, 작업 순서와 검토 지시문은 Hermes Skills로 제공한다. | 브랜치의 서버와 Hermes 설정이 리소스와 프롬프트를 끄고, Skills 8종으로 작업 순서를 전달한다. | 검토 규칙을 바꾸면 앱의 검사와 Skills 파일을 함께 갱신해야 한다. |
| 책자 형식 `booklet-6p`를 `booklet-v1`과 함께 둔다. | 기존 캠페인 설정과 테스트를 유지하면서 6쪽 형식으로 전환할 수 있다. | 준비 흐름에 형식별 분기가 생긴다. 따라서 6단계에서 형식별 처리를 객체 1개로 모은다. |
| 팩 도구는 캠페인 형식과 무관하게 제공하고, 업체 처리 도구는 책자 형식 캠페인에서만 제공한다. | 업종 팩 작성과 미리보기는 발송 캠페인이 없어도 실행해야 한다. | 서버 구성 조건이 늘어난다. |
| 고객 브랜드 색은 새 추출 도구 대신 브랜치의 `brand-kit` Skill과 `record_facts`(`brand_color` 사실)로 기록하고, 색 역할(주 색, 보조 색)은 `save_booklet_profile`에서 지정한다. | 조사는 Hermes가 담당하고 앱은 근거와 형식을 검사한다는 v0.7 원칙을 따른다. 또한 외부 사이트에 접속하는 도구를 서버에 추가하지 않는다. | 중립색 제외와 유사 색 병합은 자동 추출 대신 검사 규칙과 Skills 지시로 처리한다. |
| Hermes 설정은 샘플링, 리소스, 프롬프트를 끄고 도구 포함 목록을 사용한다. | 브랜치의 `integrations/hermes/sync.mjs`가 이 설정(`timeout: 3600`, `sampling.enabled: false`, `tools.include`)을 검사한다. 또한 Hermes 문서(2026-09-27 확인) 기준으로 샘플링 기본값은 켜짐이다. | `trust` 등급은 7단계에서 설치 버전을 확인한 뒤 정한다. |

### 2.3 MCP 도구

서버 이름은 `cal`이고, 서버와 `tools.include`에는 접두어 없는 이름을 쓴다(`packages/mcp/tools.mjs`). 브랜치 문서(2026-09-25)는 Hermes의 대화 표시 이름을 `mcp_cal_<도구>`로 기록했으나, Windows에 설치한 Hermes 0.21.5의 `mcp_prefixed_tool_name('cal', 'preview_booklet')`은 `mcp__cal__preview_booklet`을 반환했다. 따라서 예약 프롬프트와 Skills는 `mcp__cal__<도구>`로 갱신했다. Mac mini 설치 버전은 배포 전에 다시 확인한다.

| 구분 | 도구 | 단계 | 쓰기 | 설명 |
|---|---|---|---|---|
| 업체 처리(병합으로 제공) | `next_work`, `get_account`, `get_master`, `record_facts`, `classify`, `run_orchard`, `record_review`, `save_email_draft`, `mark_ready`, `propose_improvement`, `status` | 병합 | 예(`get_account`, `get_master`, `status` 제외) | 처리권 발급, 업체 정보, 승인된 마스터 조회, 사실 기록, 분류, 책자 계획, 검토 기록, 메일 초안, 발송 대기 이동, 개선 제안, 현황 |
| 업체 처리(이전 형식) | `save_booklet_ir`, `render_booklet` | 병합 | 예 | `booklet-v1` 캠페인에서만 제공한다. |
| 팩 조회 | `list_packs`, `get_card` | 3 | 아니요 | 업종과 카드 목록, 카드가 요구하는 고객 정보 항목과 대체 문구 조건 |
| 고객 책자 미리보기 | `validate_profile`, `preview_booklet`, `get_run` | 3 | `preview_booklet`만 파일 쓰기 | 처리권 없이 고객 정보로 조립, 렌더링, 검사를 실행하고 결과를 실행 기록으로 저장한다. |
| 업체 처리(6쪽 형식) | `save_booklet_profile`, `render_booklet`(형식별 처리) | 4 | 예 | 처리권으로 고객 정보를 저장하면 앱이 승인된 카드로 IR을 다시 조립하고, 렌더링과 검사를 실행한다. |
| 팩 작성 | `save_card_draft`, `generate_scene_image`, `register_scene_image`, `propose_pack_change` | 5 | 예 | 카드 초안 검증, 장면 이미지 생성과 등록, 팩 수정 제안. 가상 고객 미리보기는 `preview_booklet`을 사용한다. |

반면 카드 승인, 마스터 콘텐츠 수정, 발송, 한도 변경, 연락 중지 해제는 도구로 제공하지 않는다. 또한 이전 계획의 `revise_slots`는 `save_booklet_profile`의 재저장으로 대체하므로, 고객별 수정은 고객 정보의 개인화 값으로 제한된다. 마지막으로 이전 계획의 리소스와 프롬프트는 제공하지 않고, 검토 지시문은 브랜치의 Skills(`booklet-build`, `booklet-review`)를 6쪽 형식에 맞게 갱신해 전달한다.

### 2.4 카드 원본 형식 초안

아래 예시는 EB1 카드 원본의 일부이며, 형식은 1단계에서 확정한다. 카드는 고객 정보에서 읽을 값(`slots`), 허용 함수로 계산할 값(`derive`), IR 템플릿(`ir`)으로 구성한다. 또한 `status`는 초안(`draft`)과 승인(`approved`)만 허용하며, 승인 상태는 명령줄 승인으로만 설정한다.

```yaml
schema: cal-booklet-card/v0.1
id: EB1
industry_id: education
segment_id: foreign_language_academy
perspective: franchise_headquarters
status: approved
version: 1
features_used: [F01, HQ, F02, N08, APR, ONB]
slots:
  brand: {label: 브랜드명, required: true}
  site: {label: 사업장 낱말}
  site_total: {label: '{SITE} 수', type: integer, format: count}
derive:
  SITE: {fn: coalesce, args: [$site, $pack.site_default]}
  total: {fn: coalesce, args: [$site_total, 40]}
  pending_cells: {fn: grid_positions, args: [$total, [0.113, 0.371, 0.774]]}
ir:
  pages:
    - number: 1
      headline:
        $if: $site_total
        $then: ['{brand} 본사는 {SITE} {total|count} 가운데', '확인이 필요한 {SITE}에만 연락합니다.']
        $else: ['{brand} 본사는', '확인이 필요한 {SITE}에만 연락합니다.']
```

## 3. 의존성

### 3.1 시작 전 준비

- [x] 사용자 승인 (2026-09-27)
- [x] 현재 시안의 입력과 IR을 `fixtures/booklet/`로 복사한다. `runtime/`은 Git 추적 대상이 아니므로, 골든 테스트의 기준 자료는 추적되는 위치에 있어야 한다.
- [x] 3단계 전: `claude/wizardly-turing-h5q3mf` 브랜치의 처리 방식을 정한다(8장 7번). 사용자는 브랜치 전체 병합을 선택했고, 병합 커밋은 `88869ce`이다. 따라서 v0.7 구현(MCP 서버와 업체 처리 도구 13개, Hermes Skills 8종, 마스터 콘텐츠 YAML, 이전 형식의 책자 렌더러, DB 마이그레이션 004와 005)과 `packages/runtime/` 모듈이 master에 들어왔고, `scripts/cli.mjs`와 기존 테스트 5개 파일이 실행된다.
- [x] 병합 후 정리: 작업 트리의 컨셉 헌장과 기능 대장 변경을 `master/*.yaml`로 옮기고 문서를 다시 생성했다(10장 메모). 또한 병합 후 새로 실행된 테스트의 실패 4건을 수정했다.

### 3.2 외부 패키지와 실행 환경

| 항목 | 버전 | 사용 단계 | 비고 |
|---|---|---|---|
| `yaml` | 2.9.1 | 1 | 인프라 계층의 팩 저장소에서만 사용한다. |
| MCP 프로토콜 | 브랜치 자체 구현 | 3 | `packages/mcp/protocol.mjs`. 외부 SDK를 추가하지 않는다. |
| `playwright` | 1.63.0 | 2 | 기존 의존성 |
| Node | 개발 PC 22.20.0, Mac mini 24 | 전체 | `npm run check`와 배포 시험 일부는 Node 24에서만 실행된다. |
| Codex CLI | Mac mini 설치 버전 | 5 | 버전 업그레이드는 사용자 확인 후 실행한다. |
| 글꼴 | `assets/fonts/PretendardVariable.woff2` | 2 | v0.7 병합으로 저장소에 포함되었다. StoreManager 사본과 SHA-256이 같다. |
| StoreManager 사본 | 커밋 2fb2894e 이후 | 2 | 마스코트 경로 |

## 4. 테스트 전략

테스트는 기존 형식(`node:test`, `tests/*.test.mjs`)을 따르고, 브라우저가 필요한 테스트는 `tests/browser/`에 둔다. 각 단계는 실패하는 테스트를 먼저 작성하며, 커버리지는 `node --test --experimental-test-coverage`로 측정한다. 또한 병합 후 개발 PC에서 실패하는 기존 테스트는 배포 시험 5건(Windows `tar`의 한글과 공백 경로 처리, Node 24 요구)이므로, 새 테스트는 모두 통과하고 기존 실패 수는 늘지 않아야 한다. 마지막으로 Windows는 다른 핸들이 연 파일의 교체를 거부하므로, 파일을 교체하는 새 코드는 경합 실패를 처리하고 병렬 부하 조건에서 반복 시험한다.

| 종류 | 대상 | 목표 |
|---|---|---|
| 단위 | 도메인(템플릿, 조사, 파생 값, 표현 규칙, 브랜드 색 규칙) | 90% 이상 |
| 단위 | 응용 계층(메모리 포트 구현 사용) | 80% 이상 |
| 통합 | YAML 저장소, Playwright 렌더러, MCP 서버(`handle()` 직접 호출과 stdio 실행), 업체 처리 흐름(PGlite) | 핵심 흐름 |
| 종단 | Mac mini Hermes에서 고객 책자 1건 생성 | 7단계 수동 확인 |

## 5. 구현 단계

### 1단계: 도메인 모델과 조립 규칙

**목표**: 카드 원본과 고객 정보로 IR을 조립하는 순수 함수를 구현하고, EB1과 B3 카드의 조립 결과가 현재 시안 IR과 일치하게 한다.
**상태**: 완료 (2026-09-27)
**예상 시간**: 4시간

#### RED: 실패하는 테스트 작성

- [x] 1.1 조사 처리 테스트: 받침 유무에 따른 이/가, 은/는, 을/를, 과/와, 으로/로 선택, 'ㄹ' 받침의 '로', 한글이 아닌 끝 글자 처리
  - 파일: `tests/booklet-korean.test.mjs`
- [x] 1.2 템플릿 해석 테스트: 치환, 조사, `count` 형식, 원형 값, 조건, 없는 값 참조 오류, 허용하지 않은 함수 오류
  - 파일: `tests/booklet-template.test.mjs`
- [x] 1.3 고객 정보 검증 테스트: 근거 ID가 없는 값 거부, 없는 사실 ID 거부, 브랜드 색 형식과 역할 검사
  - 파일: `tests/booklet-profile.test.mjs`
- [x] 1.4 조립 골든 테스트: EB1 카드와 고객 정보 4종(외대HS, 가상 고객, 가상 고객 149곳, 정보 부족 고객), B3 카드와 커피니 고객 정보
  - 파일: `tests/booklet-compose.test.mjs`, `tests/booklet-pack-repository.test.mjs`, 기준 자료: `fixtures/booklet/golden/`
  - 결과: 모듈이 없어 테스트 파일 5개가 모두 실패하는 것을 구현 전에 확인했다.

#### GREEN: 최소 구현

- [x] 1.5 도메인: `errors.mjs`, `korean.mjs`, `template.mjs`, `derive.mjs`, `profile.mjs`, `compose.mjs`
- [x] 1.6 팩 원본: `master/packs/education/pack.yaml`, `cards/EB1.yaml`, `master/packs/cafe_restaurant/pack.yaml`, `cards/B3.yaml`, 장면 이미지 6장
- [x] 1.7 인프라: `yaml-pack-repository.mjs`
- [x] 1.8 고객 정보 변환: 시안의 입력 4종과 커피니 입력을 `cal-booklet-profile/v0.1` 형식으로 변환해 `fixtures/booklet/profiles/`에 저장

#### REFACTOR: 정리

- [x] 1.9 오류 경로 테스트 추가, 카드 형식 설명 `master/packs/README.md`, 기준 자료 기록 `fixtures/booklet/README.md` 작성

#### 품질 게이트

- [x] 테스트를 먼저 작성하고 실패를 확인했다.
- [x] 새 테스트 43건이 모두 통과하고, 기존 실패 수가 늘지 않았다(전체 181건 가운데 실패 10건, 모두 기존 실패).
- [x] 새 파일 12개가 `node --check`를 통과한다.
- [x] 도메인 파일이 외부 패키지와 `node:` 모듈을 가져오지 않는다.
- [x] 도메인 커버리지: 줄 100%, 분기 94.7~100%. 인프라(`yaml-pack-repository.mjs`) 줄 96.4%

```bash
node --test tests/booklet-*.test.mjs
node --test --experimental-test-coverage tests/booklet-*.test.mjs
grep -rnE "from '(yaml|playwright|@modelcontextprotocol|node:)" packages/booklet/domain
npm test
```

### 2단계: 렌더러와 검사 어댑터

**목표**: 시안 렌더러와 검사기를 포트 뒤로 옮기고, EB1 1회차와 커피니 10회차의 결과가 현재와 같게 한다. 이어서 EB1 검토에서 확인한 공통 규칙 수정을 반영한다.
**상태**: 완료 (2026-09-27)
**예상 시간**: 3시간

#### RED

- [x] 2.1 표현 규칙 단위 테스트: 시안 `check.json`의 오류와 경고를 기대값으로 사용한다(숫자 출처, 익명 표기, 사업장 낱말, 서비스 설명, 금지 표현, 렌더러 고정 문자열, 브랜드 층, 글 예산).
  - 파일: `tests/booklet-rules.test.mjs`, `tests/booklet-brand.test.mjs`, `tests/booklet-application.test.mjs`
- [x] 2.2 렌더러 통합 테스트: 같은 IR과 자산으로 만든 HTML과 측정값이 시안 렌더러 결과와 일치한다.
  - 파일: `tests/booklet-html.test.mjs`(브라우저 없이 HTML 비교), `tests/browser/booklet-render.test.mjs`(카드 조립부터 렌더링까지)
  - 결과: 모듈이 없어 테스트 파일 4개가 실패하는 것을 구현 전에 확인했다.
- [x] 2.3 공통 규칙 추가 테스트: 규칙 16을 모든 브랜드 색에 적용, 파생 색 규칙 기록, 다른 업종 카드와 낱말만 다른 문장 경고
  - 파일: `tests/booklet-rules.test.mjs`, `tests/booklet-brand.test.mjs`, `tests/booklet-cross-industry.test.mjs`, `tests/booklet-assets.test.mjs`
  - 결과: 모듈이 없거나 기대값이 달라 테스트 9건이 실패하는 것을 구현 전에 확인했다.

#### GREEN

- [x] 2.4 `domain/brand.mjs`, `domain/rules/`(`check.mjs`, `cross-industry.mjs`, `strings.mjs`), `infrastructure/playwright-renderer.mjs`, `infrastructure/renderer/`(`html.mjs`, `metrics.mjs`), `infrastructure/asset-resolver.mjs`, `infrastructure/markdown-feature-ledger.mjs`, `application/render-booklet.mjs`, `application/check-booklet.mjs`
- [x] 2.4a 기준 자료 보강: 가상 고객 2종(149곳, 정보 부족)의 렌더링 기준을 추가하고, B3 기준 HTML을 업종 공통 시안 렌더러의 결과로 교체했다(`fixtures/booklet/README.md` 3장).

#### REFACTOR

- [x] 2.5 렌더러의 HTML 생성 코드를 쪽 원형별 함수로 분리: 쪽 역할별 함수 6개(`promisePage` 등), 쪽 순서 검사, 문자열 순회 함수 공통화, 자산 경로 검사를 `AssetResolver`로 분리

#### 품질 게이트

- [x] EB1과 커피니의 HTML과 측정값이 시안 결과와 일치한다(공통 규칙 수정 전). 가상 고객 2종도 일치한다.
- [x] 규칙 단위 테스트와 브라우저 테스트가 통과한다(단위 78건, 브라우저 5건).
- [x] 도메인 규칙 파일이 외부 패키지와 `node:` 모듈을 가져오지 않고, 응용 계층은 인프라 계층을 가져오지 않는다.
- [x] 8장 1번과 2번 결정 전에는 제목 강조 방식과 글자 크기를 바꾸지 않는다(CSS 변경 없음).
- [x] 새 파일 11개가 `node --check`를 통과한다.
- [x] 커버리지: 도메인 줄 100%, 분기 90.7~100%. 인프라 줄 100%(`yaml-pack-repository.mjs` 96.4%), 응용 계층 100%
- [x] 전체 테스트 222건 가운데 212건이 통과하고, 실패 10건은 모두 1단계와 같은 기존 실패다.

```bash
node --test tests/booklet-*.test.mjs
node --test tests/browser/booklet-render.test.mjs
node --test --experimental-test-coverage tests/booklet-*.test.mjs
grep -rnE "from '(yaml|playwright|@modelcontextprotocol|node:)" packages/booklet/domain
npm test
```

### 3단계: MCP 서버에 팩 도구 추가

**목표**: 브랜치의 CAL MCP 서버에 처리권 없는 팩 도구 5종(`list_packs`, `get_card`, `validate_profile`, `preview_booklet`, `get_run`)을 추가한다. 팩 도구는 캠페인 형식과 무관하게 제공하고, DB 없이 동작해야 한다.
**상태**: 완료 (2026-09-27)
**예상 시간**: 3시간

#### RED

- [x] 3.1 응용 계층 테스트: 팩과 카드 목록(승인 상태, 카드가 요구하는 고객 정보 항목), 고객 정보 검증(빠진 필수 항목, 근거 없는 값, 브랜드 색 형식), 미리보기(조립, 렌더링, 검사 순서와 실행 기록 저장), 같은 입력의 재실행이 같은 실행 ID를 반환하는지 확인한다.
  - 파일: `tests/booklet-preview.test.mjs`(메모리 포트와 기준 렌더링 결과를 반환하는 가짜 렌더러 사용)
- [x] 3.2 파일 실행 기록 저장소 테스트: 입력 해시로 만든 실행 ID, 결과 파일 목록, 저장 폴더 밖 경로 거부, Windows의 동시 저장 경합 처리
  - 파일: `tests/booklet-run-repository.test.mjs`
- [x] 3.3 서버 계약 테스트: 도구 목록에 팩 도구 5종이 있고, 읽기 도구의 `readOnlyHint`가 참이다. 또한 금지 기능(승인, 마스터 수정, 발송)이 없고, 입력 스키마 위반은 `INVALID_ARGUMENTS`로 거부된다. 마지막으로 책자 형식이 아닌 캠페인 설정에서는 팩 도구만으로 서버가 시작된다.
  - 파일: `tests/mcp-packs.test.mjs`(`handle()` 직접 호출), `tests/mcp.test.mjs`의 도구 목록 테스트(13개에서 18개로 변경)
  - 결과: 구현 전에 모듈이 없어 테스트 파일 4개가 실패하는 것을 확인했다.
- [x] 3.4 브라우저 테스트: stdio로 실행한 서버에서 `preview_booklet`으로 외대HS어학원 고객 정보를 렌더링하고, 결정적 검사 오류가 0건이다. 또한 표준 출력에 프로토콜 밖의 글자가 없다.
  - 파일: `tests/browser/mcp-preview.test.mjs`(구현 전에 작성했다. 고정 자료 모드 서버를 `scripts/mcp-server.mjs`로 실행하며, 약 10초가 걸린다.)

#### GREEN

- [x] 3.5 `application/`(`list-packs.mjs`, `get-card.mjs`, `validate-profile.mjs`, `preview-booklet.mjs`, `get-run.mjs`), `infrastructure/file-run-repository.mjs`, 구성 루트 `infrastructure/booklet-service.mjs`. 실행 결과는 `<dataDir>/booklet-runs/<run_id>/`에 저장한다.
- [x] 3.6 `packages/mcp/pack-tools.mjs`(도구 정의와 입력 스키마), `packages/mcp/index.mjs`의 구성 변경(팩 도구는 항상 연결하고, 업체 처리 도구는 책자 형식 캠페인에서만 연결한다). Hermes 도구 포함 목록은 7단계에서 갱신하므로, 브랜치의 `TOOL_NAMES`와 별도로 팩 도구 이름 목록(`PACK_TOOL_NAMES`)을 둔다.

#### REFACTOR

- [x] 3.7 책자 오류(`BookletError`의 `code`, `details`)를 브랜치의 도구 오류 형식(`isError`, 세부 항목 30개 제한)으로 전달하는 처리를 한 곳(`pack-tools.mjs`의 `toolError`)으로 모은다. 또한 도구 설명 문장을 문체 규칙에 맞게 정리하고, 커버리지 보강 테스트(`tests/booklet-service.test.mjs`, 카드 기본값, 미리보기 기본값)를 추가했다.
- [x] 3.8 코드 검토 반영(High 2건, Medium 2건, Low 1건). 5건을 모두 실패하는 테스트로 재현한 뒤 수정했다.
  - 검사 규칙: 사업장 낱말을 정규식에 그대로 넣던 2곳이 값을 문자열로 비교한다.
  - 실행 ID: 조립 IR에 더해 카드 상태와 버전, 고객 정보, 이미지와 글꼴 파일 내용(`renderer.fingerprint`), 코드 버전(책자 소스 파일과 Playwright 버전), 기능 대장을 반영한다.
  - 실행 기록: 실패한 미리보기의 준비 폴더를 삭제하고(`runs.discard`), 1시간 지난 준비 폴더를 정리하며, 손상된 `run.json`의 폴더는 `.corrupt-*`로 옮긴다.
  - 고객 정보: 카드가 읽는 텍스트 값은 문자열이어야 하고 길이는 값 60자, 인용 문장 200자 이하다. 정수 값은 0~10000이며, 카드의 항목 정의(`min`, `max`, `max_length`)로 바꿀 수 있다.
  - 축소 이미지 캐시: 원본 경로와 수정 시각 대신 파일 내용으로 구분한다.

#### 품질 게이트

- [x] stdio로 실행한 서버가 초기화, 도구 목록, 도구 호출에 응답하고, 표준 출력에 프로토콜 밖의 글자가 없다.
- [x] 금지 기능(승인, 마스터 수정, 발송)이 도구 목록에 없다(도구 18개 전체에 금지 이름 검사 적용).
- [x] 팩 도구는 DB 없이 동작하고, 책자 응용 계층은 `packages/mcp/`와 인프라 계층을 가져오지 않는다.
- [x] 기존 MCP 테스트(`tests/mcp.test.mjs`, `tests/booklet-flow.test.mjs`)가 통과한다. 도구 목록 테스트만 팩 도구 5종을 포함하도록 바꿨다.
- [x] 커버리지: 도메인과 응용 계층 줄 100%, 분기 90.7~100%. `file-run-repository.mjs` 줄 100%, 분기 92.2%. `pack-tools.mjs`와 `mcp/index.mjs` 줄 100%
- [x] 전체 테스트 337건 가운데 332건이 통과하고, 실패 5건은 병합 후와 같은 기존 배포 시험이다. 브라우저 테스트 7건이 통과한다.
- [x] 코드 검토의 지적 사항 5건을 처리했다(3.8).

```bash
node --test tests/booklet-*.test.mjs tests/mcp*.test.mjs
node --test tests/browser/booklet-render.test.mjs tests/browser/mcp-preview.test.mjs
grep -rnE "from '(\.\./)+(mcp|prep|core)/" packages/booklet/domain packages/booklet/application packages/booklet/infrastructure
npm test
```

### 4단계: 6쪽 형식의 책자 작성과 렌더링 연결

**목표**: `booklet-6p` 캠페인에서 업체 1곳이 booklet_write와 render 단계를 통과하게 한다. 앱은 기록된 사실과 Orchard 계획으로 고객 정보 초안을 만들고, Hermes는 처리권으로 고객 정보를 저장한다. 이어서 앱이 승인된 카드로 IR을 다시 조립하고, 렌더링과 결정적 검사를 실행한다.
**상태**: 완료 (2026-09-27)
**예상 시간**: 4시간

#### RED

먼저 2단계 뒤로 미뤘던 공통 표현 수정(8장 1번, 2번)을 위임 결정에 따라 처리한다. 이 수정은 기준 자료를 바꾸므로, 6쪽 형식의 업체 처리 흐름보다 먼저 끝내야 한다.

- [x] 4.0a 제목 강조 방식 테스트(D-P1): 주 색의 흰 바탕 대비가 3 미만이면 `band`, 3 이상이고 기본 글자색 #1a1d21과의 대비가 2 미만이면 `tint`, 나머지는 `text`다. `tint`는 강조 낱말에 주 색 글자와 파생 배경색(`bg`)을 적용하고, `theme.json`의 `derivation`과 검사 메모에 방식을 기록한다. 예를 들어 #002d56은 `tint`, #1F4E9C는 `text`, #F5C400은 `band`다.
  - 파일: `tests/booklet-brand.test.mjs`, `tests/booklet-html.test.mjs`, `tests/booklet-rules.test.mjs`
- [x] 4.0b 글자 크기 테스트(D-P2): '예시 화면'과 '예시 장면' 표시, 1쪽 서비스 설명, 3쪽 이름표가 26px 이상이고, 이름표의 글자색이 #374151이다. 또한 검사 규칙이 세 요소의 최소 크기를 확인하고, 기준 자료 4종의 측정값에 넘침이 없다.
  - 파일: `tests/booklet-html.test.mjs`, `tests/booklet-rules.test.mjs`, `tests/browser/booklet-render.test.mjs`
- [x] 4.1 고객 정보 초안 테스트: 기록된 사실(`F1` 형식 ID)과 Orchard 계획의 대표 카드로 `cal-booklet-profile/v0.1` 초안을 만들고, 카드가 요구하는 항목 가운데 빠진 항목과 사용할 수 있는 근거 ID를 표시한다. 또한 `brand_color` 사실이 2개 이상이면 색 역할 지정이 필요하다고 표시한다. 마지막으로 업체의 세부 업종이 카드의 `segment_id`나 등록 변형과 다르면 초안을 만들지 않는다(D-HO1).
  - 파일: `tests/booklet-profile-draft.test.mjs`
- [x] 4.2 `save_booklet_profile` 테스트(PGlite): 처리권이 없거나 단계가 다르면 거부하고, 기록되지 않은 근거 ID와 기록된 사실과 다른 색 값을 거부한다. 또한 저장할 때마다 `booklet_versions`에 새 버전을 만들고, IR은 승인된 카드로 다시 조립한다.
- [x] 4.3 `render_booklet` 형식별 처리 테스트: `booklet-6p` 버전은 렌더러 포트와 결정적 검사를 실행하고, 검사 오류나 레이아웃 문제가 있으면 수정 지시와 함께 booklet_write 단계로 돌아간다. 또한 `booklet-v1` 캠페인의 기존 테스트는 그대로 통과한다.
- [x] 4.4 설정 테스트: `proposal_format: 'booklet-6p'`의 필수 설정(업종별 승인 팩, 운영 모드의 `booklet.sender.company`와 `booklet.sender.contact`)을 검사한다. 고정 자료 모드와 미리보기는 기본 자리 표시를 유지한다(D-P5).
- [x] 4.5 재사용 테스트: EB1 카드를 고객 3곳(외대HS어학원, 두 번째 실제 고객, 가상 고객)에 적용해 결정적 검사 오류가 0건이다.

#### GREEN

- [x] 4.0c `domain/brand.mjs`, `infrastructure/renderer/html.mjs`, `domain/rules/check.mjs` 수정. 기준 자료 4종을 다시 렌더링하고, 바뀐 기준 자료와 이유를 `fixtures/booklet/README.md`에 기록한다. D-P1로 바뀌는 기준 자료는 외대HS어학원(`EB1-hufshs`)뿐이다.
- [x] 4.6 `application/draft-profile.mjs`, 준비 흐름(`packages/prep/service.mjs`)의 형식별 처리(책자 초안, 고객 정보 저장, 렌더링 단계), `packages/mcp/tools.mjs`의 `save_booklet_profile`과 형식별 도구 목록, `packages/core/config.mjs`의 `booklet-6p` 검사
- [x] 4.7 저장 열이 부족하면 추가 전용 마이그레이션 `006`(예: `booklet_versions`의 형식과 고객 정보 열)을 작성하고, `release.contract.json`의 스키마 범위를 함께 올린다.
- [x] 4.8 두 번째 실제 고객의 사실 수집: `runtime/pipeline-test-v0.7/eb1/candidates.md`의 후보 가운데 1곳을 선택하고, 정보공개서와 공식 사이트만 사용한다.

#### REFACTOR

- [x] 4.9 두 형식의 공통 처리(버전 저장, 수정 지시 반환)를 함수로 분리한다.

#### 품질 게이트

- [x] D-P1, D-P2의 표현 수정 뒤 EB1 기준 자료 3종의 결정적 검사 오류가 0건이고, B3는 기존의 '공식 브랜드 색 없음' 오류 1건만 남는다. 바뀐 기준 자료의 이유가 기록되어 있다.
- [x] 처리권이 없거나 만료되었거나 다른 단계인 쓰기 요청이 모두 거부된다.
- [x] 6쪽 형식에는 IR을 직접 저장하는 도구가 없고, 고객별 수정은 고객 정보 저장으로만 실행된다.
- [x] 고객 3곳의 결정적 검사 오류가 0건이다.
- [x] `booklet-v1` 캠페인의 기존 테스트가 모두 통과한다.

### 5단계: 업종 팩 작성 기능

**목표**: Hermes가 업종 팩의 카드 초안을 작성하고, 장면 이미지를 생성하거나 등록하고, 가상 고객 미리보기와 수정 제안을 실행할 수 있게 한다. 카드 초안과 수정 제안은 데이터 폴더에 저장하고, 카드 승인과 저장소 반영은 명령줄로만 실행한다.
**상태**: 완료 (2026-09-28)
**예상 시간**: 4시간

#### RED

- [x] 5.1 카드 초안 검증 테스트: 스키마, 슬롯 선언, 조사 표기, 기능 ID와 기능 대장 상태(컨셉 밖 기능과 보류 후보 거부), 금지 표현, 헌장의 판매 사용 보류 문구(`withheld_phrases`, D-P9. 6쪽 검사 규칙에는 아직 없다), 업종 간 문장 대조 경고(`domain/rules/cross-industry.mjs`)와 사람이 유지하기로 한 문장의 검토 기록(같은 경고를 반복하지 않음), 렌더러 오류 코드(`RENDER_*`)의 전달, 가상 고객 3종의 조립 성공
- [x] 5.2 Codex 이미지 생성 어댑터 테스트: 가짜 실행 파일로 인자, 입력 이미지, 제한 시간, 결과 복사, 실패 시 재시도 가능 오류를 확인한다.
- [x] 5.3 등록 도구 테스트: 형식과 크기 검사, 1400px JPEG 변환, 사람 확인 대기 상태
- [x] 5.4 제안과 승인 테스트: 도구로는 승인할 수 없고, `node scripts/cli.mjs pack-approve`만 초안을 `master/packs/`에 반영하고 상태를 `approved`로 바꾸며, 버전과 변경 기록을 남긴다.

#### GREEN

- [x] 5.5 응용 계층 4종(`save-card-draft`, `generate-scene-image`, `register-scene-image`, `propose-pack-change`), `infrastructure/codex-image-generator.mjs`, `packages/mcp/pack-tools.mjs`의 작성 도구, 명령 `pack-approve`와 `pack-proposals`
- [x] 5.6 개선 흐름 검증: EB1 검토의 교육 팩 지적 10건을 `propose_pack_change`로 기록하고, 사용자가 승인한 항목만 반영한다. 제안에는 위임 결정 D-R1(2쪽 결과 문구), D-R2(2쪽 제목 낱말 유지), D-P3(5쪽 질문 2의 답), D-P5(QR 표시 '예시 화면 체험')를 포함한다.

#### REFACTOR

- [x] 5.7 초안 검증 오류 메시지를 Hermes가 수정할 수 있는 형식(경로, 규칙, 예시)으로 정리한다.

#### 품질 게이트

- [x] 승인 상태를 바꾸거나 저장소의 `master/`에 쓰는 도구가 없다.
- [x] Codex CLI 호출 1회가 이미지 1장만 처리하고, 제한 시간 안에 끝나거나 재시도 가능 오류를 반환한다.
- [x] 업로드 금지 자산(마스코트 원본, 고객 공식 사진)이 이미지 생성 입력으로 전달되지 않는다.

### 6단계: 6쪽 형식의 검토와 발송 준비 연결

**목표**: `booklet-6p` 버전으로 Orchard 계획, 검토 기록, 메일 초안, 발송 대기 이동을 실행한다. 또한 이전 형식과 6쪽 형식의 처리를 객체 1개로 모은다.
**상태**: 완료 (2026-09-28)
**예상 시간**: 4시간

#### RED

- [x] 6.1 Orchard 계획 테스트: 6쪽 형식에서는 대표 카드가 업체 업종의 승인된 팩 카드이고, 관점과 세부 업종이 맞아야 한다(D-P8). 6쪽 계획은 팩 카드 ID 형식의 `hero_card_id`만 요구하고 보조 카드를 받지 않는다. 또한 개인화 값은 기록된 사실의 근거 ID를 가져야 한다. 가짜 Orchard를 사용한다.
- [x] 6.2 검토 기준 테스트: 브랜치의 앱 검토 기준(고객사 사실 1개 이상, 자주 받는 질문 4개 주제)을 6쪽 구성의 쪽 역할(`pain`, `reassure`)에 맞게 적용하고, 검토한 버전이 최신 렌더링 버전과 다르면 거부한다. 또한 수정은 최대 2회이며, 2회차 뒤에는 바뀐 고객 정보 값의 차이 목록만 컨셉 관점으로 다시 확인하고, 실패하면 사용자 확인 대기로 보낸다(D-T7).
- [x] 6.3 발송 준비 테스트: 통과한 검토, 렌더링 파일(6쪽 PNG, PDF), 메일 초안이 같은 책자 버전일 때만 발송 대기로 이동하고, 첫 캠페인 처음 10건은 사용자 확인을 기다린다. 또한 발신 정보 자리 표시가 남은 책자는 발송 대기로 이동하지 않고(D-P5), 메일 본문에는 업체별 자료 링크를 누를 수 있게 넣는다.

#### GREEN

- [x] 6.4 준비 흐름의 형식별 처리(Orchard 계획 검사, 검토 기준, 발송 준비), Skills `booklet-build`, `booklet-review`, `brand-kit`의 6쪽 형식 갱신(색 역할 기록, 네 관점 검토, 6쪽 형식 도구 이름). 또한 Orchard 저장소 분석에서 StoreManager의 `docs/biz`, `docs/audits`를 제외한다(D-T6).

#### REFACTOR

- [x] 6.5 형식별 처리를 객체 1개(`booklet-v1`, `booklet-6p`)로 모으고, 두 형식에 같은 계약 테스트를 실행한다.

#### 품질 게이트

- [x] 예산 한도를 넘는 Orchard 호출이 거부된다.
- [x] 발송 도구가 없고, 발송은 기존 Outbox 규칙으로만 실행된다.
- [x] 두 형식의 계약 테스트가 모두 통과한다.

### 7단계: Hermes 연결과 재사용 검증

**목표**: Mac mini의 Hermes 설정에 팩 도구와 Skills를 추가하고, 새 업종 팩으로 재사용을 검증한다.
**상태**: 진행 중
**예상 시간**: 3시간

#### RED

- [x] 7.1 Hermes 설정 생성 테스트: `mcp_servers.cal`의 도구 포함 목록에 팩 도구(`PACK_TOOL_NAMES`)가 들어가고, `timeout`, `connect_timeout`, `sampling.enabled: false`, 리소스와 프롬프트 끄기를 유지한다. 또한 `env`에 `CAL_STOREMANAGER_ROOT`가 들어가고(D-P6), `trust: full`을 설정한다(D-O4). 마지막으로 Skill `booklet-pack-author`를 생성하고, 기존 Hermes 소유 파일을 보존한다.
- [x] 7.1a 실행 기록 정리 명령 테스트(D-O3): 30일이 지난 미리보기 실행 폴더를 기본 모드에서는 목록으로만 출력하고, `--apply`에서만 삭제한다. 준비 폴더와 손상 폴더(`.staging-*`, `.corrupt-*`)도 같은 기준으로 처리한다.

#### GREEN

- [x] 7.2 `integrations/hermes/sync.mjs` 갱신, Skill `booklet-pack-author` 작성, 실행 기록 정리 명령(`scripts/cli.mjs`), `doctor:mac`의 마스코트 파일 확인
- [ ] 7.3 Mac mini 연결 시험: 설치된 Hermes 버전, 도구 표시 이름(`mcp_cal_` 또는 `mcp__cal__`), 제한 시간 설정, `trust` 등급의 실제 동작을 확인하고, 고객 책자 1건을 생성한다. StoreManager 사본은 D-P6의 기본 위치나 기존 사본 경로를 사용한다. Windows 선행 시험에서는 Hermes v0.21.5를 설치해 22개 도구 조회와 가상 고객 책자 생성을 확인했다. Mac mini 시험은 접속 정보와 운영 설정이 없어 남았다.
- [x] 7.3a Windows 선행 시험: 사용자의 판단 위임에 따라 기존 Codex 로그인을 별도 Hermes 홈에 연결했다. `gpt-6-sol`이 `list_packs`, `get_card`, `validate_profile`, `preview_booklet`, `get_run`을 직접 호출했고, 승인된 CR1으로 PNG 6장과 PDF를 생성했다. CLI 도구 선택은 `--toolsets cal`, 모델에 표시되는 이름은 `mcp__cal__<도구>`다. 쓰기 도구인 미리보기는 `trust: full`에서 추가 확인 없이 완료됐다.
- [ ] 7.4 재사용 검증: 소매 C-R1 또는 생활서비스 HC1 팩을 팩 작성 흐름으로 만들고, 승인 후 실제 고객 2곳에 적용한다. C-R1은 사용자 판단 위임에 따라 문구·장면을 검토하고 `master/packs/retail/`에 CR1 v1로 승인했다. 가상 고객 3곳의 최신 미리보기와 승인 근거를 보관했다. CU 공식 매장찾기의 후보 2곳은 가맹점주 운영 여부가 미확인이므로 실제 고객 2곳 적용은 남았다.

#### REFACTOR

- [x] 7.5 배포 문서와 v0.7 설계 8.1장(도구 목록, 도구 표시 이름) 갱신

#### 품질 게이트

- [x] Windows Hermes에서 CAL 도구 목록(업체 처리 도구 13종과 팩 도구 9종)이 조회된다. Mac mini 확인은 7.3에 남았다.
- [x] 새 업종 팩이 데이터로 추가된다. 승인된 소매 CR1을 기존 조립·렌더러·MCP 도구로 조회하고 생성했다. 검토 중 발견한 YAML 문구 누락은 업종 분기 추가 없이 공통 초안 검사를 보강해 수정했다.

### 추가 작업: 업종 공통 책자 7종(2026-09-28)

사용자는 각 SMB 업종 카테고리에 재사용할 수 있는 6쪽 책자를 요청했다. 특정 고객 사실을 전제하지 않는 운영자용 공통본을 업종마다 1종 작성한다. 기존 본부용 EB1/B3와 편의점 가맹점주용 CR1은 보존한다. 생활 서비스는 세탁 범위로 표시하고, 전문 서비스는 고객 업무를 제외한 내부 운영 검토용으로 작성해 기존 영업 대상 보류를 유지한다.

- [x] 7개 업종의 독립된 대표 업무, 문구, 기능 근거와 적용 범위를 작성한다.
- [x] 업종별 브랜드 없는 장면 그림을 만들고 등록한다. 총 21장, 가로 1400px JPEG다.
- [x] 업종별 고객 정보 3종으로 조립·렌더링을 검증한다. 21개 미리보기의 결정적 오류가 모두 0건이다.
- [x] 고객명·가짜 연락처·QR 자리 표시가 없는 공통 PDF 7개와 합본을 제공한다. PDF 7개는 각 6쪽이며 책갈피가 있는 합본은 42쪽이다.
- [x] 문구·이미지·배치를 검토하고 검사 결과와 재사용 경로를 기록한다. 전체 시험 422건, 관련 브라우저 7건이 통과했다. 원본과 절차는 `fixtures/booklet/general/README.md`에 있다.

## 6. 위험과 대응

| 위험 | 가능성 | 영향 | 대응 |
|---|---|---|---|
| 템플릿 문법이 복잡해져 카드 작성이 어려워진다. | 중 | 높음 | 허용 함수를 목록으로 제한하고, 검증 오류에 경로와 예시를 표시한다. |
| 기존 시안 IR에 수작업 수정이 있어 골든 일치가 어렵다. | 중 | 중 | 차이를 목록으로 정리하고, 의도한 차이만 기준 자료 변환 기록에 남긴다. |
| 설치된 Hermes의 MCP 동작이 문서와 다르다. | 중 | 높음 | 3단계 뒤 Mac mini에서 최소 연결 시험을 먼저 실행한다. |
| Codex CLI의 로그인 만료나 버전 차이로 이미지 생성이 실패한다. | 중 | 중 | 어댑터가 재시도 가능 오류를 반환하고, 등록 도구로 외부 이미지를 받는다. |
| 개발 PC(Node 22)와 운영 환경(Node 24)이 다르다. | 높음 | 낮음 | 개발 PC에서는 `node --check`로 문법을 확인하고, Mac mini에서 `npm run check`를 실행한다. |
| 장면 이미지로 저장소 용량이 늘어난다. | 중 | 낮음 | 가로 1400px JPEG로 저장하고, 카드당 3장으로 제한한다. |
| 미리보기 실행 기록이 데이터 폴더에 계속 쌓인다. | 중 | 낮음 | 실행 1건에 쪽 PNG 6장, PDF, HTML이 저장된다. 보관 기간은 30일로 정했고(D-O3), 정리 명령은 7단계에서 추가한다. |
| 렌더링과 검사가 도구 제한 시간 300초를 넘는다. | 낮음 | 중 | 도구를 분리하고, 렌더링 시간을 측정해 기록한다. |
| 서버가 CAL DB에 의존해 팩 도구 시험이 어려워진다. | 중 | 중 | 도메인과 응용 계층은 DB와 무관하게 유지하고, 팩 도구는 파일 저장소로 동작하게 한다. |
| 이전 형식과 6쪽 형식의 처리가 준비 흐름에 섞여 복잡해진다. | 중 | 중 | 6단계에서 형식별 처리를 객체 1개로 모으고, 두 형식에 같은 계약 테스트를 실행한다. |
| Hermes의 도구 표시 이름이 버전에 따라 다를 수 있다. | 중 | 중 | Windows Hermes 0.21.5의 등록 함수는 `mcp__cal__`을 사용하므로 Skills와 예약 프롬프트를 갱신했다. Mac mini 설치 버전에서 다시 확인한다. |
| 교육 업종에 솔루션 카드가 없어 Orchard 계획이 EB1을 대표 카드로 선택할 수 없다. | 해소(결정) | 높음 | 6쪽 형식은 승인된 팩 카드를 대표 카드 후보로 사용한다(D-P8). 6단계에서 6쪽 계획 계약을 따로 만든다. |
| 업종 분류의 별칭이 넓어, 세부 업종이 다른 업체에 카드가 적용된다(예: 청소 업체에 세탁 카드). | 중 | 높음 | 업체의 세부 업종이 카드의 `segment_id`나 등록 변형과 일치할 때만 책자를 만든다(D-HO1, 4단계 4.1). |
| Windows 개발 PC에서 동시 파일 교체가 `EPERM`으로 실패해 테스트가 간헐적으로 실패한다. | 확인됨(수정) | 중 | 병합 후 가짜 카탈로그와 축소 이미지 캐시가 경합 실패를 처리하게 수정했다. 새 코드도 같은 규칙을 따르고, 병렬 부하 조건에서 반복 시험한다. |
| 병합 전 두 구현의 중복(MCP 서버, 업체 처리 도구, Skills, 마이그레이션 번호) | 해소 | - | 브랜치를 병합했고(`88869ce`), 3~7단계를 브랜치 확장 방식으로 조정했다. 새 마이그레이션은 `006`부터 사용한다. |

## 7. 되돌리기 방법

| 단계 | 되돌릴 대상 |
|---|---|
| 1 | `packages/booklet/domain/`, `packages/booklet/infrastructure/yaml-pack-repository.mjs`, `master/packs/`, `fixtures/booklet/`, `tests/booklet-*.test.mjs`, `package.json`의 `yaml` 의존성 |
| 2 | `packages/booklet/domain/rules/`, 렌더러와 검사 어댑터, `tests/browser/booklet-render.test.mjs` |
| 3 | `packages/mcp/pack-tools.mjs`, `packages/mcp/index.mjs`의 구성 변경, 팩 조회와 미리보기 응용 계층, `file-run-repository.mjs` |
| 4 | 준비 흐름의 6쪽 형식 처리, `save_booklet_profile`, `booklet-6p` 설정 검사, 마이그레이션 `006`(추가한 경우, 시험용 DB는 다시 생성) |
| 5 | 팩 작성 응용 계층, Codex 어댑터, `pack-approve`와 `pack-proposals` 명령 |
| 6 | 6쪽 형식의 Orchard 계획 검사, 검토 기준, 발송 준비, Skills 3종의 변경 |
| 7 | `integrations/hermes/sync.mjs` 변경, Skill `booklet-pack-author`. Mac mini의 Hermes 설정에서 `mcp_servers.cal`의 도구 포함 목록을 이전 값으로 복원 |

운영 DB에는 7단계 전까지 마이그레이션을 적용하지 않는다. 또한 3단계까지의 작업은 위임 결정 D-O1에 따라 `claude/cal-booklet-mcp` 브랜치에 커밋했다. 따라서 4단계부터는 품질 게이트를 통과한 뒤 단계마다 커밋하고, 되돌릴 때는 해당 단계의 커밋을 되돌린다. push는 사용자 확인 후 실행한다. 단계별 변경 파일 목록은 계속 10장 메모에 기록한다.

## 8. 결정 사항

사용자는 2026-09-27에 남은 결정을 Claude가 평가해 정하도록 위임했다. 따라서 아래 항목은 7번(사용자 결정)을 제외하고 모두 위임 결정으로 정했으며, 결정의 근거와 반영 위치는 [위임 결정 기록](DECISIONS_cal-booklet-mcp.md)에 있다. 반면 발신 회사명과 연락처처럼 사용자만 제공할 수 있는 값은 정하지 않았다(결정 기록 7장).

| 번호 | 항목 | 결정 요약 | 결정 ID | 반영 단계 |
|---|---|---|---|---|
| 1 | 어두운 고객 색의 제목 강조 | 기본 글자색과의 대비가 2 미만인 색은 `tint` 방식(주 색 글자와 옅은 배경색)으로 강조한다. | D-P1 | 4 |
| 2 | 휴대폰 폭의 가독성 | '예시 화면'과 '예시 장면' 표시, 1쪽 서비스 설명, 3쪽 이름표를 26px로 키우고, 이름표 글자색을 #374151로 바꾼다. | D-P2 | 4 |
| 3 | 교육 5쪽의 학생과 보호자 정보, 교실 사진 | EB1은 학생과 보호자 정보를 입력하지 않고, 사진은 교재와 교실 준비 상태만 촬영한다. 보강 카드는 N04 제공과 법률 검토 뒤에 사용한다. | D-P3 | 5 |
| 4 | EB1 파일럿의 시작 시점 | 운영 6주를 개강 준비 기간과 겹치도록 협의하고, 6쪽에는 날짜를 쓰지 않는다. | D-P4 | 6 |
| 5 | 발신 회사 정보 | 운영 모드는 `booklet.sender`를 요구하고, 자리 표시가 남은 책자는 발송 대기로 이동하지 않는다. QR은 업체별 자료 링크를 사용한다. 값은 사용자가 입력한다(U1). | D-P5 | 4, 6 |
| 6 | Mac mini의 마스코트 경로 | `CAL_STOREMANAGER_ROOT` 1개로 지정하고, 기본 위치는 운영 폴더의 `vendor/storemanager`다. Hermes 설정과 `doctor:mac`이 경로를 전달하고 확인한다. | D-P6 | 7 |
| 7 | v0.7 브랜치 처리 | 사용자 결정(2026-09-27): 브랜치 전체를 병합하고 3~7단계를 브랜치의 MCP 서버를 확장하는 방식으로 조정한다. 병합 커밋은 `88869ce`이다. | 사용자 | 완료 |
| 8 | 교육 업종의 Orchard 후보 카드 | 6쪽 형식은 승인된 팩 카드를 대표 카드 후보로 사용하고, 교육 솔루션 카드는 추가하지 않는다. | D-P8 | 6 |
| 9 | 마스터 YAML 이식의 해석 2건 | 두 해석을 확정하고, 보류 문구와 충돌하는 뷰티·웰니스 5쪽 Q5의 답을 고쳤다. | D-P9 | 5 |
| 10 | 고객 로고 | 사용하지 않는다. 고객 브랜드는 브랜드 색과 텍스트 회사명으로 표시한다. | D-P10 | 6 |

업종 프레임의 남은 결정(D-CR, D-RT, D-FT, D-BW, D-ED, D-HO, D-PS), 커피니 시험 보고서의 결정(D-T1~D-T7), EB1 검토의 문구 결정(D-R1, D-R2), 운영 결정(D-O1~D-O4)도 같은 기록에 있다.

## 9. 진행 현황

- 1단계: 100% (2026-09-27 완료)
- 2단계: 100% (2026-09-27 완료)
- 브랜치 병합과 정리: 100% (2026-09-27 완료, 병합 커밋 `88869ce`)
- 3단계: 100% (2026-09-27 완료)
- 위임 결정 기록과 인계: 100% (2026-09-27 완료, `claude/cal-booklet-mcp` 브랜치)
- 4단계: 100% (2026-09-27 완료, `8171093`)
- 5단계: 100% (2026-09-28 완료, `5333604`)
- 6단계: 100% (2026-09-28 구현 및 품질 게이트 완료)
- 7단계: 진행 중 (Windows 선행 시험과 C-R1 초안 완료, Mac mini 배포와 사용자 승인 대기)

전체: 약 86% (7단계 가운데 6단계 완료)

## 10. 메모

- 2026-09-28 (새 관점 D/E/F): 사용자의 '색다른 VIEW' 요청에 따라 운영의 하루·운영의 지도·도입 전 대화 3종을 각 3쪽으로 제작했다. 동일 문구 배치 실험에서 근거를 유지한 서사 재구성으로 전환했다. 기존 생성 운영 사진과 R6를 사용하고, 새 지도 모형 1개는 내장 이미지 생성으로 제작해 프로젝트에 보관했다. 관련 시험 22/22, 실제 PDF·브라우저·이미지·복사 검사와 독립 시각·주장 검토가 GO다. [새 관점 QA](../product-detail/marketing-perspectives-qa.md)에 기록했다. 기존 비교안·10쪽은 보존했으며 선택·최종 확장·실제 발송은 하지 않았다.

- 2026-09-28 (마케팅 세 버전): 추가 요청으로 에디토리얼·타이포그래피·인포그래픽 세 방향의 대표 3쪽을 각각 만들었다. 내용·기능·캐릭터는 고정하고 `packages/booklet/product-marketing/variants/`에서 표현만 바꾼다. 각 3쪽 PDF와 같은 쪽끼리 모은 비교 9쪽 PDF, 비교 열람을 생성했다. 관련 시험 15/15, 페이지·본문·원문·이미지 검사, 1440/390px 열람을 통과했다. 독립 시각 검토에서 B 상세의 '결과' 라벨을 '검토 근거'로 수정하고 재검토 GO를 받았다. [비교 QA](../product-detail/marketing-variants-qa.md)에 기록했다. 이전 시안·10쪽 PDF는 해시가 같고 최종 10쪽 적용이나 실제 발송은 하지 않았다.

- 2026-09-28 (마케팅 디자인 시안): 사용자가 화면 제외·기존 6쪽 캐릭터 재사용·점주와 본사 공통판을 요청해 디자인 관점 토의를 진행했고, 후속 작업 요청으로 대표 3쪽을 제작했다. `packages/booklet/product-marketing/`와 콘텐츠 fixture, 생성 스크립트로 표지·근무 계획·플라이휠을 출력한다. 기존 렌더러와 R6 원본을 재사용하고 10쪽 PDF는 보존했다. 새 시험 4건과 기존 제품 상세 시험 6건, PDF 3쪽·한글/숫자 추출·1440/390px 열람을 검증했고 독립 시각·사실 검토가 GO다. [기획](PLAN_product-marketing-design.md), [시안 QA](../product-detail/marketing-proof-qa.md)에 결과를 기록했다. 최종 10쪽 적용·운영 승인·발송은 하지 않았다.

- 2026-09-28 (제품 상세 자료): 후속 요청에 따라 [고정 10쪽 기획](PLAN_product-detail-10p.md)을 구현했다. 데이터 플라이휠과 Agentic 개선을 중심으로 현재 기능 16개·개발 예정 13개를 구분했고, 기존 제품 스타일의 SVG 도식 9개와 중립 실제 UI 캡처 16개를 제작했다. 출력은 `output/pdf/product-detail/`의 PDF·PNG·HTML·SVG다. `packages/booklet/product-detail/`, 콘텐츠·화면 fixture, 캡처·내보내기·PDF 검사 스크립트와 화면 등록부를 추가했다. 기존 렌더러의 판형 옵션과 `packages/prep/service.mjs`의 선택형 공통 자료 첨부를 확장하되 기존 기본 동작은 유지했다. 운영 승인과 실제 발송·Mac mini 배포는 수행하지 않았다.
- 2026-09-28 (제품 상세 자료 품질 게이트): Node 24.21.0 `npm run check`의 문법 213개·JSON 11개·전체 시험 430/430, 별도 책자 브라우저 시험 9/9를 통과했다. PDF 10쪽·A4 가로·기능 ID 29개·숫자 텍스트 추출을 확인했고 전 쪽 시각 검토는 GO다. 1440·390px 열람에서 누락 이미지와 가로 넘침은 0건이다. 검토 과정에서 화면 잘림·작은 글자·숫자 PUA 추출·중복 캐시 항목·동시 생성 staging·검토 판정 덮어쓰기를 수정했다. 검증 기록은 [제작 QA](../product-detail/qa_record.md)에 있다. StoreManager의 전체 Agentic 환류를 새로 구현한 작업은 아니다.

- 2026-09-27: EB1 1회차 검토 2건(고객 관점 4점, 컨셉 관점 통과)의 지적 18건을 수정 위치로 분류했다. 공통 템플릿과 규칙이 7건, 교육 팩이 10건, 사용자 결정이 1건, 고객별 문구 수정이 0건이다. 또한 카페 시안의 문장에서 낱말만 바꾼 문구 3건이 확인되었으므로, 업종 간 문장 대조 검사를 2단계와 5단계에 추가했다.
- 2026-09-27: Hermes 공식 문서에서 도구 제한 시간 기본값 300초, 샘플링 기본값 켜짐, `trust` 등급, 리소스와 프롬프트용 보조 도구, `image_generate`의 Codex 인증 지원을 확인했다. 반면 Hermes가 플러그인 안의 `mcp.json`을 실행하는지는 확인하지 못했으므로, `mcp_servers` 등록을 기본 방식으로 사용한다.
- 2026-09-27 (1단계): EB1 카드 1장과 B3 카드 1장이 코드 변경 없이 고객 정보 5종의 시안 IR을 그대로 재현했다. 따라서 업종별 문구와 화면 데이터를 코드가 아닌 카드 데이터로 옮길 수 있다는 것을 확인했다. 또한 시안 빌더의 조사 처리는 한글이 아닌 끝 글자에 항상 '이'를 붙였으므로, 숫자와 영문자를 한국어 읽기로 판단하도록 개선했다(예: 'SLP가', 'YBM은'). 이 개선은 골든 IR에 영향을 주지 않는다.
- 2026-09-27 (1단계): B3 카드에는 커피니 IR에 없던 대체 문구를 카페·음식점 프레임 9장에서 추가했다. 예를 들어 매장 수가 없으면 보조 문장을 생략하고, 직영점이 없으면 '가맹점 직원에게는 점주가 배정합니다.'를 쓴다. 반면 B3의 compare 장면은 커피니 신메뉴를 참고한 그림이고, B3 IR에는 `terms`가 없으므로, 다른 카페 고객에게 쓰기 전에 팩 수정이 필요하다(5단계 수정 제안 대상).
- 2026-09-27 (1단계): 기존 테스트 실패 10건 가운데 5건은 `packages/runtime/*.mjs`가 master에 없어 발생한다. 나머지 5건은 Windows `tar`와 Node 22 환경 원인이다. 1단계 변경 파일: `package.json`, `package-lock.json`(yaml 2.9.1), `packages/booklet/`, `master/packs/`, `fixtures/booklet/`, `tests/booklet-*.test.mjs` 5개.
- 2026-09-27 (2단계): 시안 렌더러와 검사기를 포트 뒤로 옮겼다. 카드로 조립한 IR 4종(외대HS어학원, 가상 어학원 149곳, 정보가 부족한 가상 어학원, 커피니)의 HTML, 측정값, 테마, 검사 결과가 시안 결과와 같다. 따라서 EB1 카드 1장이 코드 변경 없이 고객 정보 3종(실제 업체 1곳, 가상 업체 2곳)의 책자를 만들고, 3종 모두 결정적 검사 오류가 0건이다. 반면 1.3장 성공 기준 2번은 실제 고객 기준으로 판단하므로, 4단계에서 두 번째 실제 고객으로 확인한다. 또한 렌더링 1건은 개발 PC에서 약 6초가 걸리므로, Hermes 도구 제한 시간 300초 안에서 렌더링과 검사를 실행할 수 있다.
- 2026-09-27 (2단계): B3 기준 HTML은 커피니 전용 렌더러의 결과였으므로, 업종 공통 시안 렌더러와 CSS 5줄과 빈 줄 1개가 달랐다. 따라서 B3 골든 IR을 업종 공통 시안 렌더러로 다시 렌더링해 HTML 기준을 교체했다. 반면 측정값, 테마, 검사 결과는 두 렌더러에서 같았다.
- 2026-09-27 (2단계): 공통 규칙 3건을 추가했다. 먼저 규칙 16은 보조 색도 상태 의미색과 비교하므로, 외대HS어학원의 금색 #b1872e에 경고 1건이 추가되었다. 다음으로 `theme.json`에 색마다 만든 방법(`derivation`)을 기록한다. 마지막으로 업종 간 문장 대조 규칙은 EB1과 B3 사이에서 18건을 보고했고, 고객 관점 검토가 지적한 4건(고칠 문장 3건, 유지한 문장 1건)을 모두 포함한다. 반면 나머지 14건은 공통 템플릿에서 온 문장이므로, 5단계에서 사람이 유지하기로 한 문장을 카드에 기록해 같은 경고가 반복되지 않게 해야 한다.
- 2026-09-27 (2단계): 렌더러는 저장소와 공통 자산 경로 밖의 파일, 알 수 없는 쪽 역할과 아이콘, 쪽 순서 변경, 빠진 이미지와 글꼴을 오류 코드(`RENDER_*`)로 거부한다. 시안 렌더러는 이 경우 'undefined'를 HTML에 넣거나 잘못된 쪽 번호로 측정했다. 또한 축소 이미지 캐시의 파일 이름에 원본 경로의 해시를 넣었으므로, 다른 팩의 같은 장면 이름이 캐시를 공유하지 않는다. 2단계 변경 파일: `packages/booklet/domain/brand.mjs`, `packages/booklet/domain/rules/`, `packages/booklet/application/`, `packages/booklet/infrastructure/`(`asset-resolver.mjs`, `markdown-feature-ledger.mjs`, `playwright-renderer.mjs`, `renderer/`), `fixtures/booklet/render/` 4개 폴더, `fixtures/booklet/README.md`, `tests/booklet-*.test.mjs` 6개, `tests/browser/booklet-render.test.mjs`.
- 2026-09-27 (병합): 사용자 결정에 따라 브랜치 전체를 병합했다(`88869ce`). 병합 뒤 `node scripts/master.mjs docs --check`가 문서 불일치를 보고했는데, 브랜치에서는 `docs/master/*.md`가 `master/*.yaml`에서 생성되는 파일이기 때문이다. 따라서 작업 트리의 컨셉 헌장과 기능 대장 변경(BC6, N12, N13, 보류 후보 10건, N04 이름 변경)을 YAML로 옮기고 문서를 다시 생성했다. 또한 보류 후보 표를 담도록 스키마(`planned_section.deferred`)와 문서 생성기(3.1장 표)를 확장했다. 이식 과정의 해석 2건은 8장 9번에 기록했다.
- 2026-09-27 (병합): 기능 대장 어댑터가 보류 후보 표의 HS1, HS2를 기능 ID로 읽었으므로, 부록 표에서 상태가 '제공 중' 또는 '개발 예정'인 ID만 읽도록 수정했다. 또한 2단계 코드 검토가 지적한 문제 1건을 수정했다. 예를 들어 브랜드 색 값을 검증하지 않고 스타일 블록에 넣었으므로, '#RRGGBB'가 아닌 값이 스타일 블록을 벗어날 수 있었다. 따라서 `brandTheme`는 형식이 다른 색을 `BRAND_COLOR_INVALID`로 거부하고, HTML 생성기는 테마 색 값을 다시 확인해 `RENDER_THEME_INVALID`로 거부한다. 기준 자료 4종의 결과는 바뀌지 않았다.
- 2026-09-27 (병합): 병합 전에는 가져오기 오류로 실행되지 않던 테스트 가운데 4건이 실패했다. 먼저 `deployment-db.test.mjs` 2건은 스키마 범위를 3으로 고정한 시험 값이 마이그레이션 005와 맞지 않았으므로, 시험이 `release.contract.json`의 범위를 읽게 했다. 다음으로 `booklet.test.mjs` 1건은 개인화 값 정렬이 실행 환경의 언어 설정에 따라 달라졌으므로(한국어 설정은 한글을 영문자보다 앞에 정렬), 정렬 기준을 'en'으로 고정했다. 마지막으로 `review-metrics.test.mjs`의 실패는 Windows에서 가짜 카탈로그 파일을 동시에 교체할 때 `EPERM`이 발생하는 간헐적 실패였으므로, 실제 카탈로그 코드와 같이 먼저 기록된 파일을 유지하게 했다. 수정 후 같은 조건의 병렬 반복 30회에서 실패가 없었다.
- 2026-09-27 (병합): 같은 파일 교체 경합이 책자 렌더러의 축소 이미지 캐시에도 있으므로, 캐시 교체가 경합으로 실패하면 캐시 갱신만 건너뛰게 했다(`replaceCacheFile`). 또한 글꼴 기본 경로를 저장소의 `assets/fonts/PretendardVariable.woff2`로 바꿨으므로, StoreManager 사본은 마스코트에만 필요하다. 수정 후 책자 단위 테스트 82건(병합으로 들어온 `booklet-flow.test.mjs` 3건을 합치면 85건)과 브라우저 테스트 5건이 통과했다. 전체 테스트는 309건 가운데 304건이 통과했고, 실패 5건은 병합 전과 같은 배포 시험(Windows `tar`의 한글과 공백 경로 처리, Node 24 요구)이다.
- 2026-09-27 (병합): 병합 후 변경 파일은 `master/concept-charter.yaml`, `master/feature-ledger.yaml`, `docs/master/*.md`(생성 결과), `packages/master/schema.mjs`, `packages/master/markdown.mjs`, `packages/booklet/compose.mjs`, `packages/booklet/domain/brand.mjs`, `packages/booklet/infrastructure/`(`asset-resolver.mjs`, `markdown-feature-ledger.mjs`, `playwright-renderer.mjs`, `renderer/html.mjs`), `tests/master.test.mjs`, `tests/deployment-db.test.mjs`, `tests/helpers/booklet-fixture.mjs`, `tests/booklet-*.test.mjs` 5개(`assets`, `brand`, `html`, `rules`, 새 파일 `render-cache`)이다. 반면 `config/taxonomy.default.json`과 `tests/scoring.test.mjs`의 변경은 이 계획의 작업이 아니므로, 커밋 전에 사용자에게 포함 여부를 확인한다.
- 2026-09-27 (3단계): 브랜치의 MCP 서버에 팩 도구 5종을 추가했다. 팩 도구는 DB와 처리권 없이 동작하고, 책자 형식이 아닌 캠페인(예: 고정 자료 모드의 `legacy-v1`)에서도 서버가 팩 도구만으로 시작된다. stdio로 실행한 서버에서 외대HS어학원 미리보기는 약 10초에 끝났고, 결정적 검사 오류는 0건이었다. 반면 Hermes 설정의 도구 포함 목록은 아직 업체 처리 도구 13개뿐이므로, Hermes에서 팩 도구를 사용하려면 7단계의 설정 갱신이 필요하다.
- 2026-09-27 (3단계): 코드 검토에서 High 2건, Medium 2건, Low 1건을 확인했다. 먼저 사업장 낱말이 정규식에 그대로 들어가므로, '(.+)+' 같은 값이 검사를 60초 넘게 멈추고 서버의 모든 도구를 막을 수 있었다. 다음으로 실행 ID가 조립 IR만 반영했으므로, 카드 승인, 같은 경로의 이미지 교체, 렌더러나 규칙 변경 뒤에도 이전 결과가 반환될 수 있었다. 또한 실패한 미리보기가 준비 폴더를 남겼고, 숫자로 작성한 연도나 매우 큰 사업장 수가 검사 오류나 메모리 부족을 일으켰다. 따라서 5건을 모두 테스트로 재현한 뒤 수정했고(3.8), 2단계 메모의 축소 이미지 캐시 구분 방식도 원본 경로에서 파일 내용으로 바뀌었다.
- 2026-09-27 (3단계): 3단계 변경 파일은 `packages/booklet/application/`의 새 파일 5개, `packages/booklet/infrastructure/`(`file-run-repository.mjs`, `booklet-service.mjs` 새 파일, `playwright-renderer.mjs` 변경), `packages/booklet/domain/profile.mjs`, `packages/booklet/domain/rules/check.mjs`, `packages/mcp/pack-tools.mjs`(새 파일), `packages/mcp/index.mjs`이다. 테스트는 새 파일 5개(`booklet-preview`, `booklet-run-repository`, `booklet-service`, `mcp-packs`, `browser/mcp-preview`)와 변경 파일 5개(`booklet-profile`, `booklet-rules`, `booklet-render-cache`, `browser/booklet-render`, `mcp`)이다.
- 2026-09-27 (인계): 사용자는 4단계부터 다른 에이전트가 구현을 이어서 진행하기로 하고, 남은 결정을 Claude의 평가로 정하도록 위임했다. 따라서 계획서 8장, 업종 프레임 종합 문서 8.2장, 커피니 시험 보고서 7장, EB1 검토의 판단 항목을 [위임 결정 기록](DECISIONS_cal-booklet-mcp.md)에 정리하고, 관련 문서에 반영했다. 또한 결정에 따라 4단계에 공통 표현 수정(4.0a~4.0c)을 추가하고, 5~7단계에 관련 검사와 설정 항목을 추가했다. 마지막으로 3단계까지의 작업을 `claude/cal-booklet-mcp` 브랜치에 커밋했으며, 다음 에이전트의 시작 방법은 [인계 문서](HANDOFF_cal-booklet-mcp.md)에 있다.
- 2026-09-27 (4단계): D-P1의 `tint`와 D-P2의 26px 최소 크기를 구현했다. 글자를 키운 뒤 3쪽 설명과 휴대폰 예시가 충돌해 2쪽과 3쪽의 휴대폰 위치와 크기를 함께 조정했다. 88곳 아발론잉글리쉬는 격자 칸이 너무 커 1쪽 화면이 8px 넘쳤으므로, 64곳 초과 격자의 최대 칸 크기를 18px로 낮췄다. `scripts/booklet-fixtures.mjs`로 렌더링 기준 자료 4종을 다시 만들었다. EB1 3종은 결정적 검사 오류가 0건이며, B3 커피니는 시안 때 공식 브랜드 색을 수집하지 않아 기존 오류 1건만 남았다. 따라서 4단계 품질 게이트의 '4종 오류 0건'은 이 기존 오류를 명시하는 형태로 바로잡았다.
- 2026-09-27 (4단계): 기록된 사실과 승인 카드로 고객 정보 초안을 만들고, 근거 ID와 색 값을 확인해 새 책자 버전으로 저장한다. 6쪽 형식의 MCP 목록에는 IR 저장 도구가 없고, 렌더링과 결정적 검사가 실패하면 수정 지시와 함께 책자 작성 단계로 돌아간다. 저장 열을 위해 마이그레이션 `006`을 추가했다. 아발론잉글리쉬의 정보공개서 수치는 같은 날 확인한 후보 조사 기록을 사용했다. 공식 사이트의 과정과 사업장 낱말은 다시 확인했으나, 이번 자동 열람에서 공정위 화면은 열리지 않았다. 발신 정보는 아직 설정하지 않았다. 카드 원본 EB1과 B3는 모두 초안 상태이며, 실제 업체 흐름은 5단계의 사용자 승인 뒤에만 처리된다.
- 2026-09-27 (4단계 품질 게이트): 책자·MCP 단위 테스트 137건, 책자 브라우저 테스트 8건이 통과했다. 전체 테스트는 353건 가운데 352건 통과했고, 실패 1건은 Node 22에서 `bootstrap`이 Node 24를 요구하는 기존 배포 시험이다. 같은 실패를 배포 관련 시험 30건에서 다시 확인했다. 도메인과 응용 계층의 금지 의존성 검색 결과는 0건이며, 새 파일의 문법 검사와 `git diff --check`를 통과했다. 변경 파일은 `packages/booklet/`의 도메인·응용·렌더러·구성 루트, `packages/prep/service.mjs`, `packages/mcp/`, `packages/core/`, `db/migrations/006_booklet_6p.sql`, `release.contract.json`, `fixtures/booklet/`, `scripts/booklet-fixtures.mjs`, 관련 테스트다.
- 2026-09-28 (5단계): 카드 초안 검사에 슬롯, 조사 템플릿의 3종 조립, 기능 대장 상태, 금지 표현, 판매 보류 문구, 업종 간 문장 대조를 연결했다. Codex CLI 어댑터는 가짜 실행 파일로 호출 인자, 이미지 1장, 시간 제한과 실패 처리 방식을 검증했다. 외부 이미지는 허용한 업로드 폴더에서만 읽고 가로 1400px JPEG로 등록하며, 생성과 등록 결과는 사람 확인 대기다. 초안과 제안은 데이터 폴더의 버전별 파일로 저장하고, `master/packs/`를 쓰는 기능은 운영자 명령 `pack-approve`에만 둔다. 임시 저장소 승인 시험에서 카드 버전, 검토 사유, 미리보기 근거 보관을 확인했으며, 실제 EB1과 B3의 승인 명령은 실행하지 않았다.
- 2026-09-28 (5단계): EB1 고객 검토의 교육 팩 지적 10건을 `propose_pack_change` 핸들러로 `runtime/booklet-stage5/pack-proposals/`에 기록했고, 추적되는 제안 목록은 `fixtures/booklet/eb1-pack-proposals.json`에 두었다. D-R1, D-R2, D-P3, D-P5의 근거 ID를 포함한다. 기존 장면 PNG 6장은 경로 변경이 골든 IR과 렌더링 기준 자료를 바꾸므로 유지하고, 새 장면에만 JPEG 규칙을 적용한다. 초안 저장소의 심볼릭 링크를 통한 `master/` 경로 이탈도 회귀 시험으로 막았다.
- 2026-09-28 (5단계 품질 게이트): 책자·MCP 테스트 159건과 stdio 브라우저 미리보기 시험이 통과했다. 전체 테스트 375건 중 374건이 통과했고, 실패 1건은 Node 22에서 Mac 부트스트랩이 Node 24를 요구하는 기존 시험이다. 금지 계층 의존성 검색 결과는 0건이며, 새 파일 문법 검사와 `git diff --check`를 통과했다. 변경 파일은 `packages/booklet/domain/card-draft.mjs`, `packages/booklet/application/`의 작성 기능 4종, `packages/booklet/infrastructure/`의 이미지·저장소·승인 어댑터, `packages/mcp/pack-tools.mjs`, `scripts/cli.mjs`, `scripts/booklet-proposals.mjs`, 팩 설명과 제안 기준 자료 및 관련 테스트다.
- 2026-09-28 (6단계): `booklet-6p` Orchard 계약은 승인된 업종 카드 1장과 기록된 사실 ID만 계획에 허용한다. 앱은 `pain` 쪽의 관찰 사실과 `reassure` 쪽의 설치·병행·대안·자료 보관 항목을 검토하며, 수정 2회 뒤에는 변경된 고객 정보 값만 컨셉 관점으로 다시 확인한다. `booklet-v1`과 6쪽 형식의 후보 카드, 검토, 메일 근거, 발송 준비 조건은 `packages/prep/booklet-formats.mjs`에 모았다. StoreManager 분석에서 `docs/biz`, `docs/audits`를 제외하고, Hermes Skills 3종에 6쪽 형식 지시를 추가했다.
- 2026-09-28 (6단계 발송 경계): 발신 회사와 연락처가 실제 값일 때 앱이 업체별 자료 URL과 QR을 생성한다. `mark_ready`는 같은 버전의 검사 통과, PNG 6장, PDF, 검토와 메일 초안, 발신 정보와 URL 일치를 확인한다. 첫 10건은 기존 Outbox의 사용자 확인 대기로 들어가며 MCP에는 발송 도구가 없다. Chromium에서 QR 이미지 로드와 클릭 가능한 링크, 쪽 레이아웃을 확인했다. 실제 발신 값은 아직 설정하지 않았다.
- 2026-09-28 (6단계 품질 게이트): 전체 테스트 394건 중 393건이 통과했다. 실패 1건은 개발 PC의 Node 22에서 Mac 부트스트랩이 Node 24를 요구하는 기존 시험이다. 브라우저 전체 실행에서 동시 게시가 같은 콘텐츠 키의 불완전한 파일을 읽는 경합을 찾았고, 로컬 저장소를 완성된 파일의 원자적 게시로 바꿨다. 동시 쓰기 회귀 시험과 기존 브라우저 전체 루프 단독 시험이 통과했고, 브라우저 전체 재실행은 14건 모두 통과했다.
- 2026-09-28 (7단계 설정): Hermes 설정은 `booklet-6p`에서 업체 처리 도구 13종과 팩 도구 9종만 포함하고, `CAL_STOREMANAGER_ROOT`, `trust: full`, 샘플링·리소스·프롬프트 끄기를 확인한다. 예약 실행과 Skills 9종을 두 형식에 맞췄다. `booklet-runs-prune`은 30일이 지난 실행·준비·손상 폴더를 기본 모드에서 목록으로만 보여 주고 `--apply`에서만 삭제한다. Mac `doctor`는 6쪽 형식의 Pretendard 글꼴과 R6 마스코트를 확인한다.
- 2026-09-28 (7단계 Windows 선행 시험): 사용자의 정정에 따라 Mac mini 대신 이 Windows PC에 Hermes를 먼저 설치했다. 기본 설치는 긴 Git 경로와 Codex 앱의 가상화된 로컬 경로에서 실패했으므로, 사용자 폴더의 짧은 설치 경로와 별도 Hermes 홈·도구 저장소를 사용했다. 설치 버전은 `v0.21.5+3698.g6f7a799`, 체크아웃 커밋은 `6f7a7991b`다. 합성 fixture의 `booklet-6p` MCP에 `hermes mcp test cal`이 약 5초 만에 연결해 22개 도구를 조회했고, CAL Skills 10종을 별도 홈에 설치했다. 이 버전의 대화 도구 등록 함수는 `mcp__cal__<도구>`를 반환하므로 기존 `mcp_cal_` 표기를 갱신했다. 모델 인증을 쓰는 Hermes 대화와 Mac mini 실연동은 아직 검증하지 않았다.
- 2026-09-28 (7단계 소매 재사용 초안): 소매 프레임 C-R1의 편의점 가맹점주 카드를 승인 영역 밖 `fixtures/booklet/drafts/retail/CR1/`에 작성했다. 중립 장면 그림 3장을 가로 1400px JPEG로 등록했고, 가상 편의점 3곳의 6쪽 PNG와 PDF를 `runtime/booklet-stage7/`에 저장했다. 제목의 예상 인건비와 3~4쪽의 확인 흐름을 맞춘 최신 실행 ID는 `run-3d27adca66b6819921bb48c7`, `run-7d1e8b46f0079f00022ed97f`, `run-4176c3889bbf6ffe5819bd46`이며 세 실행의 결정적 오류는 0건이다. 경고는 발신 정보와 QR 자리, 생성 이미지 사람 확인, 일부 시험용 브랜드 색과 상태 색의 유사성이다. 최신 초안 ID는 `draft-5ce21915-cc0d-4bda-9309-7869289b631b`이고 승인 명령은 실행하지 않았다. 실제 고객 2곳 적용과 Mac mini 배포는 사용자 확인 및 운영 정보가 필요한 남은 작업이다.
- 2026-09-28 (7단계 품질 게이트): 공식 Node 24.21.0 ZIP의 SHA-256을 확인하고 무시되는 `runtime/tools/`에서 npm 10.9.3과 함께 실행했다. `npm run check`는 문법 201개, JSON 11개와 전체 단위·통합·참조 Harness 테스트 415건을 모두 통과했다. 브라우저 전체 15건도 통과했다. 기본 Node 22는 교체하지 않았다. `hermes mcp test cal`은 코드 갱신 뒤에도 22개 도구를 다시 조회했고, 별도 Hermes 홈에서 CAL Skill 10종을 사용 가능 상태로 확인했다. 이 결과는 Mac mini 배포나 실제 고객 발송의 증거가 아니다.
- 2026-09-28 (7단계 실제 지점 후보): CU 공식 매장찾기에서 '강남'과 '24시간' 필터로 강남거평점과 강남국기원점을 확인했다. 반면 검색 화면은 두 지점의 가맹점주 운영 여부를 표시하지 않으므로, 두 지점은 적용 대상이 아닌 조사 후보다. 연락처는 기록하지 않았고, 재현 방법과 미확인 항목은 `fixtures/booklet/drafts/retail/CR1/candidate-stores.md`에 남겼다. 카드 승인 뒤 가맹점주 관점의 근거가 확인돼야 실제 고객 2곳 적용을 진행할 수 있다.
- 2026-09-28 (7단계 승인 근거 보강): 이전 미리보기 기록에는 초안 ID와 버전이 없어 다른 초안의 통과 실행 ID를 승인 근거로 제출할 수 있었다. 미리보기 실행 ID와 기록에 초안 ID·버전을 포함하고, 운영자 승인 함수가 카드 ID·업종·초안 버전·검사 결과를 파일 쓰기 전에 확인하도록 수정했다. C-R1의 이전 실행 ID는 승인 근거로 사용할 수 없어 위의 최신 3건을 다시 만들었다. 임시 체크아웃에서 최신 초안과 3개 실행을 사용한 승인 승격은 통과했지만, 실제 승인 명령은 실행하지 않았다.
- 2026-09-28 (7단계 승인 근거 품질 게이트): 공식 Node 24.21.0과 npm 10.9.3으로 `npm run check`의 문법 202개, JSON 11개, 단위·통합·참조 Harness 테스트 418건을 모두 통과했다. 브라우저 전체 테스트 15건도 통과했다. 승인 소속 불일치 3종과 초안 버전별 실행 ID 구분, C-R1 임시 체크아웃 승격을 새 시험으로 확인했다. 실제 `master/packs/retail`은 변경하지 않았다.
- 2026-09-28 (위임 검토와 승인): 사용자의 'rational 하게 판단해서 너가 결론을 도출해줘' 지시로 C-R1 검토·승인과 기존 로그인 재사용을 결정했다. 시각 검토에서 YAML 인라인 문장의 쉼표 때문에 5쪽의 병행 설명과 보관 범위 답변이 누락된 문제를 찾았다. 문구 2곳을 인용 문자열로 수정하고 잘못된 추가 필드를 거부하는 회귀 시험을 추가했다. 6쪽 QR 표시는 '예시 화면 체험'으로 수정했다. 장면 3장은 식별 가능한 고객 브랜드·개인정보나 자동 실행 표현이 없어 채택했다. 사용자 직접 시각 검수로 표시하지 않았다.
- 2026-09-28 (C-R1 승인 기록): 승인 초안은 `draft-f9c57dbf-74b5-4047-b122-1e9ada83e62e` 버전 4다. 근거 실행은 `run-bca9b73718b1fa1e63eacc15`, `run-fb2ca3f94034611f86269e57`, `run-3b21058168027dc403e0fae0`이며 결정적 오류가 모두 0건이다. `master/packs/retail/approvals/CR1-v1.json`에 위임 사유, 경고 4건의 검토 이유, 장면 해시와 실행 ID를 기록했다. 과거의 '카드 승인 대기' 메모는 이 기록으로 대체한다. EB1/B3는 기존 초안 상태다.
- 2026-09-28 (Hermes 모델 실연동): 별도 홈의 기존 로그인 연결 뒤 `gpt-6-sol`이 CAL 도구 5종을 직접 호출했다. Hermes 세션 `20260928_095744_8394ac`의 실행 `run-55a6cc0f5192d4d343e4d044`은 승인된 CR1 v1, 오류 0건, PNG 6장, PDF 2,794,889바이트다. 로그는 무시되는 `runtime/hermes-local/model-smoke-cal.jsonl`에 있다. 남은 경고는 발신·링크 자리, 사용자 직접 이미지 검수 미실시, 시험용 브랜드 색 유사성이다. 실제 발송이나 Mac mini 검증을 완료한 증거로 사용하지 않는다.
- 2026-09-28 (위임 작업 품질 게이트): Node 24.21.0과 npm 10.9.3의 `npm run check`는 문법 202개, JSON 11개, 전체 시험 419건을 모두 통과했다. 소매 재사용·MCP 브라우저 시험 2건과 `master:check`도 통과했다. 새 소매 팩을 반영해 팩 목록 기대값 2곳을 갱신했다. 승인 기록과 카드·장면 파일의 해시가 일치하며 승인 미리보기 3건이 별도 보관됐다. Hermes의 Node 실행 경로를 Node 24로 바꾼 뒤 세션 `20260928_095922_0e25de`가 두 번째 가상 고객의 실행 `run-9c31b71a83f829e6ffa9d0c3`을 생성했다. 오류 0건, PNG 6장, PDF 2,809,060바이트다. 이 시점의 Windows 로컬 작업에는 추가 사용자 입력이 필요하지 않다.
- 2026-09-28 (업종 공통 책자): `catalog.json`과 생성 스크립트로 GCAF·GRET·GFIT·GBEA·GEDU·GHOM·GPRO의 6쪽 자료를 작성했다. 앞의 6종은 독립 운영자용 재사용 카드로 승인하고, GPRO는 내부 운영 적합성 검토용 초안으로 등록했다. 모든 연결 기능은 제공 중 상태다. 고객사명·실제 브랜드·성과 수치를 만들지 않았으며, 일반본은 QR·연락처 자리 없이 출력한다. 실제 고객 자료로 조립할 때의 기존 발신 정보·자료 링크 검사는 유지한다.
- 2026-09-28 (그림과 전달물): 내장 이미지 생성으로 업종별 도입 전·도입 후·사진 쌍 21장을 만들었다. 도입 후 장면은 같은 생성 장면만 참조해 편집했고, 사람·브랜드·읽을 수 있는 글자를 제외하도록 검토했다. 업종별 3개 프로필의 21개 실행은 결정적 오류가 모두 0건이다. 출력은 `output/pdf/smb-general/`의 업종별 PDF 7개와 미리보기, 책갈피가 있는 42쪽 합본, 정적 목록 `index.html`이다. PDF 전체에서 텍스트와 페이지 수를 검사하고, Poppler로 42쪽을 다시 렌더링해 배치를 대조했다. Poppler의 Type 3 글꼴 경고는 있었지만 렌더링과 텍스트 추출은 완료됐고 검토한 글자·배치의 누락은 없었다.
- 2026-09-28 (공통본 품질 게이트): Node 24.21.0과 npm 10.9.3의 `npm run check`는 문법 204개, JSON 11개와 전체 시험 422건을 모두 통과했다. 기존 렌더링·MCP 브라우저 시험 7건도 통과했다. 목록은 1440px와 390px에서 이미지 7개, 링크와 가로 넘침을 검사했다. 팩 추가로 늘어난 CR1 대조 경고는 제안 기록을 8건으로 갱신했고 기존 승인 이력 4건은 보존했다. 승인 카드 7종(기존 CR1 포함)의 카드·장면 해시가 승인 기록과 일치했다. 실제 발송, 원격 push와 Mac mini 배포는 수행하지 않았다.
