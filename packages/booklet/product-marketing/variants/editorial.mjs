import { documentHtml, header, footer, lines, h } from './common.mjs';
import { flywheelSvg } from '../diagrams.mjs';

const variant = 'A · 에디토리얼';

function cover(content, page, mascotDataUri) {
  return `<section class="page editorial editorial-cover" data-kind="cover">
    ${header(content, page, variant)}
    <h1 class="ed-masthead" data-block>${h(content.product)}</h1>
    <div class="ed-cover-rule" aria-hidden="true"></div>
    <figure class="ed-mascot" data-block><img src="${h(mascotDataUri)}" width="300" height="300" alt="기존 마이파이소 파이소 캐릭터"></figure>
    <div class="ed-cover-story" data-block><h2>${lines(page.title)}</h2><p>${h(page.summary)}</p></div>
    <div class="ed-pillars" data-block>${page.pillars.map((item, index) => `<div><span class="ed-pillar-number">0${index + 1}</span><h3>${h(item.title)}</h3><p>${h(item.body)}</p></div>`).join('')}</div>
    <p class="ed-boundary ed-cover-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, variant)}
  </section>`;
}

function decision(content, page) {
  return `<section class="page editorial editorial-decision" data-kind="decision">
    ${header(content, page, variant)}
    <h1 class="ed-decision-title" data-block>${lines(page.title)}</h1>
    <p class="ed-decision-summary" data-block>${h(page.summary)}</p>
    <p class="ed-takeaway" data-block>${h(page.takeaway)}</p>
    <div class="ed-article-rule" aria-hidden="true"></div>
    ${page.states.map((state, index) => `<article class="ed-state ed-state-${index + 1}" data-block>
      <div class="ed-state-kicker"><span>${h(state.label)}</span><strong>${h(state.actor)}</strong></div>
      <h2>${h(state.title)}</h2><p>${h(state.body)}</p>
      <div class="ed-facts"><h3>${index === 0 ? '입력' : '검토 근거'}</h3><p>${(index === 0 ? page.inputs : page.results).map(h).join(' · ')}</p></div>
    </article>`).join('')}
    <p class="ed-boundary ed-decision-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, variant)}
  </section>`;
}

function flywheel(content, page) {
  return `<section class="page editorial editorial-flywheel" data-kind="flywheel">
    ${header(content, page, variant)}
    <h1 class="ed-flywheel-title" data-block>${lines(page.title)}</h1>
    <p class="ed-flywheel-summary" data-block>${h(page.summary)}</p>
    <div class="ed-highlight" data-block><h2>${h(page.highlighttitle)}</h2><p>${h(page.highlightbody)}</p></div>
    <div class="ed-controls" data-block>${page.controls.map(item => `<div><h3>${h(item.title)}</h3><p>${h(item.body)}</p></div>`).join('')}</div>
    <p class="ed-target" data-block>${h(page.targetlabel)}</p>
    <figure class="ed-loop" data-block>${flywheelSvg()}</figure>
    <p class="ed-boundary ed-flywheel-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, variant)}
  </section>`;
}

