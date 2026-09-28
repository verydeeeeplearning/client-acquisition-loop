import { renderPerspective as story } from './story.mjs';
import { renderPerspective as map } from './map.mjs';
import { renderPerspective as dialogue } from './dialogue.mjs';
import { h } from './common.mjs';

export const PERSPECTIVES = [
  { id: 'story', label: 'D · 운영의 하루', render: story },
  { id: 'map', label: 'E · 운영의 지도', render: map },
  { id: 'dialogue', label: 'F · 도입 전 대화', render: dialogue },
];
export const PAGE_LABELS = ['첫인상', '작동 방식', '운영 개선'];
export const perspectiveFilename = id => `perspective-${id}`;

export function perspectivesViewer(font, { previousHref } = {}) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>마이파이소 · 새로운 관점</title><style>${font.css}
*{box-sizing:border-box}body{margin:0;background:#F0F3F1;color:#1E2124;font-family:Pretendard,sans-serif;letter-spacing:0}a{color:#2B5945;text-underline-offset:4px}a:focus-visible{outline:3px solid #2B5945;outline-offset:5px}header{background:white;border-bottom:1px solid #CFD9D2}.top{max-width:1488px;margin:auto;padding:25px 24px;display:flex;justify-content:space-between;align-items:center;gap:20px}h1{margin:0;font-size:25px;font-weight:760}.top a{font-size:16px;white-space:nowrap}nav{max-width:1488px;margin:auto;display:flex;gap:26px;padding:0 24px 20px;font-size:15px}nav a{text-decoration:none}main{max-width:1488px;margin:auto;padding:30px 24px 52px}.downloads{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px;margin-bottom:36px}.downloads a{display:block;border-bottom:2px solid #2B5945;padding:16px 0;font-size:21px;font-weight:740;text-decoration:none}.downloads small{display:block;margin-top:7px;font-size:14px;font-weight:450;color:#636363}.group{margin-bottom:44px;scroll-margin-top:24px}.group h2{margin:0 0 18px;font-size:19px}.row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px}figure{margin:0;min-width:0}figcaption{font-size:14px;margin-bottom:10px;color:#636363}figure img{display:block;width:100%;height:auto;aspect-ratio:1123/794;border:1px solid #D8DDDA;background:white}.back{border-top:1px solid #D8DDDA;padding-top:22px;font-size:15px}@media(max-width:700px){.top{padding:20px 16px;align-items:flex-start}h1{font-size:20px;line-height:1.3}.top a{font-size:14px}nav{padding:0 16px 18px;gap:22px}main{padding:22px 12px}.downloads{gap:12px}.downloads a{font-size:15px;line-height:1.5}.downloads small{font-size:12px}.row{grid-template-columns:1fr;gap:22px}}
</style></head><body><header><div class="top"><h1>마이파이소 · 새로운 관점</h1><a href="marketing-perspectives.pdf">9쪽 비교 PDF</a></div><nav>${PAGE_LABELS.map((label, index) => `<a href="#page-${index + 1}">${h(label)}</a>`).join('')}</nav></header><main><div class="downloads">${PERSPECTIVES.map((item, index) => `<a href="${item.id}/${perspectiveFilename(item.id)}.pdf">${h(item.label)}<small>${h(['장면과 시간을 따라', '업무를 공간으로 펼쳐', '질문에서 답으로'][index])} · PDF 3쪽</small></a>`).join('')}</div>${PAGE_LABELS.map((label, index) => `<section class="group" id="page-${index + 1}"><h2>0${index + 1} · ${h(label)}</h2><div class="row">${PERSPECTIVES.map(item => `<figure><figcaption>${h(item.label)}</figcaption><a href="${item.id}/${perspectiveFilename(item.id)}-page-0${index + 1}.png"><img src="${item.id}/${perspectiveFilename(item.id)}-page-0${index + 1}.png" width="1123" height="794" alt="${h(item.label)} · ${h(label)}"></a></figure>`).join('')}</div></section>`).join('')}${previousHref ? `<div class="back"><a href="${h(previousHref)}">이전 A / B / C 비교</a></div>` : ''}</main></body></html>`;
}
