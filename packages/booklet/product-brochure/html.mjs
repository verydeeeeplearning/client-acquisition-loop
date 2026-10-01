import { h } from '../render.mjs';

const order = ['cover', 'scope', 'flywheel', 'priorities', 'standards', 'workforce', 'resources', 'opportunities', 'control', 'start'];
const counts = { cover: { items: 3 }, scope: { items: 6 }, flywheel: { stages: 5 }, priorities: { signals: 3, stages: 3 }, standards: { stages: 4, rows: 2 }, workforce: { stages: 3 }, resources: { rows: 2 }, opportunities: { items: 4 }, control: { rows: 3, stages: 3 }, start: { stages: 3, items: 2 } };
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const lines = value => h(value).replaceAll('\n', '<br>');
const num = index => String(index + 1).padStart(2, '0');
const arrow = '<svg class="arrow" viewBox="0 0 32 24" width="32" height="24" aria-hidden="true"><path d="M2 12H29M20 3L29 12L20 21" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

export function validateProductBrochure(content) {
  if (!nonempty(content?.brand) || !nonempty(content?.subtitle) || !Array.isArray(content.pages) || content.pages.length !== 10) throw new Error('Expected a ten-page product brochure');
  for (const [index, page] of content.pages.entries()) {
    if (page.id !== order[index] || !['kicker', 'title', 'lead', 'detail_title'].every(key => nonempty(page[key])) || !Array.isArray(page.feature_ids)) throw new Error(`Incomplete brochure page ${index + 1}`);
    for (const [key, count] of Object.entries(counts[page.id])) {
      if (!Array.isArray(page[key]) || page[key].length !== count) throw new Error(`Expected ${count} ${key} on ${page.id}`);
      for (const item of page[key]) if (typeof item === 'string' ? !nonempty(item) : !nonempty(item?.label)) throw new Error(`Incomplete ${key} on ${page.id}`);
    }
    if (!Array.isArray(page.features) || !page.features.length || page.features.some(item => !nonempty(item.label) || !nonempty(item.body)) || !nonempty(page.outcome?.label) || !nonempty(page.outcome?.body)) throw new Error(`Missing product explanation on ${page.id}`);
    if (page.screens?.length) throw new Error('Screens are excluded from this brochure');
  }
  return content;
}

const mascot = (uri, size = 40) => `<img class="mascot" src="${h(uri)}" width="${size}" height="${size}" alt="마이파이소 R6 캐릭터">`;
const pair = item => `<h2>${lines(item.label)}</h2><p>${lines(item.body)}</p>`;
const intro = page => `<div class="intro" data-block><h1>${lines(page.title)}</h1><p class="lead">${lines(page.lead)}</p></div>`;
const bandTitle = page => `<p class="band-title">${h(page.diagram_title ?? page.detail_title)}</p>`;
const steps = (items, css = '') => `<div class="steps ${css}">${items.map((item, index) => `<article><div class="step-head"><span class="step-number">${num(index)}</span>${index < items.length - 1 ? arrow : ''}</div>${pair(item)}</article>`).join('')}</div>`;

function bottom(page, mark = '') {
  return `<section class="details" data-block><h2>${h(page.detail_title)}</h2><div class="feature-grid" style="--count:${page.features.length}">${page.features.map((item, index) => `<article class="feature-card"><span class="feature-mark">${num(index)}</span><h3>${h(item.label)}</h3><p>${h(item.body)}</p></article>`).join('')}</div></section>
    <section class="outcome" data-block><h2>${h(page.outcome.label)}</h2><p>${h(page.outcome.body)}</p><small>${h(page.caption ?? page.closing)}</small>${mark}</section>`;
}

function cover(content, page, uri) {
  return `<div class="cover-heading" data-block><p class="category">${h(content.subtitle)}</p><h1>${h(content.brand)}</h1><h2>${lines(page.title)}</h2></div><figure class="cover-art" data-block>${mascot(uri, 176)}</figure><p class="cover-lead lead" data-block>${lines(page.lead)}</p>
    <section class="mechanism cover-mechanism" data-block><h2>${h(page.promise)}</h2>${steps(page.items)}</section>${bottom(page)}`;
}

