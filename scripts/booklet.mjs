// Booklet commands:
//   node scripts/booklet.mjs samples [--only B3] [--out <dir>] [--pdf]
//       compose, check and render the fictional sample booklets (one per card) for review
//   node scripts/booklet.mjs catalogue <role> [--out <dir>]
//       render the role catalogue (independent_business, franchise_headquarters, franchisee)
// The renderer uses CAL_BROWSER_EXECUTABLE when the Playwright browser build does not match.
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadMaster } from '../packages/master/index.mjs';
import { composeBookletIr } from '../packages/booklet/compose.mjs';
import { checkBookletIr, reviewCriteria } from '../packages/booklet/checks.mjs';
import { renderBooklet } from '../packages/booklet/render.mjs';
import { renderCatalogue } from '../packages/booklet/catalogue.mjs';
import { demoModel, checkDemo, demoHtml } from '../packages/booklet/demo.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const samplesFile = path.join(root, 'fixtures', 'booklet', 'samples.json');
const option = (flags, name) => { const index = flags.indexOf(name); return index >= 0 ? flags[index + 1] : undefined; };

export function sampleContext(master, data, entry) {
  const company = data.companies.find(item => item.id === entry.company);
  if (!company) throw new Error(`Sample ${entry.hero} names unknown company ${entry.company}`);
  const plan = { hero_card_id: entry.hero, supporting_card_ids: entry.supporting, slots: structuredClone(company.slots), scene_adjustments: structuredClone(entry.scene_adjustments ?? []) };
  return { master, mode: 'fixture', company: { ...company.company }, facts: structuredClone(company.facts), plan };
}

async function renderSamples(master, { only, out, pdf }) {
  const data = JSON.parse(await fs.readFile(samplesFile, 'utf8'));
  const entries = data.samples.filter(entry => !only || entry.hero === only);
  if (!entries.length) throw new Error(`No sample uses hero card ${only}`);
  await fs.mkdir(out, { recursive: true });
  const work = await fs.mkdtemp(path.join(tmpdir(), 'cal-booklet-samples-'));
  const results = [];
  try {
    for (const entry of entries) {
      const context = sampleContext(master, data, entry);
      const ir = composeBookletIr(context);
      const check = checkBookletIr(ir, context);
      const name = entry.hero.toLowerCase();
      const rendered = await renderBooklet({ ir, outputDir: work, tokens: master.template.design_tokens, name, overview: false });
      const target = path.join(out, entry.hero);
      await fs.rm(target, { recursive: true, force: true });
      await fs.mkdir(target, { recursive: true });
      for (const file of rendered.files) {
        if (file.kind === 'booklet_page') await fs.copyFile(file.path, path.join(target, file.name.replace(`${name}-`, '')));
        if (pdf && file.kind === 'booklet_pdf') await fs.copyFile(file.path, path.join(target, 'booklet.pdf'));
      }
      await fs.writeFile(path.join(target, 'booklet-ir.json'), `${JSON.stringify(ir, null, 2)}\n`);
      // The scene demo the booklet links to, as the customer would open it.
      const demo = demoModel({ master, mode: 'fixture', cardId: entry.hero, company: ir.company });
      await fs.writeFile(path.join(target, 'demo.html'), demoHtml(demo, { tokens: master.template.design_tokens }));
      const demoCheck = checkDemo(demo, { master, facts: context.facts });
      results.push({ hero: entry.hero, supporting: entry.supporting, company: ir.company, check: [...check.errors, ...demoCheck.errors], layout: rendered.layout.problems, pages: rendered.layout.pdf_pages, font: rendered.layout.font.family, criteria: reviewCriteria(ir, { master, mode: 'fixture' }) });
    }
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
  if (!only) await fs.writeFile(path.join(out, 'README.md'), samplesIndex(master, results));
  const failed = results.filter(item => item.check.length || item.layout.length);
  if (failed.length) process.exitCode = 1;
  return { out, content_hash: master.content_hash, samples: results.map(item => ({ hero: item.hero, check_errors: item.check.length, layout_problems: item.layout.length, pages: item.pages, review_criteria: item.criteria.problems.map(problem => problem.code) })) };
}

function samplesIndex(master, results) {
  const readers = master.template.reader_labels;
  const cardTitle = id => master.cards.find(card => card.id === id).title;
  const criteria = item => item.criteria.passed ? '충족' : item.criteria.problems.map(problem => (problem.code === 'PAGE2_FACT' ? '2쪽 고객 사실 없음' : problem.code)).join(', ');
  const rows = results.map(item => `| [${item.hero}](${item.hero}/) | ${item.company.name} | ${readers[item.company.entity_role]} · ${item.company.size_band} | ${item.hero} ${cardTitle(item.hero)} | ${item.supporting.join(', ')} | ${item.check.length ? `오류 ${item.check.length}건` : '통과'} | ${item.layout.length ? `문제 ${item.layout.length}건` : '통과'} | ${criteria(item)} |`);
  return [
    '# 표본 책자 v0.7',
    '',
    '> 이 폴더는 `node scripts/booklet.mjs samples`로 생성했다. 고객사와 사실은 모두 가상이며 `fixtures/booklet/samples.json`에 있다. 카드 문구와 장면 데모는 승인 전 초안이다.',
    '',
    `마스터 콘텐츠 해시는 \`${master.content_hash}\`이다. 글꼴은 ${results[0]?.font ?? '-'}를 썼다. 각 폴더에는 쪽별 PNG, 책자 IR(\`booklet-ir.json\`), 브라우저로 여는 장면 데모(\`demo.html\`)가 있다. PDF가 필요하면 \`--pdf\`를 붙여 다시 생성한다.`,
    '',
    '검토 기준 열은 앱이 검토 통과를 기록할 때 확인하는 기준이다. \'2쪽 고객 사실 없음\'인 카드는 2쪽 장면에 사실 개인화 칸이 없다. 운영에서는 Hermes가 사실 근거가 있는 장면 조정을 넣어야 검토를 통과한다.',
    '',
    '| 표본 | 가상 고객사 | 독자 · 규모 | 대표 카드 | 보조 카드 | 결정적 검사 | 레이아웃 검사 | 검토 기준 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

export async function main(argv = process.argv.slice(2)) {
  const [command, ...flags] = argv;
  const master = await loadMaster();
  if (command === 'samples') {
    return renderSamples(master, { only: option(flags, '--only'), out: path.resolve(option(flags, '--out') ?? path.join(root, 'output', 'pdf', 'booklet-v0.7-samples')), pdf: flags.includes('--pdf') });
  }
  if (command === 'catalogue') {
    const role = flags[0];
    const cacheDir = path.resolve(option(flags, '--out') ?? path.join(root, 'output', 'pdf', 'catalogues'));
    const result = await renderCatalogue({ master, role, mode: 'fixture', cacheDir });
    if (!result.layout.passed) process.exitCode = 1;
    return { role, directory: path.dirname(result.files[0].path), reused: result.reused, pages: result.layout.pdf_pages, layout_problems: result.layout.problems.length };
  }
  throw new Error('Usage: node scripts/booklet.mjs samples [--only <card>] [--out <dir>] [--pdf] | catalogue <role> [--out <dir>]');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
