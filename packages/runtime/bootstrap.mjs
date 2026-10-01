import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {openDatabase,migrate} from '../db/index.mjs';
import {createService} from '../core/engine.mjs';
import {readConfig,validateConfig} from '../core/config.mjs';
import {configCampaign,registerRelease} from '../core/store.mjs';
import {hash,iso,requireValue} from '../core/util.mjs';
import {loadFixture} from '../discovery/index.mjs';
import {loadMultiIndustryFixture} from '../industries/fixtures.mjs';
import {loadMonthlyResearchFixture} from '../research/fixtures.mjs';
import {loadIndustryPacks} from '../industries/index.mjs';
import {HermesRoleRunner,FixtureRoleRunner} from '../agents/index.mjs';
import {JevClient,HermesGenerator,ResendProvider,LocalArtifactStore,S3ArtifactStore} from '../providers/index.mjs';

const readJson=async file=>JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''));
export function fixtureProvider({clock=()=>new Date()}={}) {
 const receipts=new Map();
 return {
  simulated:true,
  async send(message){
   const domain=String(message.to).split('@').at(-1);
   requireValue(/(?:^|\.)example\.(?:com|net|org)$|\.invalid$/.test(domain),'Fixture recipients must use reserved example addresses');
   const result=receipts.get(message.idempotencyKey)??{status:'accepted',provider_id:'mock-'+hash(message.idempotencyKey).slice(0,28),accepted_at:iso(clock())};
   receipts.set(message.idempotencyKey,result);return result;
  },
  async lookup(providerId){return [...receipts.values()].find(x=>x.provider_id===providerId)??null;},
  async listReceived(){return {data:[],has_more:false};}
 };
}

