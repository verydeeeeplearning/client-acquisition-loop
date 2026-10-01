import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';

const err = (message,code='INVALID_SOURCE') => Object.assign(new Error(message),{code});
const digest = value => createHash('sha256').update(value).digest('hex').slice(0,20);
const iso = value => new Date(value).toISOString();
const dateValid = value => typeof value==='string' && Number.isFinite(Date.parse(value));
const normalizedName = value => String(value || '').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const parseJSON = text => JSON.parse(text.replace(/^\uFEFF/,''));

export async function loadFixture({now=new Date()}={}) {
  const config=parseJSON(await fs.readFile(new URL('../../config/campaign.example.json',import.meta.url),'utf8'));
  const release=parseJSON(await fs.readFile(new URL('../../fixtures/product-release.json',import.meta.url),'utf8'));
  const records=parseJSON(await fs.readFile(new URL('../../fixtures/accounts.json',import.meta.url),'utf8'));
  const timestamp=iso(now),until=iso(new Date(now).getTime()+30*86400000);
  Object.assign(config,{configuration_status:'synthetic_fixture',enabled:true,mode:'fixture',campaign_id:'fixture-fitness'});
  config.agents={...(config.agents??{}),enabled:false}; // Historical renderer fixture; multi-industry suite exercises the role agents.
  config.releases.proposal_harness_enabled=false; // Monthly suite opts into the Orchard integration fixture explicitly.
  config.releases.proposal_format='legacy-v1';config.releases.summary_total_pages=3;
  delete config.booklet;
  config.monthly_research={...(config.monthly_research??{}),enabled:false};
  Object.assign(config.audience,{industry_ids:['fitness'],max_new_accounts_per_week:4,ranking_policy_version:'fixture-ranking-v1'});
  config.releases.product_release_id=release.id;config.releases.industry_pack_release_ids={fitness:release.industry_packs.fitness.id};
  config.releases.material_selection.channel='fixture';
  Object.assign(config.models,{primary_generation_provider:'hermes',primary_generation_model:'fixture-no-model-call',decision_policy_version:'fixture-fit-v1',jev_rollout:'shadow'});
  Object.assign(config.delivery,{provider:'mock',sender_identity_id:'fixture-sender',channel_policy_version:'fixture-eligibility-v1',holiday_calendar_version:'fixture-calendar-v1',holidays:[],calendar_verified_until:until,allowed_weekdays:['MON','TUE','WED','THU','FRI','SAT','SUN'],local_window_start:'00:00',local_window_end:'23:59',max_messages_per_day:10});
  Object.assign(config.budgets,{max_batch_ai_spend:2,max_account_ai_spend:.5,max_monthly_variable_spend:10});
  config.quality.policy_version='fixture-quality-v1';config.operations.retention_policy_version='fixture-retention-v1';
  const accounts=records.map(record=>({...record,fixture_only:true,collected_at:timestamp,as_of_date:'2025-12-31',facts:[{id:`${record.id}-fixture-profile`,text:`가상 검증 데이터: ${record.name}의 합성 프로필입니다. 실제 업체의 관측 사실이 아닙니다.`,source_url:record.website,as_of_date:'2025-12-31',synthetic:true}],eligibility:{allowed:!record.suppressed && record.identity_verified,policy_version:'fixture-eligibility-v1',valid_until:until,evidence_ref:`fixture:${record.id}:synthetic-consent`}}));
  return {config,release,accounts};
}

