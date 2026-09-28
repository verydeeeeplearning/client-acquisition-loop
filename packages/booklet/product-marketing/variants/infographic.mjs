import { documentHtml, footer, h, header, lines } from './common.mjs';
import { flywheelSvg } from '../diagrams.mjs';

const variant = 'C · 인포그래픽';

function cover(content, page, mascotDataUri) {
  return `<section class="page infographic infographic-cover" data-kind="cover">
    ${header(content, page, variant)}
    <div class="infographic-brand" data-block><h1>${h(content.product)}</h1></div>
    <figure class="infographic-mascot" data-block><img src="${h(mascotDataUri)}" alt="기존 마이파이소 파이소 캐릭터" width="212" height="212"></figure>
    <h2 class="infographic-cover-title" data-block>${lines(page.title)}</h2>
    <p class="infographic-cover-summary" data-block>${h(page.summary)}</p>
    <div class="infographic-pillars" data-block>
      <div class="infographic-pillar-rail" aria-hidden="true"></div>
      ${page.pillars.map(item => `<section class="infographic-pillar"><span class="infographic-pillar-tick" aria-hidden="true"></span><h3>${h(item.title)}</h3><p>${h(item.body)}</p></section>`).join('')}
    </div>
    <p class="infographic-boundary infographic-cover-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, variant)}
  </section>`;
}

function decisionFlow(page) {
  return `<div class="infographic-decision-flow" data-block>
    <svg class="infographic-handoffs" width="1019" height="320" viewBox="0 0 1019 320" role="img" aria-labelledby="infographic-handoffs-title infographic-handoffs-desc">
      <title id="infographic-handoffs-title">시스템 초안에서 운영자 확정으로 이어지는 근무 계획</title>
      <desc id="infographic-handoffs-desc">시스템은 입력을 대조해 근무 초안을 만들고, 근무표 초안과 빈자리 및 예상 인건비를 운영자의 검토 근거로 전달합니다. 근무 확정은 운영자의 역할입니다.</desc>
      <defs><marker id="infographic-handoff-arrow" markerWidth="9" markerHeight="8" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0L9 4L0 8Z" fill="#2B5945"/></marker></defs>
      <path d="M420 64H463" stroke="#2B5945" stroke-width="2" fill="none" marker-end="url(#infographic-handoff-arrow)"/>
      <path d="M744 125V136Q744 144 736 144H280Q272 144 272 152V184" stroke="#2B5945" stroke-width="2" fill="none" marker-end="url(#infographic-handoff-arrow)"/>
      <path d="M420 240H463" stroke="#2B5945" stroke-width="2" fill="none" marker-end="url(#infographic-handoff-arrow)"/>
    </svg>
    ${page.states.map((state, index) => `<section class="infographic-lane infographic-lane-${index + 1}">
      <div class="infographic-lane-owner"><span>${h(state.label)}</span><strong>${h(state.actor)}</strong></div>
      <div class="infographic-lane-facts"><h3>${index === 0 ? '입력' : '검토 근거'}</h3><ul>${(index === 0 ? page.inputs : page.results).map(value => `<li>${h(value)}</li>`).join('')}</ul></div>
      <div class="infographic-lane-action"><h2>${h(state.title)}</h2><p>${h(state.body)}</p></div>
    </section>`).join('')}
  </div>`;
}

function decision(content, page) {
  return `<section class="page infographic infographic-decision" data-kind="decision">
    ${header(content, page, variant)}
    <h1 class="infographic-page-title" data-block>${lines(page.title)}</h1>
    <p class="infographic-page-summary" data-block>${h(page.summary)}</p>
    ${decisionFlow(page)}
    <div class="infographic-takeaway" data-block><span>남는 기록</span><p>${h(page.takeaway)}</p></div>
    <p class="infographic-boundary infographic-decision-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, variant)}
  </section>`;
}

function flywheel(content, page) {
  return `<section class="page infographic infographic-flywheel" data-kind="flywheel">
    ${header(content, page, variant)}
    <h1 class="infographic-page-title" data-block>${lines(page.title)}</h1>
    <p class="infographic-page-summary" data-block>${h(page.summary)}</p>
    <p class="infographic-target" data-block>${h(page.targetlabel)}</p>
    <figure class="infographic-loop" data-block>${flywheelSvg()}</figure>
    ${page.controls.map((item, index) => `<section class="infographic-control infographic-control-${index + 1}" data-block><h3>${h(item.title)}</h3><p>${h(item.body)}</p></section>`).join('')}
    <div class="infographic-example" data-block><h2>${h(page.highlighttitle)}</h2><p>${h(page.highlightbody)}</p></div>
    <p class="infographic-boundary infographic-flywheel-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, variant)}
  </section>`;
}

