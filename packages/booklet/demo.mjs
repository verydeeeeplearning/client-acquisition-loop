// Scene demo (system design v0.7, section 7.3): the hero card's demo scene as a
// click-through of example screens. Only the company name personalizes it; customer
// facts and operational data never enter the demo. A step shows a real product screen
// only when a neutral recapture is registered in master/screen-assets.yaml.
import path from 'node:path';
import { requireValue } from '../core/util.mjs';
import { usableMaster, STORE_LABEL, ANONYMOUS_STORE } from '../master/index.mjs';
import { textIssues } from './checks.mjs';
import { resolve } from './text.mjs';
import { h, tokensCss } from './render.mjs';

export const DEMO_SCHEMA = 'scene-demo/v1';
// Fact kinds that describe the customer's business; none may appear in a demo.
const CUSTOMER_KINDS = ['store_name', 'signature_menu', 'recent_menu', 'menu_list', 'menu_category', 'price_range', 'membership_program', 'delivery_apps', 'region', 'business_hours'];

export function demoModel({ master, mode = 'fixture', cardId, company }) {
  const usable = usableMaster(master, { mode });
  requireValue(!usable.issues.length, `Master content is not usable in ${mode}: ${usable.issues.join('; ')}`, 'MASTER_NOT_APPROVED');
  const card = usable.cards.find(item => item.id === cardId);
  requireValue(card, `Card ${cardId} is not usable in ${mode}`, 'CARD_NOT_ALLOWED');
  const demo = usable.demos.find(item => item.card === cardId);
  requireValue(demo, `Card ${cardId} has no usable demo`, 'DEMO_MISSING');
  const labels = usable.charter.checks.labels;
  const product = usable.charter.product.name_by_role[card.role];
  const companySlots = new Set(master.segments.slots.items.filter(slot => slot.source === 'company_name').map(slot => slot.key));
  const lookup = key => (key === '제품명' ? product : companySlots.has(key) ? company.name : undefined);
  const text = (value, where) => resolve(value, lookup, where).value;
  const assets = new Map(usable.screen_assets.map(item => [item.id, item]));
  const closing = master.demo_files[demo.industry_id].closing;
  const steps = demo.steps.map((step, index) => {
    const where = `demo.${cardId}.steps[${index}]`;
    const asset = step.asset ? assets.get(step.asset) ?? null : null;
    const screen = step.screen;
    return {
      index: index + 1,
      scene: step.scene,
      role: step.role,
      explain: text(step.explain, `${where}.explain`),
      action: text(step.action, `${where}.action`),
      screen: {
        context: text(screen.context, `${where}.context`), title: text(screen.title, `${where}.title`), subtitle: text(screen.subtitle, `${where}.subtitle`),
        stats: screen.stats.map(stat => ({ label: text(stat.label, where), value: text(stat.value, where), tone: stat.tone ?? null })),
        columns: screen.columns.map(column => text(column, where)),
        rows: screen.rows.map(row => ({ label: text(row.label, where), state: text(row.state, where), next: text(row.next, where), tone: row.tone ?? null })),
        note: text(screen.note, `${where}.note`),
      },
      asset: asset ? { id: asset.id, title: asset.title, file: asset.file, sha256: asset.sha256 } : null,
      example_label: asset ? null : labels.example_screen,
    };
  });
  return {
    schema: DEMO_SCHEMA, mode, card_id: card.id, card_title: card.title, product,
    company: { name: company.name, is_fictional: Boolean(company.is_fictional), ...(company.is_fictional ? { fictional_label: labels.fictional_company } : {}) },
    labels: { demo: labels.demo, example: labels.example_screen },
    intro: text(demo.intro, `demo.${cardId}.intro`),
    steps,
    closing: { title: closing.title, text: closing.text, restart: closing.restart, previous: closing.previous, finish: closing.finish },
  };
}

