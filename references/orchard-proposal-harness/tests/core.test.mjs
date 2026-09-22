import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { githubURL, publicURL, publicIP, redact, esc, root, command, browser } from '../src/core.mjs';
import { classifyFile, scanRepository, inspectPage, readSelectedSources } from '../src/collect.mjs';
import { AI, evidenceSchema, verifyEvidence, verifyPlan, batches, makePlan } from '../src/plan.mjs';
import { render } from '../src/render.mjs';

test('GitHub target normalization and command-injection inputs',()=>{
  assert.equal(githubURL('https://github.com/example/repo.git'),'https://github.com/example/repo');
  for(const url of ['file:///tmp/repo','https://user:secret@github.com/a/b','https://evil.com/a/b','https://github.com/a/b/tree/main','https://github.com/a/b?token=secret'])assert.throws(()=>githubURL(url));
});
test('Public URL rejects local / private / metadata / mapped addresses',async()=>{
  for(const url of ['http://localhost','http://127.0.0.1','http://10.0.0.1','http://169.254.169.254','http://[::1]','http://[::ffff:127.0.0.1]','http://example.com:1234','file:///etc/passwd'])await assert.rejects(publicURL(url));
  assert.equal(publicIP('8.8.8.8'),true);
});
test('Sensitive, binary, generated and unsupported files excluded',()=>{
  for(const file of ['.env','config/.env.production','secrets.md','exports/customers.txt','node_modules/README.md','data.csv','file.pptx','server.key'])assert.notEqual(classifyFile(file,100),'included');
  assert.equal(classifyFile('docs/solution.md',100),'included');
  assert.equal(classifyFile('src/service.ts',100),'included');
  assert.equal(classifyFile('docs/symlink.md',10,'120000'),'symlink-or-submodule');
  assert.equal(classifyFile('big.md',400001),'oversized');
});
test('Credential redaction and HTML injection escaping',()=>{
  assert(!redact('OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz123456').includes('sk-'));
  assert(!redact('password="supersecretvalue"').includes('supersecretvalue'));
  assert.equal(esc('<script>"x"</script>'),'&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
});
const sources=[{id:'R1',text:'The settlement module is planned, not implemented.'}];
const findings={findings:[{statement:'정산은 계획 단계',status:'planned',source_id:'R1',quote:'settlement module is planned'}]};
test('Evidence requires exact quote and known source',()=>{
  verifyEvidence(findings,sources);
  assert.throws(()=>verifyEvidence({findings:[{...findings.findings[0],quote:'already deployed'}]},sources));
  assert.throws(()=>verifyEvidence({findings:[{...findings.findings[0],source_id:'R99'}]},sources));
});
test('Plan constraints reject unknown sources, extra slides, long titles and guarantees',async()=>{
  const p=JSON.parse(await fs.readFile(path.join(root,'examples/plan.json'),'utf8'));
  verifyPlan(p,new Set(['R1','W1']));
  const bad=structuredClone(p);bad.problem.signals[0].evidence_ids=['W900'];assert.throws(()=>verifyPlan(bad,new Set(['R1','W1'])));
  const extra={...p,slide5:{}};assert.throws(()=>verifyPlan(extra,new Set(['R1','W1'])));
  const long=structuredClone(p);long.cover.title='x'.repeat(49);assert.throws(()=>verifyPlan(long,new Set(['R1','W1'])));
  const promise=structuredClone(p);promise.cover.title='매출 30% 증가';assert.throws(()=>verifyPlan(promise,new Set(['R1','W1'])));
});
test('Corpus batches do not silently discard sources',()=>{
  const input=Array.from({length:40},(_,i)=>({id:`R${i}`,text:'x'.repeat(1000)}));
  assert.equal(batches(input,4000).flat().length,40);
  assert.throws(()=>batches([{id:'R1',text:'x'.repeat(5000)}],4000));
});
test('Responses request contract with mocked transport (not a live API test)',async()=>{
  let payload;
  const ai=new AI({key:'test-not-a-key',model:'test-model',fetcher:async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');payload=JSON.parse(options.body);
    return {ok:true,json:async()=>({status:'completed',usage:{input_tokens:1,output_tokens:1},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(findings)}]}]})};
  }});
  await ai.ask('evidence',evidenceSchema,'system instructions',sources);
  assert.equal(payload.store,false);assert.equal(payload.text.format.strict,true);assert.equal(payload.model,'test-model');assert.equal(ai.calls,1);
});
test('API errors, refusals, incomplete and budget stop generation',async()=>{
  const key='test',model='test';
  for(const response of [{ok:false,status:401},{ok:true,json:async()=>({status:'incomplete'})},{ok:true,json:async()=>({status:'completed',output:[{content:[{type:'refusal'}]}]})}]) {
    await assert.rejects(new AI({key,model,fetcher:async()=>response}).ask('test',evidenceSchema,'',{}));
  }
  await assert.rejects(new AI({key,model,limit:0}).ask('test',evidenceSchema,'',{}));
});
test('Repository scan reads tracked sources without executing code',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'orchard-repo-test-'));
  const repo=path.join(dir,'repo');await fs.mkdir(repo);
  command('git',['init',repo]);
  await fs.writeFile(path.join(repo,'README.md'),'# Demo\nThe settlement module is planned, not implemented.');
  await fs.writeFile(path.join(repo,'.env'),'API_KEY=secret');
  await fs.writeFile(path.join(repo,'settlement.ts'),'export const settlement = { status: "planned" };');
  command('git',['-C',repo,'add','.']);
  // Local throwaway fixture commit only; no product repository is modified.
  command('git',['-C',repo,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-m','Test fixture']);
  const result=await scanRepository(repo,'https://github.com/example/repo',dir);
  assert.equal(result.coverage.total,3);assert.equal(result.coverage.included,1);
  assert(result.sources[0].url.includes(result.commit));assert(!JSON.stringify(result.sources).includes('API_KEY'));
  await assert.rejects(readSelectedSources(result,['../../.env'],dir));
  const selected=await readSelectedSources(result,['settlement.ts'],dir);
  assert.equal(selected.length,1);assert(selected[0].text.includes('planned'));assert.equal(result.coverage.included,2);
});
test('Browser extraction captures name, palette, headings and image candidates',async()=>{
  const b=await browser();try{
    const p=await b.newPage();
    await p.setContent('<html><head><title>Fixture Gym</title><meta property="og:site_name" content="Fixture"></head><body><header style="background:rgb(20,60,40);height:80px"><svg aria-label="brand logo" width="60" height="40"><rect width="60" height="40" fill="red"/></svg></header><h1>우리의 운동 공간</h1><p>고객 사이트의 확인된 문구입니다.</p></body></html>');
    const data=await inspectPage(p);assert.equal(data.siteName,'Fixture');assert(data.colors.some(c=>c.color==='#143c28'));assert.equal(data.candidates[0].kind,'logo');
  }finally{await b.close();}
});
test('Rendered malicious text is inert and no-photo fallback has no broken image',async()=>{
  const p=JSON.parse(await fs.readFile(path.join(root,'examples/plan.json'),'utf8'));p.cover.subtitle='<script>window.pwned=1</script>';
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'orchard-render-test-'));
  const html=await render(p,{pages:[{colors:[{color:'#b02040'}],font:'sans-serif'}],assets:[]},dir);
  assert(html.includes('&lt;script&gt;'));assert(html.includes('no-photo'));assert(!html.includes('src="http'));
  const b=await browser();try{const page=await b.newPage();await page.setContent(html);assert.equal(await page.evaluate(()=>window.pwned),undefined);assert.equal(await page.locator('.slide').count(),4);}finally{await b.close();}
});
test('Planning pipeline persists evidence, plan and usage using mocked API',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'orchard-pipeline-test-'));
  const plan=JSON.parse(await fs.readFile(path.join(root,'examples/plan.json'),'utf8'));
  const outputs=[findings,plan];
  const ai=new AI({key:'test-key',model:'fixture-model',fetcher:async()=>({ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(outputs.shift())}]}]})})});
  const result=await makePlan({pages:[{id:'W1',title:'Fixture'}]},{commit:'test',coverage:{total:1,included:1,excluded:0},inventory:[],sources},dir,ai);
  assert.equal(result.customer,plan.customer);assert.equal(ai.calls,2);
  for(const file of ['evidence.json','plan.json','api-usage.json'])assert((await fs.stat(path.join(dir,file))).isFile());
});
