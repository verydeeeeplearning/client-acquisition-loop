// Fixture executor: stands in for the Hermes Skills when agents.executor is fixture. It
// calls the preparation service the way the MCP tools do, so fixture runs meet the same
// checks. Facts come from the account's synthetic fixture_facts.
import { iso } from '../core/util.mjs';

const FIXTURE_LENSES = Object.fromEntries(['industry', 'concept', 'customer', 'image'].map(name => [name, { verdict: 'pass', notes: ['fixture review'] }]));
const clip = (value, max) => [...value].slice(0, max).join('');

export function fixtureFacts(account, now) {
  const items = account.fixture_facts ?? [
    { kind: 'franchise_disclosure', value: '정보공개서 등록', text: `${account.name} 가맹사업 정보공개서 등록(가상)` },
    ...(Number.isInteger(account.store_count) ? [{ kind: 'store_count', value: account.store_count, text: `운영 매장 ${account.store_count}곳(가상)` }] : []),
  ];
  return items.map((item, index) => ({
    id: `F${index + 1}`, kind: item.kind, text: item.text, ...(item.value === undefined ? {} : { value: item.value }),
    source_url: item.source_url ?? account.website, quote: item.quote ?? item.text, collected_at: iso(now),
    ...(item.as_of_date ? { as_of_date: item.as_of_date } : {}), synthetic: true,
  }));
}

// Mail copy from the passed booklet: the hero headline, the two supporting titles and
// the pilot headline.
export function fixtureEmailDraft(ir, master, { format = 'booklet-v1' } = {}) {
  const flat = lines => lines.join(' ');
  const reader = master.template.reader_labels[ir.company.entity_role];
  if (format === 'booklet-6p') return {
    subject: clip(`${ir.company.name} 운영 제안`, 60),
    summary: [ir.pages[0], ir.pages[1], ir.pages[2]].map(page => clip(flat(page.headline), 90)),
    pilot_line: clip(flat(ir.pages[5].headline), 120),
    call_to_action: '맞춤 카탈로그와 제품 브로슈어 보기',
    followup_subject: clip(`다시 안내드립니다 · ${ir.company.name} 운영 제안`, 60),
    followup_opening: '지난번 보내 드린 맞춤 카탈로그와 제품 브로슈어를 다시 안내드립니다.',
  };
  const loop = ir.pages[3].loop_rows.find(row => row.hero)?.name ?? '';
  return {
    subject: clip(`${ir.company.name} ${reader} 제안 · ${loop}`, 60),
    summary: [flat(ir.pages[0].headline), ir.pages[3].cards[0].title, ir.pages[3].cards[1].title].map(line => clip(line, 90)),
    pilot_line: clip(flat(ir.pages[5].headline), 120),
    call_to_action: '제안 책자와 가상 체험 보기',
    followup_subject: clip(`다시 안내드립니다 · ${ir.company.name} 제안`, 60),
    followup_opening: '지난번 보내 드린 제안 책자를 한 번 더 안내드립니다.',
  };
}

// Runs one Hermes stage for a job the worker leased and returns the stage output.
export async function runFixtureStage({ prep, job, member, now }) {
  const claim = { job };
  const account = member.snapshot.account;
  switch (job.stage) {
    case 'research': return (await prep.recordFacts({ ...claim, facts: fixtureFacts(account, now), final: true })).output;
    case 'classify': return (await prep.classify({ ...claim, subsegment_id: account.subsegment_id ?? null })).output;
    case 'orchard_analysis': return (await prep.runOrchard(claim)).output;
    case 'booklet_write': {
      if (job.config.releases.proposal_format === 'booklet-6p') {
        const { profile } = await prep.draftProfile(claim);
        return (await prep.saveBookletProfile({ ...claim, profile })).output;
      }
      const { ir } = await prep.draftIr(claim);
      return (await prep.saveBookletIr({ ...claim, ir })).output;
    }
    case 'render': return (await prep.renderBooklet(claim)).output;
    case 'review': {
      // The fixture cannot write scene adjustments, so a booklet that misses an app review
      // criterion waits for the user instead of passing.
      const state = await prep.view(claim);
      const { passed, problems } = state.booklet.review_criteria;
      const lenses = passed ? FIXTURE_LENSES : { ...FIXTURE_LENSES, customer: { verdict: 'hold', notes: problems.map(problem => problem.code) } };
      return (await prep.recordReview({ ...claim, booklet_version: state.booklet.version, verdict: passed ? 'pass' : 'hold', lenses, instructions: [] })).output;
    }
    case 'outreach': {
      const state = await prep.view(claim);
      await prep.saveEmailDraft({ ...claim, draft: fixtureEmailDraft(state.booklet.ir, await prep.master(), { format: job.config.releases.proposal_format }) });
      return (await prep.markReady(claim)).output;
    }
    default: throw new Error('Unsupported fixture stage: ' + job.stage);
  }
}
