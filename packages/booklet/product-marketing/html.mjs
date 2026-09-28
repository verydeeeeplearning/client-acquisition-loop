import { h } from '../render.mjs';
import { flywheelSvg } from './diagrams.mjs';

export function validateMarketingProof(content) {
  const nonempty = value => typeof value === 'string' && value.trim().length > 0;
  if (content?.schema !== 'cal.product-marketing-proof/v1' || content.stage !== 'design-proof') throw new Error('Expected a marketing design proof');
  const kinds = ['cover', 'decision', 'flywheel'];
  if (!Array.isArray(content.pages) || content.pages.length !== 3) throw new Error('Expected three design proof pages');
  for (const [index, page] of content.pages.entries()) {
    if (page.number !== index + 1 || page.kind !== kinds[index]) throw new Error('Unexpected proof page order');
    if (!Array.isArray(page.title) || page.title.length !== 2 || page.title.some(line => typeof line !== 'string' || !line.trim())) throw new Error('Expected two title lines');
    if (typeof page.summary !== 'string' || !page.summary.trim() || typeof page.boundary !== 'string' || !page.boundary.trim()) throw new Error('Missing summary or publication scope');
    if (page.screens?.length) throw new Error('Product screens are excluded from the marketing proof');
  }
  if (content.pages[0].pillars?.length !== 3 || content.pages[1].states?.length !== 2 || content.pages[2].controls?.length !== 2) throw new Error('Incomplete marketing page slots');
  const [coverPage, decisionPage, flywheelPage] = content.pages;
  const descriptions = [...coverPage.pillars, ...decisionPage.states, ...flywheelPage.controls];
  if (descriptions.some(item => !nonempty(item?.title) || !nonempty(item?.body))) throw new Error('Missing slot copy');
  if (decisionPage.states.some(item => !nonempty(item.actor)) || [decisionPage.inputs, decisionPage.results].some(items => !Array.isArray(items) || !items.length || items.some(item => !nonempty(item)))) throw new Error('Missing decision inputs or actors');
  if ([decisionPage.takeaway, flywheelPage.highlighttitle, flywheelPage.highlightbody, flywheelPage.targetlabel].some(value => !nonempty(value))) throw new Error('Missing decision or flywheel explanation');
  return content;
}

const lines = values => values.map(value => `<span class="line">${h(value)}</span>`).join('');
const footer = (content, page) => `<footer class="foot"><span>${h(content.product)} · 제품 소개 시안</span><span>${h(content.issued_on)}<b>${String(page.number).padStart(2, '0')} / 03</b></span></footer>`;
const header = (content, page) => `<header class="head"><span>${page.kind === 'cover' ? '사업 운영을 위한 AI' : h(content.product)}</span><span>${h(page.section)}</span></header>`;

function cover(content, page, mascot) {
  return `<section class="page cover" data-kind="cover">${header(content, page)}
    <div class="cover-title" data-block><h1>${h(content.product)}</h1><h2>${lines(page.title)}</h2><p>${h(page.summary)}</p></div>
    <figure class="mascot" data-block><img src="${h(mascot)}" alt="기존 마이파이소 파이소 캐릭터" width="338" height="338"></figure>
    <div class="pillars" data-block>${page.pillars.map((item, index) => `<div><span class="index">0${index + 1}</span><h3>${h(item.title)}</h3><p>${h(item.body)}</p></div>`).join('')}</div>
    <p class="boundary cover-boundary" data-block>${h(page.boundary)}</p>${footer(content, page)}</section>`;
}

function decision(content, page) {
  const states = page.states.map((item, index) => `<section class="state"><div class="state-label"><span>0${index + 1}</span>${h(item.actor)}</div><h2>${h(item.title)}</h2><p>${h(item.body)}</p><div class="state-facts"><strong>${index === 0 ? '입력' : '검토 근거'}</strong><span>${(index === 0 ? page.inputs : page.results).map(h).join(' · ')}</span></div></section>`).join('');
  return `<section class="page decision" data-kind="decision">${header(content, page)}
    <h1 class="decision-title" data-block>${lines(page.title)}</h1><p class="decision-summary" data-block>${h(page.summary)}</p>
    <div class="decision-flow" data-block>${states}<svg class="decision-arrow" viewBox="0 0 96 24" aria-hidden="true"><path d="M2 12H91M82 3l9 9-9 9" fill="none" stroke="#2B5945" stroke-width="2"/></svg></div>
    <div class="takeaway" data-block><span>남는 기록</span><p>${h(page.takeaway)}</p></div>
    <p class="boundary decision-boundary" data-block>${h(page.boundary)}</p>${footer(content, page)}</section>`;
}

