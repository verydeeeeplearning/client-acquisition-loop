import {loadMultiIndustryFixture} from '../industries/fixtures.mjs';
import {CRITERIA} from './scoring.mjs';

export async function loadMonthlyResearchFixture({now=new Date()}={}){
 const data=await loadMultiIndustryFixture({now});
 data.config.campaign_id='fixture-monthly-smb';
 data.config.releases.proposal_harness_enabled=true;
 data.config.monthly_research={enabled:true,max_accounts:200,max_age_days:45,category_sample_size:8,lease_seconds:300};
 data.config.schedules.monthly_research={day:1,local_time:'00:10'};
 const ratings={beauty_wellness:[5,4,4,3,3,2],cafe_restaurant:[4,4,3,4,3,3],education:[5,5,3,3,4,3],home_services:[4,3,4,4,3,2]};
 const base=data.accounts[0];
 data.accounts.push(
  {...base,id:'smb-low-service-fit',name:'가상 낮은 서비스 적합 업체',monthly_fixture_ratings:[1,5,5,5,5,5]},
  {...base,id:'smb-information-gap',name:'가상 조사 정보 부족 업체',monthly_fixture_ratings:[4,null,null,3,null,null]},
  {...base,id:'smb-category-conflict',name:'가상 업종 확인 필요 업체',source_category_name:'교육',monthly_fixture_ratings:[4,4,3,3,3,2]}
 );
 data.accounts=data.accounts.map(a=>{
  a={...a,website:'https://'+a.id.replaceAll('_','-')+'.example.com/',email:'contact@'+a.id.replaceAll('_','-')+'.example.com'};
  const values=a.monthly_fixture_ratings??ratings[a.industry_id]??[null,null,null,null,null,null];
  const feature=(data.release.industry_packs[a.industry_id]?.feature_ids??[]).find(id=>data.release.features.some(f=>f.id===id&&['released','configurable'].includes(f.status)));
  const facts=CRITERIA.flatMap((criterion,index)=>values[index]===null?[]:[{id:a.id+'-'+criterion,text:`합성 검증 관측: ${criterion} 기준 ${values[index]}단계로 설계한 테스트 사례입니다.`,criterion,value:values[index],feature_ids:criterion==='service_fit'&&feature?[feature]:[],source_url:a.website,as_of_date:new Date(now).toISOString().slice(0,10),synthetic:true}]);
  return {...a,facts:[{...a.facts[0],id:a.id+'-profile',text:'합성 검증 데이터: '+a.name+'. 실제 관측 정보가 아닙니다.',source_url:a.website},...facts],business_status:'active'};
 });
 return data;
}