// Every customer-visible string with its path; ids, hashes and asset files are skipped.
function visible(model) {
  const out = [{ path: 'intro', text: model.intro }, { path: 'company.name', text: model.company.name }];
  for (const [key, value] of Object.entries(model.closing)) out.push({ path: `closing.${key}`, text: value });
  model.steps.forEach((step, index) => {
    const at = `steps[${index}]`;
    for (const key of ['scene', 'role', 'explain', 'action']) out.push({ path: `${at}.${key}`, text: step[key] });
    const screen = step.screen;
    for (const key of ['context', 'title', 'subtitle', 'note']) out.push({ path: `${at}.screen.${key}`, text: screen[key] });
    screen.stats.forEach((stat, i) => out.push({ path: `${at}.screen.stats[${i}].label`, text: stat.label }, { path: `${at}.screen.stats[${i}].value`, text: stat.value }));
    screen.columns.forEach((column, i) => out.push({ path: `${at}.screen.columns[${i}]`, text: column }));
    screen.rows.forEach((row, i) => { for (const key of ['label', 'state', 'next']) out.push({ path: `${at}.screen.rows[${i}].${key}`, text: row[key] }); });
  });
  return out;
}

// facts: the customer's recorded facts. Their business values must not appear.
export function checkDemo(model, { master, mode = model.mode ?? 'fixture', facts = [] }) {
  const { charter } = usableMaster(master, { mode });
  const labels = charter.checks.labels;
  const errors = [];
  const add = (code, at, message) => errors.push({ code, path: at, message });
  if (model.schema !== DEMO_SCHEMA) add('DEMO_SCHEMA', 'schema', `must be ${DEMO_SCHEMA}`);
  if (model.labels.demo !== labels.demo) add('DEMO_LABEL', 'labels.demo', `the first screen must say ${labels.demo}`);
  if (model.steps.length < 3 || model.steps.length > 5) add('DEMO_STEPS', 'steps', 'a demo has three to five steps');
  model.steps.forEach((step, index) => { if (!step.asset && step.example_label !== labels.example_screen) add('DEMO_LABEL', `steps[${index}]`, `example screens carry ${labels.example_screen}`); });
  if (model.company.is_fictional !== Boolean(model.company.fictional_label) || (model.company.fictional_label && model.company.fictional_label !== labels.fictional_company)) add('FICTIONAL_LABEL', 'company', `fictional companies carry ${labels.fictional_company}`);
  const strings = visible(model);
  // The whole demo is fictional example data, so number and price provenance does not apply.
  errors.push(...textIssues(strings.map(entry => ({ ...entry, example: true })), { master, mode, numbers: new Set() }));
  model.steps.forEach((step, index) => step.screen.rows.forEach((row, i) => {
    if (STORE_LABEL.test(row.label.trim()) && !ANONYMOUS_STORE.test(row.label.trim())) add('DEMO_STORE_NAME', `steps[${index}].screen.rows[${i}].label`, 'demo rows use anonymous store labels such as 07번 매장');
  }));
  const values = facts.filter(fact => CUSTOMER_KINDS.includes(fact.kind) && typeof fact.value === 'string').map(fact => fact.value.trim()).filter(value => [...value].length >= 2 && !model.company.name.includes(value));
  for (const { path: at, text } of strings) for (const value of values) if (at !== 'company.name' && text.includes(value)) add('CUSTOMER_DATA', at, `customer fact ${value} cannot appear in a demo`);
  return { passed: errors.length === 0, errors };
}