// The web entry reads already registered state. Only explicit local initialization
// or fixture mode migrates; a cold Vercel request never changes the schema.
export async function createServiceFromEnv({env=process.env,configPath,releasePath,accountsPath,dataDir,clock=()=>new Date(),initialize=false,migrateDatabase=false,inMemory=false}={}) {
 const web=Boolean(env.VERCEL)||env.CAL_DEPLOYMENT_ROLE==='web';
 let config=configPath?await readConfig(configPath):null;
 const mode=config?.mode??env.CAL_MODE??(web?'live':'fixture');
 requireValue(!web||mode!=='fixture','Fixture mode cannot run in the public web deployment');
 requireValue(!env.CAL_MODE||!config||config.mode===env.CAL_MODE,'CAL_MODE and campaign config disagree');
 const fixtureLoader=env.CAL_FIXTURE_SUITE==='monthly-research'?loadMonthlyResearchFixture:env.CAL_FIXTURE_SUITE==='multi-industry'?loadMultiIndustryFixture:loadFixture;
 const fixture=mode==='fixture'&&!configPath?await fixtureLoader({now:clock()}):null;
 if(fixture){
  config=fixture.config;
  if(env.CAL_FIXTURE_PROPOSAL_FORMAT){
   requireValue(['booklet-v1','booklet-6p'].includes(env.CAL_FIXTURE_PROPOSAL_FORMAT),'Fixture proposal format must be booklet-v1 or booklet-6p');
   config.releases.proposal_format=env.CAL_FIXTURE_PROPOSAL_FORMAT;
   config.releases.summary_total_pages=6;
  }
 }
 if(configPath&&env.CAL_FIXTURE_PROPOSAL_FORMAT)requireValue(config.releases.proposal_format===env.CAL_FIXTURE_PROPOSAL_FORMAT,'Explicit campaign and fixture proposal format disagree','CONFIG_MISMATCH');
 const root=path.resolve(dataDir??env.CAL_DATA_DIR??(web?path.join(os.tmpdir(),'cal-web'):'runtime/dev'));
 const db=await openDatabase({mode,url:env.DATABASE_URL,dataDir:inMemory?undefined:path.join(root,'db')});
 try{
  if(mode==='fixture'||migrateDatabase)await migrate(db);
  const schema=(await db.query('SELECT max(version)::integer version FROM schema_migrations')).rows[0]?.version;
  requireValue(schema>=3,'Database schema 3 is required. Run the explicit migrate command before starting this release.','SCHEMA_UPGRADE_REQUIRED');
  if(!config){
   requireValue(env.CAL_CAMPAIGN_ID,'Provide --config or CAL_CAMPAIGN_ID');
   config=(await db.query('SELECT config FROM campaigns WHERE id=$1',[env.CAL_CAMPAIGN_ID])).rows[0]?.config;
   requireValue(config,'Campaign is not initialized');validateConfig(config);
  }
  requireValue(config.mode===mode,'Stored campaign mode and deployment mode disagree');
  requireValue(config.releases.proposal_format!=='booklet-6p'||schema>=6,'Database schema 006 is required for six-page preparation','SCHEMA_UPGRADE_REQUIRED');
  let release=releasePath||env.CAL_RELEASE_FILE?null:fixture?.release;
  if(!release){
   const file=releasePath??env.CAL_RELEASE_FILE;
   release=file?await readJson(file):(await db.query('SELECT data FROM releases WHERE id=$1',[config.releases.product_release_id])).rows[0]?.data;
   requireValue(release,'Register an approved product release with the init command');
   if(file&&config.releases.industry_pack_files?.length)release={...release,industry_packs:{...release.industry_packs,...await loadIndustryPacks(config.releases.industry_pack_files)}};
  }
  requireValue(release.id===config.releases.product_release_id,'Explicit release and campaign product identity disagree','RELEASE_MISMATCH');
  for(const industry of config.audience.industry_ids)requireValue(release.industry_packs?.[industry]?.id===config.releases.industry_pack_release_ids[industry],'Explicit industry release and campaign disagree: '+industry,'RELEASE_MISMATCH');
  const accounts=accountsPath?await readJson(accountsPath):fixture?.accounts??[];
  requireValue(Array.isArray(accounts),'Accounts input must be an array','INVALID_INPUT');
  if(mode==='fixture'&&(configPath||accountsPath))for(const account of accounts){
   requireValue(account.fixture_only===true&&account.facts?.some(fact=>fact.synthetic===true)&&/^[^@\s]+@[^@\s]+$/.test(account.email??'')&&/(?:^|\.)example\.(?:com|net|org)$|\.invalid$/.test(account.email.split('@')[1]),'Explicit fixture accounts must be synthetic with reserved email recipients','FIXTURE_ONLY');
  }
  const effectiveEnv={...env,CAL_PUBLIC_BASE_URL:env.CAL_PUBLIC_BASE_URL||'http://127.0.0.1:4318'};
  const local=mode==='fixture'||mode==='dry_run'&&config.publication.target==='local';
  requireValue(!web||!local,'A cloud web runtime requires cloud publication');
  const store=local?new LocalArtifactStore({root:path.join(root,'objects')}):new S3ArtifactStore({bucket:env.CAL_S3_BUCKET,region:env.CAL_S3_REGION,endpoint:env.CAL_S3_ENDPOINT||undefined,credentials:{accessKeyId:env.AWS_ACCESS_KEY_ID,secretAccessKey:env.AWS_SECRET_ACCESS_KEY}});
  const provider=mode==='fixture'?fixtureProvider({clock}):env.RESEND_API_KEY?new ResendProvider({apiKey:env.RESEND_API_KEY}):{
   async send(){throw new Error('Live provider is not configured');},async lookup(){return null;}
  };
  const jev=mode!=='fixture'&&!web&&env.JEV_API_KEY?cfg=>cfg.models.jev_rollout==='disabled'?null:new JevClient({apiKey:env.JEV_API_KEY,model:cfg.models.jev_model}):null;
  const generator=mode!=='fixture'&&!web?cfg=>new HermesGenerator({command:env.HERMES_COMMAND||'hermes',profile:env.HERMES_PROFILE,model:cfg.models.primary_generation_model??undefined}):null;
  const agents=mode==='fixture'?new FixtureRoleRunner():web?null:cfg=>new HermesRoleRunner({command:env.HERMES_COMMAND||'hermes',profile:env.HERMES_PROFILE,model:cfg.models.primary_generation_model,roles:cfg.agents?.roles??{}});
  const service=createService({db,config,release,accounts,dataDir:root,store,provider,jev,generator,agents,env:effectiveEnv,clock});
  service.dataDir=root;
  if(mode==='fixture'||initialize){
   const existing=configPath&&(await db.query('SELECT id FROM campaigns WHERE id=$1',[config.campaign_id])).rows.length>0;
   if(initialize||!existing)await service.initialize();
   else await registerRelease(db,release);
   await configCampaign(db,config);
  }
  return service;
 }catch(error){await db.close();throw error;}
}
