import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTemplate, OMIT } from '../packages/booklet/domain/template.mjs';
import { evaluateDerived } from '../packages/booklet/domain/derive.mjs';

const scope = () => ({
  SITE: '브랜치',
  brand: '외대HS어학원',
  total: 47,
  empty: '',
  nothing: null,
  yes: true,
  no: false,
  list: [1, 2],
  pack: { count_unit: '곳' },
  slots: {
    site_total: { value: 47, fact_ids: ['F1'] },
    course_name: { value: '4.0 커리큘럼', fact_ids: ['H5'] },
  },
  site_total: 47,
  course_name: '4.0 커리큘럼',
});

test('substitutes values, count formats and particles inside strings', () => {
  assert.equal(renderTemplate('{brand} 본사는 {SITE} {total|count} 가운데', scope()), '외대HS어학원 본사는 브랜치 47곳 가운데');
  assert.equal(renderTemplate('{SITE|이/가} 처리합니다.', scope()), '브랜치가 처리합니다.');
  assert.equal(renderTemplate('{total|count|이/가}', scope()), '47곳이');
  assert.equal(renderTemplate('앞{empty}뒤', scope()), '앞뒤');
  assert.equal(renderTemplate('{pack.count_unit}', scope()), '곳');
});

test('inserts raw values with {=path}', () => {
  assert.deepEqual(renderTemplate({ total: '{=total}', cells: '{=list}', none: '{=nothing}' }, scope()), { total: 47, cells: [1, 2], none: null });
});

test('evaluates $if with $then and $else', () => {
  assert.equal(renderTemplate({ $if: '$yes', $then: 'A', $else: 'B' }, scope()), 'A');
  assert.equal(renderTemplate({ $if: '$no', $then: 'A', $else: 'B' }, scope()), 'B');
  assert.equal(renderTemplate({ $if: '$nothing', $then: 'A', $else: null }, scope()), null);
  // A condition on a name that is not in scope is a card error, not an absent value.
  assert.throws(() => renderTemplate({ $if: '$missing', $then: 'A', $else: 'B' }, scope()), { code: 'TEMPLATE_UNKNOWN_VALUE' });
});

test('omits object fields and array items whose $if fails without $else', () => {
  const out = renderTemplate({ keep: 1, drop: { $if: '$no', $then: 2 }, items: ['a', { $if: '$no', $then: 'b' }, 'c'] }, scope());
  assert.deepEqual(out, { keep: 1, items: ['a', 'c'] });
  assert.equal(renderTemplate({ $if: '$no', $then: 'x' }, scope()), OMIT);
});

test('treats zero as a present value and false or empty as absent', () => {
  assert.equal(renderTemplate({ $if: '$zero', $then: 'present', $else: 'absent' }, { zero: 0 }), 'present');
  assert.equal(renderTemplate({ $if: '$empty', $then: 'present', $else: 'absent' }, scope()), 'absent');
});

test('builds personalization entries from $slot and omits absent slots', () => {
  assert.deepEqual(
    renderTemplate([{ $slot: 'site_total', label: '{SITE} 수', value: '{site_total|count}' }, { $slot: 'course_name', label: '과정' }, { $slot: 'direct_manager', label: '책임자' }], scope()),
    [{ slot: '브랜치 수', value: '47곳', evidence_ids: ['F1'] }, { slot: '과정', value: '4.0 커리큘럼', evidence_ids: ['H5'] }],
  );
});

test('rejects unknown values, null values in strings, unknown filters and unbalanced braces', () => {
  assert.throws(() => renderTemplate('{missing}', scope()), { code: 'TEMPLATE_UNKNOWN_VALUE' });
  assert.throws(() => renderTemplate('{nothing}', scope()), { code: 'TEMPLATE_EMPTY_VALUE' });
  assert.throws(() => renderTemplate('{=missing}', scope()), { code: 'TEMPLATE_UNKNOWN_VALUE' });
  assert.throws(() => renderTemplate('{brand|shout}', scope()), { code: 'TEMPLATE_FILTER_UNKNOWN' });
  assert.throws(() => renderTemplate('{brand', scope()), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => renderTemplate('brand}', scope()), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => renderTemplate({ $if: 'yes', $then: 1 }, scope()), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => renderTemplate({ $then: 1 }, scope()), { code: 'TEMPLATE_SYNTAX' });
});

