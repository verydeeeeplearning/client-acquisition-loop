// Role catalogue, about ten pages (system design v0.7, section 7.2). One per role, built
// from the feature ledger and the role's cards; it is re-rendered only when the HTML
// changes, never per customer. The provision-status table appears only on page 9.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { requireValue } from '../core/util.mjs';
import { usableMaster } from '../master/index.mjs';
import { resolve, PRICE_PATTERN as PRICE, GUARANTEE_PATTERN as GUARANTEE } from './text.mjs';
import { bookletFont, tokensCss, pageStyle, chart, h, renderDocument, repairInstructions } from './render.mjs';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const two = n => String(n).padStart(2, '0');
export const CATALOGUE_PAGES = 10;

export function catalogueModel({ master, role, mode = 'fixture', industryId = 'cafe_restaurant' }) {
  const usable = usableMaster(master, { mode });
  requireValue(!usable.issues.length, `Master content is not usable in ${mode}: ${usable.issues.join('; ')}`, 'MASTER_NOT_APPROVED');
  const { template, charter, pilot } = usable;
  const copy = template.catalogue;
  const ready = new Set(usable.booklets.map(item => item.card));
  const cards = usable.cards.filter(card => card.industry_id === industryId && card.role === role && ready.has(card.id));
  const areas = master.card_files[industryId].areas;
  requireValue(areas.every(area => cards.some(card => card.area === area.id)), `The ${role} catalogue needs a usable card in every area`, 'CATALOGUE_INCOMPLETE');
  const bookletOf = id => usable.booklets.find(item => item.card === id);
  const feature = id => usable.features.find(item => item.id === id);
  const userLabel = id => master.ledger.users.find(user => user.id === id)?.label ?? id;
  const system = { 제품명: charter.product.name_by_role[role], '독자 구분': template.reader_labels[role], '준비 기간': pilot.duration.prepare_weeks, '운영 기간': pilot.duration.run_weeks };
  const fill = (value, extra = {}) => resolve(value, key => ({ ...system, ...extra })[key], 'catalogue').value;
  const footer = fill(copy.footer);
  const order = [];
  for (const card of cards) for (const id of card.features) if (!order.includes(id)) order.push(id);
  const describe = id => ({ id, name: feature(id).name, scene: feature(id).scene, users: feature(id).users.map(userLabel), status: feature(id).status });

  const pages = [
    { number: 1, kind: 'definition', section: copy.definition.section, headline: copy.definition.headline, emphasis: copy.definition.emphasis, lead: fill(copy.definition.lead), flow_title: copy.definition.flow_title, flow: charter.flow.steps.map(step => ({ name: step.name, meaning: step.meaning, example: step.example })), approval_title: copy.definition.approval_title, approval_rules: copy.definition.approval_rules, footer },
    { number: 2, kind: 'roles', section: copy.roles.section, headline: copy.roles.headline, emphasis: copy.roles.emphasis, features_label: copy.roles.features_label, roles: copy.roles.by_role[role].map(group => ({ ...group, features: order.filter(id => feature(id).users.some(user => group.users.includes(user))).map(id => feature(id).name) })), footer },
  ];
  areas.forEach((area, index) => {
    const areaCards = cards.filter(card => card.area === area.id);
    const card = areaCards[0], booklet = bookletOf(card.id);
    const section = fill(copy.area_section, { '쪽 번호': two(3 + index * 2), 영역: area.label });
    const features = [...new Set(areaCards.flatMap(item => item.features))].map(describe);
    pages.push({ number: 3 + index * 2, kind: 'area', section, headline: fill(booklet.cover.headline), emphasis: fill(booklet.cover.emphasis), area: area.label, card_id: card.id, rows: [{ label: template.labels.row_labels.scene, text: booklet.supporting.scene }, { label: template.labels.row_labels.change, text: booklet.supporting.change }, { label: template.labels.row_labels.result, text: booklet.supporting.result }], mini: { ...booklet.supporting.mini, example_label: charter.checks.labels.example_short }, flow_label: copy.area.flow_label, flow: booklet.workflow.after, roles_label: copy.area.roles_label, roles: booklet.workflow.roles, footer });
    pages.push({ number: 4 + index * 2, kind: 'features', section, headline: [fill(copy.area.features_headline, { 영역: area.label })], emphasis: area.label, lead: copy.area.features_lead, users_label: copy.area.users_label, features, footer });
  });
  pages.push({ number: 9, kind: 'status', section: copy.status.section, headline: copy.status.headline, emphasis: copy.status.emphasis, columns: copy.status.columns, rows: order.map(id => { const item = describe(id); return { name: item.name, scene: item.scene, status: copy.status.status_labels[item.status], timing: copy.status.pilot_timing[item.status], planned: item.status === 'planned' }; }), note: copy.status.note, footer });
  pages.push({ number: 10, kind: 'adoption', section: copy.adoption.section, headline: copy.adoption.headline, emphasis: copy.adoption.emphasis, sections: copy.adoption.sections.map(item => ({ title: item.title, text: fill(item.text) })), footer });
  return { schema: 'catalogue/v1', role, industry_id: industryId, product: system['제품명'], master: { content_hash: master.content_hash, mode }, card_ids: cards.map(card => card.id), feature_ids: order, pages };
}