const css = `
.editorial { color: #1E2124; }
.editorial h1, .editorial h2, .editorial h3 { font-weight: 700; }
.editorial p { word-break: keep-all; overflow-wrap: break-word; }
.editorial .line { display: block; }
.editorial .ed-boundary { color: #626864; font-size: 13.5px; line-height: 1.55; }
.editorial .ed-masthead { position: absolute; left: 52px; top: 94px; font-size: 88px; line-height: 1.12; font-weight: 760; }
.editorial .ed-cover-rule { position: absolute; left: 52px; right: 52px; top: 219px; border-top: 2px solid #1E2124; }
.editorial .ed-mascot { position: absolute; left: 75px; top: 251px; width: 300px; height: 300px; }
.editorial .ed-mascot img { display: block; width: 100%; height: 100%; object-fit: contain; }
.editorial .ed-cover-story { position: absolute; left: 452px; right: 52px; top: 256px; }
.editorial .ed-cover-story h2 { font-size: 43px; line-height: 1.28; font-weight: 650; }
.editorial .ed-cover-story h2 .line:last-child { color: #2B5945; }
.editorial .ed-cover-story p { margin-top: 24px; max-width: 538px; font-size: 20px; line-height: 1.65; }
.editorial .ed-pillars { position: absolute; left: 52px; right: 52px; top: 579px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; border-top: 1px solid #D8DDDA; padding-top: 18px; }
.editorial .ed-pillars > div { position: relative; padding-left: 33px; }
.editorial .ed-pillar-number { position: absolute; left: 0; top: 4px; color: #2B5945; font-size: 13px; line-height: 20px; }
.editorial .ed-pillars h3 { font-size: 22px; line-height: 1.3; }
.editorial .ed-pillars p { margin-top: 7px; font-size: 16px; line-height: 1.6; color: #626864; }
.editorial .ed-cover-boundary { position: absolute; left: 52px; right: 52px; top: 693px; }
.editorial .ed-decision-title { position: absolute; left: 52px; top: 119px; width: 310px; font-size: 38px; line-height: 1.27; }
.editorial .ed-decision-title .line:last-child { color: #2B5945; }
.editorial .ed-decision-summary { position: absolute; left: 52px; top: 257px; width: 292px; font-size: 18px; line-height: 1.72; }
.editorial .ed-takeaway { position: absolute; left: 52px; top: 488px; width: 283px; border-top: 2px solid #2B5945; padding-top: 18px; font-size: 22px; font-weight: 550; line-height: 1.5; color: #2B5945; }
.editorial .ed-article-rule { position: absolute; left: 379px; top: 119px; height: 506px; border-left: 1px solid #D8DDDA; }
.editorial .ed-state { position: absolute; left: 422px; right: 52px; }
.editorial .ed-state-1 { top: 122px; }
.editorial .ed-state-2 { top: 379px; }
.editorial .ed-state-kicker { display: flex; align-items: baseline; gap: 20px; font-size: 14px; line-height: 22px; color: #626864; }
.editorial .ed-state-kicker strong { color: #2B5945; font-size: 16px; font-weight: 600; }
.editorial .ed-state h2 { margin-top: 13px; font-size: 35px; line-height: 1.3; }
.editorial .ed-state > p { margin-top: 12px; font-size: 19px; line-height: 1.6; }
.editorial .ed-facts { margin-top: 18px; padding-top: 12px; border-top: 1px solid #D8DDDA; display: grid; grid-template-columns: 82px 1fr; gap: 10px; align-items: baseline; }
.editorial .ed-facts h3 { font-size: 15px; line-height: 1.65; font-weight: 650; }
.editorial .ed-facts p { color: #626864; font-size: 15px; line-height: 1.65; }
.editorial .ed-decision-boundary { position: absolute; left: 52px; right: 52px; top: 683px; padding-top: 13px; border-top: 1px solid #D8DDDA; }
.editorial .ed-flywheel-title { position: absolute; left: 52px; top: 117px; width: 350px; font-size: 34px; line-height: 1.3; }
.editorial .ed-flywheel-title .line:last-child { color: #2B5945; }
.editorial .ed-flywheel-summary { position: absolute; left: 52px; top: 237px; width: 323px; font-size: 18px; line-height: 1.65; }
.editorial .ed-highlight { position: absolute; left: 52px; top: 414px; width: 326px; }
.editorial .ed-highlight h2 { white-space: pre-line; font-size: 24px; line-height: 1.4; font-weight: 650; }
.editorial .ed-highlight p { margin-top: 13px; font-size: 16.5px; line-height: 1.65; color: #626864; }
.editorial .ed-controls { position: absolute; left: 451px; right: 52px; top: 119px; display: grid; grid-template-columns: 1fr 1fr; gap: 32px; border-top: 2px solid #2B5945; padding-top: 15px; }
.editorial .ed-controls h3 { color: #2B5945; font-size: 17px; line-height: 1.4; font-weight: 650; }
.editorial .ed-controls p { margin-top: 8px; font-size: 16px; line-height: 1.6; }
.editorial .ed-target { position: absolute; left: 451px; top: 234px; font-size: 13px; line-height: 21px; color: #626864; }
.editorial .ed-loop { position: absolute; left: 432px; top: 255px; width: 630px; height: 472.5px; }
.editorial .ed-loop svg { display: block; width: 100%; height: 100%; }
.editorial .ed-flywheel-boundary { position: absolute; left: 52px; top: 631px; width: 326px; border-top: 1px solid #D8DDDA; padding-top: 13px; }
`;

export function renderVariant(content, { font, mascotDataUri }) {
  const [first, second, third] = content.pages;
  return documentHtml({
    content, font, mascotDataUri, variant, css,
    pages: cover(content, first, mascotDataUri) + decision(content, second) + flywheel(content, third),
  });
}
