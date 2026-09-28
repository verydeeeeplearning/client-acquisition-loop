import { documentHtml, footer, h, lines } from './common.mjs';

const label = 'F · 도입 전 대화';
const masthead = (content, page) => `<header class="dialogue-masthead" data-block><span>${h(content.product)}</span><span>${h(page.section)}</span></header>`;
const exchanges = page => page.exchanges.map(item => `<section class="exchange"><h3>${h(item.question)}</h3><p>${h(item.answer)}</p></section>`).join('');

function cover(content, page, mascotDataUri) {
  return `<section class="page dialogue-cover" data-kind="cover">
    <header class="cover-brand" data-block><h1>${h(content.product)}</h1><span>${h(page.section)}</span></header>
    <div class="cover-question" data-block><span class="question-mark">${h(page.question_marker)}</span><h2>${lines(page.title)}</h2></div>
    <div class="cover-answer" data-block><span class="answer-mark">${h(page.answer_marker)}</span><h2>${lines(page.answer)}</h2><p>${h(page.summary)}</p></div>
    <figure class="cover-mascot" data-block><img src="${h(mascotDataUri)}" alt="" width="398" height="350"></figure>
    <p class="boundary cover-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, label)}
  </section>`;
}

function workflow(content, page) {
  return `<section class="page dialogue-workflow" data-kind="workflow">
    ${masthead(content, page)}
    <div class="workflow-question" data-block><span class="question-mark">${h(page.question_marker)}</span><h1>${lines(page.title)}</h1></div>
    <div class="workflow-answer" data-block><span class="answer-mark">${h(page.answer_marker)}</span><h2>${lines(page.answer)}</h2><p>${h(page.summary)}</p></div>
    <div class="workflow-exchanges" data-block>${exchanges(page)}</div>
    <p class="boundary workflow-boundary" data-block>${h(page.boundary)}</p>
    ${footer(content, page, label)}
  </section>`;
}

function improvement(content, page) {
  return `<section class="page dialogue-improvement" data-kind="improvement">
    ${masthead(content, page)}
    <div class="improvement-question" data-block><span class="question-mark">${h(page.question_marker)}</span><h1>${lines(page.title)}</h1></div>
    <div class="improvement-answer" data-block><span class="answer-mark">${h(page.answer_marker)}</span><h2>${lines(page.answer)}</h2><p>${h(page.summary)}</p></div>
    <div class="improvement-exchanges" data-block>${exchanges(page)}</div>
    <aside class="improvement-boundary" data-block><h3>${h(page.boundary_title)}</h3><p class="boundary">${h(page.boundary)}</p></aside>
    ${footer(content, page, label)}
  </section>`;
}

export function renderPerspective(content, { font, mascotDataUri }) {
  const [first, second, third] = content.pages;
  const css = `
.page{color:#202923}.question-mark,.answer-mark{font-size:30px;font-weight:800;line-height:1}.question-mark{color:#24563F}.answer-mark{color:#24563F}.boundary{font-size:14px;line-height:1.55;color:#526159}.cover-brand{position:absolute;top:30px;left:40px;right:40px;display:flex;align-items:baseline;justify-content:space-between}.cover-brand h1{font-size:72px;line-height:1.1;font-weight:830}.cover-brand>span{font-size:20px;font-weight:650;color:#24563F}.cover-question{position:absolute;left:0;right:0;top:139px;height:222px;padding:25px 40px 25px 112px;background:#F4DE65}.cover-question .question-mark{position:absolute;left:40px;top:34px;font-size:40px}.cover-question h2{font-size:54px;line-height:1.28;font-weight:790}.cover-answer{position:absolute;left:40px;top:397px;width:558px;padding-left:72px}.cover-answer .answer-mark{position:absolute;left:0;top:8px;font-size:40px}.cover-answer h2{font-size:42px;line-height:1.28;color:#24563F}.cover-answer p{margin-top:23px;font-size:19px;line-height:1.65;max-width:470px}.cover-mascot{position:absolute;left:681px;top:368px;width:398px;height:310px}.cover-mascot img{display:block;width:100%;height:100%;object-fit:contain}.cover-boundary{position:absolute;left:40px;right:40px;top:694px;padding-top:12px;border-top:1px solid #BBC6BE}.dialogue-masthead{position:absolute;left:40px;right:40px;top:29px;display:flex;justify-content:space-between;font-size:17px;line-height:24px}.dialogue-masthead>span:first-child{font-weight:800;color:#24563F}.dialogue-masthead>span:last-child{color:#526159}.workflow-question{position:absolute;left:40px;right:40px;top:88px;padding-left:72px}.workflow-question .question-mark{position:absolute;left:0;top:9px;font-size:40px}.workflow-question h1{font-size:52px;line-height:1.25}.workflow-answer{position:absolute;left:0;right:0;top:185px;height:161px;background:#24563F;color:#FFFFFF;padding:22px 40px 20px 112px}.workflow-answer .answer-mark{position:absolute;left:40px;top:29px;color:#F4DE65;font-size:40px}.workflow-answer h2{font-size:36px;line-height:1.27}.workflow-answer h2 .line{display:inline}.workflow-answer h2 .line+.line:before{content:' '}.workflow-answer p{margin-top:17px;font-size:19px;line-height:1.5;color:#E7F1EA}.workflow-exchanges{position:absolute;left:40px;right:40px;top:371px}.exchange{display:grid;grid-template-columns:328px 1fr;column-gap:35px;border-top:1px solid #BBC6BE;padding:18px 0 19px}.exchange h3{font-size:21px;line-height:1.5;font-weight:730}.exchange p{font-size:18px;line-height:1.6;color:#445249}.workflow-boundary{position:absolute;left:40px;right:40px;top:692px}.improvement-question{position:absolute;left:40px;top:83px;width:615px;padding-left:72px}.improvement-question .question-mark{position:absolute;left:0;top:9px;font-size:40px}.improvement-question h1{font-size:46px;line-height:1.25}.improvement-answer{position:absolute;top:233px;left:0;right:0;height:168px;background:#F4DE65;padding:21px 40px 22px 112px;display:grid;grid-template-columns:456px 1fr;column-gap:35px;align-items:center}.improvement-answer .answer-mark{position:absolute;left:40px;top:31px;font-size:40px}.improvement-answer h2{font-size:43px;line-height:1.25;font-weight:790}.improvement-answer p{font-size:19px;line-height:1.7;max-width:413px}.improvement-exchanges{position:absolute;left:40px;right:40px;top:426px}.improvement-exchanges .exchange{padding:17px 0 18px;grid-template-columns:330px 1fr;column-gap:33px}.improvement-exchanges .exchange h3{font-size:21px}.improvement-exchanges .exchange p{font-size:18px}.improvement-boundary{position:absolute;left:40px;right:40px;top:652px;border-left:5px solid #24563F;padding-left:18px}.improvement-boundary h3{font-size:17px;line-height:1.45;color:#24563F;margin-bottom:7px}.improvement-boundary .boundary{font-size:14px;line-height:1.55}.dialogue-improvement .foot,.dialogue-workflow .foot,.dialogue-cover .foot{color:#526159}
`;
  return documentHtml({ content, font, mascotDataUri, label, css, pages: cover(content, first, mascotDataUri) + workflow(content, second) + improvement(content, third) });
}