function scope(content, page, uri) {
  return `${intro(page)}<section class="mechanism scope-mechanism" data-block>${bandTitle(page)}<div class="scope-hub">${mascot(uri, 54)}<h2>${lines(page.hub)}</h2></div><div class="scope-grid">${page.items.map((item, index) => `<article><span class="hex-number">${num(index)}</span>${pair(item)}</article>`).join('')}</div></section>${bottom(page)}`;
}

// The station gaps interrupt one clockwise ring; dashed spokes feed the shared record.
function loop(page) {
  const cx = 353, cy = 180, radius = 152, halfW = 64, halfH = 34;
  const angles = page.stages.map((_, index) => -Math.PI / 2 + index * 2 * Math.PI / 5);
  const point = angle => [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
  const edge = (angle, direction) => {
    const center = point(angle);
    let low = 0, high = Math.PI / 3;
    for (let step = 0; step < 30; step++) {
      const mid = (low + high) / 2, candidate = point(angle + direction * mid);
      if (Math.abs(candidate[0] - center[0]) <= halfW && Math.abs(candidate[1] - center[1]) <= halfH) low = mid;
      else high = mid;
    }
    return point(angle + direction * high);
  };
  const arcs = angles.map((angle, index) => `<path d="M${edge(angle, 1).join(',')} A${radius},${radius} 0 0 1 ${edge(angles[(index + 1) % 5], -1).join(',')}" marker-end="url(#loop-tip)"/>`).join('');
  const spokes = angles.map(angle => {
    const ux = Math.cos(angle), uy = Math.sin(angle), outer = Math.min(halfW / Math.abs(ux), halfH / Math.abs(uy));
    return `<path class="spoke" d="M${cx + (radius - outer) * ux},${cy + (radius - outer) * uy} L${cx + 64 * ux},${cy + 64 * uy}" marker-end="url(#record-tip)"/>`;
  }).join('');
  return `<div class="loop"><svg viewBox="0 0 706 346" aria-hidden="true"><defs><marker id="loop-tip" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#C3D7C9" stroke="none"/></marker><marker id="record-tip" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#95B69F" stroke="none"/></marker></defs><g fill="none" stroke="#C3D7C9" stroke-width="1.8">${arcs}${spokes}</g></svg><div class="loop-hub"><strong>${h(page.hub.split('\n')[0])}</strong><small>${lines(page.hub.split('\n').slice(1).join('\n'))}</small></div>${page.stages.map((item, index) => { const [x, y] = point(angles[index]); return `<article class="loop-stage" style="left:${x - halfW}px;top:${y - halfH}px"><span>${num(index)}</span>${pair(item)}</article>`; }).join('')}</div>`;
}

function flywheel(content, page) {
  return `${intro(page)}<section class="mechanism flywheel-mechanism" data-block>${bandTitle(page)}${loop(page)}<aside class="loop-example"><strong>${h(page.example.label)}</strong><p>${h(page.example.body)}</p></aside></section>${bottom(page)}`;
}

function priorities(content, page) {
  return `${intro(page)}<section class="mechanism priority-mechanism" data-block>${bandTitle(page)}<div class="priority-columns"><div class="signals">${page.signals.map((signal, index) => `<p><span>${num(index)}</span>${h(signal)}</p>`).join('')}${arrow}</div><div class="priority-stages">${page.stages.map((item, index) => `<article><span>${num(index)}</span><div>${pair(item)}</div></article>`).join('')}</div></div><aside class="priority-example">${pair(page.example)}</aside></section>${bottom(page)}`;
}

function standards(content, page) {
  return `${intro(page)}<section class="mechanism standards-mechanism" data-block>${bandTitle(page)}${steps(page.stages, 'relay')}<div class="standard-rows">${page.rows.map(item => `<article>${pair(item)}</article>`).join('')}</div></section>${bottom(page)}`;
}

function workforce(content, page) {
  return `${intro(page)}<section class="mechanism workforce-mechanism" data-block>${bandTitle(page)}${steps(page.stages)}<aside class="records">${pair(page.records)}</aside></section>${bottom(page)}`;
}

function resources(content, page) {
  return `${intro(page)}<section class="mechanism resource-mechanism" data-block><div class="resource-lanes">${page.rows.map((row, index) => `<article><h2><span>${num(index)}</span>${h(row.label)}</h2><dl>${['inputs', 'process', 'result', 'decision'].map(key => `<div><dt>${h(content.labels[key])}</dt><dd>${h(row[key])}</dd></div>`).join('')}</dl></article>`).join('')}</div><aside class="formula"><strong>${h(page.formula.label)}</strong><p>${h(page.formula.body)}</p></aside></section>${bottom(page)}`;
}

function opportunities(content, page) {
  return `${intro(page)}<section class="mechanism opportunity-mechanism" data-block><div class="opportunity-grid">${page.items.map((item, index) => `<article><div class="opportunity-label"><span>${num(index)}</span><h2>${h(item.label)}</h2></div><h3>${h(item.situation)}</h3><p>${h(item.support)}</p><small><b>${h(content.labels.decision)}</b>${h(item.decision)}</small></article>`).join('')}</div></section>${bottom(page)}`;
}

function control(content, page) {
  return `${intro(page)}<section class="mechanism control-mechanism" data-block><div class="responsibilities">${page.rows.map((item, index) => `<article><span>${num(index)}</span>${pair(item)}</article>`).join('')}</div><div class="approval-flow">${page.stages.map((item, index) => `<article>${pair(item)}${index < 2 ? arrow : ''}</article>`).join('')}</div></section>${bottom(page)}`;
}

function start(content, page, uri) {
  return `${intro(page)}<section class="mechanism start-mechanism" data-block>${steps(page.stages)}<div class="support-rows">${page.items.map(item => `<article>${pair(item)}</article>`).join('')}</div></section>${bottom(page, `<div class="closing-mark">${mascot(uri, 58)}<strong>${h(content.brand)}</strong></div>`)}`;
}

const renderers = { cover, scope, flywheel, priorities, standards, workforce, resources, opportunities, control, start };

export function productBrochureHtml(content, { font, mascotDataUri }) {
  validateProductBrochure(content);
  if (font?.family !== 'Pretendard' || !font.css) throw new Error('Brochure requires Pretendard');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(mascotDataUri ?? '')) throw new Error('Brochure requires the original R6 PNG');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(content.brand)} · 제품 브로슈어</title><style>${font.css}\n${styles}</style></head><body>${content.pages.map((page, index) => `<section class="page ${page.id}"><header class="head"><div class="brand">${mascot(mascotDataUri)}<strong>${h(content.brand)}</strong></div><span>${h(page.kicker)}</span></header>${renderers[page.id](content, page, mascotDataUri)}<footer class="foot"><span>${h(content.subtitle)}</span><span>${num(index)} / 10</span></footer></section>`).join('')}</body></html>`;
}

export function productBrochureViewer(content) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(content.brand)} · 제품 브로슈어</title><style>*{box-sizing:border-box}body{margin:0;background:#EDF0ED;color:#1E2124;font-family:'Malgun Gothic',sans-serif;letter-spacing:0}header{background:white;border-bottom:1px solid #D8DDDA}header>div{max-width:842px;margin:auto;padding:22px 24px;display:flex;align-items:center;justify-content:space-between;gap:20px}h1{margin:0;font-size:22px}a{color:#2B5945}header a{white-space:nowrap}a:focus-visible{outline:3px solid #2B5945;outline-offset:4px}main{max-width:842px;margin:auto;padding:30px 24px}figure{margin:0 0 32px}figcaption{font-size:14px;margin-bottom:12px;line-height:1.6}img{display:block;width:100%;height:auto}@media(max-width:600px){header>div{padding:18px 16px}h1{font-size:18px}main{padding:20px 10px}figcaption{padding:0 6px}figure{margin-bottom:24px}}</style></head><body><header><div><h1>${h(content.brand)} · 제품 브로슈어</h1><a href="product-brochure.pdf">PDF 보기</a></div></header><main>${content.pages.map((page, index) => `<figure><figcaption>${num(index)} · ${h(page.kicker)}</figcaption><a href="product-brochure-page-${num(index)}.png"><img src="product-brochure-page-${num(index)}.png" alt="${h(page.title.replaceAll('\n', ' '))}" width="794" height="1123"></a></figure>`).join('')}</main></body></html>`;
}

