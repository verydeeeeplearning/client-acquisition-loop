import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { installLocalSkills } from '../scripts/hermes-local-skills.mjs';

test('local Skill sync installs only CAL-owned files and preserves a foreign Skill', async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-hermes-skills-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  await assert.rejects(installLocalSkills('relative/hermes-home'), /absolute/);
  const result = await installLocalSkills(home);
  assert.equal(result.skills.length, 10);
  assert.match(await fs.readFile(path.join(home, 'skills/booklet-pack-author/SKILL.md'), 'utf8'), /mcp__cal__preview_booklet/);
  const foreign = path.join(home, 'skills/booklet-build/SKILL.md');
  await fs.writeFile(foreign, 'foreign user Skill');
  await assert.rejects(installLocalSkills(home), /Foreign file preserved/);
  assert.equal(await fs.readFile(foreign, 'utf8'), 'foreign user Skill');
});
