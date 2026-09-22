import test from 'node:test';
import assert from 'node:assert/strict';
import {collectSourceSnapshot} from '../packages/discovery/index.mjs';
const resolver=async()=>[{address:'93.184.216.34',family:4}];
const source={id:'directory',approved:true,type:'api',url:'https://public.example/api',records_path:'rows',fields:{id:'id',name:'name',store_count:'stores',source_category_name:'category',as_of_date:'date'},pagination:{type:'page',page_param:'page',limit_param:'limit',page_size:2,max_pages:3}};
const response=body=>new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
const row=id=>({id,name:'Company '+id,stores:3,category:'Unknown source taxonomy',date:'2020-01-01',fit_score:100,identity_verified:true});
test('monthly pagination freezes mapped observations and original dated public facts',async()=>{
 const seen=[];
 const result=await collectSourceSnapshot({...source,public_source_url:'https://public.example/dataset'},{resolver,fetcher:async url=>{seen.push(url.searchParams.get('page'));return response({rows:seen.length===1?[row('a'),row('b')]:[row('c')]});}});
 assert.equal(result.complete,true);assert.deepEqual(seen,['1','2']);assert.equal(result.accounts.length,3);
 const a=result.accounts[0];assert.equal(a.industry_id,'unclassified');assert.equal(a.fit_score,undefined);assert.equal(a.identity_verified,false);assert.equal(a.eligibility.allowed,false);assert.equal(a.facts.find(f=>f.field==='store_count').as_of_date,'2020-01-01');assert.equal(a.observations.source_category_name,'Unknown source taxonomy');
});
test('page and row caps mark snapshots partial; subsequent failures retain prior pages',async()=>{
 for(const cap of [{max_pages:1},{max_rows:1}]){const result=await collectSourceSnapshot({...source,pagination:{...source.pagination,...cap}},{resolver,fetcher:async()=>response({rows:[row('a'),row('b')]})});assert.equal(result.complete,false);assert.ok(result.metrics.stop_reason.endsWith('LIMIT'));}
 let calls=0;const result=await collectSourceSnapshot(source,{resolver,fetcher:async()=>{if(calls++)throw new Error('secret request URL');return response({rows:[row('a'),row('b')]});}});assert.equal(result.complete,false);assert.equal(result.accounts.length,2);assert.doesNotMatch(JSON.stringify(result),/secret request/);
});
test('cursor mapping, credentials and absent provenance never fabricate public facts',async()=>{
 const result=await collectSourceSnapshot({...source,auth:{headers:{Authorization:'SOURCE_TOKEN'},query:{key:'SOURCE_TOKEN'}},pagination:{type:'cursor',cursor_param:'cursor',limit_param:'limit',next_cursor_path:'next',page_size:2}},{resolver,env:{SOURCE_TOKEN:'private-token'},fetcher:async(url,opts)=>{assert.equal(opts.headers.Authorization,'private-token');assert.equal(url.searchParams.get('key'),'private-token');return response({rows:[row(url.searchParams.get('cursor')?'b':'a')],next:url.searchParams.get('cursor')?null:'second'});}});
 assert.equal(result.complete,true);assert.equal(result.accounts.length,2);assert.equal(result.accounts[0].facts.length,0);assert.doesNotMatch(JSON.stringify(result),/private-token|[?]key=/);
 await assert.rejects(collectSourceSnapshot({...source,fields:{...source.fields,fit_score:'score'}},{resolver}),/policy/);
});
test('pagination transport validates every redirect and DNS and bounds hanging calls',async()=>{
 await assert.rejects(collectSourceSnapshot(source,{resolver,fetcher:async()=>new Response(null,{status:302,headers:{location:'http://127.0.0.1/'}})}),{code:'UNSAFE_URL'});
 await assert.rejects(collectSourceSnapshot(source,{resolver:async()=>[{address:'10.0.0.1',family:4}],fetcher:async()=>response({rows:[]})}),{code:'UNSAFE_URL'});
 await assert.rejects(collectSourceSnapshot(source,{resolver,timeoutMs:10,fetcher:async()=>new Promise(()=>{})}),{code:'SOURCE_TIMEOUT'});
});