function flywheel(content, page) {
  return `<section class="page flywheel" data-kind="flywheel">${header(content, page)}
    <h1 class="flywheel-title" data-block>${lines(page.title)}</h1><p class="flywheel-summary" data-block>${h(page.summary)}</p>
    <div class="loop-label" data-block>${h(page.targetlabel)}</div>
    <figure class="loop-figure" data-block>${flywheelSvg()}</figure>
    <aside class="loop-aside" data-block><h2>${h(page.highlighttitle)}</h2><p class="highlight-body">${h(page.highlightbody)}</p>
      <div class="controls">${page.controls.map(item => `<div><h3>${h(item.title)}</h3><p>${h(item.body)}</p></div>`).join('')}</div>
      <p class="boundary loop-boundary">${h(page.boundary)}</p></aside>${footer(content, page)}</section>`;
}

export function marketingProofHtml(content, { font, mascotDataUri }) {
  validateMarketingProof(content);
  if (font?.family !== 'Pretendard' || !font.css) throw new Error('Marketing proof requires the existing Pretendard font');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(mascotDataUri ?? '')) throw new Error('Marketing proof requires the original PNG mascot');
  const [first, second, third] = content.pages;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(content.product)} · 마케팅 디자인 시안</title><style>${font.css}
*{box-sizing:border-box}html,body{margin:0;padding:0}body{background:#E9ECEA;color:#1E2124;font-family:Pretendard,sans-serif;letter-spacing:0;font-variant-numeric:normal;-webkit-print-color-adjust:exact;print-color-adjust:exact}h1,h2,h3,p,figure{margin:0}h1,h2,h3{font-weight:760}p{word-break:keep-all;overflow-wrap:break-word}.page{position:relative;width:1123px;height:794px;background:white;overflow:hidden;margin:0 auto 24px;break-after:page}.page:last-child{break-after:auto}.head{position:absolute;top:36px;left:56px;right:56px;display:flex;justify-content:space-between;align-items:center;font-size:15px;font-weight:650;line-height:22px;padding-bottom:17px;border-bottom:1px solid #D8DDDA}.head>span:first-child{color:#2B5945}.head>span:last-child{font-size:13px;color:#636363;font-weight:500}.foot{position:absolute;left:56px;right:56px;bottom:25px;border-top:1px solid #D8DDDA;padding-top:13px;display:flex;justify-content:space-between;font-size:12px;line-height:17px;color:#636363}.foot b{font-size:13px;color:#1E2124;margin-left:28px}.line{display:block}.boundary{font-size:14px;line-height:1.5;color:#636363}.cover-title{position:absolute;left:56px;top:116px;width:615px}.cover-title h1{font-size:91px;line-height:1.1;font-weight:800}.cover-title h2{font-size:47px;line-height:1.22;margin-top:26px}.cover-title h2 .line:last-child{color:#2B5945}.cover-title>p{font-size:19px;line-height:1.65;margin-top:24px;width:525px}.mascot{position:absolute;right:51px;top:161px;width:338px;height:338px}.mascot img{width:338px;height:338px;display:block;object-fit:contain}.pillars{position:absolute;left:56px;right:56px;top:560px;display:grid;grid-template-columns:repeat(3,1fr);gap:30px;border-top:3px solid #2B5945;padding-top:20px}.pillars>div{position:relative;padding-left:35px}.index{position:absolute;left:0;top:3px;color:#2B5945;font-size:14px;font-weight:600}.pillars h3{font-size:22px;line-height:1.35}.pillars p{font-size:16px;line-height:1.55;margin-top:6px;color:#636363}.cover-boundary{position:absolute;left:56px;right:56px;top:683px}.decision-title{position:absolute;left:56px;top:118px;font-size:52px;line-height:1.2}.decision-title .line:last-child{color:#2B5945}.decision-summary{position:absolute;left:686px;right:56px;top:131px;font-size:19px;line-height:1.7}.decision-flow{position:absolute;left:56px;right:56px;top:322px;display:grid;grid-template-columns:1fr 1fr;column-gap:110px}.state-label{display:flex;align-items:center;gap:12px;font-size:16px;color:#636363;line-height:24px}.state-label>span{color:#2B5945;font-size:14px;font-weight:650}.state h2{font-size:43px;line-height:1.25;margin-top:12px}.state:last-of-type h2{color:#2B5945}.state>p{margin-top:14px;font-size:19px;line-height:1.6;min-height:61px}.state-facts{border-top:1px solid #D8DDDA;padding-top:13px;margin-top:20px;font-size:15px;line-height:1.7}.state-facts strong{display:block;font-weight:650}.state-facts span{color:#636363}.decision-arrow{position:absolute;left:457px;top:72px;width:86px;height:24px}.takeaway{position:absolute;left:56px;right:56px;top:618px;display:grid;grid-template-columns:115px 1fr;gap:20px;padding-top:17px;border-top:2px solid #2B5945;line-height:1.6}.takeaway>span{font-size:15px;color:#2B5945;font-weight:650}.takeaway p{font-size:18px}.decision-boundary{position:absolute;left:56px;right:56px;top:688px}.flywheel-title{position:absolute;left:56px;top:116px;font-size:47px;line-height:1.2}.flywheel-title .line:last-child{color:#2B5945}.flywheel-summary{position:absolute;left:701px;right:56px;top:127px;font-size:18px;line-height:1.65}.loop-label{position:absolute;left:56px;top:260px;color:#636363;font-size:14px;line-height:22px}.loop-figure{position:absolute;left:31px;top:281px;width:635px;height:433px}.loop-figure svg{display:block;width:100%;height:100%;overflow:visible}.loop-aside{position:absolute;left:718px;right:56px;top:294px}.loop-aside>h2{font-size:28px;line-height:1.35;white-space:pre-line}.highlight-body{font-size:17px;line-height:1.65;margin-top:14px;color:#636363}.controls{margin-top:27px;border-top:2px solid #2B5945}.controls>div{padding-top:16px}.controls h3{font-size:18px;color:#2B5945;line-height:1.4}.controls p{font-size:16px;line-height:1.6;margin-top:5px}.loop-boundary{margin-top:23px;padding-top:15px;border-top:1px solid #D8DDDA;font-size:13px;line-height:1.55}
@page{size:297mm 210mm;margin:0}@media print{html,body{background:white}.page{margin:0}}
</style></head><body>${cover(content, first, mascotDataUri)}${decision(content, second)}${flywheel(content, third)}</body></html>`;
}

export function marketingProofViewer(content) {
  const filename = 'marketing-proof';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(content.product)} · 디자인 시안</title><style>*{box-sizing:border-box}body{margin:0;color:#1E2124;background:#F3F4F3;font-family:'Malgun Gothic',sans-serif;letter-spacing:0}header{background:white;border-bottom:1px solid #D8DDDA}header>div{max-width:1235px;margin:auto;padding:24px;display:flex;justify-content:space-between;align-items:center;gap:20px}h1{font-size:22px;margin:0;font-weight:750}header a{color:#2B5945;white-space:nowrap}main{max-width:1171px;padding:32px 24px 48px;margin:auto}figure{margin:0 0 36px}figcaption{display:flex;gap:14px;font-size:15px;margin-bottom:14px;color:#636363}figure img{display:block;width:100%;height:auto;background:white}a:focus-visible{outline:3px solid #2B5945;outline-offset:5px}@media(max-width:600px){header>div{padding:18px 16px}h1{font-size:18px}main{padding:24px 12px}figcaption{font-size:13px}figure{margin-bottom:24px}}</style></head><body><header><div><h1>${h(content.product)} · 디자인 시안</h1><a href="${filename}.pdf">PDF 보기</a></div></header><main>${content.pages.map(page => `<figure><figcaption><span>0${page.number}</span><span>${h(page.section)}</span></figcaption><a href="${filename}-page-0${page.number}.png"><img src="${filename}-page-0${page.number}.png" width="1123" height="794" alt="${h(page.title.join(' '))}"></a></figure>`).join('')}</main></body></html>`;
}
