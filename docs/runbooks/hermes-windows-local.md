# Windows Hermes 로컬 검증

이 문서는 Mac mini 배포 전 Windows PC에서 CAL MCP 연결을 확인하는 절차다. 합성 fixture만 사용하며 카드 승인, 운영 DB 마이그레이션, 메일 발송을 하지 않는다.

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

전용 홈의 `config.yaml`에 `mcp_servers.cal`을 설정한다. `command`에는 이 PC의 Node 실행 파일 절대 경로, `args`에는 이 저장소의 `scripts/mcp-server.mjs` 절대 경로와 `--data-dir`을 둔다. 운영용 `--config`나 비밀 파일을 전달하지 않는다.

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

모델이 직접 도구를 선택하는 Hermes 대화는 별도의 모델 로그인이 필요하다. 기존 Codex CLI 로그인 정보를 자동으로 복사하지 않는다. 운영 Mac mini의 프로필, Node 24, StoreManager 사본, 발신 정보와 승인 카드의 검증은 [Mac mini 런북](mac-mini.md)을 따른다.