// Expression checks shared with booklets: forbidden, withheld and competitor phrases,
// prices and guarantees. Status words are allowed here; this is their only place.
export function checkCatalogue(model, { master, mode = 'fixture' }) {
  const { charter } = usableMaster(master, { mode });
  const withheld = charter.boundary_cases.items.filter(item => item.sales_use === 'withheld').flatMap(item => item.withheld_phrases);
  const errors = [];
  const walk = (value, at) => {
    if (typeof value === 'string') {
      for (const phrase of charter.checks.forbidden_phrases) if (value.includes(phrase)) errors.push({ code: 'FORBIDDEN_PHRASE', path: at, message: `contains ${phrase}` });
      for (const phrase of withheld) if (value.includes(phrase)) errors.push({ code: 'WITHHELD_PHRASE', path: at, message: `contains ${phrase}` });
      for (const name of charter.checks.competitor_names) if (value.includes(name)) errors.push({ code: 'COMPETITOR_NAME', path: at, message: `contains ${name}` });
      if (PRICE.test(value)) errors.push({ code: 'PRICE_CLAIM', path: at, message: 'prices are not allowed' });
      if (GUARANTEE.test(value)) errors.push({ code: 'GUARANTEE_CLAIM', path: at, message: 'guarantees are not allowed' });
    } else if (Array.isArray(value)) value.forEach((item, index) => walk(item, `${at}[${index}]`));
    else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) walk(item, `${at}.${key}`);
  };
  walk(model.pages, 'pages');
  return { passed: errors.length === 0, errors };
}

