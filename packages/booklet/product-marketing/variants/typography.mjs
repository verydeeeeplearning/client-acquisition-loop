import { flywheelSvg } from '../diagrams.mjs';
import { documentHtml, header, footer, h } from './common.mjs';

const variant = 'B · 타이포그래피';
const titleLines = values => values.map(value => `<span>${h(value)}</span>`).join('');

const css = `
.typography { color: #1E2124; letter-spacing: 0; font-variant-numeric: normal; }
.typography h1, .typography h2, .typography h3, .typography p { margin: 0; }
.typography [data-block] { position: absolute; }
.typography .type-title span { display: block; }
.typography .type-summary { font-size: 20px; line-height: 1.5; font-weight: 450; word-break: keep-all; }
.typography .type-boundary { left: 52px; right: 52px; top: 698px; font-size: 15px; line-height: 1.5; font-weight: 450; word-break: keep-all; }
.typography.cover { background: #1E2124; color: #FFFFFF; }
.typography.cover .head, .typography.cover .foot { color: #DDE4DF; border-color: #66746B; }
.typography.cover .head *, .typography.cover .foot * { color: inherit; }
.typography.cover .type-brand { left: 52px; top: 91px; font-size: 94px; line-height: 1.1; font-weight: 800; }
.typography.cover .type-title { left: 52px; top: 227px; width: 740px; font-size: 78px; line-height: 1.13; font-weight: 730; }
.typography.cover .type-title span:last-child { color: #BDDBC8; }
.typography.cover .type-mascot { left: 824px; top: 232px; width: 245px; height: 245px; }
.typography.cover .type-mascot img { display: block; width: 100%; height: 100%; object-fit: contain; }
.typography.cover .type-summary { left: 57px; top: 444px; width: 686px; font-size: 21px; color: #E2E6E3; }
.typography.cover .type-pillars { left: 52px; right: 52px; top: 555px; display: grid; grid-template-columns: 1fr 1.23fr 1fr; gap: 42px; border-top: 1px solid #66746B; padding-top: 20px; }
.typography.cover .type-pillar { display: flex; align-items: baseline; gap: 19px; }
.typography.cover .type-pillar h2 { font-size: 38px; line-height: 1.2; font-weight: 750; white-space: nowrap; }
.typography.cover .type-pillar p { font-size: 16px; line-height: 1.55; color: #E2E6E3; word-break: keep-all; }
.typography.cover .type-boundary { top: 687px; color: #DDE4DF; }
.typography.decision .type-title { left: 52px; top: 98px; width: 650px; font-size: 64px; line-height: 1.15; font-weight: 770; }
.typography.decision .type-title span:last-child { color: #2B5945; }
.typography.decision .type-summary { left: 745px; top: 104px; width: 326px; font-size: 18px; line-height: 1.55; }
.typography.decision .type-state { top: 296px; width: 476px; border-top: 5px solid #1E2124; padding-top: 18px; }
.typography.decision .type-state-first { left: 52px; }
.typography.decision .type-state-last { left: 595px; border-color: #2B5945; }
.typography.decision .type-state-meta { display: flex; justify-content: space-between; align-items: baseline; font-size: 16px; line-height: 1.4; }
.typography.decision .type-state-meta strong { font-size: 19px; font-weight: 700; }
.typography.decision .type-state h2 { font-size: 47px; line-height: 1.2; font-weight: 750; margin: 14px 0 12px; }
.typography.decision .type-state-last h2, .typography.decision .type-state-last strong { color: #2B5945; }
.typography.decision .type-state p { font-size: 19px; line-height: 1.55; word-break: keep-all; }
.typography.decision .type-facts { top: 521px; width: 476px; display: grid; grid-template-columns: 79px 1fr; border-top: 1px solid #AAB4AC; padding-top: 13px; }
.typography.decision .type-inputs { left: 52px; }
.typography.decision .type-results { left: 595px; }
.typography.decision .type-facts h3 { font-size: 17px; line-height: 1.5; font-weight: 700; }
.typography.decision .type-facts ul { list-style: none; padding: 0; margin: 0; font-size: 17px; line-height: 1.55; }
.typography.decision .type-takeaway { left: 52px; top: 639px; width: 1019px; font-size: 26px; line-height: 1.4; font-weight: 680; }
.typography.decision .type-boundary { font-size: 14px; }
.typography.flywheel::before { content: ''; position: absolute; left: 0; top: 82px; width: 455px; height: 601px; background: #2B5945; }
.typography.flywheel .type-title { left: 52px; top: 109px; width: 352px; color: #FFFFFF; font-size: 45px; line-height: 1.15; font-weight: 760; word-break: keep-all; }
.typography.flywheel .type-summary { left: 52px; top: 287px; width: 349px; color: #EBF1ED; font-size: 18px; line-height: 1.55; }
.typography.flywheel .type-example { left: 52px; top: 464px; width: 349px; color: #FFFFFF; border-top: 1px solid #95B3A2; padding-top: 20px; }
.typography.flywheel .type-example h2 { white-space: pre-line; font-size: 31px; line-height: 1.25; font-weight: 750; margin-bottom: 15px; }
.typography.flywheel .type-example p { font-size: 17px; line-height: 1.6; color: #EBF1ED; word-break: keep-all; }
.typography.flywheel .type-diagram { left: 470px; top: 84px; width: 600px; height: 450px; background: #FFFFFF; }
.typography.flywheel .type-diagram svg { display: block; width: 600px; height: 450px; }
.typography.flywheel .type-control { top: 552px; width: 262px; padding-top: 13px; border-top: 2px solid #2B5945; }
.typography.flywheel .type-control-first { left: 491px; }
.typography.flywheel .type-control-last { left: 809px; }
.typography.flywheel .type-control h3 { font-size: 21px; line-height: 1.4; font-weight: 700; margin-bottom: 7px; }
.typography.flywheel .type-control p { font-size: 16px; line-height: 1.55; word-break: keep-all; }
.typography.flywheel .type-target { left: 491px; top: 650px; width: 580px; font-size: 16px; line-height: 1.5; font-weight: 650; color: #2B5945; }
.typography.flywheel .type-boundary { font-size: 14px; }
`;

