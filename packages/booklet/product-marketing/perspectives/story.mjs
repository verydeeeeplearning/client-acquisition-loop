import { documentHtml, footer, h, lines } from './common.mjs';

const label = 'D · 운영의 하루';

function scene(content, page, image) {
  return `<img class="story-scene" data-backdrop src="${h(image)}" alt="">
    <header class="story-brand" data-block><strong>${h(content.product)}</strong><span>${String(page.number).padStart(2, '0')}<i></i>${h(page.phase)}</span></header>
    <p class="story-caption" data-block>${h(page.imageCaption)}</p>`;
}

function cover(content, page, { mascotDataUri, media }) {
  return `<section class="page story story-cover" data-kind="cover">
    ${scene(content, page, media.cafe)}
    <h1 class="story-title" data-block>${lines(page.title)}</h1>
    <p class="story-summary" data-block>${h(page.summary)}</p>
    <p class="story-takeaway" data-block>${h(page.takeaway)}</p>
    <figure class="story-mascot" data-block><img src="${h(mascotDataUri)}" width="178" height="178" alt=""></figure>
    <p class="story-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, label)}
  </section>`;
}

function workflow(content, page, { media }) {
  return `<section class="page story story-workflow" data-kind="workflow">
    ${scene(content, page, media.retail)}
    <h1 class="story-title" data-block>${lines(page.title)}</h1>
    <p class="story-summary" data-block>${h(page.summary)}</p>
    <div class="story-steps" data-block>${page.steps.map((step, index) => `<article><div class="story-step-label"><b>${String(index + 1).padStart(2, '0')}</b><span>${h(step.label)}</span></div><h2>${h(step.title)}</h2><p>${h(step.body)}</p></article>`).join('')}</div>
    <p class="story-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, label)}
  </section>`;
}

function improvement(content, page, { media }) {
  return `<section class="page story story-improvement" data-kind="improvement">
    ${scene(content, page, media.cafe)}
    <h1 class="story-title" data-block>${lines(page.title)}</h1>
    <p class="story-summary" data-block>${h(page.summary)}</p>
    <div class="story-panels" data-block>${page.panels.map(panel => `<article><span>${h(panel.label)}</span><h2>${h(panel.title)}</h2><p>${h(panel.body)}</p></article>`).join('')}</div>
    <p class="story-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, label)}
  </section>`;
}

const css = `
.story{color:#202923;background:#fff;letter-spacing:0}
.story .story-scene{position:absolute;left:0;top:0;width:1123px;height:360px;object-fit:cover;object-position:50% 64%}
.story-brand{position:absolute;left:0;right:0;top:0;height:83px;padding:20px 40px;display:flex;align-items:center;justify-content:space-between;background:#202923;color:white}
.story-brand strong{font-size:33px;line-height:42px;font-weight:760}
.story-brand>span{display:flex;align-items:center;gap:16px;font-size:17px;line-height:25px;font-weight:600}
.story-brand i{display:block;width:30px;height:1px;background:#b5c8ba}
.story-caption{position:absolute;right:24px;top:325px;padding:5px 9px;background:#fff;color:#3f4943;font-size:13px;line-height:18px}
.story-title{position:absolute;left:40px;right:40px;top:385px;font-size:36px;line-height:1.22;font-weight:760}
.story-summary{position:absolute;left:40px;right:40px;top:441px;font-size:18px;line-height:1.55;color:#48524c}
.story-boundary{position:absolute;left:40px;right:40px;top:686px;padding-top:11px;border-top:1px solid #cbd5ce;color:#536159;font-size:13px;line-height:1.5}
.story-cover .story-scene{height:384px;object-position:50% 62%}
.story-cover .story-caption{top:349px}
.story-cover .story-title{top:412px;right:275px;font-size:43px;line-height:1.18}
.story-cover .story-title .line:last-child{color:#267049}
.story-cover .story-summary{top:533px;right:260px;font-size:20px;line-height:1.55}
.story-takeaway{position:absolute;left:40px;top:637px;font-size:20px;line-height:29px;font-weight:650;color:#267049}
.story-mascot{position:absolute;right:43px;top:434px;width:178px;height:178px}
.story-mascot img{width:100%;height:100%;object-fit:contain}
.story-workflow .story-scene{object-position:50% 62%}
.story-steps{position:absolute;left:40px;right:40px;top:513px;display:grid;grid-template-columns:repeat(3,1fr);gap:30px}
.story-steps article{border-top:3px solid #267049;padding-top:12px}
.story-step-label{display:flex;align-items:center;gap:13px;color:#267049}
.story-step-label b{font-size:26px;line-height:29px;font-weight:600}
.story-step-label span{font-size:15px;line-height:22px;font-weight:650}
.story-steps h2{margin-top:10px;font-size:23px;line-height:30px;font-weight:700}
.story-steps p{margin-top:9px;font-size:16px;line-height:1.55;color:#48524c}
.story-improvement .story-scene{height:351px;object-position:50% 92%}
.story-improvement .story-caption{top:316px}
.story-improvement .story-title{top:378px}
.story-improvement .story-summary{top:434px}
.story-panels{position:absolute;left:0;right:0;top:511px;min-height:156px;padding:20px 40px 22px;display:grid;grid-template-columns:1fr 1fr;gap:60px;background:#e9f0eb}
.story-panels article+article{border-left:1px solid #b6c9bb;padding-left:30px;margin-left:-30px}
.story-panels span{color:#377047;font-size:14px;line-height:20px;font-weight:650}
.story-panels h2{margin-top:5px;font-size:24px;line-height:31px;font-weight:700}
.story-panels p{margin-top:8px;font-size:16px;line-height:1.55;color:#405146}
.story-improvement .story-boundary{top:682px}
`;

export function renderPerspective(content, assets) {
  const [first, second, third] = content.pages;
  return documentHtml({
    content, ...assets, label, css,
    pages: cover(content, first, assets) + workflow(content, second, assets) + improvement(content, third, assets),
  });
}
