import { documentHtml, footer, h, lines } from './common.mjs';

const label = 'E · 운영의 지도';

const css = `
.map-page{color:#1E2124}
.map-brand{position:absolute;left:40px;top:28px;height:52px;display:flex;align-items:center;gap:13px;font-size:27px;font-weight:760;color:#2B5945}
.map-brand img{width:43px;height:52px;object-fit:contain}
.map-section{position:absolute;right:40px;top:45px;font-size:14px;line-height:20px;color:#636363}
.map-title{position:absolute;left:40px;top:108px;font-size:43px;line-height:1.16;font-weight:760;letter-spacing:0}
.map-summary{position:absolute;left:40px;top:219px;width:685px;font-size:18px;line-height:1.55}
.map-boundary{position:absolute;left:40px;right:40px;top:677px;font-size:14px;line-height:1.5;color:#636363}
.map-cover .masthead{position:absolute;inset:0 0 auto;height:228px;background:#2B5945}
.map-cover .map-brand,.map-cover .map-section,.map-cover .map-title,.map-cover .map-summary{color:#fff}
.map-cover .map-title{top:109px;font-size:43px}
.map-cover .map-summary{top:115px;left:675px;width:405px;font-size:18px;line-height:1.6;color:#F2F7F3}
.map-art{position:absolute;left:226px;top:235px;width:687px;height:405px;object-fit:contain}
.area{position:absolute;width:183px}
.area-0{left:40px;top:497px}.area-1{left:40px;top:308px}.area-2{left:930px;top:308px}.area-3{left:930px;top:497px}
.area-code{display:block;width:24px;border-top:3px solid #2B5945;padding-top:7px;font-size:13px;font-weight:760;color:#2B5945;line-height:18px;margin-bottom:4px}
.area h2{font-size:24px;line-height:32px;font-weight:760}
.area p{font-size:15px;line-height:23px;margin-top:5px}
.area .area-question{color:#636363;font-size:14px;margin-top:2px}
.map-caption{position:absolute;left:295px;top:643px;width:540px;text-align:center;font-size:13px;line-height:19px;color:#636363}
.map-inset{position:absolute;left:817px;top:98px;width:258px;height:158px;object-fit:contain}
.map-inset-caption{position:absolute;left:817px;top:260px;width:258px;text-align:center;font-size:13px;line-height:19px;color:#636363}
.work-route{position:absolute;left:40px;top:302px;width:1043px;height:333px}
.work-route>svg{position:absolute;inset:0;width:1043px;height:333px}
.work-stop{position:absolute;width:233px}
.work-stop:nth-of-type(1){left:0;top:0}.work-stop:nth-of-type(2){left:270px;top:189px}.work-stop:nth-of-type(3){left:540px;top:0}.work-stop:nth-of-type(4){left:810px;top:189px}
.work-stop .actor{font-size:14px;line-height:20px;color:#636363;margin-bottom:6px}
.work-stop h2{font-size:24px;line-height:31px;font-weight:760;margin-bottom:10px}
.work-stop p:not(.actor){font-size:15px;line-height:24px}
.work-stop.focus h2{color:#2B5945}
.map-takeaway{position:absolute;left:40px;top:638px;font-size:19px;line-height:27px;font-weight:660;color:#2B5945}
.current-records{position:absolute;left:40px;top:310px;width:650px;height:132px;border-top:2px solid #2B5945;border-bottom:1px solid #D8DDDA;padding-top:13px}
.current-label{font-size:14px;line-height:20px;color:#2B5945;font-weight:660;margin-bottom:15px}
.record-row{display:grid;grid-template-columns:1fr 1fr;gap:24px}
.record-row h2{font-size:23px;line-height:29px;margin-bottom:6px}
.record-row p{font-size:15px;line-height:23px}
.map-example{position:absolute;left:755px;top:310px;width:328px;border-left:3px solid #ADB94D;padding-left:20px}
.map-example h2{font-size:25px;line-height:31px;margin-bottom:10px;white-space:pre-line}
.map-example p{font-size:15px;line-height:23px}
.future-route{position:absolute;left:40px;top:465px;width:1043px;height:170px}
.future-label{font-size:14px;line-height:20px;color:#636363;font-weight:660}
.future-route>svg{position:absolute;left:0;top:30px;width:1043px;height:124px}
.future-stop{position:absolute;top:43px;width:310px}
.future-stop:nth-of-type(1){left:0}.future-stop:nth-of-type(2){left:365px}.future-stop:nth-of-type(3){left:730px}
.future-stop h2{font-size:24px;line-height:31px;margin-bottom:6px}
.future-stop p{font-size:15px;line-height:22px;color:#636363}
.future-link{position:absolute;left:0;right:0;top:144px;font-size:14px;line-height:20px;color:#636363}
.map-control{position:absolute;left:40px;top:643px;font-size:18px;line-height:26px;color:#2B5945;font-weight:660}
`;