const catalogueStyle = `
  .cat-lead{margin-top:30px;font-size:24px;line-height:1.6;color:var(--text2);max-width:900px}
  .cat-title{margin-top:52px;font-size:18px;font-weight:650;color:var(--text2)}
  .cat-flow{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;margin-top:14px}
  .cat-flow li{min-height:300px;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:22px 18px 22px;box-shadow:inset 0 3px 0 var(--action)}
  .cat-flow b{display:block;font-size:14px;font-weight:700;color:var(--action)}
  .cat-flow strong{display:block;margin-top:8px;font-size:24px;font-weight:650}
  .cat-flow p{margin-top:12px;font-size:18px;line-height:1.5;color:var(--text)}
  .cat-flow span{display:block;margin-top:12px;font-size:16px;line-height:1.5;color:var(--text2)}
  .cat-rules{margin-top:14px;border-top:1px solid var(--line2)}
  .cat-rules li{display:grid;grid-template-columns:200px 1fr;gap:24px;padding:24px 0;border-bottom:1px solid var(--line)}
  .cat-rules strong{font-size:22px;font-weight:650;color:var(--action)}
  .cat-rules p{font-size:21px;line-height:1.55}
  .cat-roles{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:56px}
  .cat-roles article{min-height:760px;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:28px 24px}
  .cat-roles h2{font-size:28px;font-weight:650;letter-spacing:-.02em}
  .cat-roles .device{display:inline-block;margin-top:10px;padding:4px 10px;background:var(--action-tint);color:var(--action);font-size:15px;font-weight:700;border-radius:2px}
  .cat-roles p{margin-top:18px;font-size:21px;line-height:1.55}
  .cat-roles .label{display:block;margin-top:28px;font-size:15px;font-weight:700;color:var(--text2)}
  .cat-roles ul{margin-top:10px;border-top:1px solid var(--line)}
  .cat-roles li{padding:13px 0;border-bottom:1px solid var(--line);font-size:19px}
  .cat-area{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:56px;align-items:start}
  .cat-area dl dt{font-size:15px;font-weight:700;color:var(--text2);margin-top:24px}
  .cat-area dl dt:first-child{margin-top:0}
  .cat-area dl dd{margin:6px 0 0;font-size:22px;line-height:1.55}
  .cat-area dl dd.result{font-weight:650;color:var(--action)}
  .cat-area .mini{margin-top:0;padding:20px 20px}
  .cat-steps{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;margin-top:14px}
  .cat-steps li{display:flex;gap:12px;align-items:center;min-height:104px;padding:14px 16px;background:var(--panel);border:1px solid var(--line);border-radius:4px;box-shadow:inset 0 3px 0 var(--action);font-size:20px;font-weight:620;line-height:1.4}
  .cat-steps b{flex:0 0 auto;width:28px;height:28px;display:grid;place-items:center;font-size:14px;border-radius:2px;background:var(--action);color:#fff}
  .cat-role-changes{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:14px}
  .cat-role-changes div{min-height:220px;padding:22px 20px;background:var(--panel);border:1px solid var(--line);border-radius:4px}
  .cat-role-changes span{display:block;font-size:18px;font-weight:700;color:var(--action)}
  .cat-role-changes p{margin-top:10px;font-size:20px;line-height:1.55}
  .cat-features{margin-top:40px;border-top:1px solid var(--line2)}
  .cat-features li{display:grid;grid-template-columns:260px 1fr 190px;gap:24px;padding:30px 0;border-bottom:1px solid var(--line)}
  .cat-features strong{font-size:24px;font-weight:650;letter-spacing:-.01em;line-height:1.35}
  .cat-features p{font-size:21px;line-height:1.55}
  .cat-features span{font-size:17px;color:var(--text2);line-height:1.5}
  .cat-status{width:100%;margin-top:44px;border-collapse:collapse;background:var(--panel);border:1px solid var(--line);font-size:17px}
  .cat-status th{text-align:left;padding:12px 16px;font-size:15px;font-weight:650;color:var(--text2);border-bottom:1px solid var(--line2);background:#FAFAFA}
  .cat-status td{padding:14px 16px;border-bottom:1px solid var(--line);line-height:1.45;vertical-align:top}
  .cat-status td:first-child{font-weight:650;width:24%}
  .cat-status td:nth-child(3),.cat-status td:nth-child(4){white-space:nowrap}
  .cat-status tr.planned td:nth-child(3){color:var(--warning);font-weight:650}
  .cat-status tr:not(.planned) td:nth-child(3){color:var(--action);font-weight:650}
  .cat-note{margin-top:24px;padding:20px 24px;background:var(--action-tint);border-left:3px solid var(--action);border-radius:2px;font-size:19px;line-height:1.55}
  .cat-sections{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:56px}
  .cat-sections div{min-height:330px;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:32px 30px}
  .cat-sections strong{display:block;font-size:26px;font-weight:650}
  .cat-sections p{margin-top:16px;font-size:22px;line-height:1.65}
`;

