import * as fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { readConfig } from '../../packages/core/config.mjs';
import { hostEnvironment } from '../macos/worker-launcher.mjs';
import { run, readJson, atomicJson, runtimeRoot, requireMac, withLock } from '../../scripts/mac/deployment.mjs';
import { TOOL_NAMES, SIX_PAGE_TOOL_NAMES, SERVER_NAME, hermesToolName } from '../../packages/mcp/tools.mjs';
import { PACK_TOOL_NAMES } from '../../packages/mcp/pack-tools.mjs';

export async function ownedWrite(file, content) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  try { const prior = await fs.readFile(file, 'utf8'); if (!prior.includes('cal-owned:client-acquisition-loop')) throw new Error(`Foreign file preserved: ${file}`); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, content, { mode: 0o700 });
  await fs.rename(temporary, file);
}

export const schedules = [
  { key: 'weekly', schedule: '0 1 * * 1', command: 'workflow' },
  { key: 'reconcile', schedule: 'every 5m', command: 'reconcile' },
  { key: 'feedback', schedule: '30 18 * * 5', command: 'feedback' },
  { key: 'material-improvement', schedule: '0 2 * * 6', command: 'feedback' },
  { key: 'report', schedule: '0 9 * * 1', command: 'report' },
  { key: 'recover', schedule: 'every 5m', command: 'recover' }
];
const weekdays = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
function weeklySchedule(campaign, field) {
  const spec = campaign.schedules?.[field];
  if (!spec || !(spec.weekday in weekdays) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(spec.local_time)) throw new Error(`Invalid campaign schedule ${field}`);
  const [hour, minute] = spec.local_time.split(':').map(Number);
  return `${minute} ${hour} * * ${weekdays[spec.weekday]}`;
}
export function campaignSchedules(campaign) {
  if (campaign.timezone !== 'Asia/Seoul' || campaign.schedule_owner !== 'hermes') throw new Error('Hermes schedules require the Asia/Seoul operating calendar');
  const weekly = field => weeklySchedule(campaign, field);
  const minutes = campaign.schedules?.reconciliation_interval_minutes;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('Reconciliation interval must be 1–1440 minutes');
  const desired = [
    { key: 'weekly', schedule: weekly('weekly_acquisition'), command: 'workflow' },
    { key: 'reconcile', schedule: `every ${minutes}m`, command: 'reconcile' },
    { key: 'feedback', schedule: weekly('feedback_aggregate'), command: 'feedback' },
    { key: 'material-improvement', schedule: weekly('material_improvement'), command: 'feedback' },
    { key: 'report', schedule: weekly('weekly_report'), command: 'report' },
    { key: 'recover', schedule: `every ${minutes}m`, command: 'recover' }
  ];
  if (campaign.monthly_research?.enabled === true) {
    const spec=campaign.schedules?.monthly_research??{day:1,local_time:'00:10'};
    if(!Number.isInteger(spec.day)||spec.day<1||spec.day>28||!/^([01]\d|2[0-3]):[0-5]\d$/.test(spec.local_time))throw new Error('Invalid campaign monthly research schedule');
    const [hour,minute]=spec.local_time.split(':').map(Number);
    desired.push({key:'monthly-research',command:'research-monthly',schedule:`${minute} ${hour} ${spec.day} * *`});
  }
  return desired;
}
// Work contract 3 (system design v0.7, section 8): Skills for the Hermes stages and the
// agent schedules that load them. Each run claims a bounded number of companies through
// the CAL MCP tools and ends quietly when there is no work.
export const BOOKLET_SKILLS = Object.freeze(['prospect-research', 'opportunity-match', 'brand-kit', 'booklet-build', 'booklet-review', 'outreach-plan', 'reply-triage', 'campaign-learn', 'booklet-pack-author']);
const AGENT_KEYS = ['booklet-research', 'booklet-build', 'booklet-review', 'booklet-outreach', 'reply-triage', 'campaign-learn'];
export function agentSchedules(campaign) {
  if (!['booklet-v1', 'booklet-6p'].includes(campaign.releases?.proposal_format) || campaign.agents?.executor !== 'hermes_mcp') return [];
  const minutes = campaign.schedules?.booklet_preparation_interval_minutes ?? 60;
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440) throw new Error('Booklet preparation interval must be 5–1440 minutes');
  const count = campaign.agents.companies_per_run ?? 3;
  if (!Number.isInteger(count) || count < 1 || count > 10) throw new Error('agents.companies_per_run must be 1–10');
  const every = `every ${minutes}m`, next = hermesToolName('next_work'), quiet = '가져올 업체가 없으면 조용히 끝낸다.';
  const bookletInput = campaign.releases.proposal_format === 'booklet-6p' ? '고객 정보 저장' : '책자 IR 저장';
  return [
    { key: 'booklet-research', schedule: every, skills: ['prospect-research', 'brand-kit', 'opportunity-match'], prompt: `${next}로 classify 단계의 미처리·복구된 업체부터 가져오고, 이어 research 단계를 조회한다. 한 실행에서 서로 다른 account.id를 최대 ${count}곳 처리하며 같은 업체의 여러 단계는 한 곳으로 센다. prospect-research와 brand-kit 지침으로 사실을 기록하고 classify 처리권은 opportunity-match 지침으로 처리한다. 분류할 때 claim_next를 false로 보내 Orchard 단계는 다음 예약 실행에 넘긴다. ${quiet}` },
    { key: 'booklet-build', schedule: every, skills: ['booklet-build'], prompt: `${next}로 orchard_analysis, booklet_write, render 단계 업체를 합쳐 최대 ${count}곳 처리한다. 서로 다른 account.id를 세며 같은 업체의 여러 단계는 한 곳이다. booklet-build 지침으로 책자 계획, ${bookletInput}, 렌더링을 진행하고, 렌더링할 때 claim_next를 false로 보내 검토는 다음 예약 실행에 넘긴다. ${quiet}` },
    { key: 'booklet-review', schedule: every, skills: ['booklet-review'], prompt: `${next}로 review 단계 업체를 최대 ${count}곳 가져와 booklet-review 지침으로 네 관점 검토를 기록한다. 기록할 때 claim_next를 false로 보낸다. ${quiet}` },
    { key: 'booklet-outreach', schedule: every, skills: ['outreach-plan'], prompt: `${next}로 outreach 단계 업체를 최대 ${count}곳 가져와 outreach-plan 지침으로 메일 초안을 저장하고 발송 준비를 마친다. 메일은 직접 보내지 않는다. ${quiet}` },
    { key: 'reply-triage', schedule: every, skills: ['reply-triage'], prompt: `${hermesToolName('status')}로 최근 회신을 읽고 reply-triage 지침으로 답변 초안과 확인할 점을 정리한다. 메일은 보내지 않는다. 새 회신이 없으면 조용히 끝낸다.` },
    { key: 'campaign-learn', schedule: weeklySchedule(campaign, 'feedback_aggregate'), skills: ['campaign-learn'], prompt: `${hermesToolName('status')}로 이번 주 결과를 읽고 campaign-learn 지침으로 근거가 있는 개선 제안만 ${hermesToolName('propose_improvement')}로 남긴다.` },
  ];
}
// The mcp_servers.cal block the Hermes profile must contain. Sync reads it and never
// edits the Hermes config: a missing or different block stops sync with this text.
export function mcpServerConfig({ node, root, config, secrets, proposalFormat = 'booklet-v1', storeManagerRoot = path.join(root, 'vendor', 'storemanager') }) {
  if (!path.isAbsolute(storeManagerRoot)) throw new Error('StoreManager asset root must be absolute');
  return {
    command: node,
    args: [`--env-file=${secrets}`, path.join(root, 'current', 'scripts', 'mcp-server.mjs'), '--config', config],
    env: { CAL_RUNTIME_ROOT: root, CAL_DATA_DIR: path.join(root, 'data'), CAL_DEPLOYMENT_ROLE: 'mac_mini_production_worker', CAL_STOREMANAGER_ROOT: storeManagerRoot },
    timeout: 3600,
    connect_timeout: 60,
    tools: { include: [...(proposalFormat === 'booklet-6p' ? SIX_PAGE_TOOL_NAMES : TOOL_NAMES), ...PACK_TOOL_NAMES], prompts: false, resources: false },
    sampling: { enabled: false },
    trust: 'full',
  };
}
export function mcpServerBlock(server) {
  const quote = value => JSON.stringify(value);
  return [
    'mcp_servers:',
    `  ${SERVER_NAME}:`,
    `    command: ${quote(server.command)}`,
    `    args: [${server.args.map(quote).join(', ')}]`,
    '    env:',
    ...Object.entries(server.env).map(([key, value]) => `      ${key}: ${quote(value)}`),
    `    timeout: ${server.timeout}`,
    `    connect_timeout: ${server.connect_timeout}`,
    `    trust: ${server.trust}`,
    '    tools:',
    `      include: [${server.tools.include.join(', ')}]`,
    '      prompts: false',
    '      resources: false',
    '    sampling:',
    '      enabled: false',
  ].join('\n');
}
function mcpConfigProblems(actual, desired) {
  if (!actual || typeof actual !== 'object') return ['missing'];
  const problems = [];
  if (actual.command !== desired.command) problems.push('command');
  if (JSON.stringify(actual.args) !== JSON.stringify(desired.args)) problems.push('args');
  for (const [key, value] of Object.entries(desired.env)) if (actual.env?.[key] !== value) problems.push(`env.${key}`);
  if (!(Number(actual.timeout) >= desired.timeout)) problems.push('timeout');
  const include = actual.tools?.include ?? [];
  if (include.length !== desired.tools.include.length || desired.tools.include.some(name => !include.includes(name))) problems.push('tools.include');
  if (actual.tools?.prompts !== false || actual.tools?.resources !== false) problems.push('tools.prompts/resources');
  if (actual.sampling?.enabled !== false) problems.push('sampling.enabled');
  if (actual.trust !== desired.trust) problems.push('trust');
  return problems;
}
const specDigest = spec => createHash('sha256').update(JSON.stringify([spec.schedule, spec.prompt, spec.skills])).digest('hex');