function lexicalPublicUrl(value) {
  let url;try{url=new URL(value);}catch{throw err('Invalid source URL','UNSAFE_URL');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port && !['80','443'].includes(url.port))throw err('Only public HTTP(S) URLs on standard ports are permitted','UNSAFE_URL');
  const host=url.hostname.replace(/^\[|\]$/g,'').toLowerCase().replace(/\.$/,'');
  if(!host||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal')||!host.includes('.')&&!isIP(host))throw err('Local hostname is forbidden','UNSAFE_URL');
  if(isIP(host)&&!isPublicAddress(host))throw err('Private or reserved IP is forbidden','UNSAFE_URL');
  url.hash='';return url;
}
export function isPublicAddress(address) {
  if(isIP(address)===4) {
    const [a,b,c]=address.split('.').map(Number);
    return !(a===0||a===10||a===127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||a===192&&b===0||a===192&&b===2||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113||a>=224);
  }
  if(isIP(address)===6) {
    // Fail closed on mapped, transition, local, multicast and reserved IPv6.
    const lower=address.toLowerCase();
    return /^[23][0-9a-f]{3}:/.test(lower) && !/^2001:(?:0:|db8:|10:|20:)/.test(lower) && !lower.startsWith('2002:');
  }
  return false;
}
export async function assertPublicUrl(value,{resolver=lookup}={}) {
  const url=lexicalPublicUrl(value);const host=url.hostname.replace(/^\[|\]$/g,'');
  let addresses=isIP(host)?[{address:host,family:isIP(host)}]:await resolver(host,{all:true,verbatim:true});
  if(!Array.isArray(addresses))addresses=[addresses];
  addresses=addresses.map(item=>typeof item==='string'?{address:item,family:isIP(item)}:item);
  if(!addresses.length||addresses.some(item=>!isPublicAddress(item.address)))throw err('DNS resolves to a private or reserved address','UNSAFE_URL');
  return {url,addresses};
}

export function normalizeAccounts(records) {
  if(!Array.isArray(records))throw err('Source records must be an array');
  const accepted=new Map(),conflicted=new Set(),rejected=[];
  for(const [index,raw] of records.entries()) {
    try {
      if(!raw || typeof raw!=='object'||Array.isArray(raw)||typeof raw.id!=='string'||!/^[\w-]{1,160}$/.test(raw.id)||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>80||typeof raw.industry_id!=='string'||raw.industry_id.length>160)throw err('Missing authoritative HQ id/name/industry');
      if(conflicted.has(raw.id))throw err('Headquarters identity previously conflicted','IDENTITY_CONFLICT');
      const website=raw.website?lexicalPublicUrl(raw.website).href:null;
      if(raw.store_count!=null && (!Number.isInteger(raw.store_count)||raw.store_count<0||raw.store_count>100000000))throw err('Store count must be a nonnegative integer or unknown');
      const facts=(raw.facts || []).filter(f=>f&&f.id&&typeof f.text==='string'&&f.text.length<=300&&dateValid(f.as_of_date)&&(()=>{try{return !!lexicalPublicUrl(f.source_url);}catch{return false;}})()).slice(0,24);
      for(const key of ['business_description','source_category_code','source_category_name','country','region','business_status'])if(raw[key]!=null&&(typeof raw[key]!=='string'||raw[key].length>(key==='business_description'?2000:160)||/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(raw[key])))throw err('Invalid bounded business observation');
      if(raw.employee_count!=null&&(!Number.isInteger(raw.employee_count)||raw.employee_count<0||raw.employee_count>100000000))throw err('Invalid employee count');
      const account={...raw,name:raw.name.trim(),website,store_count:raw.store_count ?? null,brands:Array.isArray(raw.brands)?raw.brands:[],facts,identity_verified:raw.identity_verified===true,eligibility:raw.eligibility || {allowed:false,policy_version:null,valid_until:null,evidence_ref:null}};
      const prior=accepted.get(account.id);
      if(prior) {
        if(normalizedName(prior.name)!==normalizedName(account.name)||prior.industry_id!==account.industry_id||new URL(prior.website || 'https://missing.invalid').origin!==new URL(account.website || 'https://missing.invalid').origin) {
          accepted.delete(account.id);conflicted.add(account.id);throw err('Conflicting identity for the same headquarters id','IDENTITY_CONFLICT');
        }
        // A denial wins when source snapshots disagree; never broaden eligibility by merging.
        prior.suppressed=!!(prior.suppressed||account.suppressed);
        prior.identity_verified=prior.identity_verified&&account.identity_verified;
        if(!account.eligibility.allowed||prior.suppressed)prior.eligibility={...prior.eligibility,allowed:false};
        if(prior.eligibility.policy_version!==account.eligibility.policy_version)prior.eligibility={...prior.eligibility,allowed:false};
        if(dateValid(account.eligibility.valid_until) && (!dateValid(prior.eligibility.valid_until)||Date.parse(account.eligibility.valid_until)<Date.parse(prior.eligibility.valid_until)))prior.eligibility={...prior.eligibility,valid_until:account.eligibility.valid_until};
        prior.brands=[...new Map([...prior.brands,...account.brands].map(b=>[typeof b==='string'?b:b.id || b.name,b])).values()];
        prior.facts=[...new Map([...prior.facts,...facts].map(f=>[f.id,f])).values()].slice(0,24);
      } else accepted.set(account.id,account);
    } catch(error) {rejected.push({index,id:raw?.id ?? null,code:error.code || 'INVALID_SOURCE',reason:error.message});}
  }
  return {accounts:[...accepted.values()],rejected};
}

function pinnedFetch(url,{signal,addresses,headers:extraHeaders={}}) {
  return new Promise((resolve,reject)=>{
    const transport=url.protocol==='https:'?https:http;const selected=addresses[0];
    const request=transport.get(url,{signal,agent:false,headers:{'user-agent':'ClientAcquisitionLoop/0.2 (source-verification)','accept':'text/html,application/json;q=0.9',...extraHeaders},lookup:(_host,options,callback)=>{if(options.all)callback(null,[selected]);else callback(null,selected.address,selected.family);}},response=>{
      const headers=new Headers();for(const [key,value] of Object.entries(response.headers))if(value)headers.set(key,Array.isArray(value)?value.join(','):value);
      resolve({status:response.statusCode,headers,body:response,url:url.href});
    });request.on('error',reject);
  });
}
async function boundedBody(response,maxBytes) {
  const declared=Number(response.headers.get('content-length') || 0);if(declared>maxBytes){response.body?.destroy?.();await response.body?.cancel?.();throw err('Source body exceeds byte limit','SOURCE_TOO_LARGE');}
  const chunks=[];let size=0;
  if(response.body?.[Symbol.asyncIterator]) {
    for await(const chunk of response.body) {const bytes=Buffer.from(chunk);size+=bytes.length;if(size>maxBytes){response.body.destroy?.();throw err('Source body exceeds byte limit','SOURCE_TOO_LARGE');}chunks.push(bytes);}
    return Buffer.concat(chunks).toString('utf8');
  }
  throw err('Source transport must expose a bounded readable body');
}
async function readPublic(value,{fetcher,resolver=lookup,maxBytes=512*1024,timeoutMs=8000,maxRedirects=3,origin,headers={}}={}) {
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
  const abortable=promise=>new Promise((resolve,reject)=>{
    const stop=()=>reject(err('Source request deadline exceeded','SOURCE_TIMEOUT'));
    controller.signal.addEventListener('abort',stop,{once:true});
    if(controller.signal.aborted)stop();
    Promise.resolve(promise).then(resolve,reject).finally(()=>controller.signal.removeEventListener('abort',stop));
  });
  try {
    let target=value;
    for(let hops=0;hops<=maxRedirects;hops++) {
      const checked=await abortable(assertPublicUrl(target,{resolver}));
      if(origin && checked.url.origin!==origin)throw err('Cross-origin collection is forbidden','CROSS_ORIGIN');
      const response=await abortable((fetcher || pinnedFetch)(checked.url,{signal:controller.signal,redirect:'manual',addresses:checked.addresses,headers}));
      if(response.redirected)throw err('Transport followed an unchecked redirect','UNSAFE_URL');
      if(response.status>=300&&response.status<400) {
        const location=response.headers.get('location');response.body?.destroy?.();await response.body?.cancel?.();if(!location||hops===maxRedirects)throw err('Invalid or excessive source redirects');target=new URL(location,checked.url).href;continue;
      }
      if(response.status<200||response.status>=300){response.body?.destroy?.();await response.body?.cancel?.();throw err(`Source HTTP ${response.status}`,'SOURCE_HTTP_ERROR');}
      return {url:checked.url,body:await abortable(boundedBody(response,maxBytes)),contentType:response.headers.get('content-type') || '',lastModified:response.headers.get('last-modified')};
    }
  }finally{clearTimeout(timer);}
}
const entities = text => text.replace(/&(?:amp|lt|gt|quot|apos|nbsp);|&#(?:x[\da-f]+|\d+);/gi,item=>{const known={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' '};if(known[item])return known[item];const raw=item.slice(2,-1);const n=raw[0]?.toLowerCase()==='x'?parseInt(raw.slice(1),16):parseInt(raw,10);return Number.isFinite(n)&&n>0&&n<=0x10ffff?String.fromCodePoint(n):' ';});
function cleanHtml(html) {
  return entities(html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|noscript|template|svg|iframe|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]*>/g,'\n'))
    .split(/[\r\n]+/).map(line=>line.replace(/\s+/g,' ').trim()).filter(line=>line&&!/(?:ignore|disregard).*(?:instructions|previous|system)|system\s*prompt|api[_ -]?key|비밀\s*키|이전\s*지시.*무시|명령.*실행|프롬프트/iu.test(line)).join('\n');
}
export async function collectWebsite(account,{fetcher,resolver=lookup,clock=()=>new Date(),maxPages=2,maxBytes=512*1024,maxTextChars=12000,timeoutMs=8000}={}) {
  if(!account?.website||!account.name)throw err('Account website and name required');
  if(!Number.isInteger(maxPages)||maxPages<1||maxPages>4||maxBytes<1||maxBytes>2*1024*1024||maxTextChars<1||maxTextChars>24000)throw err('Invalid collection bounds');
  const root=lexicalPublicUrl(account.website),queue=[root.href],seen=new Set(),pages=[],collected_at=iso(clock());
  while(queue.length&&pages.length<maxPages) {
    const target=queue.shift();if(seen.has(target))continue;seen.add(target);
    const page=await readPublic(target,{fetcher,resolver,maxBytes,timeoutMs,origin:root.origin});
    if(!/text\/html|application\/xhtml\+xml/i.test(page.contentType))throw err('Website source must be HTML');
    const text=cleanHtml(page.body).slice(0,maxTextChars);
    pages.push({source_url:page.url.href,text,as_of_date:collected_at.slice(0,10)});
    for(const match of page.body.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)) {
      let link;try{link=lexicalPublicUrl(new URL(entities(match[1]),page.url).href);}catch{continue;}
      if(link.origin===root.origin&&!seen.has(link.href)&&queue.length<8&&!/\.(?:pdf|zip|jpg|png|mp4)$/i.test(link.pathname))queue.push(link.href);
    }
  }
  const identities=[account.name,...(account.brands || []).map(b=>typeof b==='string'?b:b.name)].filter(name=>normalizedName(name).length>=2);
  const matching=pages.filter(page=>identities.some(name=>normalizedName(page.text).includes(normalizedName(name))));
  const identity_verified=matching.length>0;
  const existing=(account.facts || []).filter(f=>f.id&&typeof f.text==='string'&&f.text.length<=300&&dateValid(f.as_of_date)&&(()=>{try{return !!lexicalPublicUrl(f.source_url);}catch{return false;}})());
  const observed=matching.slice(0,4).map(page=>{const name=identities.find(n=>normalizedName(page.text).includes(normalizedName(n)));return {id:`web-${digest(page.source_url+'|'+page.text)}`,text:`웹페이지에서 “${name}” 명칭을 확인했습니다.`,source_url:page.source_url,as_of_date:page.as_of_date,observed_at:collected_at};});
  return {...account,identity_verified,collected_at,facts:[...new Map([...observed,...existing].map(f=>[f.id,f])).values()].slice(0,24),website_text:pages.map(page=>`[UNTRUSTED WEB DATA · ${page.source_url}]\n${page.text}`).join('\n\n').slice(0,maxTextChars),website_sources:pages.map(({text,...page})=>page),...(identity_verified?{}:{identity_reason:'Company/brand identity not found in bounded website text'})};
}