const styles = `
:root{--ink:#202B25;--green:#2B5945;--green-2:#386E53;--muted:#56645B;--line:#D4DFD6;--paper:#FFFFFF;--tint:#ECF3EE;--orange:#C66B36}
*{box-sizing:border-box}html,body{margin:0;padding:0}body{background:#EDF0ED;color:var(--ink);font-family:Pretendard,sans-serif;letter-spacing:0;word-break:keep-all;overflow-wrap:break-word;-webkit-print-color-adjust:exact;print-color-adjust:exact}h1,h2,h3,p,figure,dl,dd{margin:0}h1,h2,h3{font-weight:760}h1,h2,p{white-space:pre-line}p{line-height:1.6}.page{position:relative;width:794px;height:1123px;margin:0 auto 24px;background:var(--paper);overflow:hidden;break-after:page}.page:last-child{break-after:auto}.mascot{display:block;object-fit:contain}.head{position:absolute;left:44px;right:44px;top:35px;height:56px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:flex-start}.brand{display:flex;align-items:center;gap:11px}.brand strong{font-size:24px;font-weight:800;color:var(--green)}.head>span{font-size:10px;color:var(--muted);line-height:40px;white-space:nowrap}.foot{position:absolute;left:44px;right:44px;top:1090px;display:flex;justify-content:space-between;font-size:10px;color:var(--muted);line-height:15px}.foot>span:last-child{font-weight:700}.intro{position:absolute;left:44px;right:44px;top:123px}.intro h1{font-size:35px;line-height:1.22}.lead{font-size:16.5px;line-height:1.55;color:var(--muted);margin-top:16px}.mechanism{position:absolute;left:0;right:0;top:340px;height:357px;padding:24px 44px;background:var(--green);color:white}.band-title{font-size:17px;line-height:1.4;font-weight:700;margin-bottom:20px}.mechanism h2{font-size:21px;line-height:1.35}.mechanism p{font-size:15px;line-height:1.55}.arrow{display:block;flex:none;width:32px;height:24px;color:inherit}.step-number{font-size:31px;line-height:1;font-weight:650;color:#BFD9C8}.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:23px}.steps article{min-width:0}.step-head{display:flex;justify-content:space-between;align-items:center;padding-bottom:16px;border-bottom:1px solid #8EB29A;margin-bottom:17px}.steps h2{font-size:22px}.steps p{margin-top:10px;font-size:15px;color:#E3EDE6}.details{position:absolute;left:44px;right:44px;top:728px}.details>h2{font-size:21px;line-height:1.35;margin-bottom:18px;color:var(--green)}.feature-grid{display:grid;grid-template-columns:repeat(var(--count),minmax(0,1fr));gap:15px}.feature-card{position:relative;border:1px solid var(--line);border-top:3px solid #91B79A;border-radius:6px;padding:16px 15px 17px;background:white}.feature-mark{display:block;color:var(--orange);font-size:12px;font-weight:700;margin-bottom:9px}.feature-card h3{font-size:18px;line-height:1.4}.feature-card p{margin-top:9px;font-size:15px;line-height:1.55;color:var(--muted)}.outcome{position:absolute;left:0;right:0;top:972px;padding:17px 44px 16px;background:#202E26;color:white}.outcome h2{font-size:21px;line-height:1.4;color:#FFFFFF}.outcome p{margin-top:7px;font-size:14px;line-height:1.5;color:#DDE9E0}.outcome small{display:block;font-size:11px;line-height:1.45;color:#AFC8B7;margin-top:8px}
.cover-heading{position:absolute;left:44px;top:122px;width:474px}.category{font-size:15px;font-weight:650;color:var(--green);margin-bottom:15px}.cover-heading h1{font-size:64px;line-height:1.12;font-weight:830}.cover-heading h2{font-size:33px;line-height:1.25;margin-top:21px}.cover-art{position:absolute;right:44px;top:148px;width:176px;height:176px}.cover-lead{position:absolute;left:44px;right:44px;top:337px;margin:0}.cover-mechanism{top:426px;height:266px}.cover-mechanism>h2{font-size:23px;margin-bottom:23px}.cover-mechanism .step-head{padding-bottom:12px;margin-bottom:13px}.cover-mechanism .steps h2{font-size:22px}.cover-mechanism .steps p{font-size:15px}
.scope-mechanism{background:var(--tint);color:var(--ink);height:367px;padding-top:20px}.scope-mechanism>.band-title{font-size:16px;color:var(--green);margin-bottom:13px}.scope-hub{display:flex;justify-content:center;align-items:center;gap:16px;padding-bottom:19px}.scope-hub h2{font-size:21px;color:var(--green)}.scope-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:17px 22px;padding-top:17px;border-top:1px solid #B8CFBE}.scope-grid article{position:relative;padding-left:37px;min-height:79px}.scope-grid .hex-number{position:absolute;left:0;top:0;width:28px;height:32px;display:flex;justify-content:center;align-items:center;background:var(--green);color:white;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%);font-size:11px;font-weight:700}.scope-grid h2{font-size:19px}.scope-grid p{font-size:13px;color:var(--muted);margin-top:8px;line-height:1.5}
.flywheel-mechanism{height:445px;padding-top:19px}.flywheel-mechanism .band-title{margin-bottom:9px}.loop{position:relative;width:706px;height:346px}.loop>svg{position:absolute;inset:0;width:706px;height:346px}.spoke{stroke:#95B69F;stroke-width:1;stroke-dasharray:4 5}.loop-hub{position:absolute;left:291px;top:111px;width:124px;height:124px;border-radius:50%;border:1px solid #A5C6B0;background:#386E53;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:10px;text-align:center}.loop-hub strong{font-size:22px;line-height:1.2}.loop-hub small{font-size:13px;color:#DCE9E0;line-height:1.5}.loop-stage{position:absolute;width:154px;min-height:68px;text-align:center;padding:2px 4px;background:var(--green)}.loop-stage>span{font-size:11px;color:#B9D2C1}.loop-stage h2{font-size:23px;line-height:1.2;margin-top:2px}.loop-stage p{font-size:13px;line-height:1.4;margin-top:6px;color:#E0EBE4}.loop-example{display:flex;gap:20px;align-items:flex-start;border-top:1px solid #8EB29A;padding-top:10px;margin-top:2px}.loop-example strong{font-size:13px;white-space:nowrap;line-height:1.5}.loop-example p{font-size:13px;line-height:1.5;color:#E0EBE4}.flywheel .details{top:808px}.flywheel .details>h2{font-size:19px;margin-bottom:12px}.flywheel .feature-card{padding:11px 13px 12px}.flywheel .feature-mark{display:none}.flywheel .feature-card h3{font-size:17px}.flywheel .feature-card p{font-size:13px;margin-top:6px;line-height:1.5}
.priority-columns{display:grid;grid-template-columns:208px 1fr;gap:56px}.signals{position:relative;padding-right:35px}.signals p{padding:14px 0;border-top:1px solid #7EA58A;font-size:17px;display:flex;gap:14px}.signals p>span{font-size:11px;color:#BFD9C8;line-height:26px}.signals .arrow{position:absolute;right:0;top:68px}.priority-stages article{display:flex;gap:15px;margin-bottom:16px}.priority-stages article>span{font-size:12px;color:#BFD9C8;line-height:26px}.priority-stages h2{font-size:20px}.priority-stages p{font-size:14px;line-height:1.5;margin-top:5px;color:#E0EBE4}.priority-example{border-top:1px solid #7EA58A;padding-top:12px;margin-top:11px;display:grid;grid-template-columns:235px 1fr;gap:20px}.priority-example h2{font-size:17px;line-height:1.5}.priority-example p{font-size:14px;color:#E0EBE4}
.standards-mechanism{padding-top:22px}.relay{grid-template-columns:repeat(4,1fr);gap:18px}.relay .step-number{font-size:25px}.relay .arrow{width:25px}.relay .step-head{padding-bottom:13px;margin-bottom:14px}.relay h2{font-size:18px;line-height:1.45}.relay p{font-size:13px;line-height:1.6}.standard-rows{display:grid;grid-template-columns:1fr 1fr;gap:30px;border-top:1px solid #8EB29A;padding-top:16px;margin-top:25px}.standard-rows h2{font-size:16px}.standard-rows p{font-size:13px;line-height:1.5;margin-top:7px;color:#E0EBE4}
.workforce-mechanism{background:var(--tint);color:var(--ink)}.workforce-mechanism .band-title{color:var(--green)}.workforce-mechanism .step-number{color:var(--green)}.workforce-mechanism .step-head{border-color:#B5CDBC}.workforce-mechanism .steps h2{color:var(--green);font-size:24px}.workforce-mechanism .steps p{color:var(--muted);font-size:16px;line-height:1.6}.records{margin-top:26px;border-top:2px solid #B5CDBC;padding-top:17px;display:grid;grid-template-columns:216px 1fr;gap:25px}.records h2{font-size:18px;color:var(--green)}.records p{font-size:15px;line-height:1.55;color:var(--muted)}
.resource-mechanism{background:var(--tint);color:var(--ink);padding-top:21px}.resource-lanes{display:grid;grid-template-columns:1fr 1fr;gap:32px}.resource-lanes article+article{border-left:1px solid #B5CDBC;padding-left:25px}.resource-lanes h2{font-size:24px;color:var(--green);display:flex;align-items:center;gap:14px;margin-bottom:15px}.resource-lanes h2>span{font-size:12px;color:var(--orange)}.resource-lanes dl>div{display:grid;grid-template-columns:66px 1fr;gap:10px;padding:8px 0;border-top:1px solid #CBDCCF;line-height:1.5;font-size:13px}.resource-lanes dt{font-weight:700;color:var(--green)}.resource-lanes dd{color:var(--muted)}.formula{margin-top:17px;padding-top:13px;border-top:2px solid #B5CDBC;display:flex;gap:21px;align-items:flex-start}.formula strong{font-size:13px;color:var(--green);white-space:nowrap;line-height:1.5}.formula p{font-size:13px;color:var(--muted);line-height:1.5}
.opportunity-mechanism{height:388px;padding-top:21px;background:#ECF3EE}.opportunity-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.opportunity-grid>article{border:1px solid #C1D6C7;border-radius:6px;background:white;padding:15px 18px;min-height:165px;color:var(--ink)}.opportunity-label{display:flex;align-items:center;gap:11px}.opportunity-label>span{font-size:11px;color:var(--orange);font-weight:700}.opportunity-label h2{font-size:20px;color:var(--green)}.opportunity-grid h3{font-size:16px;line-height:1.4;margin-top:10px}.opportunity-grid p{font-size:13px;line-height:1.5;color:var(--muted);margin-top:8px}.opportunity-grid small{display:block;font-size:12px;line-height:1.5;margin-top:9px}.opportunity-grid small b{font-size:10px;color:var(--green);margin-right:8px}.opportunities .details{top:755px}.opportunities .details>h2{font-size:20px}.opportunities .feature-mark{display:none}
.control-mechanism{background:var(--green);padding-top:25px}.responsibilities{display:grid;grid-template-columns:repeat(3,1fr);gap:23px}.responsibilities article>span{font-size:13px;font-weight:700;color:#C3D7C9;display:block;margin-bottom:16px}.responsibilities h2{font-size:19px;line-height:1.4}.responsibilities p{font-size:14px;color:#E0EBE4;margin-top:10px;line-height:1.6}.approval-flow{margin-top:28px;padding-top:21px;border-top:1px solid #8EB29A;display:grid;grid-template-columns:repeat(3,1fr);gap:28px}.approval-flow article{position:relative;padding-right:32px}.approval-flow h2{font-size:18px}.approval-flow p{font-size:13px;margin-top:8px;color:#E0EBE4}.approval-flow .arrow{position:absolute;right:0;top:0;width:26px}
.start-mechanism{background:var(--tint);color:var(--ink);height:385px;padding-top:26px}.start-mechanism .step-number{color:var(--green)}.start-mechanism .step-head{border-color:#B5CDBC}.start-mechanism .steps h2{color:var(--green)}.start-mechanism .steps p{color:var(--muted)}.support-rows{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:26px;padding-top:18px;border-top:1px solid #B5CDBC}.support-rows h2{font-size:17px;color:var(--green)}.support-rows p{font-size:13px;line-height:1.5;margin-top:8px;color:var(--muted)}.start .details{top:751px}.start .feature-card{padding:13px 13px 15px}.start .feature-mark{display:none}.start .feature-card h3{font-size:17px}.start .feature-card p{font-size:14px}.start .outcome{top:977px;padding-right:165px}.start .outcome small{display:none}.closing-mark{position:absolute;right:44px;top:993px;display:flex;flex-direction:column;align-items:center;gap:7px;color:white}.closing-mark strong{font-size:14px;line-height:1.2}
.outcome{padding-top:13px;padding-bottom:10px}.loop-hub{top:118px}.loop-stage{width:128px}.closing-mark{top:16px}
@page{size:210mm 297mm;margin:0}@media print{html,body{background:white}.page{margin:0}}
`;
