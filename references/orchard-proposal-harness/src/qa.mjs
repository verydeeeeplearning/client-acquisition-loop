import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { browser, json } from './core.mjs';

export async function qa(out) {
  const b=await browser(),errors=[],checks=[]; const dir=path.join(out,'qa'); await fs.mkdir(dir,{recursive:true});
  try {
    const page=await b.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('External request in standalone artifact');});
    await page.goto(pathToFileURL(path.join(out,'proposal.html')).href);
    if(await page.locator('.slide').count()!==4)errors.push('Must have cover + exactly 3 body slides');
    for(const width of [1440,390]) {
      await page.setViewportSize({width,height:width===1440?1000:844});
      for(let i=0;i<4;i++) {
        await page.locator(`[data-slide="${i}"]`).click();
        if(width===1440) {
          const box=await page.locator('.deck').boundingBox();
          if(Math.abs(box.width/box.height-16/9)>.01)errors.push('Desktop slide is not 16:9');
        }
        if(await page.locator('.slide.active img').evaluateAll(images=>images.some(img=>!img.complete||!img.naturalWidth)))errors.push('Broken embedded image');
        const overflow=await page.locator('.slide.active').evaluate(slide=>{
          const r=slide.getBoundingClientRect();
          const issues=[];
          for(const el of slide.querySelectorAll('h1,h2,h3,p,.focus-line,.retention-band,.preview-row,.cta')) {
            const b=el.getBoundingClientRect();if(b.bottom>r.bottom+2||b.right>r.right+2||b.left<r.left-2||el.scrollWidth>el.clientWidth+3||(getComputedStyle(el).overflowY!=='visible'&&el.scrollHeight>el.clientHeight+3))issues.push(el.textContent.slice(0,70));
          }
          const footer=slide.querySelector('.slide-foot')?.getBoundingClientRect();
          if(footer)for(const el of slide.querySelectorAll('.heading-block,.problem-flow,.problem-takeaway,.journey,.retention-band,.document-preview,.cta-note')) {if(el.getBoundingClientRect().bottom>footer.top+2)issues.push('Content overlaps footer');}
          return issues;
        });
        if(overflow.length)errors.push(`${width}px slide ${i+1}: ${overflow.join('; ')}`);
        if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))errors.push(`${width}px horizontal page overflow`);
        await page.screenshot({path:path.join(dir,`${width}-slide-${i+1}.png`),fullPage:true});
      }
      await page.locator('#open-details').click();
      if(!await page.locator('dialog').isVisible())errors.push('Dialog did not open');
      for(let i=0;i<3;i++){await page.locator('.detail-tab').nth(i).click();if(!await page.locator(`#panel-${i}`).isVisible())errors.push('Detail tab failure');}
      if(await page.locator('dialog').evaluate(el=>el.scrollWidth>el.clientWidth+2))errors.push('Detail dialog horizontal overflow');
      await page.screenshot({path:path.join(dir,`${width}-details.png`),fullPage:true});
      await page.keyboard.press('Escape');if(await page.locator('dialog').isVisible())errors.push('Dialog Escape failure');
      await page.keyboard.press('Home');if(await page.locator('.slide.active').getAttribute('id')!=='slide-1')errors.push('Keyboard Home failure');
      checks.push(`${width}px: 4 slides, navigation, detail tabs, Escape, Home`);
    }
    await page.setViewportSize({width:1440,height:1000});
    const pdf=await page.pdf({path:path.join(out,'proposal.pdf'),preferCSSPageSize:true,printBackground:true});
    const pages=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
    if(pages!==4)errors.push(`Print page count ${pages}, expected 4`);
    checks.push(`PDF ${pages} pages`);
    const result={passed:!errors.length,checks,errors,manualReviewRequired:['사진/로고 선택과 사용 권리','사업 맥락·의미적 정확성','고객별 문구의 후킹 강도','화면 캡처와 PDF의 최종 시각 검수']};await json(path.join(out,'qa.json'),result);
    if(errors.length)throw new Error(`QA failed. Review qa.json; artifact remains a draft. ${errors[0]}`);
    return result;
  } finally {await b.close();}
}
