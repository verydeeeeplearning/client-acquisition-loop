import fs from 'node:fs/promises';
import { loadFixture } from '../discovery/index.mjs';
import { validateIndustryPack,validateDemoScenario } from './index.mjs';
export async function loadMultiIndustryFixture({now=new Date()}={}) {
 const {config}=await loadFixture({now});
 const read=async name=>JSON.parse(await fs.readFile(new URL(`../../fixtures/multi-industry/${name}.json`,import.meta.url),'utf8'));
 const release=await read('product-release'),records=await read('accounts');
 for(const [industryId,industryPack] of Object.entries(release.industry_packs)){validateIndustryPack(industryPack);for(const id of industryPack.scenario_ids)validateDemoScenario(release.scenarios.find(s=>s.id===id),{industryId,industryPack,release});}
 config.campaign_id='fixture-multi-industry';config.audience.industry_ids=Object.keys(release.industry_packs);config.audience.max_new_accounts_per_week=8;
 config.agents={enabled:true,workflow_version:'smb-acquisition-v1',roles:{}};
 config.releases.proposal_format='category-v1';config.releases.summary_total_pages=6;
 config.improvement.experiment_policy_version='fixture-fixed-horizon-v1';
 config.improvement.experiment_policy={min_per_variant:2,enrollment_days:1,outcome_window_days:2,alpha:0.05,min_absolute_lift:0.05};
 config.releases.product_release_id=release.id;config.releases.industry_pack_release_ids=Object.fromEntries(Object.entries(release.industry_packs).map(([k,v])=>[k,v.id]));
 const timestamp=new Date(now).toISOString(),until=new Date(new Date(now).getTime()+30*86400000).toISOString();
 const accounts=records.map(r=>({...r,fixture_only:true,collected_at:timestamp,as_of_date:timestamp.slice(0,10),facts:[{id:`${r.id}-fixture-profile`,text:`가상 검증 데이터: ${r.name}의 합성 프로필이며 실제 업체의 관측 사실이 아닙니다.`,source_url:r.website,as_of_date:timestamp.slice(0,10),synthetic:true}],eligibility:{allowed:!r.suppressed&&r.identity_verified,policy_version:config.delivery.channel_policy_version,valid_until:until,evidence_ref:`fixture:${r.id}:synthetic-consent`}}));
 return {config,release,accounts};
}