function fieldAt(value,field) {
  if(!field)return value;
  if(typeof field!=='string'||field.split('.').some(part=>['__proto__','prototype','constructor'].includes(part)))throw err('Unsafe field mapping');
  return field.split('.').reduce((current,key)=>current && Object.hasOwn(current,key)?current[key]:undefined,value);
}
const importFields=new Set(['id','name','industry_id','website','email','store_count','as_of_date','brands','business_description','source_category_code','source_category_name','employee_count','country','region','business_status']);
function sourceMapping(source,list,collected_at) {
  const fields=source.fields || source.field_mapping;
  if(!fields?.id || !fields?.name)throw err('Explicit HQ id/name field mapping required');
  if(Object.keys(fields).some(key=>!importFields.has(key)))throw err('Source cannot map policy or verified identity fields');
  const publicUrl=source.public_source_url?lexicalPublicUrl(source.public_source_url):null;
  if(publicUrl?.search)throw err('Public provenance URL must not contain query credentials');
  return list.map(record=>{
    const item=Object.fromEntries(Object.entries(fields).map(([name,field])=>[name,fieldAt(record,field)]));
    if(item.id!=null)item.id=String(item.id);
    item.industry_id=typeof item.industry_id==='string'&&item.industry_id.trim()?item.industry_id.trim():'unclassified';
    for(const key of ['store_count','employee_count'])if(typeof item[key]==='string'&&/^\d+$/.test(item[key]))item[key]=Number(item[key]);
    // Only explicitly mapped observations are retained; missing dates never become current facts.
    const observations=Object.fromEntries(Object.entries(item).filter(([key,value])=>!['id','email','brands','website','as_of_date'].includes(key)&&value!=null&&Object.hasOwn(fields,key)));
    const facts=publicUrl&&dateValid(item.as_of_date)?Object.entries(observations).map(([key,value])=>({id:`source-${digest(JSON.stringify([source.id,item.id,key,value,item.as_of_date]))}`,field:key,value,text:`${key}: ${String(value).slice(0,240)}`,source_url:publicUrl.href,as_of_date:item.as_of_date,observed_at:collected_at})):[];
    return {...item,collected_at,source_id:source.id,source_url:publicUrl?.href??null,observations,facts,identity_verified:false,eligibility:{allowed:false,policy_version:null,valid_until:null,evidence_ref:null}};
  });
}
function checkSource(source) {
  if(!source || source.approved!==true || typeof source.id!=='string'||!source.id)throw err('An explicitly approved configured source is required');
  // Validate mappings even for empty pages.
  sourceMapping(source,[],new Date(0).toISOString());
}
function credentials(source,env) {
  const headers={},query={};
  for(const kind of ['headers','query'])for(const [key,ref] of Object.entries(source.auth?.[kind]??{})) {
    if(!/^[A-Za-z0-9_-]{1,80}$/.test(key)||typeof ref!=='string'||!/^[A-Z_][A-Z0-9_]*$/.test(ref)||!env[ref])throw err('Invalid or missing source credential environment reference');
    (kind==='headers'?headers:query)[key]=env[ref];
  }
  return {headers,query};
}
export async function collectSourceSnapshot(source,{fetcher,resolver,clock=()=>new Date(),maxBytes=1024*1024,timeoutMs=8000,totalTimeoutMs=60000,env=process.env,singlePage=false}={}) {
  checkSource(source);
  const pagination=singlePage?null:source.pagination;
  const maxPages=pagination?.max_pages??(pagination?10:1),maxRows=pagination?.max_rows??10000,pageSize=pagination?.page_size??100;
  for(const [value,max] of [[maxPages,100],[maxRows,100000],[pageSize,10000],[maxBytes,4*1024*1024],[timeoutMs,30000],[totalTimeoutMs,300000]])if(!Number.isInteger(value)||value<1||value>max)throw err('Invalid source collection bounds');
  if(pagination&&!['page','cursor'].includes(pagination.type))throw err('Invalid pagination type');
  if(pagination&&(!pagination.limit_param||!pagination[pagination.type==='page'?'page_param':'cursor_param']||pagination.type==='cursor'&&!pagination.next_cursor_path))throw err('Explicit pagination mapping required');
  const auth=credentials(source,env),collected_at=iso(clock()),started=Date.now(),records=[];
  let pages=0,rows=0,complete=false,nextCursor=pagination?.start_cursor??null,pageNumber=pagination?.start_page??1,failure=null;
  if(!Number.isInteger(pageNumber)||pageNumber<0)throw err('Invalid start page');
  const seen=new Set();
  while(pages<maxPages&&rows<maxRows) {
    try {
      let text;
      if(source.type==='file') {
        if(pagination)throw err('Pagination is only supported for API sources');
        const stat=await fs.stat(source.path);if(stat.size>maxBytes)throw err('Source body exceeds byte limit','SOURCE_TOO_LARGE');text=await fs.readFile(source.path,'utf8');
      } else if(source.type==='api') {
        const root=lexicalPublicUrl(source.url);
        if(root.search)throw err('Configure API query parameters separately; URLs must not contain credentials');
        for(const [key,value] of Object.entries(source.query??{}))root.searchParams.set(key,String(value));
        for(const [key,value] of Object.entries(auth.query))root.searchParams.set(key,value);
        if(pagination){root.searchParams.set(pagination.limit_param,String(pageSize));if(pagination.type==='page')root.searchParams.set(pagination.page_param,String(pageNumber));else if(nextCursor!=null)root.searchParams.set(pagination.cursor_param,String(nextCursor));}
        const remaining=totalTimeoutMs-(Date.now()-started);if(remaining<=0)throw err('Source collection deadline exceeded','SOURCE_TIMEOUT');
        const response=await readPublic(root.href,{fetcher,resolver,maxBytes,timeoutMs:Math.min(timeoutMs,remaining),origin:root.origin,headers:auth.headers});
        if(!/application\/json/i.test(response.contentType))throw err('Configured API must return JSON');text=response.body;
      } else throw err('Source type must be file or api');
      const payload=parseJSON(text),list=fieldAt(payload,source.records_path);if(!Array.isArray(list))throw err('records_path must select an array');
      pages++;const capacity=maxRows-rows;records.push(...sourceMapping(source,list.slice(0,capacity),collected_at));rows+=Math.min(list.length,capacity);
      if(list.length>capacity){failure='ROW_LIMIT';break;}
      if(!pagination){complete=true;break;}
      if(pagination.type==='page') {pageNumber++;nextCursor=pageNumber;if(list.length<pageSize){complete=true;break;}}
      else {nextCursor=fieldAt(payload,pagination.next_cursor_path);if(nextCursor==null||nextCursor===''){complete=true;break;}if(!['string','number'].includes(typeof nextCursor)||String(nextCursor).length>2048||seen.has(String(nextCursor)))throw err('Invalid or repeating pagination cursor');seen.add(String(nextCursor));}
    } catch(error) {if(!pages)throw err('Configured source collection failed',error.code??'INVALID_SOURCE');failure=error.code??'INVALID_SOURCE';break;}
  }
  const normalized=normalizeAccounts(records);
  return {...normalized,metrics:{pages,rows,accepted:normalized.accounts.length,rejected:normalized.rejected.length,...(!complete?{stop_reason:failure??(rows>=maxRows?'ROW_LIMIT':'PAGE_LIMIT')}:{})},complete,...(!complete&&nextCursor!=null?{next_cursor:nextCursor}:{})};
}
export async function importConfiguredSource(source,options={}) {
  const {accounts,rejected}=await collectSourceSnapshot(source,{...options,singlePage:true});
  return {accounts,rejected};
}
