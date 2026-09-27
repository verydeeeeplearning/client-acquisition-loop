import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFixture } from '../packages/discovery/index.mjs';
import { validateConfig, readiness } from '../packages/core/config.mjs';
import { now } from './helpers/booklet-fixture.mjs';

async function config() {
  const { config: value } = await loadFixture({ now });
  value.releases.proposal_format = 'booklet-6p';
  value.releases.summary_total_pages = 6;
  value.agents.executor = 'hermes_mcp';
  value.orchard = { repository_analysis: 'per_commit' };
  value.budgets.hermes_stage_reservation = 0.02;
  return value;
}

test('fixture six-page campaigns keep sender placeholders; operating campaigns require sender and approved cards per industry', async () => {
  const value = await config();
  assert.equal(validateConfig(value), value);
  assert.equal(readiness(value).ready, true);
  value.mode = 'dry_run';
  assert.throws(() => validateConfig(value), /booklet.sender/);
  value.booklet = { sender: { company: '테스트 회사', contact: '담당자@example.com' } };
  assert.throws(() => validateConfig(value), /approved_cards/);
  value.booklet.approved_cards = Object.fromEntries(value.audience.industry_ids.map(id => [id, ['B3']]));
  assert.equal(validateConfig(value), value);
});