function cover(content, page, mascotDataUri) {
  return `<section class="page typography cover" data-kind="cover">
${header(content, page, variant)}
<div class="type-brand" data-block="brand">${h(content.product)}</div>
<h1 class="type-title" data-block="title">${titleLines(page.title)}</h1>
<div class="type-mascot" data-block="mascot"><img src="${h(mascotDataUri)}" alt="마이파이소 R6 캐릭터"></div>
<p class="type-summary" data-block="summary">${h(page.summary)}</p>
<div class="type-pillars" data-block="pillars">${page.pillars.map(pillar => `<div class="type-pillar"><h2>${h(pillar.title)}</h2><p>${h(pillar.body)}</p></div>`).join('')}</div>
<p class="type-boundary" data-block="boundary">${h(page.boundary)}</p>
${footer(content, page, variant)}
</section>`;
}

function decision(content, page) {
  const state = (value, index) => `<div class="type-state type-state-${index === 0 ? 'first' : 'last'}" data-block="state-${index + 1}"><div class="type-state-meta"><span>${h(value.label)}</span><strong>${h(value.actor)}</strong></div><h2>${h(value.title)}</h2><p>${h(value.body)}</p></div>`;
  const facts = (name, values, label) => `<div class="type-facts type-${name}" data-block="${name}"><h3>${label}</h3><ul>${values.map(value => `<li>${h(value)}</li>`).join('')}</ul></div>`;
  return `<section class="page typography decision" data-kind="decision">
${header(content, page, variant)}
<h1 class="type-title" data-block="title">${titleLines(page.title)}</h1>
<p class="type-summary" data-block="summary">${h(page.summary)}</p>
${page.states.map(state).join('')}
${facts('inputs', page.inputs, '입력')}
${facts('results', page.results, '검토 근거')}
<p class="type-takeaway" data-block="takeaway">${h(page.takeaway)}</p>
<p class="type-boundary" data-block="boundary">${h(page.boundary)}</p>
${footer(content, page, variant)}
</section>`;
}

function flywheel(content, page, font) {
  return `<section class="page typography flywheel" data-kind="flywheel">
${header(content, page, variant)}
<h1 class="type-title" data-block="title">${titleLines(page.title)}</h1>
<p class="type-summary" data-block="summary">${h(page.summary)}</p>
<div class="type-example" data-block="example"><h2>${h(page.highlighttitle)}</h2><p>${h(page.highlightbody)}</p></div>
<div class="type-diagram" data-block="diagram">${flywheelSvg({ fontCss: font.css })}</div>
${page.controls.map((control, index) => `<div class="type-control type-control-${index === 0 ? 'first' : 'last'}" data-block="control-${index + 1}"><h3>${h(control.title)}</h3><p>${h(control.body)}</p></div>`).join('')}
<p class="type-target" data-block="target">${h(page.targetlabel)}</p>
<p class="type-boundary" data-block="boundary">${h(page.boundary)}</p>
${footer(content, page, variant)}
</section>`;
}

export function renderVariant(content, { font, mascotDataUri }) {
  const pages = content.pages.map(page => {
    if (page.kind === 'cover') return cover(content, page, mascotDataUri);
    if (page.kind === 'decision') return decision(content, page);
    if (page.kind === 'flywheel') return flywheel(content, page, font);
    throw new Error(`Unsupported typography page kind: ${page.kind}`);
  }).join('');
  return documentHtml({ content, font, mascotDataUri, variant, css, pages });
}
