import * as fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readConfig } from '../../packages/core/config.mjs';
import { hostEnvironment } from '../macos/worker-launcher.mjs';
import { run, readJson, atomicJson, runtimeRoot, requireMac, withLock } from '../../scripts/mac/deployment.mjs';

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
export function campaignSchedules(campaign) {
  if (campaign.timezone !== 'Asia/Seoul' || campaign.schedule_owner !== 'hermes') throw new Error('Hermes schedules require the Asia/Seoul operating calendar');
  const weekdays = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
  const weekly = field => {
    const spec = campaign.schedules?.[field];
    if (!spec || !(spec.weekday in weekdays) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(spec.local_time)) throw new Error(`Invalid campaign schedule ${field}`);
    const [hour, minute] = spec.local_time.split(':').map(Number);
    return `${minute} ${hour} * * ${weekdays[spec.weekday]}`;
  };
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
      return ledger;
    });
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  import('../../scripts/mac/cli.mjs').then(({ main }) => main(['hermes-sync', ...process.argv.slice(2)])).catch(error => { console.error(error.message); process.exitCode = 1; });
}