const demoStyle = `
  *{box-sizing:border-box}html,body{margin:0;padding:0}
  body{background:var(--canvas);color:var(--text);font-family:Pretendard,'Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic',sans-serif;word-break:keep-all;overflow-wrap:break-word;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
  h1,h2,p{margin:0}
  .bar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 20px;background:var(--inverse);color:var(--inv-text);font-size:15px}
  .mark{display:inline-flex;align-items:center;gap:8px;font-weight:700}.mark i{width:10px;height:10px;background:var(--action-dark);display:inline-block}
  .demo-tag{padding:3px 10px;border-radius:999px;background:var(--warning-tint);color:var(--warning);font-weight:700;font-size:14px}
  .who{margin-left:auto;color:var(--inv-text2)}
  .wrap{max-width:960px;margin:0 auto;padding:24px 20px 40px}
  .intro{font-size:18px;line-height:1.6;color:var(--text2)}
  .step-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:24px}
  .progress{font-weight:700;color:var(--action);font-size:15px}
  .scene{font-size:22px;font-weight:650;letter-spacing:-.02em}
  .role{font-size:14px;padding:3px 8px;border:1px solid var(--line2);border-radius:2px;color:var(--text2)}
  .explain{margin-top:10px;font-size:18px;line-height:1.55}
  .screen{margin-top:18px;background:var(--panel);border:1px solid var(--line2);border-radius:4px;overflow:hidden}
  .app-bar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 16px;background:var(--inverse);color:var(--inv-text);font-size:14px}
  .ctx{color:var(--inv-text2)}.tag{margin-left:auto;padding:2px 8px;border:1px solid var(--inv-line);border-radius:2px;color:var(--inv-text2);font-size:13px}
  .app-body{padding:18px 20px}
  .app-head strong{display:block;font-size:24px;font-weight:650;letter-spacing:-.02em}.app-head span{display:block;margin-top:4px;color:var(--text2);font-size:15px}
  .rail{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));margin-top:14px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .stat{padding:10px 14px 10px 0}.stat span{display:block;font-size:14px;color:var(--text2)}.stat strong{display:block;font-size:28px;font-weight:650}
  .stat.warning strong{color:var(--warning)}.stat.action strong{color:var(--action)}
  .list{width:100%;border-collapse:collapse;margin-top:10px;font-size:16px}
  .list th{text-align:left;font-size:13px;font-weight:600;color:var(--text2);padding:8px 8px 8px 0;border-bottom:1px solid var(--line)}
  .list td{padding:12px 8px 12px 0;border-bottom:1px solid var(--line);vertical-align:top}.list td:first-child{font-weight:650}
  .list tr.warning td:nth-child(2){color:var(--warning);font-weight:620}.list tr.action td:nth-child(2){color:var(--action);font-weight:620}
  .screen-note{margin-top:12px;font-size:15px;color:var(--text)}
  .shot{display:block;width:100%;height:auto}
  .controls{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
  button{font:inherit;font-size:16px;font-weight:650;height:46px;padding:0 18px;border-radius:4px;cursor:pointer}
  .primary{margin-left:auto;background:var(--action);border:1px solid var(--action);color:#fff}
  .ghost{background:transparent;border:1px solid var(--line2);color:var(--text)}
  button:disabled{opacity:.4;cursor:default}
  .closing{margin-top:28px;padding:24px;background:var(--panel);border:1px solid var(--line2);border-radius:4px}
  .closing h2{font-size:24px}.closing p{margin-top:10px;font-size:18px;line-height:1.6}.closing .primary{margin:18px 0 0}
  .foot{max-width:960px;margin:0 auto;padding:0 20px 32px;font-size:14px;color:var(--text2)}
  [hidden]{display:none!important}`;

