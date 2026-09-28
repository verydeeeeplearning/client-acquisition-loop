# Windows Hermes 로컬 검증

이 문서는 Mac mini 배포 전 Windows PC에서 CAL MCP 연결을 확인하는 절차다. 합성 fixture만 사용하며 운영 DB 마이그레이션과 메일 발송을 하지 않는다. C-R1 카드의 승인은 MCP 시험과 별도로, 사용자의 판단 위임에 따라 로컬 운영자 CLI에서 수행했다.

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