const css = `
.infographic h1,.infographic h2,.infographic h3,.infographic p,.infographic figure{margin:0}
.infographic p{word-break:keep-all;overflow-wrap:break-word}
.infographic .infographic-brand{position:absolute;left:52px;top:108px}
.infographic .infographic-brand h1{font-size:79px;font-weight:800;line-height:1.13}
.infographic .infographic-mascot{position:absolute;right:71px;top:95px;width:212px;height:212px}
.infographic .infographic-mascot img{display:block;width:100%;height:100%;object-fit:contain}
.infographic .infographic-cover-title{position:absolute;left:52px;top:248px;width:550px;font-size:45px;line-height:1.2;font-weight:760}
.infographic .infographic-cover-title .line:last-child{color:#2B5945}
.infographic .infographic-cover-summary{position:absolute;left:640px;right:52px;top:334px;font-size:19px;line-height:1.65}
.infographic .infographic-pillars{position:absolute;left:52px;right:52px;top:499px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:38px;padding-top:40px}
.infographic .infographic-pillar-rail{position:absolute;top:0;left:157px;right:157px;height:1px;background:#B8C2BC}
.infographic .infographic-pillar{position:relative;text-align:center}
.infographic .infographic-pillar-tick{position:absolute;left:50%;top:-40px;width:1px;height:25px;background:#B8C2BC}
.infographic .infographic-pillar-tick:after{content:'';position:absolute;left:-3px;bottom:-3px;width:7px;height:7px;border:1px solid #2B5945;background:white;border-radius:50%}
.infographic .infographic-pillar h3{font-size:37px;font-weight:720;line-height:1.25}
.infographic .infographic-pillar:nth-of-type(3) h3{color:#2B5945}
.infographic .infographic-pillar p{font-size:17px;line-height:1.55;color:#636363;margin-top:14px}
.infographic .infographic-boundary{position:absolute;left:52px;right:52px;font-size:13.5px;line-height:1.55;color:#636363}
.infographic .infographic-cover-boundary{top:690px}
.infographic .infographic-page-title{position:absolute;left:52px;top:100px;width:550px;font-size:45px;font-weight:760;line-height:1.2}
.infographic .infographic-page-title .line:last-child{color:#2B5945}
.infographic .infographic-page-summary{position:absolute;left:638px;right:52px;top:111px;font-size:18px;line-height:1.65}
.infographic .infographic-decision-flow{position:absolute;left:52px;right:52px;top:276px;height:320px}
.infographic .infographic-handoffs{position:absolute;inset:0;display:block;overflow:visible}
.infographic .infographic-lane{position:absolute;left:0;right:0;height:143px;display:grid;grid-template-columns:130px 266px 1fr;column-gap:24px;border-top:1px solid #D8DDDA;padding-top:18px}
.infographic .infographic-lane-1{top:0}
.infographic .infographic-lane-2{top:176px}
.infographic .infographic-lane-owner>span{display:block;font-size:13px;color:#636363;line-height:22px}
.infographic .infographic-lane-owner>strong{display:block;font-size:27px;font-weight:720;line-height:1.35;margin-top:8px}
.infographic .infographic-lane-2 .infographic-lane-owner>strong{color:#2B5945}
.infographic .infographic-lane-facts h3{font-size:14px;font-weight:650;line-height:22px;color:#636363}
.infographic .infographic-lane-facts ul{list-style:none;padding:0;margin:7px 0 0;font-size:17px;line-height:1.55}
.infographic .infographic-lane-facts li:before{content:'·';color:#636363;display:inline-block;width:13px}
.infographic .infographic-lane-action{margin-left:40px}
.infographic .infographic-lane-action h2{font-size:29px;font-weight:720;line-height:1.25}
.infographic .infographic-lane-action p{font-size:17px;line-height:1.6;margin-top:13px;max-width:484px}
.infographic .infographic-takeaway{position:absolute;left:52px;right:52px;top:623px;border-top:2px solid #2B5945;padding-top:15px;display:grid;grid-template-columns:154px 1fr;align-items:baseline}
.infographic .infographic-takeaway>span{font-size:15px;font-weight:650;color:#2B5945;line-height:1.55}
.infographic .infographic-takeaway>p{font-size:18px;line-height:1.55}
.infographic .infographic-decision-boundary{top:688px}
.infographic.infographic-flywheel .infographic-page-title{font-size:42px}
.infographic .infographic-target{position:absolute;left:300px;right:300px;top:238px;font-size:14px;line-height:22px;text-align:center;color:#636363}
.infographic .infographic-loop{position:absolute;left:325px;top:269px;width:472px;height:354px}
.infographic .infographic-loop svg{display:block;width:100%;height:100%;overflow:visible}
.infographic .infographic-control{position:absolute;top:385px;width:226px;border-top:2px solid #2B5945;padding-top:18px}
.infographic .infographic-control-1{left:52px}
.infographic .infographic-control-2{right:52px}
.infographic .infographic-control h3{font-size:20px;font-weight:720;line-height:1.4}
.infographic .infographic-control p{font-size:17px;line-height:1.6;color:#636363;margin-top:12px}
.infographic .infographic-example{position:absolute;left:52px;right:52px;top:633px;display:grid;grid-template-columns:320px 1fr;gap:32px;align-items:start}
.infographic .infographic-example h2{font-size:23px;font-weight:720;line-height:1.3;white-space:pre-line;color:#2B5945}
.infographic .infographic-example p{font-size:16px;line-height:1.65;padding-top:3px}
.infographic .infographic-flywheel-boundary{top:706px;font-size:13px;line-height:1.5}
`;

export function renderVariant(content, { font, mascotDataUri }) {
  const [coverPage, decisionPage, flywheelPage] = content.pages;
  return documentHtml({
    content,
    font,
    mascotDataUri,
    variant,
    css,
    pages: cover(content, coverPage, mascotDataUri) + decision(content, decisionPage) + flywheel(content, flywheelPage),
  });
}