const brand = (content, page, mascotDataUri) => `<div class="map-brand" data-block><img src="${mascotDataUri}" alt=""><span>${h(content.product)}</span></div><p class="map-section" data-block>${h(page.section)}</p>`;
const heading = page => `<h1 class="map-title" data-block>${lines(page.title)}</h1><p class="map-summary" data-block>${h(page.summary)}</p>`;
const scope = page => `<p class="map-boundary" data-block>${h(page.boundary)}</p>`;
const inset = (page, map) => `<img class="map-inset" data-block src="${map}" alt="${h(page.mapCaption)}"><p class="map-inset-caption" data-block>${h(page.mapCaption)}</p>`;

function currentRoute(page) {
  const centers = [24, 294, 564, 834];
  return `<div class="work-route" data-block>
    <svg role="img" aria-labelledby="map-work-title map-work-desc" viewBox="0 0 1043 333">
      <title id="map-work-title">${h(page.section)}</title><desc id="map-work-desc">${h(page.summary)}</desc>
      <defs><marker id="map-work-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8Z" fill="#2B5945"/></marker></defs>
      ${centers.slice(0, -1).map((x, i) => `<path d="M${x + 25} 150 H${centers[i + 1] - 32}" fill="none" stroke="#2B5945" stroke-width="2" marker-end="url(#map-work-arrow)"/>`).join('')}
      ${page.route.map((step, i) => `<circle cx="${centers[i]}" cy="150" r="22" fill="${i === 2 ? '#2B5945' : '#FFFFFF'}" stroke="#2B5945" stroke-width="2"/><text x="${centers[i]}" y="156" text-anchor="middle" font-size="16" font-weight="700" fill="${i === 2 ? '#FFFFFF' : '#2B5945'}">${h(step.code)}</text>`).join('')}
    </svg>
    ${page.route.map((step, i) => `<div class="work-stop${i === 2 ? ' focus' : ''}"><p class="actor">${h(step.actor)}</p><h2>${h(step.title)}</h2><p>${h(step.body)}</p><p>${h(step.detail)}</p></div>`).join('')}
  </div>`;
}

function futureRoute(page) {
  return `<div class="future-route" data-block><p class="future-label">${h(page.targetLabel)}</p>
    <svg role="img" aria-labelledby="map-future-title map-future-desc" viewBox="0 0 1043 124">
      <title id="map-future-title">${h(page.targetLabel)}</title><desc id="map-future-desc">${h(page.linkLabel)}</desc>
      <defs><marker id="map-future-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 8 4 0 8Z" fill="#636363"/></marker></defs>
      <path d="M40 90 H350" fill="none" stroke="#636363" stroke-width="1.5" stroke-dasharray="6 5" marker-end="url(#map-future-arrow)"/><path d="M405 90 H715" fill="none" stroke="#636363" stroke-width="1.5" stroke-dasharray="6 5" marker-end="url(#map-future-arrow)"/>
      ${page.route.map((step, i) => `<rect x="${i * 365}" y="77" width="33" height="26" fill="#FFFFFF" stroke="#636363" stroke-width="1.2"/><text x="${i * 365 + 16.5}" y="95" text-anchor="middle" font-size="14" font-weight="660" fill="#636363">${h(step.code)}</text>`).join('')}
    </svg>
    ${page.route.map(step => `<div class="future-stop"><h2>${h(step.title)}</h2><p>${h(step.status)}</p></div>`).join('')}
    <p class="future-link">${h(page.linkLabel)}</p>
  </div>`;
}

export function renderPerspective(content, { font, mascotDataUri, media }) {
  if (!media?.map) throw new Error('Map perspective requires the conceptual map image');
  const [cover, workflow, improvement] = content.pages;
  const pages = [
    `<section class="page map-page map-cover" data-kind="cover"><div class="masthead" aria-hidden="true"></div>${brand(content, cover, mascotDataUri)}${heading(cover)}
      <img class="map-art" data-block src="${media.map}" alt="${h(cover.mapCaption)}">
      ${cover.areas.map((area, index) => `<div class="area area-${index}" data-block><span class="area-code">${h(area.code)}</span><h2>${h(area.title)}</h2><p>${h(area.body)}</p><p class="area-question">${h(area.detail)}</p></div>`).join('')}
      <p class="map-caption" data-block>${h(cover.mapCaption)}</p>${scope(cover)}${footer(content, cover, label)}</section>`,
    `<section class="page map-page map-workflow" data-kind="workflow">${brand(content, workflow, mascotDataUri)}${heading(workflow)}${inset(workflow, media.map)}${currentRoute(workflow)}<p class="map-takeaway" data-block>${h(workflow.takeaway)}</p>${scope(workflow)}${footer(content, workflow, label)}</section>`,
    `<section class="page map-page map-improvement" data-kind="improvement">${brand(content, improvement, mascotDataUri)}${heading(improvement)}${inset(improvement, media.map)}
      <div class="current-records" data-block><p class="current-label">${h(improvement.currentLabel)}</p><div class="record-row">${improvement.records.map(record => `<div><h2>${h(record.title)}</h2><p>${h(record.body)}</p></div>`).join('')}</div></div>
      <div class="map-example" data-block><h2>${h(improvement.exampleTitle)}</h2><p>${h(improvement.exampleBody)}</p></div>
      ${futureRoute(improvement)}<p class="map-control" data-block>${h(improvement.control)}</p>${scope(improvement)}${footer(content, improvement, label)}</section>`
  ].join('');
  return documentHtml({ content, font, mascotDataUri, label, css, pages });
}
