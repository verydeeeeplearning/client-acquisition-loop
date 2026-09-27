import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewSixPageCriteria, profileDifference } from '../packages/booklet/domain/review-criteria.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));

test('EB1 and B3 meet the page-role review criteria with a cited pain fact and four reassurance topics', async () => {
  for (const name of ['EB1-hufshs', 'B3-coffeenie']) {
    const ir = await read(`fixtures/booklet/golden/${name}.ir.json`);
    assert.deepEqual(reviewSixPageCriteria(ir), { passed: true, problems: [] }, name);
  }
});

test('review criteria reject an uncited pain observation and missing reassurance topics', async () => {
  const ir = await read('fixtures/booklet/golden/EB1-hufshs.ir.json');
  ir.pages[1].observed.evidence_ids = ['NOPE'];
  ir.pages[4].coexist = [];
  ir.pages[4].qa = [];
  const result = reviewSixPageCriteria(ir);
  assert.deepEqual(result.problems.map(problem => problem.code), ['PAGE2_FACT', 'FAQ_TOPICS']);
});

test('the last recheck receives only changed profile values and color roles', async () => {
  const before = await read('fixtures/booklet/profiles/hufshs.json');
  const after = structuredClone(before);
  after.values.course_name.value = '새 학기 기준';
  after.brand_design.colors[0].role = 'secondary';
  after.facts.push({ id: 'F99', text: 'irrelevant' });
  assert.deepEqual(profileDifference(before, after).map(item => item.path), ['brand_design.colors', 'values.course_name']);
});
