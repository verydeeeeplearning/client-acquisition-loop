import { h } from '../../render.mjs';
import { validateMarketingProof } from '../html.mjs';

export { h };
export const lines = values => values.map(value => `<span class="line">${h(value)}</span>`).join('');
export const header = (content, page, variant) => `<header class="head"><span>${h(content.product)}</span><span>${h(variant)} · ${h(page.section)}</span></header>`;
export const footer = (content, page, variant) => `<footer class="foot"><span>${h(content.product)} · ${h(variant)} · 디자인 시안</span><span>${h(content.issued_on)}<b>${String(page.number).padStart(2, '0')} / 03</b></span></footer>`;

export function documentHtml({ content, font, mascotDataUri, variant, css, pages }) {
  validateMarketingProof(content);
  if (font?.family !== 'Pretendard' || !font.css) throw new Error('Expected the existing Pretendard font');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(mascotDataUri ?? '')) throw new Error('Expected the original R6 PNG');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(content.product)} · ${h(variant)}</title><style>${font.css}
*{box-sizing:border-box}html,body{margin:0;padding:0}body{background:#E9ECEA;color:#1E2124;font-family:Pretendard,sans-serif;letter-spacing:0;font-variant-numeric:normal;-webkit-print-color-adjust:exact;print-color-adjust:exact}h1,h2,h3,p,figure{margin:0}h1,h2,h3{font-weight:760}p{word-break:keep-all;overflow-wrap:break-word}.line{display:block}.page{position:relative;width:1123px;height:794px;background:white;overflow:hidden;margin:0 auto 24px;break-after:page}.page:last-child{break-after:auto}.head{position:absolute;top:32px;left:52px;right:52px;display:flex;align-items:center;justify-content:space-between;gap:20px;padding-bottom:15px;border-bottom:1px solid #D8DDDA;font-size:14px;line-height:20px;font-weight:600}.head>span:first-child{color:#2B5945}.head>span:last-child{color:#636363;font-size:12px;font-weight:500}.foot{position:absolute;left:52px;right:52px;bottom:22px;border-top:1px solid #D8DDDA;padding-top:12px;display:flex;align-items:center;justify-content:space-between;font-size:12px;line-height:17px;color:#636363}.foot b{color:#1E2124;font-size:13px;margin-left:24px}.boundary{font-size:14px;line-height:1.5;color:#636363}img{object-fit:contain}.page svg{font-family:Pretendard,sans-serif}
${css}
@page{size:297mm 210mm;margin:0}@media print{html,body{background:white}.page{margin:0}}
</style></head><body>${pages}</body></html>`;
}

export function requiredCopy(content) {
  return content.pages.map(page => {
    const copy = [content.product, ...page.title, page.summary, page.boundary];
    if (page.kind === 'cover') copy.push(...page.pillars.flatMap(item => [item.title, item.body]));
    if (page.kind === 'decision') copy.push(...page.states.flatMap(item => [item.actor, item.title, item.body]), ...page.inputs, ...page.results, page.takeaway);
    if (page.kind === 'flywheel') copy.push(page.targetlabel, page.highlighttitle, page.highlightbody, ...page.controls.flatMap(item => [item.title, item.body]));
    return copy;
  });
}
