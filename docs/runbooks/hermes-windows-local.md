# Windows Hermes 로컬 검증

이 문서는 Mac mini 배포 전 Windows PC에서 CAL MCP 연결을 확인하는 절차다. 합성 fixture만 사용하며 운영 DB 마이그레이션과 메일 발송을 하지 않는다. C-R1 카드의 승인은 MCP 시험과 별도로, 사용자의 판단 위임에 따라 로컬 운영자 CLI에서 수행했다.

## 최신 v0.8 검증

최종 제한 실행 결과(2026-10-01): 승인 보완·535/535·browser 22/22·로컬 kit 검증은 완료했다. 실제 최신 GCAF v4는 시간 초과로 종료했고 CR1 v3는 업종 검토 1개·제안만 완료했다. 두 사례의 record_review/메일/mark_ready는 미실행이므로 성공 자료 mock receipt/reply stop도 없다. 생성물 6p/10p의 SHA·native 이미지 로드·DB·worker 0·설정/auth 복원을 대조했고 runtime/cal-mcp-v0.8/20261001-card-revision/progress-report.json에 기록했다. 원래 CLI 시간 상한은 진행 중 호출을 즉시 끊지 못해 CR1에는 해당 execFile PID 트리만 종료하는 controller watchdog과 30초 종료 유예를 추가했다. watchdog smoke는 model_calls=0·parent/child 잔여 0으로 통과했다. 기존 실패는 보존하며 새 유료 시도를 자동 시작하지 않는다. [정본의 최종 기록](../plans/PLAN_v0.8_cal-mcp.md#2026-10-01-보완-승인-반영과-최종-제한-실행)을 먼저 읽는다.

2026-10-01 승인 반영: 현재 GCAF v4·CR1 v3이며 이전 승인 원문·기록·장면과 고정 브로슈어 v2.0은 보존했다. 전체 회귀 535/535·fail/cancel/skip/todo 0이다. 실제 Agent 검증은 연구/렌더 16 turn·600초와 같은 세션의 완전한 실제 입력 전달 후 검토 24 turn·1,200초로 분리한 staged 방식이다. 마지막 제한 창은 사례별 1회이며 추가 보류는 자동 유료 재시도하지 않는다. 이 방식의 결과를 완전 무인 단일 질의 인수나 실제 Orchard/메일/제품 배포로 표시하지 않는다. 최종 session·DB·worker 근거와 결과는 [v0.8 정본](../plans/PLAN_v0.8_cal-mcp.md)을 따른다. 아래 기록은 이전 실행 당시 상태다.

2026-10-01 최종 로컬 회귀: 배포 입력 검증 보완 후 전체 532/532·browser 22/22·fail/skip 0, 보호 입력 73개 불변, 깨끗한 bundle의 doctor·실제 stdio 호출과 archive SHA 대조를 통과했다. 근거는 runtime/cal-mcp-v0.8/20261001-release-inputs/progress-report.json이다. 이 실행은 실제 모델 재호출이 아니며 아래 두 실제 Hermes 세션의 review hold를 해소하지 않는다. GCAF·CR1 새 버전 보완 결정·실제 준비 완료 재검증·최종 인수는 남았다. 정식 Git 릴리스·Mac·외부 발송도 미검증이다.

2026-09-30에는 아래 과거 팩 미리보기와 분리해 최신 고객 준비 경로를 실제 Hermes로 실행했다. 현재 상세 정본은 [v0.8 구현 계획](../plans/PLAN_v0.8_cal-mcp.md)이다. Windows 안전 회귀 529/529·fail/skip 0, 실제 stdio의 GCAF·CR1 초기 확인·승인/거절 검사는 통과했다. 이것과 실제 모델의 자료 검토 합격은 다른 판정이다.

새 시험 연결에는 준비 manifest의 `--config`, `--release`, `--accounts`, `--data-dir` 네 인자를 모두 사용한다. 과거 `CAL_FIXTURE_PROPOSAL_FORMAT`만 바꾼 연결은 새 캠페인의 동결 입력을 구성하지 못하므로 그대로 재사용하지 않는다. 기본 명령은 다음과 같다.

```powershell
$env:HERMES_HOME = "$HOME/hermes-cal"
$env:HERMES_RUNTIME_DIR = "$HOME/hermes-cal/tools"
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' scripts/prepare-booklet-mcp-fixture.mjs --case GCAF
& 'runtime/tools/node-v24.21.0-win-x64/node.exe' scripts/hermes-local-skills.mjs --home "$HOME/hermes-cal"
& "$HOME/hermes-cal/bin/hermes.exe" chat --help
```

prepare가 종료·DB close된 뒤 manifest를 읽어 기존 CAL 블록만 격리 입력에 연결한다. 기존 모델·인증·다른 MCP·예약을 보존한다. CAL 블록·변경할 delegation 값과 다른 설정·auth의 지문을 private 실행 폴더에 기록하며 인증 내용을 복사하지 않는다. 종료 뒤 변경한 키만 복원하고 실제 지문을 대조한다.

현재 설치에서 `config set delegation <JSON>`은 mapping 값이어도 섹션 덮어쓰기를 거부했다. 이 실패는 모델 호출 전 발생했고 기존 CAL·delegation은 원래 값으로 확인됐다. 외부 Hermes 코드를 수정하거나 `--force`로 전체 프로필을 덮어쓰지 않는다. 다음과 같이 leaf 키를 사용한다.

```powershell
& "$HOME/hermes-cal/bin/hermes.exe" config set delegation.max_iterations 8
& "$HOME/hermes-cal/bin/hermes.exe" config set delegation.oneshot_max_children 3
& "$HOME/hermes-cal/bin/hermes.exe" config set delegation.max_concurrent_children 3
& "$HOME/hermes-cal/bin/hermes.exe" config set delegation.max_spawn_depth 1
& "$HOME/hermes-cal/bin/hermes.exe" config set delegation.subagent_auto_approve false
```

기존 값이 있던 키는 기존 값으로, 없던 키는 `config unset delegation.<key>`로 복원한다. oneshot 기본 위임 총한도는 2개이므로 3개 검토에 맞는 임시 한도가 필요하다. 도구의 caller max_iterations는 무시되며 설정 값이 권위값이다. 위임자는 부모의 CAL 도구를 상속할 수 있으므로 기술적인 읽기 전용 격리라고 주장하지 않는다. claim을 전달하지 않고 실제 하위 tool trace에서 쓰기 호출 0을 대조한다.

실제 실행은 `--provider openai-codex --model gpt-6-sol --toolsets cal,vision,delegation --ignore-rules --max-turns 40 --run-budget 1800 --format stream-json`으로 제한했다. `run-budget`은 초 단위이며 비용 상한이 아니다. query는 표준 입력으로 제공하고 최신 CAL Skill 원문과 합성 사실을 함께 전달했다. terminal·파일 쓰기·send 도구는 제공하지 않았다. 원본 출력은 private runtime 폴더에 저장한다.

GCAF 실제 세션 `20260930_214143_ee92af`: research·classify·Orchard fixture·profile·render를 실제 도구로 완료했다. 업종·컨셉 하위 검토 pass, 고객 하위 검토 repair, native PNG 6장 검토 pass였다. 5쪽 고정 문구의 대안 선택 설명을 개인화로 바꾸지 않고 review hold와 열린 개선 제안으로 기록했다. pack·outbound_messages는 0이며 outreach·mark_ready를 실행하지 않았다. **이는 실제 모델의 보류 경로 검증이며 최신 전체 준비 성공은 아니다.** 문구의 새 승인 버전 진행 여부를 사용자에게 요청했다.

증거는 `runtime/cal-mcp-v0.8/fixture-uzTWOM/`의 hermes.jsonl, hermes-database-proof.json, hermes-session-proof.json, hermes-native-proof.json, connection-restored.json이다. 기존 CAL·delegation·다른 설정·auth SHA는 모두 복원·보존됐다.

CR1 별도 세션 `20260930_215919_52c7e2`도 종료했다. facts 6건·convenience_store/franchisee/L1 분류·실제 render, 하위 검토 3개와 PNG 6장 native 확인을 수행했다. 5쪽 대안 설명과 1·3·4쪽의 인건비 차이 문구/화면 불일치로 review hold·제안 open이며 outreach/mark_ready는 실행하지 않았다. fixture-ljqVSK의 hermes-native-proof.json·hermes-database-proof.json·connection-restored.json에 상태·파일 SHA·설정 보존을 기록했다. 두 모델 종료 뒤 각 DB를 별도 worker로 열어 held 자료의 publish/dispatch 0을 확인했다. 새로운 승인 카드 보완 결정을 요청했고, 통과할 때까지 full Hermes 준비 성공으로 기록하지 않는다.

현재 소스의 전체 browser는 22/22·fail/skip 0이다. 최신 실제 stdio 7곳은 fixture-jL7Vpk, 초기 확인은 fixture-P335p8이다. 이는 protocol·렌더·mock worker 회귀이며 native 품질 보류를 합격으로 바꾸지 않는다. 전체 요약은 runtime/cal-mcp-v0.8/20260930-gate6/progress-report.json을 따른다.

설치 CLI의 stream-json은 **tool_result 출력만 5,000자로 줄인다**. JSONL 바깥 envelope가 유효해도 output 안의 JSON 문자열은 잘릴 수 있고 native 이미지 metadata는 끝부분에서 빠질 수 있다. 이 길이 제한을 MCP가 모델에 5,000자만 전달했다는 증거로 사용하지 않는다. 이번 GCAF 세션 DB에는 get_account의 전체 응답 15,628자가 저장됐다. 감사는 해당 세션만 read-only로 조회해 실제 호출·결과를 대조하고, 이미지 payload는 출력하지 않는다. 이미지 호출 6건에 실제 `_multimodal`·data:image 표식과 'natively loaded' 결과가 있으며 하위 검토 3건의 model·api_calls·tool_trace를 확인했다.

OAuth 모델·하위 검토는 cost_status=included가 관찰됐고 실제 비용 값은 없었다. 이를 실제 청구 0달러나 전체 비용 상한 보장으로 표현하지 않는다. 모델 exit 0도 업무 pass가 아니다. 최종 text와 DB의 review/job/pack/outbox 상태를 항상 대조한다.

## 설치

공식 Windows 설치기는 사용자 계정에 설치한다. 이 PC에서는 기본 체크아웃 경로가 Windows의 긴 파일 이름 제한에 걸렸으므로, 짧은 설치 경로와 프로세스 한정 Git 설정을 사용했다. 또한 Codex 앱의 가상화된 로컬 경로에서 의존성 설치가 실패해 Hermes 홈과 도구 저장소도 짧은 사용자 폴더로 지정했다. 전역 Git 설정은 변경하지 않았다.

```powershell
$env:GIT_CONFIG_COUNT = '1'
$env:GIT_CONFIG_KEY_0 = 'core.longpaths'
$env:GIT_CONFIG_VALUE_0 = 'true'
$env:HERMES_RUNTIME_DIR = "$HOME\hermes-cal\tools"
$source = [string](Invoke-RestMethod 'https://hermes-agent.nousresearch.com/install.ps1')
$installer = [scriptblock]::Create($source.TrimStart([char]0xFEFF))
& $installer -NonInteractive -Branch main -HermesHome "$HOME\hermes-cal" -InstallDir "$HOME\h"
```

설치 확인은 `$env:HERMES_HOME = "$HOME\hermes-cal"`을 지정한 셸에서 `& "$HOME\hermes-cal\bin\hermes.exe" --version`으로 한다. 2026-09-28 로컬 시험의 버전은 `v0.21.5+3698.g6f7a799`였다. Hermes 설치 버전은 Mac mini 배포 버전의 증거가 아니다.

## CAL 연결

전용 홈의 `config.yaml`에 `mcp_servers.cal`을 설정한다. `command`에는 이 PC의 Node 24 실행 파일 절대 경로, `args`에는 이 저장소의 `scripts/mcp-server.mjs` 절대 경로와 `--data-dir`을 둔다. 현재 PC는 저장소의 `runtime/tools/node-v24.21.0-win-x64/node.exe`를 사용한다. 운영용 `--config`나 비밀 파일을 전달하지 않는다.

```yaml
mcp_servers:
  cal:
    command: 'C:\absolute\path\to\node.exe'
    args: ['C:\absolute\path\to\scripts\mcp-server.mjs', '--data-dir', 'C:\absolute\path\to\runtime\hermes-local']
    env:
      CAL_MODE: fixture
      CAL_FIXTURE_PROPOSAL_FORMAT: booklet-6p
      CAL_DATA_DIR: 'C:\absolute\path\to\runtime\hermes-local'
      CAL_STOREMANAGER_ROOT: 'C:\absolute\path\to\StoreManager'
      CAL_PUBLIC_BASE_URL: 'http://127.0.0.1:4318'
    timeout: 3600
    connect_timeout: 60
    trust: full
    tools:
      include: [next_work, get_account, get_master, record_facts, classify, run_orchard, save_booklet_profile, render_booklet, record_review, save_email_draft, mark_ready, propose_improvement, status, list_packs, get_card, validate_profile, preview_booklet, get_run, save_card_draft, generate_scene_image, register_scene_image, propose_pack_change]
      prompts: false
      resources: false
    sampling:
      enabled: false
```

`CAL_FIXTURE_PROPOSAL_FORMAT`은 합성 fixture에서 도구 형식만 바꾼다. 실제 고객 자료나 발송 권한을 부여하지 않는다. 저장소의 `node scripts/hermes-local-skills.mjs --home "$HOME\hermes-cal"` 명령은 CAL 소유 Skill 10종만 이 전용 홈에 설치하고, 같은 이름의 다른 사용자 파일은 보존한다. 등록 확인은 `hermes mcp test cal`, `hermes mcp list`, `hermes skills list --source local`로 한다. 2026-09-28 시험에서는 약 5초 만에 연결됐고 도구 22개가 발견됐다. 설치된 Hermes의 대화 도구 등록 함수는 `mcp__cal__preview_booklet` 형식의 이름을 반환했다. 서버의 실제 `preview_booklet` 호출과 PDF 생성은 `node --test tests/browser/mcp-preview.test.mjs`로 확인한다. C-R1 재사용 시험은 `node --test tests/browser/booklet-retail-reuse.test.mjs`와 `node scripts/booklet-retail-proof.mjs --data-dir runtime/booklet-stage7`로 확인한다.

## 모델 직접 호출

2026-09-28 사용자의 판단 위임에 따라 유효한 기존 Codex CLI 로그인을 Hermes 제공 함수로 전용 홈에 연결했다. 토큰은 출력하지 않았고 새 API 키를 생성하지 않았다. 현재 모델 설정은 `openai-codex`의 `gpt-6-sol`이다. 로그인 재사용은 이번 Windows 시험의 결정이며, 장기 운영을 위한 별도 로그인은 `hermes auth add openai-codex`로 수행할 수 있다.

CLI의 `--toolsets`에는 MCP 서버 이름 `cal`을 쓴다. `mcp-cal`을 전달하면 이 설치 버전은 시작 시 해당 서버를 찾지 못하고 도구 없이 모델을 호출한다. 모델이 도구 정의를 불러오기 위한 `tool_describe`를 먼저 호출할 수 있으며, 실제 CAL 도구 이름은 `mcp__cal__<도구>`다.

저장소 루트에서 다음 명령으로 승인된 CR1의 가상 고객 책자를 만든다. 모델이 받은 파일 내용을 쉘 코드로 해석하지 않도록 표준 입력으로 전달한다.

```powershell
$env:HERMES_HOME = "$HOME\hermes-cal"
$env:HERMES_RUNTIME_DIR = "$HOME\hermes-cal\tools"
$profile = Get-Content -Raw fixtures/booklet/drafts/retail/CR1/profile-starlight.json
$query = 'Use only CAL tools. Validate this fictional profile for CR1, call preview_booklet, then get_run. Return run_id, check errors, PNG count and PDF path. Profile: ' + $profile
$query | & "$HOME\hermes-cal\bin\hermes.exe" chat --oneshot --query-file - --provider openai-codex --model gpt-6-sol --reasoning low --toolsets cal --ignore-rules --max-turns 8 --run-budget 180 --format stream-json
```

실연동 결과는 다음과 같다. 두 실행 모두 PNG 6장과 PDF가 존재하고 결정적 오류가 0건이다. `trust: full`에서 파일을 만드는 미리보기 도구가 비대화형으로 완료됐다.

| Hermes 세션 | 가상 고객 | 실행 ID | Node |
|---|---|---|---|
| `20260928_095744_8394ac` | 가상마루편의점 | `run-55a6cc0f5192d4d343e4d044` | 22.20.0 |
| `20260928_095922_0e25de` | 가상별빛편의점 | `run-9c31b71a83f829e6ffa9d0c3` | 24.21.0 |

로그와 생성 파일은 Git 추적 제외 경로 `runtime/hermes-local/`에 있다. 경고의 발신·QR 자리는 실제 발송 전에 채우며, 장면 검토는 위임받은 에이전트가 수행했으므로 사용자 직접 검수 경고를 자동 해제하지 않았다. 이 결과는 실제 고객 2곳 적용이나 Mac mini 배포 검증을 뜻하지 않는다. 운영 환경 확인은 [Mac mini 런북](mac-mini.md)을 따른다.
