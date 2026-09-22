import fs from 'node:fs/promises';
import path from 'node:path';
import { browser, command, githubURL, publicURL, positiveEnv, redact, json } from './core.mjs';

// Runs in a fresh browser profile, never the user's signed-in browser.
export async function inspectPage(page) {
  return page.evaluate(() => {
    const visible = e => { const r=e.getBoundingClientRect(); return r.width>12 && r.height>12 && getComputedStyle(e).visibility!=='hidden'; };
    const colors=new Map();
    for(const e of [...document.querySelectorAll('header,nav,h1,h2,a,button,main,section')].filter(visible).slice(0,300)) {
      const s=getComputedStyle(e);
      for(const c of [s.color,s.backgroundColor]) {
        const a=c.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
        if(a) { const rgb=a.slice(1).map(Number); if(Math.max(...rgb)-Math.min(...rgb)>25) {
          const hex='#'+rgb.map(n=>n.toString(16).padStart(2,'0')).join(''); colors.set(hex,(colors.get(hex)||0)+1);
        }}
      }
    }
    const candidates=[];
    [...document.querySelectorAll('img,header svg,[style*="background"]')].forEach((e,i)=>{
      if(!visible(e)) return;
      const r=e.getBoundingClientRect(); const tag=e.tagName.toLowerCase();
      const source=tag==='img'?e.currentSrc:getComputedStyle(e).backgroundImage;
      const hint=[e.getAttribute('alt'),e.getAttribute('aria-label'),e.id,e.className?.baseVal??e.className,source].join(' ');
      const logo=/logo|로고|brand/i.test(hint);
      if(!logo && (r.width<360||r.height<160||r.height>1200)) return;
      if(tag==='img'&&(!e.complete||!e.naturalWidth)) return;
      const id=`orchard-asset-${i}`; e.setAttribute('data-orchard-asset',id);
      candidates.push({id,source,alt:e.getAttribute('alt')||'',kind:logo?'logo':'photo',area:r.width*r.height});
    });
    return {url:location.href,title:document.title,siteName:document.querySelector('meta[property="og:site_name"]')?.content||'',
      description:document.querySelector('meta[name="description"]')?.content||'',
      headings:[...document.querySelectorAll('h1,h2,h3')].filter(visible).slice(0,40).map(e=>e.innerText),
      text:document.body.innerText.slice(0,24000),textTruncated:document.body.innerText.length>24000,
      colors:[...colors].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([color,count])=>({color,count})),
      font:getComputedStyle(document.querySelector('h1')||document.body).fontFamily,
      links:[...document.querySelectorAll('a[href]')].map(e=>({url:e.href,label:e.innerText.slice(0,80)})),
      candidates:candidates.sort((a,b)=>b.area-a.area).slice(0,30)};
  });
}
export async function collectWebsite(url, out) {
  url=await publicURL(url); const b=await browser();
  const context=await b.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block',acceptDownloads:false});
  const seen=new Set(), pages=[], warnings=[], assets=[]; let origin=new URL(url).origin;
  try {
    await context.route('**/*',async route=>{
      try { if(['media','font'].includes(route.request().resourceType())) return route.abort(); await publicURL(route.request().url()); return route.continue(); }
      catch { return route.abort(); }
    });
    await context.routeWebSocket('**/*', ws=>ws.close());
    const page=await context.newPage(); page.setDefaultTimeout(12000);
    const queue=[url]; const limit=positiveEnv('MAX_SITE_PAGES',4,8);
    for(let i=0;queue.length && pages.length<limit && i<12;i++) {
      const next=queue.shift(); if(seen.has(next)) continue; seen.add(next);
      try {
        console.log(`  Website ${pages.length+1}/${limit}: ${new URL(next).pathname}`);
        const response=await page.goto(next,{waitUntil:'domcontentloaded',timeout:45000});
        if(!response?.ok()) throw new Error(`HTTP ${response?.status()}`);
        await page.waitForTimeout(1800);
        const data=await inspectPage(page);
        if(!pages.length) origin=new URL(data.url).origin;
        else if(new URL(data.url).origin!==origin) throw new Error('Cross-origin page redirect skipped');
        if(data.text.length<120 || /just a moment|verify you are human|access denied|captcha/i.test(data.title)) throw new Error('Insufficient public content or bot challenge');
        data.id=`W${pages.length+1}`;
        await page.screenshot({path:path.join(out,`${data.id}-website.png`)});
        for(const kind of ['logo','photo']) {
          if(assets.some(a=>a.kind===kind)) continue;
          for(const candidate of data.candidates.filter(a=>a.kind===kind).slice(0,3)) {
            try {
              const file=`brand-${kind}.png`;
              const buffer=await page.locator(`[data-orchard-asset="${candidate.id}"]`).screenshot({timeout:6000});
              if(buffer.length>4e6) continue;
              await fs.writeFile(path.join(out,file),buffer);
              assets.push({...candidate,file,page:data.url,data:'data:image/png;base64,'+buffer.toString('base64'),rights:'Website asset: verify reuse permission before external distribution.'}); break;
            } catch { /* Try next observed candidate; never substitute an invented photo. */ }
          }
        }
        const links=data.links.filter(a=>{try{return new URL(a.url).origin===origin&&!/[?#]|\.(pdf|zip|png|jpg|mp4)$/i.test(a.url)&&!/(logout|login|cart|checkout|delete)/i.test(a.url)}catch{return false}})
          .sort((a,b)=>Number(/about|service|brand|store|소개|서비스|매장/.test(b.url+b.label))-Number(/about|service|brand|store|소개|서비스|매장/.test(a.url+a.label)));
        queue.push(...links.map(a=>a.url)); delete data.links; delete data.candidates; data.text=redact(data.text); pages.push(data);
      } catch(e) { warnings.push({url:next,error:e.message}); }
    }
    if(!pages.length) throw new Error('No usable customer website content. Review collection warnings / site accessibility.');
    if(!assets.some(a=>a.kind==='photo')) warnings.push({error:'No usable photo found; typography-only cover will be used.'});
    const result={input:url,pages,assets,warnings,collectedAt:new Date().toISOString()}; await json(path.join(out,'brand.json'),result); return result;
  } finally { await b.close(); }
}

const excluded=/(^|\/)(node_modules|vendor|dist|build|\.git|\.next|coverage|fixtures|__snapshots__|archives?|backups?|logs?|exports?|customer[_-]?data)(\/|$)|(^|\/)(\.env[^/]*|[^/]*(?:secret|credential|private.key)[^/]*|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$|\.(pem|key|p12|sqlite|db|csv|tsv|jsonl)$/i;
const supported=/\.(md|mdx|rst|txt|ts|tsx|js|jsx|mjs|py|go|rs|java|rb|php|prisma|sql|graphql|gql|ya?ml)$/i;
export function classifyFile(file, bytes, mode='100644') {
  if(mode==='120000'||mode==='160000') return 'symlink-or-submodule';
  if(excluded.test(file)) return 'sensitive-generated-or-data';
  if(!supported.test(file)&&!/(^|\/)(README|package\.json)$/i.test(file)) return 'unsupported-format';
  if(bytes>400000) return 'oversized';
  return 'included';
}
export async function scanRepository(repoDir, repoURL, out) {
  const git=args=>command('git',['-C',repoDir,...args]);
  const commit=git(['rev-parse','HEAD']).trim();
  const rows=git(['ls-tree','-r','-l','-z','HEAD']).split('\0').filter(Boolean);
  const inventory=[],sources=[]; let bytes=0;
  for(const row of rows) {
    const [meta,file]=row.split('\t'); const [mode,type,hash,size]=meta.trim().split(/\s+/); const n=Number(size)||0;
    let status=classifyFile(file,n,mode);
    if(status==='included'&&!/\.(md|mdx|rst|txt|prisma|sql|graphql|gql)$/i.test(file)&&!/(^|\/)README$/i.test(file)) status='source-candidate';
    inventory.push({file,bytes:n,mode,status});
    if(status!=='included') continue;
    bytes+=n;
    if(bytes>positiveEnv('MAX_REPO_BYTES',12000000)) throw new Error('Repository corpus exceeds MAX_REPO_BYTES. Increase the explicit budget after review; nothing was sent to AI.');
    const text=git(['show',`HEAD:${file}`]);
    if(text.includes('\0')) {inventory.at(-1).status='binary';continue;}
    if(text.startsWith('version https://git-lfs.github.com/spec/')) {inventory.at(-1).status='lfs-pointer';continue;}
    // Number before redaction so evidence keeps stable source locations.
    const lines=redact(text).split('\n');
    for(let start=0;start<lines.length;) {
      let end=start, length=0;
      while(end<lines.length && (length<48000 || end===start)) length+=lines[end++].length+1;
      const segment=lines.slice(start,end).join('\n');
      sources.push({id:`R${sources.length+1}`,file,startLine:start+1,endLine:end,url:`${repoURL}/blob/${commit}/${file.split('/').map(encodeURIComponent).join('/')}#L${start+1}`,text:segment});start=end;
    }
  }
  if(!sources.length) throw new Error('Repository has no eligible textual solution evidence.');
  const result={url:repoURL,commit,repoDir,inventory,sources,bytes,coverage:{total:inventory.length,included:inventory.filter(x=>x.status==='included').length,excluded:inventory.filter(x=>x.status!=='included').length}};
  await json(path.join(out,'repository.json'),result); return result;
}
export async function readSelectedSources(repo, files, out) {
  const added=[];
  for(const file of [...new Set(files)]) {
    const item=repo.inventory.find(x=>x.file===file&&x.status==='source-candidate');
    if(!item)throw new Error('AI selected a source path outside the candidate inventory.');
    if(repo.bytes+item.bytes>positiveEnv('MAX_REPO_BYTES',12000000))throw new Error('Selected source evidence exceeds MAX_REPO_BYTES. Increase budget and retry.');
    const text=redact(command('git',['-C',repo.repoDir,'show',`HEAD:${file}`]));
    if(text.includes('\0')){item.status='binary';continue;}
    repo.bytes+=item.bytes;item.status='included-selected-source';
    const lines=text.split('\n');
    for(let start=0;start<lines.length;) {
      let end=start,length=0;while(end<lines.length&&(length<48000||end===start))length+=lines[end++].length+1;
      const source={id:`R${repo.sources.length+1}`,file,startLine:start+1,endLine:end,url:`${repo.url}/blob/${repo.commit}/${file.split('/').map(encodeURIComponent).join('/')}#L${start+1}`,text:lines.slice(start,end).join('\n')};
      repo.sources.push(source);added.push(source);start=end;
    }
  }
  repo.coverage.included=repo.inventory.filter(x=>x.status.startsWith('included')).length;
  repo.coverage.excluded=repo.inventory.length-repo.coverage.included;
  await json(path.join(out,'repository.json'),repo);return added;
}
export async function collectRepository(url,out) {
  url=githubURL(url); const dest=path.join(out,'repository.git');
  try { command('git',['-c','protocol.file.allow=never','clone','--bare','--depth=1','--',url,dest],{env:{...process.env,GIT_TERMINAL_PROMPT:'0'}}); }
  catch { throw new Error('Repository clone failed. For private GitHub repositories run gh auth login && gh auth setup-git, then retry. No login bypass is attempted.'); }
  return scanRepository(dest,url,out);
}