export function pythonWrapper({ node, root, config, command, host = {}, secrets = path.join(root, 'secrets', 'runtime.env') }) {
  // Python string values use JSON escapes, never shell interpolation. Hermes executes .py with its own interpreter.
  return `import json, os, pathlib, subprocess, sys
root = pathlib.Path(${JSON.stringify(root)})
release = (root / "current").resolve(strict=True)
command = ${JSON.stringify(command)}
secrets = pathlib.Path(${JSON.stringify(secrets)})
if secrets.stat().st_mode & 0o077:
    raise RuntimeError("Secrets must have mode 0600")
script = release / ("scripts/mac/cli.mjs" if command == "recover" else "scripts/cli.mjs")
args = [${JSON.stringify(node)}, "--env-file=" + str(secrets), str(script), command, "--config", ${JSON.stringify(config)}] + sys.argv[1:]
if command == "recover":
    args.append("--apply")
env = dict(os.environ, CAL_RUNTIME_ROOT=str(root), CAL_DATA_DIR=str(root / "data"))
env.update(json.loads(${JSON.stringify(JSON.stringify(host))}))
env["PATH"] = str(pathlib.Path(${JSON.stringify(node)}).parent) + os.pathsep + env.get("PATH", "/usr/bin:/bin")
result = subprocess.run(args, cwd=str(release), capture_output=True, text=True, env=env, timeout=900)
if result.returncode:
    sys.stderr.write(result.stderr)
    sys.exit(result.returncode)
# Local delivery retains command output without sending customer or operator messages.
sys.stdout.write(result.stdout)
`;
}
export class HermesSync {
  constructor({ config, root, hostConfig, runner = run, platform = process.platform, arch = process.arch }) { Object.assign(this, { config, root, hostConfig, runner, platform, arch }); }
  async verifyWorkflowCapabilities() {
    const binary = this.config.hermes.binary, profile = this.config.hermes.profile_name;
    const required = [
      { command: ['chat', '--help'], flags: ['--query-file', '--oneshot', '--format', '--toolsets', '--max-turns', '--ignore-rules'] },
      { command: ['cron', 'create', '--help'], flags: ['--no-agent', '--script', '--paused'] }
    ];
    const missing = [];
    for (const spec of required) {
      let help;
      try { help = await this.runner(binary, ['-p', profile, ...spec.command], { timeout: 10000 }); }
      catch (error) { throw new Error(`Existing Hermes capability check failed for ${spec.command.join(' ')}: ${error.message}. Verify this installed CLI manually; no automatic Hermes upgrade was attempted.`); }
      for (const flag of spec.flags) if (!new RegExp(`${flag}(?=[\\s=,\\[\\]<]|$)`).test(help)) missing.push(`${spec.command[0]} ${flag}`);
    }
    if (missing.length) throw new Error(`Existing Hermes lacks required workflow CLI flags: ${missing.join(', ')}. Use a compatible existing installation; no automatic Hermes upgrade was attempted.`);
    return { cli_flags_supported: true, checked_commands: required.map(spec => spec.command.join(' ')), generation_verified: false };
  }
  async inspect() {
    const binary = this.config.hermes.binary;
    if (!binary || !path.isAbsolute(binary)) throw new Error('hermes.binary must be an absolute installed CLI path');
    const version = await this.runner(binary, ['--version']);
    if (!this.config.hermes.required_version || version !== this.config.hermes.required_version) throw new Error(`Hermes version mismatch: observed ${version}; pin required_version exactly`);
    const show = await this.runner(binary, ['profile', 'show', this.config.hermes.profile_name]);
    const reported = show.match(/^\s*(?:Path|Home):\s+(.+)$/m)?.[1];
    if (!reported) throw new Error('Cannot resolve Hermes profile home from official profile show');
    return { binary, version, home: runtimeRoot(reported.trim()), profile: this.config.hermes.profile_name };
  }
  // Agent schedules are created paused and never rewritten: a changed schedule, prompt or
  // Skill list stops sync so the operator reviews the old job before removing it.
  async syncAgents({ agents, profile, ledger, ledgerFile, jobs, runnerOptions }) {
    const specsFile = path.join(this.root, 'state', 'hermes-agent-specs.json');
    let specs = {};
    try { specs = await readJson(specsFile); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const wanted = new Set(agents.map(spec => `client-acquisition:${spec.key}`));
    for (const key of AGENT_KEYS) {
      const name = `client-acquisition:${key}`;
      if (wanted.has(name) || !ledger[name]) continue;
      const existing = (await jobs()).find(job => job.id === ledger[name] && job.name === name);
      if (!existing) throw new Error(`Owned agent schedule identity changed: ${name}`);
      await this.runner(profile.binary, ['-p', profile.profile, 'cron', 'pause', existing.id], runnerOptions);
      delete ledger[name];
      delete specs[name];
      await atomicJson(ledgerFile, ledger);
      await atomicJson(specsFile, specs);
    }
    if (!agents.length) return;
    for (const name of BOOKLET_SKILLS) await ownedWrite(path.join(profile.home, 'skills', name, 'SKILL.md'), await fs.readFile(new URL(`./skills/${name}/SKILL.md`, import.meta.url), 'utf8'));
    for (const spec of agents) {
      const name = `client-acquisition:${spec.key}`, digest = specDigest(spec);
      const matches = (await jobs()).filter(job => job.name === name);
      if (matches.length > 1) throw new Error(`Duplicate owned Hermes job ${name}`);
      if (matches.length) {
        if (ledger[name] !== matches[0].id) throw new Error(`Unowned schedule name collision: ${name}`);
        if (specs[name] !== digest) throw new Error(`Agent schedule ${name} changed; review it, remove it with hermes -p ${profile.profile} cron remove ${matches[0].id} and sync again`);
        continue;
      }
      await this.runner(profile.binary, ['-p', profile.profile, 'cron', 'create', spec.schedule, spec.prompt, '--name', name, '--deliver', 'local', '--paused', ...spec.skills.flatMap(skill => ['--skill', skill])], runnerOptions);
      const created = (await jobs()).filter(job => job.name === name);
      if (created.length !== 1) throw new Error(`Cannot reconcile created schedule ${name}`);
      ledger[name] = created[0].id;
      specs[name] = digest;
      await atomicJson(ledgerFile, ledger);
      await atomicJson(specsFile, specs);
    }
  }
  async setSchedules(enabled) {
    requireMac(this.platform, this.arch);
    const profile = await this.inspect();
    return withLock(path.join(this.root, 'state', 'hermes-sync'), async () => {
      const ledger = await readJson(path.join(this.root, 'state', 'hermes-owned.json'));
      const data = await readJson(path.join(profile.home, 'cron', 'jobs.json'));
      const jobs = Array.isArray(data) ? data : data.jobs;
      for (const [name, id] of Object.entries(ledger)) {
        if (!name.startsWith('client-acquisition:') || !jobs.some(job => job.id === id && job.name === name)) throw new Error('Owned schedule identity changed; sync/inspect before changing schedules');
      }
      for (const id of Object.values(ledger)) await this.runner(profile.binary, ['-p', profile.profile, 'cron', enabled ? 'resume' : 'pause', id]);
      return { enabled, ids: Object.values(ledger) };
    });
  }
  async sync() {
    requireMac(this.platform, this.arch);
    const profile = await this.inspect();
    const { CAL_DEPLOYMENT_ROLE, HERMES_COMMAND, HERMES_PROFILE } = hostEnvironment(this.config, {});
    const host = { CAL_DEPLOYMENT_ROLE, HERMES_COMMAND, HERMES_PROFILE };
    const campaign = await readConfig(path.resolve(this.root, this.config.paths.campaign_config));
    const desired = campaignSchedules(campaign);
    const parseValue = text => { const value = JSON.parse(text); return value && typeof value === 'object' && 'value' in value ? value.value : value; };
    const timezone = parseValue(await this.runner(profile.binary, ['-p', profile.profile, 'config', 'get', 'timezone', '--json']));
    if (timezone !== campaign.timezone) throw new Error(`Hermes profile timezone must be explicitly ${campaign.timezone}; configure it with hermes -p ${profile.profile} config set timezone ${campaign.timezone} and verify the gateway environment`);
    // Official HERMES_TIMEZONE overrides profile timezone. Check the profile's
    // value and prevent an inherited CLI override from authoring wrong next-run times.
    let envFile = '';
    try { envFile = await fs.readFile(path.join(profile.home, '.env'), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const override = envFile.match(/^\s*(?:export\s+)?HERMES_TIMEZONE\s*=\s*["']?([^\s"'#]+)["']?\s*(?:#.*)?$/m)?.[1];
    if (override && override !== campaign.timezone) throw new Error('Profile HERMES_TIMEZONE overrides Asia/Seoul; resolve it before sync');
    const runnerOptions = { env: { ...process.env, HERMES_TIMEZONE: campaign.timezone } };
    const agents = agentSchedules(campaign);
    if (agents.length) {
      const server = mcpServerConfig({ node: this.config.dependencies.node_binary, root: this.root, config: path.resolve(this.root, this.config.paths.campaign_config), secrets: path.resolve(this.root, this.config.paths.secrets_file ?? 'secrets/runtime.env'), proposalFormat: campaign.releases.proposal_format, storeManagerRoot: this.config.assets?.storemanager_root ?? path.join(this.root, 'vendor', 'storemanager') });
      let configured = null;
      try { configured = parseValue(await this.runner(profile.binary, ['-p', profile.profile, 'config', 'get', 'mcp_servers', '--json'], runnerOptions))?.[SERVER_NAME] ?? null; }
      catch { configured = null; }
      const problems = mcpConfigProblems(configured, server);
      if (problems.length) throw new Error(`Hermes profile mcp_servers.${SERVER_NAME} is missing or different (${problems.join(', ')}). Paste this block into ${path.join(profile.home, 'config.yaml')}, restart the Hermes gateway and sync again; sync never edits the Hermes config:\n${mcpServerBlock(server)}`);
      const help = await this.runner(profile.binary, ['-p', profile.profile, 'cron', 'create', '--help'], { ...runnerOptions, timeout: 10000 });
      if (!/--skill(?=[\s=,\[\]<]|$)/.test(help)) throw new Error('Existing Hermes cron create lacks --skill, which agent schedules need. Use a compatible existing installation; no automatic Hermes upgrade was attempted.');
    }
    // Separate lock avoids racing standalone sync and deployment sync. Never edit Hermes jobs.json.
    return withLock(path.join(this.root, 'state', 'hermes-sync'), async () => {
      const scripts = path.join(profile.home, 'scripts');
      await fs.mkdir(scripts, { recursive: true });
      const skill = await fs.readFile(new URL('./skills/client-acquisition-loop/SKILL.md', import.meta.url), 'utf8');
      await ownedWrite(path.join(profile.home, 'skills', 'client-acquisition-loop', 'SKILL.md'), skill);
      for (const command of ['workflow', 'status', 'trace', 'pause', 'resume', 'research-monthly', 'research-scores', 'research-rescore', 'research-briefs']) {
        await ownedWrite(path.join(scripts, `client-acquisition-${command}.py`), '# cal-owned:client-acquisition-loop\n' + pythonWrapper({ node: this.config.dependencies.node_binary, root: this.root, config: path.resolve(this.root, this.config.paths.campaign_config), command, host, secrets: path.resolve(this.root, this.config.paths.secrets_file ?? 'secrets/runtime.env') }));
      }
      const ledgerFile = path.join(this.root, 'state', 'hermes-owned.json');
      let ledger = {};
      try { ledger = await readJson(ledgerFile); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      const jobs = async () => {
        try { const value = await readJson(path.join(profile.home, 'cron', 'jobs.json')); return Array.isArray(value) ? value : value.jobs; }
        catch (e) { if (e.code === 'ENOENT') return []; throw e; }
      };
      const obsoleteMonthly='client-acquisition:monthly-research';
      if(!desired.some(spec=>spec.key==='monthly-research')&&ledger[obsoleteMonthly]) {
        const existing=(await jobs()).find(job=>job.id===ledger[obsoleteMonthly]&&job.name===obsoleteMonthly);
        if(!existing)throw new Error('Owned monthly schedule identity changed');
        await this.runner(profile.binary,['-p',profile.profile,'cron','pause',existing.id],runnerOptions);
        delete ledger[obsoleteMonthly];
        await atomicJson(ledgerFile,ledger);
      }
      for (const spec of desired) {
        const name = `client-acquisition:${spec.key}`, filename = `client-acquisition-${spec.key}.py`;
        const config = spec.command === 'recover' ? this.hostConfig : path.resolve(this.root, this.config.paths.campaign_config);
        await ownedWrite(path.join(scripts, filename), '# cal-owned:client-acquisition-loop\n' + pythonWrapper({ node: this.config.dependencies.node_binary, root: this.root, config, command: spec.command, host, secrets: path.resolve(this.root, this.config.paths.secrets_file ?? 'secrets/runtime.env') }));
        const matches = (await jobs()).filter(job => job.name === name);
        if (matches.length > 1) throw new Error(`Duplicate owned Hermes job ${name}`);
        let job = matches[0];
        if (job && ledger[name] && ledger[name] !== job.id) throw new Error(`Owned schedule ID mismatch: ${name}`);
        if (job && job.script !== filename && !String(job.script).endsWith(`/scripts/${filename}`)) throw new Error(`Unowned schedule name collision: ${name}`);
        const prefix = ['-p', profile.profile, 'cron'];
        if (!job) {
          await this.runner(profile.binary, [...prefix, 'create', spec.schedule, '--no-agent', '--script', filename, '--deliver', 'local', '--name', name, '--paused'], runnerOptions);
          const created = (await jobs()).filter(item => item.name === name);
          if (created.length !== 1) throw new Error(`Cannot reconcile created schedule ${name}`);
          job = created[0];
        } else {
          // edit preserves existing paused state; sync never resumes operator-paused schedules.
          await this.runner(profile.binary, [...prefix, 'edit', job.id, '--schedule', spec.schedule, '--no-agent', '--script', filename, '--deliver', 'local'], runnerOptions);
        }
        ledger[name] = job.id;
        await atomicJson(ledgerFile, ledger);
      }
      await this.syncAgents({ agents, profile, ledger, ledgerFile, jobs, runnerOptions });
      return ledger;
    });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  import('../../scripts/mac/cli.mjs').then(({ main }) => main(['hermes-sync', ...process.argv.slice(2)])).catch(error => { console.error(error.message); process.exitCode = 1; });
}
