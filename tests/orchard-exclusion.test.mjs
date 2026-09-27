import test from 'node:test';
import assert from 'node:assert/strict';
import { excludeCustomerContext } from '../packages/orchard/repository.mjs';

test('Orchard excludes business and audit documents before evidence and source selection', () => {
  const repo = {
    inventory: [
      { file: 'src/product.mjs', status: 'included' },
      { file: 'docs/biz/customer-notes.md', status: 'included' },
      { file: 'docs/audits/internal.md', status: 'source-candidate' },
      { file: 'docs/design.md', status: 'source-candidate' },
    ],
    sources: [
      { file: 'src/product.mjs', id: 'R1' },
      { file: 'docs/biz/customer-notes.md', id: 'R2' },
    ],
    coverage: { total: 4, included: 2, excluded: 2 },
  };
  excludeCustomerContext(repo);
  assert.deepEqual(repo.sources.map(source => source.file), ['src/product.mjs']);
  assert.deepEqual(repo.inventory.map(item => item.status), ['included', 'excluded-customer-context', 'excluded-customer-context', 'source-candidate']);
  assert.deepEqual(repo.coverage, { total: 4, included: 1, excluded: 3 });
});
