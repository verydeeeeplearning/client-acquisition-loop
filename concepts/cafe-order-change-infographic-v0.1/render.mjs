import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '../../output/pdf/cafe-order-change-infographic-v0.1');
const data = JSON.parse(await fs.readFile(path.join(here, 'content_ir.json'), 'utf8'));
const h = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const lines = value => value.map(h).join('<br>');

async function embeddedFonts() {
  const root = path.dirname(require.resolve('@fontsource/noto-sans-kr/package.json'));
  const blocks = [];
  for (const weight of [400, 700, 900]) {
    let css = await fs.readFile(path.join(root, `${weight}.css`), 'utf8');
    for (const match of [...css.matchAll(/url\(([^)]+)\)/g)]) {
      const relative = match[1].replace(/["']/g, '');
      const bytes = await fs.readFile(path.resolve(root, relative));
      css = css.replace(match[0], `url(data:font/woff2;base64,${bytes.toString('base64')})`);
    }
    blocks.push(css);
  }
  return blocks.join('\n');
}

const pageFoot = (page, light = false) => `<footer class="page-foot ${light ? 'light' : ''}"><span>${h(page.footer)}</span><span>${String(page.number).padStart(2, '0')} / 04</span></footer>`;
const pageTop = (page, light = false) => `<div class="page-top ${light ? 'light' : ''}"><span class="wordmark"><span class="logo-mark"></span>StoreManager</span><span>${h(page.kicker)}</span></div>`;

function cover(page) {
  return `<section class="page cover" data-page="1">${pageTop(page, true)}
    <div class="cover-heading"><div class="edition">고객 요청 관리 · 시각 시안 01</div><h1>${h(page.headline[0])}<br><em>${h(page.headline[1])}</em></h1><p>${h(page.support)}</p></div>
    <div class="receipt-scene" aria-label="처음 20잔에서 24잔으로 변경되어 확인을 기다리는 가상 주문 예시">
      <div class="scene-orbit"></div>
      <div class="receipt receipt-first"><span class="receipt-pin"></span><span class="receipt-kicker">단체 주문</span><strong>${h(page.first_quantity)}</strong><span class="receipt-rule"></span><span class="receipt-note">접수된 내용</span></div>
      <div class="receipt receipt-changed"><span class="receipt-pin"></span><span class="receipt-kicker">변경 요청</span><strong>${h(page.changed_quantity)}</strong><span class="receipt-rule"></span><span class="receipt-note">고객이 다시 알려준 내용</span></div>
      <div class="scene-check"><span class="question-icon">?</span><span>${h(page.open_state)}</span></div>
      <svg class="scene-arrow" viewBox="0 0 240 170" aria-hidden="true"><path d="M15 42 C80 -10 180 8 203 105" fill="none" stroke="#F6C277" stroke-width="9" stroke-linecap="round"/><path d="m174 93 31 18 10-34" fill="none" stroke="#F6C277" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </div>${pageFoot(page, true)}</section>`;
}

function pain(page) {
  return `<section class="page pain" data-page="2">${pageTop(page)}
    <div class="content-heading"><div class="section-index">01 / 문제 상황</div><h1>${lines(page.headline)}</h1><p>${h(page.support)}</p></div>
    <div class="conflict-scene">
      <div class="speech speech-customer"><span class="source-label"><i></i>${h(page.customer_label)}</span><strong>${h(page.customer_message)}</strong><span class="speech-tail"></span></div>
      <div class="speech speech-memo"><span class="source-label"><i></i>${h(page.memo_label)}</span><strong>${h(page.memo_message)}</strong></div>
      <div class="mismatch"><span>${h(page.customer_message.match(/\d+/)?.[0] ?? '24')}</span><b>≠</b><span>${h(page.memo_message.match(/\d+/)?.[0] ?? '20')}</span></div>
      <div class="prep"><div class="prep-icon"><span></span><span></span></div><div><small>${h(page.prep_label)}</small><strong>${h(page.prep_message)}</strong></div></div>
    </div>
    <div class="pain-takeaway"><span class="takeaway-label">${h(page.takeaway)}</span><div class="takeaway-items">${page.checks.map((item, i) => `<span><b>0${i + 1}</b>${h(item)}</span>`).join('')}</div></div>${pageFoot(page)}</section>`;
}

function solution(page) {
  return `<section class="page solution" data-page="3">${pageTop(page)}
    <div class="content-heading"><div class="section-index">02 / 적용 흐름</div><h1>${lines(page.headline)}</h1><p>${h(page.support)}</p></div>
    <div class="flow-label">요청 처리 흐름</div><div class="workflow">${page.steps.map((step, i) => `<div class="flow-step"><span class="flow-number">0${i + 1}</span><strong>${h(step.label)}</strong><small>${h(step.detail)}</small></div>`).join('')}</div>
    <div class="case-ticket"><div class="ticket-side"><span>요청 기록</span><strong>01</strong></div><div class="ticket-content"><div class="ticket-head"><span class="ticket-symbol">✦</span><strong>${h(page.ticket_label)}</strong><span class="ticket-status">확인 중</span></div>${page.ticket_fields.map(field => `<div class="ticket-row"><span>${h(field.label)}</span><strong>${h(field.value)}</strong></div>`).join('')}</div></div>
    <div class="scope-note"><span class="scope-icon">i</span><span>${h(page.scope)}</span></div>${pageFoot(page)}</section>`;
}

function closing(page) {
  return `<section class="page closing" data-page="4">${pageTop(page, true)}
    <div class="content-heading"><div class="section-index">03 / 사장님의 확인</div><h1>${lines(page.headline)}</h1><p>${h(page.support)}</p></div>
    <div class="owner-list">${page.checks.map(check => `<div class="owner-item"><span class="owner-number">${h(check.number)}</span><div><strong>${h(check.title)}</strong><small>${h(check.detail)}</small></div><span class="owner-tick">✓</span></div>`).join('')}</div>
    <div class="closing-action"><div class="action-disc"><span class="action-cup" aria-hidden="true"></span></div><div><strong>${h(page.cta)}</strong><p>${h(page.cta_support)}</p></div><span class="action-arrow">↗</span></div>${pageFoot(page, true)}</section>`;
}

const style = `
  *{box-sizing:border-box}html,body{margin:0;padding:0}body{background:#dedbd4;color:#173038;font-family:'Noto Sans KR',sans-serif}
  .page{position:relative;width:1080px;height:1440px;overflow:hidden;padding:66px 70px;page-break-after:always;break-after:page}
  .page:last-child{page-break-after:auto;break-after:auto}.page-top{height:58px;display:flex;justify-content:space-between;align-items:flex-start;font-size:18px;font-weight:700;color:#446069}
  .page-top.light{color:#ebeee9}.wordmark{display:inline-flex;align-items:center;gap:12px;font-size:25px;letter-spacing:-1.2px;color:inherit}.logo-mark{width:28px;height:28px;border:5px solid currentColor;border-radius:7px;display:inline-block;transform:rotate(-7deg);position:relative}.logo-mark:after{content:'';position:absolute;width:10px;height:10px;background:#ec6a4f;border-radius:50%;right:-7px;top:-8px}
  .page-foot{position:absolute;left:70px;right:70px;bottom:52px;display:flex;justify-content:space-between;gap:24px;border-top:1px solid #bdcbc8;padding-top:15px;color:#506b70;font-size:17px;font-weight:400}.page-foot.light{border-color:#547077;color:#bfcdca}
  h1,p{margin:0}h1{letter-spacing:-4px}.cover{background:#173038;color:#f7f2e9}.cover:before{content:'';position:absolute;width:740px;height:740px;background:#204650;border-radius:50%;right:-340px;top:310px}.cover:after{content:'';position:absolute;width:480px;height:480px;border:2px solid #35565e;border-radius:50%;left:-310px;bottom:-150px}
  .cover-heading{position:relative;z-index:2;margin-top:78px}.edition{display:inline-block;border:1px solid #7d9697;border-radius:30px;padding:10px 20px;font-size:19px;letter-spacing:.2px;color:#e4eeee}.cover h1{font-size:69px;line-height:1.25;font-weight:900;margin-top:35px;white-space:nowrap}.cover h1 em{font-style:normal;color:#ff9074}.cover-heading p{font-size:25px;color:#d0dfdc;margin-top:31px;max-width:800px;line-height:1.5}
  .receipt-scene{position:relative;z-index:1;margin-top:78px;height:560px}.scene-orbit{position:absolute;left:90px;top:40px;width:760px;height:390px;border:2px dashed #42636c;border-radius:50%;transform:rotate(-12deg)}.receipt{position:absolute;width:370px;height:350px;background:#fff9ea;color:#173038;border-radius:22px;box-shadow:15px 22px 0 #0f2429,0 20px 40px #0a2128;padding:44px 40px;display:flex;flex-direction:column}.receipt-first{left:116px;top:95px;transform:rotate(-10deg)}.receipt-changed{left:440px;top:138px;transform:rotate(7deg);background:#fce0ca;z-index:2}.receipt-pin{width:15px;height:15px;border-radius:50%;background:#173038;position:absolute;top:18px;left:50%}.receipt-kicker{font-size:21px;font-weight:700;border-bottom:2px solid #d2d8d1;padding-bottom:13px}.receipt strong{font-size:64px;letter-spacing:-4px;line-height:1.15;margin-top:38px}.receipt-changed strong{color:#ca4d35}.receipt-rule{height:2px;background:#d2d8d1;margin-top:28px}.receipt-note{font-size:19px;color:#52666c;margin-top:20px}.scene-check{position:absolute;left:362px;top:415px;z-index:3;background:#f7f2e9;color:#173038;border-radius:60px;display:flex;align-items:center;gap:16px;padding:12px 23px 12px 12px;font-size:24px;font-weight:900;box-shadow:0 13px 25px #0b2026}.question-icon{display:grid;place-items:center;width:55px;height:55px;border-radius:50%;background:#ec6a4f;color:#fff;font-size:36px}.scene-arrow{position:absolute;left:410px;top:25px;width:230px;height:170px;z-index:4}
  .pain{background:#f7f2e9}.content-heading{margin-top:74px}.section-index{font-size:21px;font-weight:900;letter-spacing:.4px;color:#df6549;margin-bottom:24px}.content-heading h1{font-size:70px;line-height:1.23;font-weight:900}.content-heading p{font-size:24px;line-height:1.52;color:#4b646a;margin-top:24px;max-width:920px}.conflict-scene{position:relative;height:690px;margin-top:36px}.speech{position:absolute;background:#fff;border:2px solid #173038;border-radius:28px;padding:29px 33px;box-shadow:10px 13px 0 #d6d8d0}.speech-customer{left:20px;top:20px;width:555px;height:185px}.speech-memo{right:12px;top:200px;width:360px;height:207px;background:#fff3e0;transform:rotate(4deg)}.source-label{display:flex;align-items:center;gap:10px;font-size:20px;color:#47666c;font-weight:700}.source-label i{display:inline-block;width:15px;height:15px;border-radius:50%;background:#187a80}.speech-memo .source-label i{background:#ec6a4f}.speech strong{display:block;font-size:36px;letter-spacing:-1.5px;margin-top:13px}.speech-memo strong{font-size:72px;color:#d45740;margin-top:4px}.speech-tail{position:absolute;width:34px;height:34px;background:#fff;border-right:2px solid #173038;border-bottom:2px solid #173038;bottom:-18px;left:90px;transform:rotate(45deg)}.mismatch{position:absolute;left:205px;top:234px;display:flex;align-items:center;gap:28px;color:#173038;font-size:76px;font-weight:900;letter-spacing:-3px}.mismatch span:first-child{color:#187a80}.mismatch span:last-child{color:#ec6a4f}.mismatch b{font-size:56px;color:#80949a}.prep{position:absolute;left:88px;right:70px;top:445px;background:#173038;color:#fff;border-radius:32px;padding:36px 43px;display:flex;align-items:center;gap:32px}.prep-icon{position:relative;width:92px;height:88px;border-radius:22px;background:#e9a263;flex:0 0 auto}.prep-icon span:first-child{position:absolute;left:18px;right:18px;bottom:19px;height:25px;border:5px solid #173038;border-top:0;border-radius:0 0 16px 16px}.prep-icon span:last-child{position:absolute;right:9px;top:33px;width:20px;height:18px;border:5px solid #173038;border-left:0;border-radius:0 8px 8px 0}.prep small{font-size:20px;color:#9fd3ce;display:block}.prep strong{font-size:35px;display:block;margin-top:6px}.pain-takeaway{position:absolute;left:70px;right:70px;bottom:126px;border-top:3px solid #173038;padding-top:24px}.takeaway-label{font-size:20px;font-weight:900;color:#4b646a}.takeaway-items{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:16px}.takeaway-items span{display:flex;align-items:center;gap:10px;font-size:27px;font-weight:900}.takeaway-items b{font-size:17px;color:#ec6a4f}
  .solution{background:#f3f8f5}.solution .content-heading{margin-top:63px}.solution .content-heading p{max-width:860px}.case-ticket{display:flex;margin-top:42px;background:#fff;border:2px solid #173038;border-radius:30px;min-height:355px;box-shadow:13px 15px 0 #d5e3df;overflow:hidden}.ticket-side{width:135px;background:#187a80;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:33px 18px}.ticket-side span{writing-mode:vertical-rl;font-size:20px;font-weight:700}.ticket-side strong{font-size:57px;line-height:1}.ticket-content{flex:1;padding:34px 40px}.ticket-head{display:flex;align-items:center;gap:15px;border-bottom:2px solid #e1e9e6;padding-bottom:24px}.ticket-symbol{width:43px;height:43px;background:#f5d1b4;color:#cb543a;border-radius:50%;display:grid;place-items:center;font-size:28px}.ticket-head strong{font-size:26px;letter-spacing:-.5px}.ticket-status{margin-left:auto;background:#fff0de;color:#b75733;padding:8px 15px;border-radius:40px;font-size:18px;font-weight:900}.ticket-row{display:grid;grid-template-columns:160px 1fr;border-bottom:1px solid #dce5e2;padding:21px 0;align-items:center}.ticket-row:last-child{border-bottom:0}.ticket-row span{font-size:20px;color:#5e7578}.ticket-row strong{font-size:24px}.flow-label{font-size:21px;font-weight:900;margin-top:70px}.workflow{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:25px;position:relative}.workflow:before{content:'';position:absolute;left:63px;right:63px;top:34px;height:4px;background:#b3d4ce}.flow-step{position:relative;text-align:center;min-height:171px}.flow-number{width:70px;height:70px;border-radius:50%;display:grid;place-items:center;background:#173038;color:#fff;margin:auto;font-size:24px;font-weight:900;box-shadow:0 0 0 8px #f3f8f5}.flow-step:last-child .flow-number{background:#187a80}.flow-step strong{display:block;font-size:24px;margin-top:19px}.flow-step small{display:block;font-size:18px;color:#5a7478;margin-top:5px}.scope-note{display:flex;gap:12px;align-items:flex-start;margin-top:38px;color:#4c666b;font-size:18px;line-height:1.5}.scope-icon{border:2px solid #5b777a;border-radius:50%;width:25px;height:25px;display:grid;place-items:center;font-family:serif;font-size:17px;flex:0 0 auto}
  .closing{background:#173038;color:#f7f2e9}.closing:before{content:'';position:absolute;left:720px;top:180px;width:370px;height:370px;border-radius:50%;background:#224852}.closing .content-heading{position:relative;z-index:1;margin-top:88px}.closing .section-index{color:#ff9478}.closing .content-heading h1{font-size:76px}.closing .content-heading p{color:#c4d7d3}.owner-list{margin-top:60px;position:relative;z-index:1}.owner-item{display:grid;grid-template-columns:116px 1fr 70px;align-items:center;min-height:165px;border-top:2px solid #527078}.owner-item:last-child{border-bottom:2px solid #527078}.owner-number{font-size:50px;color:#ff9074;font-weight:900}.owner-item strong{font-size:39px;display:block;letter-spacing:-1.8px}.owner-item small{font-size:22px;color:#bed1cf;display:block;margin-top:6px}.owner-tick{width:53px;height:53px;border:3px solid #7dc5bd;border-radius:50%;display:grid;place-items:center;color:#7dc5bd;font-size:31px}.closing-action{position:absolute;left:70px;right:70px;bottom:156px;background:#eaa16d;color:#173038;border-radius:28px;padding:27px 30px;display:flex;align-items:center;gap:24px;min-height:155px}.action-disc{width:91px;height:91px;border-radius:50%;background:#173038;display:grid;place-items:center;flex:0 0 auto}.action-cup{font-size:48px}.closing-action strong{font-size:30px;letter-spacing:-1px}.closing-action p{font-size:19px;margin-top:6px;color:#365258}.action-arrow{font-size:55px;margin-left:auto;line-height:1}
  .pain-takeaway{background:#e6efea;border-top:0;border-radius:25px;padding:21px 24px;bottom:120px}.takeaway-label{font-size:22px}.takeaway-items span{font-size:29px}
  .solution .flow-label{margin-top:50px;font-size:23px}.solution .workflow{margin-top:27px}.solution .workflow:before{top:41px}.solution .flow-step{min-height:200px}.solution .flow-number{width:84px;height:84px;font-size:28px}.solution .flow-step strong{font-size:29px}.solution .flow-step small{font-size:19px}
  .solution .case-ticket{margin-top:14px;min-height:250px}.solution .ticket-side{width:110px;padding:20px}.solution .ticket-side span{font-size:17px;writing-mode:horizontal-tb;white-space:nowrap}.solution .ticket-side strong{font-size:45px}.solution .ticket-content{padding:18px 29px}.solution .ticket-head{padding-bottom:11px}.solution .ticket-head strong{font-size:23px}.solution .ticket-row{grid-template-columns:145px 1fr;padding:9px 0}.solution .ticket-row span{font-size:17px}.solution .ticket-row strong{font-size:20px}.solution .scope-note{margin-top:30px}
  .action-cup{position:relative;width:45px;height:33px;border:5px solid #f7f2e9;border-top:0;border-radius:0 0 15px 15px;display:block}.action-cup:before{content:'';position:absolute;right:-22px;top:2px;width:17px;height:16px;border:5px solid #f7f2e9;border-left:0;border-radius:0 10px 10px 0}
  @page{size:1080px 1440px;margin:0}@media print{body{background:#fff}.page{margin:0;box-shadow:none}.page-foot{bottom:52px}}
`;

await fs.mkdir(out, { recursive: true });
const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>카페 단체 주문 변경 응대 | 인포그래픽 시안</title><style>${await embeddedFonts()}\n${style}</style></head><body>${cover(data.pages[0])}${pain(data.pages[1])}${solution(data.pages[2])}${closing(data.pages[3])}</body></html>`;
const htmlPath = path.join(here, 'booklet.html');
await fs.writeFile(htmlPath, html, 'utf8');
const browser = await chromium.launch({ headless: true, ...(process.env.CAL_BROWSER_EXECUTABLE ? { executablePath: process.env.CAL_BROWSER_EXECUTABLE } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1440 }, deviceScaleFactor: 1 });
  await page.goto(`file:///${htmlPath.replaceAll('\\', '/')}`);
  await page.evaluate(() => document.fonts.ready);
  if (await page.locator('.page').count() !== 4) throw new Error('Expected four infographic pages');
  for (let index = 0; index < 4; index++) await page.locator('.page').nth(index).screenshot({ path: path.join(out, `page-${String(index + 1).padStart(2, '0')}.png`) });
  await page.pdf({ path: path.join(out, 'storemanager-cafe-order-change-infographic-v0.1.pdf'), width: '1080px', height: '1440px', printBackground: true, preferCSSPageSize: true });
  const overflow = await page.locator('.page').evaluateAll(nodes => nodes.flatMap((section, index) => {
    const pageRect = section.getBoundingClientRect();
    return [...section.querySelectorAll('h1,.receipt,.speech,.prep,.case-ticket,.workflow,.owner-list,.closing-action,.page-foot')]
      .filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.left < pageRect.left - 2 || rect.right > pageRect.right + 2 || rect.top < pageRect.top - 2 || rect.bottom > pageRect.bottom + 2;
      })
      .map(element => ({ page: index + 1, element: element.className || element.tagName }));
  }));
  if (overflow.length) throw new Error(`Content overflow: ${JSON.stringify(overflow)}`);
  console.log(JSON.stringify({ pages: 4, html: htmlPath, pdf: path.join(out, 'storemanager-cafe-order-change-infographic-v0.1.pdf'), png_dir: out }));
} finally {
  await browser.close();
}
