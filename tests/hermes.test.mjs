import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HermesSync, pythonWrapper, campaignSchedules, schedules } from '../integrations/hermes/sync.mjs';

test('existing Hermes capability check verifies bounded read-only help without upgrading', async () => {
  const calls = [];
  const sync = new HermesSync({ config: { hermes: { binary: '/hermes', profile_name: 'existing' } }, runner: async (binary, args, options) => {
    calls.push({ binary, args }); assert.equal(options.timeout, 10000);
    return args.includes('chat') ? '--query-file PATH --oneshot --format FORMAT --toolsets SET --max-turns N --ignore-rules' : '--no-agent --script FILE --paused';
  } });
  const evidence = await sync.verifyWorkflowCapabilities();
  assert.equal(evidence.cli_flags_supported, true); assert.equal(evidence.generation_verified, false);
  assert.deepEqual(calls.map(call => call.args), [['-p', 'existing', 'chat', '--help'], ['-p', 'existing', 'cron', 'create', '--help']]);
  sync.runner = async () => '--query-file --oneshot --format --toolsets --max-turns --ignore-rules-extra --no-agent --script --paused';
  await assert.rejects(sync.verifyWorkflowCapabilities(), /chat --ignore-rules.*no automatic Hermes upgrade/);
  sync.runner = async () => { throw new Error('timed out'); };
  await assert.rejects(sync.verifyWorkflowCapabilities(), /capability check failed.*timed out/);
});

test('Hermes sync reconciles owned IDs, preserves profile and user pauses, creates no duplicate schedules', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hermes fixture ')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const home = path.join(root, 'profile'); await fs.mkdir(path.join(home, 'cron'), { recursive: true });
  await fs.copyFile(new URL('../config/campaign.example.json', import.meta.url), path.join(root, 'campaign.json'));
  await fs.writeFile(path.join(home, 'config.yaml'), 'model: user-existing-model');
  const jobs = [{ id: 'foreign', name: 'user-job', enabled: true }], calls = [];
  const store = () => fs.writeFile(path.join(home, 'cron', 'jobs.json'), JSON.stringify({ jobs })); await store();
  const runner = async (_binary, args) => {
    calls.push(args);
    if (args[0] === '--version') return 'Hermes fixture';
    if (args[0] === 'profile') return `Profile: client-acquisition\nPath: ${home}`;
    if (args[2] === 'config') return JSON.stringify('Asia/Seoul');
    if (args[3] === 'create') { jobs.push({ id: `job${jobs.length}`, name: args[args.indexOf('--name') + 1], script: args[args.indexOf('--script') + 1], enabled: false }); await store(); }
    return '';
  };
  const sync = new HermesSync({ root, hostConfig: '/host config.json', platform: 'darwin', arch: 'arm64', runner, config: { deployment_role: 'mac_mini_production_worker', hermes: { binary: path.resolve('hermes'), required_version: 'Hermes fixture', profile_name: 'client-acquisition' }, dependencies: { node_binary: '/node' }, paths: { campaign_config: 'campaign.json' } } });
  const campaign=JSON.parse(await fs.readFile(path.join(root,'campaign.json'),'utf8'));
  campaign.releases.proposal_format='category-v1';
  delete campaign.booklet;
  campaign.monthly_research={...campaign.monthly_research,enabled:false};
  await fs.writeFile(path.join(root,'campaign.json'),JSON.stringify(campaign));
  const first = await sync.sync(), second = await sync.sync();
  assert.deepEqual(first, second); assert.equal(jobs.length, 7);
  assert.equal(jobs[0].enabled, true); assert.ok(jobs.slice(1).every(job => !job.enabled));
  assert.ok(!calls.some(args => args.includes('resume') || args.includes('update') || args.includes('remove')));
  assert.equal(await fs.readFile(path.join(home, 'config.yaml'), 'utf8'), 'model: user-existing-model');
  const wrapper = await fs.readFile(path.join(home, 'scripts', 'client-acquisition-weekly.py'), 'utf8');
  assert.match(wrapper, /CAL_DEPLOYMENT_ROLE/); assert.match(wrapper, /HERMES_COMMAND/); assert.match(wrapper, /HERMES_PROFILE/); assert.match(wrapper, /env\["PATH"\]/);
  assert.match(wrapper, /command = "workflow"/); assert.doesNotMatch(wrapper, /git|pull|npm/);
  assert.match(await fs.readFile(path.join(home, 'skills/client-acquisition-loop/SKILL.md'), 'utf8'), /cal-owned:client-acquisition-loop/);
  await sync.setSchedules(true);
  const resumed = calls.filter(args => args.includes('resume'));
  assert.equal(resumed.length, 6); assert.ok(resumed.every(args => args.at(-1) !== 'foreign'));
  campaign.monthly_research.enabled=true;
  await fs.writeFile(path.join(root,'campaign.json'),JSON.stringify(campaign));
  const monthlyFirst=await sync.sync(),monthlySecond=await sync.sync();
  assert.deepEqual(monthlyFirst,monthlySecond);assert.equal(Object.keys(monthlyFirst).length,7);assert.equal(jobs.length,8);
  assert.match(await fs.readFile(path.join(home,'scripts','client-acquisition-monthly-research.py'),'utf8'),/command = "research-monthly"/);
  campaign.monthly_research.enabled=false;
  await fs.writeFile(path.join(root,'campaign.json'),JSON.stringify(campaign));
  const disabled=await sync.sync();assert.equal(Object.keys(disabled).length,6);
  assert.ok(calls.some(args=>args.includes('pause')&&args.at(-1)===monthlyFirst['client-acquisition:monthly-research']));
  jobs[1].name = 'foreign-renamed'; await store();
  await assert.rejects(sync.setSchedules(false), /identity changed/);
});
test('Hermes derives all schedules from the validated campaign calendar', async () => {
  const campaign = JSON.parse(await fs.readFile(new URL('../config/campaign.example.json', import.meta.url), 'utf8'));
  assert.deepEqual(campaignSchedules(campaign), [...schedules,{key:'monthly-research',command:'research-monthly',schedule:'10 0 1 * *'}]);
  campaign.schedules.weekly_acquisition.local_time = '03:25';
  assert.equal(campaignSchedules(campaign)[0].schedule, '25 3 * * 1');
  campaign.schedules.feedback_aggregate.local_time = '25:00';
  assert.throws(() => campaignSchedules(campaign), /Invalid campaign schedule/);
});
test('no-agent wrapper uses Python subprocess argument array and direct management recovery', () => {
  const wrapper = pythonWrapper({ node: '/a path/node', root: '/한글/root', config: '/a "quoted"/config', command: 'recover' });
  assert.match(wrapper, /subprocess.run\(args/); assert.doesNotMatch(wrapper, /shell=True/); assert.match(wrapper, /scripts\/mac\/cli.mjs/); assert.match(wrapper, /--apply/);
});

test('monthly schedule is opt-in, defaults to day one, and rejects skipped-month dates',async()=>{
 const campaign=JSON.parse(await fs.readFile(new URL('../config/campaign.example.json',import.meta.url),'utf8'));
 campaign.monthly_research={enabled:true};delete campaign.schedules.monthly_research;
 assert.deepEqual(campaignSchedules(campaign).at(-1),{key:'monthly-research',command:'research-monthly',schedule:'10 0 1 * *'});
 for(const day of [0,29,30,31]){campaign.schedules.monthly_research={day,local_time:'00:10'};assert.throws(()=>campaignSchedules(campaign),/monthly research schedule/);}
 campaign.monthly_research.enabled=false;assert.equal(campaignSchedules(campaign).length,6);
});