test('evaluateDerived computes allow-listed functions and templates in declaration order', () => {
  const derived = evaluateDerived({
    SITE: { fn: 'coalesce', args: ['$site', '$pack.site_default'] },
    total: { fn: 'coalesce', args: ['$site_total', 40] },
    pending_cells: { fn: 'grid_positions', args: ['$total', [0.113, 0.371, 0.774]] },
    done_count: { fn: 'minus', args: ['$total', 3] },
    has_direct: { fn: 'gte', args: ['$direct_count', 3] },
    has_split: { fn: 'and', args: ['$site_total', '$direct_count', '$franchise_count'] },
    row_b: { $if: '$has_direct', $then: 'B{SITE}(직영)', $else: 'B{SITE}' },
    rows: [{ store: 'A{SITE}', reason: '사진 미등록' }, { store: '{row_b}', reason: '원재료 미입고 보고' }],
    rows_items: { fn: 'pick', args: ['$rows', { store: 'store', item: 'reason' }] },
    rows_brief: { fn: 'pick', args: ['$rows', ['store']] },
    avoid: { fn: 'without', args: [['매장', '분원'], '$SITE'] },
    missing_split: { fn: 'and', args: ['$site_total', '$nothing'] },
    not_direct: { fn: 'not', args: ['$has_direct'] },
  }, { site: null, site_total: 62, direct_count: 24, franchise_count: 38, nothing: null, pack: { site_default: '매장', count_unit: '곳' } });
  assert.equal(derived.SITE, '매장');
  assert.equal(derived.total, 62);
  assert.deepEqual(derived.pending_cells, [7, 23, 48]);
  assert.equal(derived.done_count, 59);
  assert.equal(derived.has_direct, true);
  assert.equal(derived.has_split, true);
  assert.equal(derived.row_b, 'B매장(직영)');
  assert.deepEqual(derived.rows_items, [{ store: 'A매장', item: '사진 미등록' }, { store: 'B매장(직영)', item: '원재료 미입고 보고' }]);
  assert.deepEqual(derived.rows_brief, [{ store: 'A매장' }, { store: 'B매장(직영)' }]);
  assert.deepEqual(derived.avoid, ['분원']);
  assert.equal(derived.missing_split, false);
  assert.equal(derived.not_direct, false);
});

test('evaluateDerived keeps grid positions at least 1 and treats omitted templates as null', () => {
  const derived = evaluateDerived({
    cells: { fn: 'grid_positions', args: ['$total', [0.001, 0.5]] },
    optional: { $if: '$no', $then: 'x' },
    fallback_total: { fn: 'coalesce', args: ['$site_total', 40] },
  }, { total: 10, no: false, site_total: null });
  assert.deepEqual(derived.cells, [1, 5]);
  assert.equal(derived.optional, null);
  assert.equal(derived.fallback_total, 40);
});

test('evaluateDerived rejects functions outside the allow list and malformed arguments', () => {
  assert.throws(() => evaluateDerived({ x: { fn: 'eval', args: [] } }, {}), { code: 'TEMPLATE_FUNCTION_NOT_ALLOWED' });
  assert.throws(() => evaluateDerived({ x: { fn: 'coalesce', args: ['$ghost', 1] } }, {}), { code: 'TEMPLATE_UNKNOWN_VALUE' });
  assert.throws(() => evaluateDerived({ x: { fn: 'minus', args: ['$a'] } }, { a: 1 }), { code: 'TEMPLATE_FUNCTION_ARGS' });
  assert.throws(() => evaluateDerived({ x: { fn: 'grid_positions', args: ['$a', [0.5]] } }, { a: 'many' }), { code: 'TEMPLATE_FUNCTION_ARGS' });
  assert.throws(() => evaluateDerived({ x: { fn: 'pick', args: ['$a', ['k']] } }, { a: 'not a list' }), { code: 'TEMPLATE_FUNCTION_ARGS' });
});

test('rejects malformed conditions, slots and placeholders', () => {
  assert.throws(() => renderTemplate({ $if: '$yes', $then: 1, $otherwise: 2 }, scope()), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => renderTemplate({ $slot: 'course_name' }, scope()), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => renderTemplate({ $slot: 'course_name', label: '과정', note: 'x' }, scope()), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => renderTemplate('앞 {=total} 뒤', scope()), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => renderTemplate('{list}', scope()), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => renderTemplate('{}', scope()), { code: 'TEMPLATE_SYNTAX' });
});

test('evaluateDerived rejects extra keys in a function call and names that replace scope values', () => {
  assert.throws(() => evaluateDerived({ x: { fn: 'coalesce', args: [1], note: 'x' } }, {}), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => evaluateDerived({ x: { fn: 'coalesce' } }, {}), { code: 'TEMPLATE_SYNTAX' });
  assert.throws(() => evaluateDerived({ total: { fn: 'coalesce', args: [1] } }, { total: 2 }), { code: 'TEMPLATE_SYNTAX' });
});
