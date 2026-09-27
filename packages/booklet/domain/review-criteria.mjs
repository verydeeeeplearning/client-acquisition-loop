// The six-page layout carries two questions and a two-part coexistence explanation on page 5.
// Together these cover the four review topics from the earlier booklet contract.
export function reviewSixPageCriteria(ir) {
  const problems = [];
  const add = (code, path, message) => problems.push({ code, path, message });
  const facts = new Set((ir?.company?.facts ?? []).map(fact => fact.id));
  const pain = ir?.pages?.[1];
  const observed = pain?.observed;
  if (pain?.role !== 'pain' || typeof observed?.text !== 'string' || !observed.text.trim() || !Array.isArray(observed.evidence_ids) || !observed.evidence_ids.length || !observed.evidence_ids.every(id => facts.has(id))) {
    add('PAGE2_FACT', 'pages[1].observed', 'The pain page needs an observed customer fact with recorded evidence IDs');
  }
  const reassure = ir?.pages?.[4];
  const qa = Array.isArray(reassure?.qa) ? reassure.qa : [];
  const coexist = Array.isArray(reassure?.coexist) ? reassure.coexist : [];
  const questionText = qa.map(item => `${item.q ?? ''} ${item.a ?? ''}`);
  const topics = {
    install: questionText.some(text => /설치|초대 링크|브라우저/.test(text)),
    coexist: coexist.some(item => item.kind === 'chat' && item.title && item.text),
    alternative: coexist.some(item => item.kind === 'app' && item.title && item.text),
    data: questionText.some(text => /정보|자료|보관|삭제|사진|개인/.test(text)),
  };
  const missing = Object.entries(topics).filter(([, present]) => !present).map(([topic]) => topic);
  if (reassure?.role !== 'reassure' || missing.length) add('FAQ_TOPICS', 'pages[4]', `The reassurance page is missing: ${missing.join(', ') || 'reassure role'}`);
  return { passed: problems.length === 0, problems };
}

// A final concept recheck sees the small set of values the agent changed, not the full customer record.
export function profileDifference(before, after) {
  const changes = [];
  const colorsBefore = before?.brand_design?.colors ?? null;
  const colorsAfter = after?.brand_design?.colors ?? null;
  if (JSON.stringify(colorsBefore) !== JSON.stringify(colorsAfter)) changes.push({ path: 'brand_design.colors', before: colorsBefore, after: colorsAfter });
  const oldValues = before?.values ?? {}, newValues = after?.values ?? {};
  const keys = [...new Set([...Object.keys(oldValues), ...Object.keys(newValues)])].sort((a, b) => a.localeCompare(b, 'en'));
  for (const key of keys) if (JSON.stringify(oldValues[key]) !== JSON.stringify(newValues[key])) changes.push({ path: `values.${key}`, before: oldValues[key] ?? null, after: newValues[key] ?? null });
  return changes;
}