function catalogueHtml(model, { font, tokens }) {
  const total = model.pages.length;
  const headline = page => {
    let marked = false;
    return `<h1>${page.headline.map(line => {
      const safe = h(line), mark = h(page.emphasis), at = !marked ? safe.indexOf(mark) : -1;
      if (at < 0) return `<span class="line">${safe}</span>`;
      marked = true;
      return `<span class="line">${safe.slice(0, at)}<em class="action">${mark}</em>${safe.slice(at + mark.length)}</span>`;
    }).join('')}</h1>`;
  };
  const top = page => `<header class="top"><span class="mark"><i></i>${h(model.product)}</span><span class="section">${h(page.section)}</span></header>`;
  const foot = page => `<footer class="foot"><span>${h(page.footer)}</span><span>${two(page.number)} / ${two(total)}</span></footer>`;
  const body = {
    definition: p => `<p class="cat-lead">${h(p.lead)}</p><p class="cat-title">${h(p.flow_title)}</p><ol class="cat-flow">${p.flow.map((step, i) => `<li><b>${two(i + 1)}</b><strong>${h(step.name)}</strong><p>${h(step.meaning)}</p><span>${h(step.example)}</span></li>`).join('')}</ol><p class="cat-title">${h(p.approval_title)}</p><ol class="cat-rules">${p.approval_rules.map(rule => `<li><strong>${h(rule.name)}</strong><p>${h(rule.text)}</p></li>`).join('')}</ol>`,
    roles: p => `<div class="cat-roles">${p.roles.map(role => `<article><h2>${h(role.name)}</h2><span class="device">${h(role.device)}</span><p>${h(role.promise)}</p><span class="label">${h(p.features_label)}</span><ul>${role.features.map(name => `<li>${h(name)}</li>`).join('')}</ul></article>`).join('')}</div>`,
    area: p => `<div class="cat-area"><dl>${p.rows.map((row, i) => `<dt>${h(row.label)}</dt><dd class="${i === 2 ? 'result' : ''}">${h(row.text)}</dd>`).join('')}</dl><div class="mini v-small"><div class="mini-head"><span>${h(p.mini.title)}</span><span class="tag">${h(p.mini.example_label)}</span></div>${chart(p.mini, 'small')}${p.mini.source ? `<p class="mini-source">${h(p.mini.source)}</p>` : ''}</div></div><p class="cat-title">${h(p.flow_label)}</p><ol class="cat-steps">${p.flow.map((step, i) => `<li><b>${i + 1}</b><span>${h(step)}</span></li>`).join('')}</ol><p class="cat-title">${h(p.roles_label)}</p><div class="cat-role-changes">${p.roles.map(role => `<div><span>${h(role.role)}</span><p>${h(role.change)}</p></div>`).join('')}</div>`,
    features: p => `<p class="cat-lead">${h(p.lead)}</p><ol class="cat-features">${p.features.map(item => `<li><strong>${h(item.name)}</strong><p>${h(item.scene)}</p><span>${h(p.users_label)}: ${h(item.users.join(', '))}</span></li>`).join('')}</ol>`,
    status: p => `<table class="cat-status"><thead><tr>${p.columns.map(c => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${p.rows.map(row => `<tr class="${row.planned ? 'planned' : ''}"><td>${h(row.name)}</td><td>${h(row.scene)}</td><td>${h(row.status)}</td><td>${h(row.timing)}</td></tr>`).join('')}</tbody></table><p class="cat-note">${h(p.note)}</p>`,
    adoption: p => `<div class="cat-sections">${p.sections.map(item => `<div><strong>${h(item.title)}</strong><p>${h(item.text)}</p></div>`).join('')}</div>`,
  };
  const pages = model.pages.map(page => `<section class="page catalogue cat-page-${page.kind}">${top(page)}${headline(page)}${body[page.kind](page)}${foot(page)}</section>`).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${h(model.product)} 기능 카탈로그</title><style>${font.css}\n${tokensCss(tokens)}:root{--font:'${font.family}'}\n${pageStyle}\n${catalogueStyle}</style></head><body>${pages}</body></html>`;
}

async function readCache(directory) {
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  for (const file of manifest.files) requireValue(sha256(await fs.readFile(path.join(directory, file.name))) === file.sha256, `Catalogue cache file changed: ${file.name}`, 'CATALOGUE_CACHE_CHANGED');
  return { ...manifest, files: manifest.files.map(file => ({ ...file, path: path.join(directory, file.name) })), reused: true };
}

// Renders (or reuses) one role catalogue under cacheDir/<role>-<fingerprint>/.
export async function renderCatalogue({ master, role, mode = 'fixture', cacheDir, browserExecutable, industryId = 'cafe_restaurant' }) {
  const model = catalogueModel({ master, role, mode, industryId });
  const check = checkCatalogue(model, { master, mode });
  requireValue(check.passed, `Catalogue check failed: ${check.errors.map(error => `${error.code} ${error.path}`).join('; ')}`, 'CATALOGUE_INVALID');
  const font = await bookletFont();
  const html = catalogueHtml(model, { font, tokens: master.template.design_tokens });
  const fingerprint = sha256(html);
  const directory = path.join(cacheDir, `${role}-${fingerprint.slice(0, 16)}`);
  const cached = await readCache(directory);
  if (cached) return cached;
  // Stage inside cacheDir so the final rename stays on one filesystem.
  await fs.mkdir(cacheDir, { recursive: true });
  const staging = await fs.mkdtemp(path.join(cacheDir, '.staging-'));
  try {
    const kinds = { html: 'catalogue_html', page: 'catalogue_page', pdf: 'catalogue_pdf', overview: 'catalogue_overview' };
    const { files, problems, layout, pdfPages } = await renderDocument({ html, expectedPages: CATALOGUE_PAGES, outputDir: staging, name: 'catalogue', kinds, browserExecutable, fontFamily: font.family });
    const manifest = { schema: 'catalogue-render/v1', role, fingerprint, card_ids: model.card_ids, feature_ids: model.feature_ids, layout: { passed: problems.length === 0, problems, instructions: repairInstructions(problems), layout, pdf_pages: pdfPages, font: { family: font.family, sha256: font.sha256 } }, files: files.map(({ path: local, ...file }) => file) };
    await fs.writeFile(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2));
    try { await fs.rename(staging, directory); }
    catch (error) {
      // Another writer finished first; its verified files win.
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error;
      return readCache(directory);
    }
    return { ...manifest, files: manifest.files.map(file => ({ ...file, path: path.join(directory, file.name) })), reused: false };
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}
