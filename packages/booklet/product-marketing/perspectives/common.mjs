import { h } from '../../render.mjs';

export { h };
export const lines = values => values.map(value => `<span class="line">${h(value)}</span>`).join('');
export const footer = (content, page, label) => `<footer class="foot"><span>${h(content.product)} · ${h(label)} · 관점 시안</span><span>${h(content.issued_on)}<b>${String(page.number).padStart(2, '0')} / 03</b></span></footer>`;

export function validatePerspective(content) {
  const text = value => typeof value === 'string' && value.trim();
  if (content?.schema !== 'cal.marketing-perspective/v1' || !['story', 'map', 'dialogue'].includes(content.id)) throw new Error('Expected a marketing perspective proof');
  if (!Array.isArray(content.pages) || content.pages.length !== 3) throw new Error('Expected three perspective pages');
  for (const [index, page] of content.pages.entries()) {
    if (page.number !== index + 1 || page.kind !== ['cover', 'workflow', 'improvement'][index]) throw new Error('Unexpected perspective page order');
    if (!Array.isArray(page.title) || !page.title.length || !page.title.every(text) || !text(page.summary) || !text(page.boundary)) throw new Error('Missing perspective copy or implementation boundary');
    if (page.screens?.length) throw new Error('Screens are excluded from perspective proofs');
  }
  return content;
}

export function pageCopy(content) {
  const ignored = new Set(['number', 'kind', 'source', 'features', 'feature_ids']);
  const strings = value => typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === 'object' ? Object.entries(value).filter(([key]) => !ignored.has(key)).flatMap(([, child]) => strings(child)) : [];
  return content.pages.map(page => [content.product, ...strings(page)]);
}

export function documentHtml({ content, font, mascotDataUri, label, css, pages }) {
  validatePerspective(content);
  if (font?.family !== 'Pretendard' || !font.css) throw new Error('Expected Pretendard');
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(mascotDataUri ?? '')) throw new Error('Expected the existing R6 PNG');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(content.product)} · ${h(label)}</title><style>${font.css}
*{box-sizing:border-box}html,body{margin:0;padding:0}body{background:#E9ECEA;color:#1E2124;font-family:Pretendard,sans-serif;letter-spacing:0;font-variant-numeric:normal;-webkit-print-color-adjust:exact;print-color-adjust:exact}h1,h2,h3,p,figure,blockquote{margin:0}h1,h2,h3{font-weight:760}.line{display:block}p{word-break:keep-all;overflow-wrap:break-word}.page{position:relative;width:1123px;height:794px;background:white;overflow:hidden;break-after:page;margin:0 auto 24px}.page:last-child{break-after:auto}.foot{position:absolute;left:40px;right:40px;bottom:22px;display:flex;justify-content:space-between;align-items:center;gap:20px;font-size:11px;line-height:17px;color:#636363}.foot b{font-size:12px;margin-left:24px}.boundary{font-size:14px;line-height:1.5}.page img{object-fit:contain}.page svg{font-family:Pretendard,sans-serif}
${css}
@page{size:297mm 210mm;margin:0}@media print{html,body{background:white}.page{margin:0}}
</style></head><body>${pages}</body></html>`;
}