function screenHtml(model, step) {
  const s = step.screen;
  const bar = `<div class="app-bar"><span class="mark"><i></i>${h(model.product)}</span><span class="ctx">${h(s.context)}</span><span class="tag">${h(step.asset ? step.asset.title : step.example_label)}</span></div>`;
  if (step.asset) return `${bar}<img class="shot" src="files/${h(path.basename(step.asset.file))}" alt="${h(step.asset.title)}">`;
  const stats = s.stats.length ? `<div class="rail">${s.stats.map(stat => `<div class="stat ${h(stat.tone ?? '')}"><span>${h(stat.label)}</span><strong>${h(stat.value)}</strong></div>`).join('')}</div>` : '';
  const rows = s.rows.map(row => `<tr class="${h(row.tone ?? '')}"><td>${h(row.label)}</td><td>${h(row.state)}</td><td>${h(row.next)}</td></tr>`).join('');
  return `${bar}<div class="app-body"><div class="app-head"><strong>${h(s.title)}</strong><span>${h(s.subtitle)}</span></div>${stats}<table class="list"><thead><tr>${s.columns.map(column => `<th>${h(column)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table><p class="screen-note">${h(s.note)}</p></div>`;
}

// One self-contained page: the first step is rendered on the server, later steps by the
// inline script from the same model. Events go to ./events on the pack origin only.
export function demoHtml(model, { tokens }) {
  const first = model.steps[0], total = model.steps.length;
  const who = `${model.company.name}${model.company.fictional_label ? ` · ${model.company.fictional_label}` : ''}`;
  const screens = model.steps.map(step => ({ scene: step.scene, role: step.role, explain: step.explain, action: step.action, html: screenHtml(model, step) }));
  const data = JSON.stringify({ steps: screens, finish: model.closing.finish }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${h(model.company.name)} · ${h(model.labels.demo)}</title><style>${tokensCss(tokens)}${demoStyle}</style></head><body>
<header class="bar"><span class="mark"><i></i>${h(model.product)}</span><span class="demo-tag">${h(model.labels.demo)}</span><span class="who">${h(who)}</span></header>
<main class="wrap"><p class="intro">${h(model.intro)}</p>
<section data-demo="stage"><div class="step-head"><span class="progress" data-demo="progress">1 / ${total}</span><span class="scene" data-demo="scene">${h(first.scene)}</span><span class="role" data-demo="role">${h(first.role)}</span></div>
<p class="explain" data-demo="explain">${h(first.explain)}</p><div class="screen" data-demo="screen">${screenHtml(model, first)}</div>
<div class="controls"><button type="button" class="ghost" data-demo="previous" disabled>${h(model.closing.previous)}</button><button type="button" class="ghost" data-demo="reset">${h(model.closing.restart)}</button><button type="button" class="primary" data-demo="action">${h(first.action)}</button></div></section>
<section class="closing" data-demo="closing" hidden><h2>${h(model.closing.title)}</h2><p>${h(model.closing.text)}</p><button type="button" class="primary" data-demo="restart">${h(model.closing.restart)}</button></section></main>
<footer class="foot">${h(model.labels.example)}</footer>
<script>
(() => {
  const demo = ${data};
  const pick = name => document.querySelector('[data-demo="' + name + '"]');
  const onDemoPage = /\\/demo\\/?$/.test(location.pathname);
  const eventId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'evt-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  const send = event => { if (!onDemoPage) return; try { fetch(location.pathname.replace(/\\/demo\\/?$/, '/events'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event, event_id: eventId() }) }).catch(() => {}); } catch (error) {} };
  let index = 0, started = false;
  const show = next => {
    index = next;
    const step = demo.steps[index];
    pick('stage').hidden = false; pick('closing').hidden = true;
    pick('progress').textContent = (index + 1) + ' / ' + demo.steps.length;
    pick('scene').textContent = step.scene; pick('role').textContent = step.role; pick('explain').textContent = step.explain;
    pick('screen').innerHTML = step.html;
    pick('action').textContent = step.action;
    pick('previous').disabled = index === 0;
  };
  const finish = () => { pick('stage').hidden = true; pick('closing').hidden = false; send('demo_completed'); };
  const restart = () => { started = false; send('demo_reset'); show(0); };
  pick('action').addEventListener('click', () => {
    if (!started) { started = true; send('demo_started'); }
    if (index + 1 < demo.steps.length) show(index + 1); else finish();
  });
  pick('previous').addEventListener('click', () => { if (index > 0) show(index - 1); });
  pick('reset').addEventListener('click', restart);
  pick('restart').addEventListener('click', restart);
})();
</script></body></html>`;
}
