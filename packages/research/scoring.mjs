import defaultTaxonomy from '../../config/taxonomy.default.json' with {type:'json'};

export const CRITERIA = Object.freeze(['service_fit','workflow_burden','digital_gap','operational_complexity','business_scale','change_trigger']);
const fail = message => { throw Object.assign(new Error(message), {code:'INVALID_SCORING_INPUT'}); };
const need = (condition,message) => {if(!condition)fail(message);};
const number = (v,min,max) => Number.isFinite(v)&&v>=min&&v<=max;
const round = v => Math.round(v*1e8)/1e8;
const normalize = v => String(v??'').trim().normalize('NFKC').toLowerCase();
const provenance = f => Boolean(f?.id&&typeof f.text==='string'&&f.text.trim()&&(f.source_url||f.source_ref||f.source||f.synthetic===true));

export function validateScoringPolicy(policy) {
  need(policy&&typeof policy.id==='string'&&policy.id&&typeof policy.version==='string'&&policy.version,'Policy identity required');
  need(policy.weights&&Object.keys(policy.weights).length===CRITERIA.length&&CRITERIA.every(k=>number(policy.weights[k],0,100)),'Exactly six valid criterion weights required');
  need(Math.abs(Object.values(policy.weights).reduce((a,b)=>a+b,0)-100)<1e-8,'Weights must sum to 100');
  const t=policy.thresholds,g=t?.grades;
  need(g&&['A','B','C'].every(k=>number(g[k],0,100))&&g.A>g.B&&g.B>g.C,'Grade thresholds must descend A > B > C');
  need(number(t.min_coverage,0,1)&&number(t.min_classification_confidence,0,1)&&number(t.min_candidate_score,0,100)&&number(t.min_service_fit??3,0,5),'Invalid gate thresholds');
  for(const [criterion,rule] of Object.entries(policy.numeric_bands??{})) {
    need(['business_scale','operational_complexity'].includes(criterion)&&['store_count','employee_count'].includes(rule.field),'Unsupported numeric band field or criterion');
    need(Array.isArray(rule.bands)&&rule.bands.length>0&&rule.bands[0].min===0,'Numeric bands must start at zero');
    need(rule.bands.every((b,i)=>number(b.min,0,Number.MAX_SAFE_INTEGER)&&number(b.value,0,5)&&(i===0||b.min>rule.bands[i-1].min)),'Invalid numeric bands');
  }
  return true;
}

export function validateTaxonomy(taxonomy) {
  need(taxonomy?.id&&taxonomy.version&&Array.isArray(taxonomy.categories)&&taxonomy.categories.length>0,'Taxonomy identity and categories required');
  const seen=new Set();
  for(const c of taxonomy.categories) {
    need(typeof c.id==='string'&&/^[a-z0-9_-]+$/.test(c.id)&&c.id!=='unclassified'&&!seen.has(c.id)&&typeof c.label==='string'&&c.label.trim(),'Invalid or duplicate taxonomy ID');
    seen.add(c.id);
    for(const field of ['aliases','source_codes'])need(Array.isArray(c[field])&&c[field].every(v=>typeof v==='string'&&v.trim()),'Taxonomy aliases/codes must be string arrays');
  }
  return true;
}

export function classifyFromSource(account,taxonomy=defaultTaxonomy) {
  validateTaxonomy(taxonomy);
  const facts=(account.facts??[]).filter(provenance);
  const names=[account.source_category_name,account.source_category,account.industry_id].filter(v=>typeof v==='string'&&v.trim()).map(normalize);
  const code=normalize(account.source_category_code);
  const matches=taxonomy.categories.filter(c=>names.some(n=>[c.id,c.label,...c.aliases].map(normalize).includes(n))||(code&&c.source_codes.map(normalize).includes(code)));
  // A source label is evidence only when accompanied by a provenance-bearing profile.
  if(matches.length!==1||!facts.length)return {industry_id:'unclassified',confidence:0,reason:matches.length>1?'Conflicting exact source categories':'No unique source category with provenance',fact_ids:[]};
  return {industry_id:matches[0].id,confidence:1,reason:'Exact configured source category mapping',fact_ids:facts.map(f=>f.id)};
}

export function scoreLead({account,assessment,release,policy,now,taxonomy=defaultTaxonomy}) {
  validateScoringPolicy(policy);validateTaxonomy(taxonomy);
  need(account&&assessment?.classification&&assessment.signals,'Account and assessment required');
  const facts=new Map();
  for(const f of account.facts??[]) {need(f?.id&&!facts.has(f.id),'Duplicate or missing fact ID');facts.set(f.id,f);}
  const refs=(ids,label)=>{need(Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.every(id=>facts.has(id)&&provenance(facts.get(id))),`Invalid evidence refs: ${label}`);};
  const classification=structuredClone(assessment.classification);
  need(number(classification.confidence,0,1)&&typeof classification.reason==='string','Invalid classification confidence/reason');
  need(classification.industry_id==='unclassified'||taxonomy.categories.some(c=>c.id===classification.industry_id),'Classification outside taxonomy');
  refs(classification.fact_ids,'classification');
  const features=new Set(release?.approved_at?(release.features??[]).filter(f=>['released','configurable'].includes(f.status)).map(f=>f.id):[]);
  const criteria={};let total=0,covered=0;
  for(const key of CRITERIA) {
    const raw=assessment.signals[key]??{value:null,reason:'No observation',fact_ids:[],feature_ids:[]};
    need(raw.value===null||number(raw.value,0,5),`Invalid criterion value: ${key}`);
    need(typeof raw.reason==='string',`Criterion reason required: ${key}`);
    refs(raw.fact_ids??[],key);
    need(Array.isArray(raw.feature_ids??[])&&(raw.feature_ids??[]).every(id=>features.has(id)),`Feature is not approved released/configurable: ${key}`);
    let value=raw.value,reason=raw.reason,factIds=raw.fact_ids??[];
    const band=policy.numeric_bands?.[key];
    if(band) {
      const observed=account[band.field];
      const matching=[...facts.values()].filter(f=>provenance(f)&&f.field===band.field&&f.value===observed);
      if(number(observed,0,Number.MAX_SAFE_INTEGER)&&matching.length) {
        value=band.bands.filter(b=>observed>=b.min).at(-1).value;
        factIds=matching.map(f=>f.id);reason=`Configured ${band.field} band; reported value ${observed}`;
      } else {value=null;factIds=[];reason=`Missing provenance-backed ${band.field}`;}
    }
    if(value!==null) {
      need(factIds.length>0,`Observed score requires evidence: ${key}`);
      if(key==='service_fit')need((raw.feature_ids??[]).length>0,'Service fit requires approved feature IDs');
      covered+=policy.weights[key];
    }
    const contribution=value===null?0:policy.weights[key]*value/5;
    total+=contribution;
    criteria[key]={value,reason,fact_ids:factIds,feature_ids:raw.feature_ids??[],weight:policy.weights[key],contribution:round(contribution)};
  }
  total=round(total);const coverage=round(covered/100),t=policy.thresholds;
  const hold_reasons=[];
  if(coverage<t.min_coverage)hold_reasons.push('insufficient_evidence_coverage');
  if(classification.industry_id==='unclassified'||classification.confidence<t.min_classification_confidence||!classification.fact_ids.length)hold_reasons.push('uncertain_classification');
  if(criteria.service_fit.value===null)hold_reasons.push('unknown_service_fit');
  const needs_research=hold_reasons.length>0;
  const exclusion_reasons=[];
  if(criteria.service_fit.value!==null&&criteria.service_fit.value<(t.min_service_fit??3))exclusion_reasons.push('service_fit_below_minimum');
  if(['closed','inactive'].includes(normalize(account.business_status)))exclusion_reasons.push('business_inactive');
  hold_reasons.push(...exclusion_reasons);
  const pack=release?.industry_packs?.[classification.industry_id];
  const catalogue=new Set((release?.features??[]).map(f=>f.id));
  const scenarios=new Set((release?.scenarios??[]).map(s=>s.id));
  const production_ready=Boolean(release?.approved_at&&!release.fixture_only&&pack?.approved_at&&!pack.fixture_only&&Array.isArray(pack.feature_ids)&&pack.feature_ids.every(id=>catalogue.has(id))&&pack.feature_ids.some(id=>features.has(id))&&Array.isArray(pack.scenario_ids)&&pack.scenario_ids.length&&pack.scenario_ids.every(id=>scenarios.has(id)));
  const date=now==null?null:new Date(now);need(date===null||Number.isFinite(date.getTime()),'Invalid score timestamp');
  return {policy_id:policy.id,policy_version:policy.version,release_id:release?.id??null,scored_at:date?.toISOString()??null,total,fit_score:total,grade:total>=t.grades.A?'A':total>=t.grades.B?'B':total>=t.grades.C?'C':'D',coverage,evidence_coverage:coverage,score_range:{min:total,max:round(total+100-covered)},classification,criteria,missing_criteria:CRITERIA.filter(k=>criteria[k].value===null),needs_research,candidate:!needs_research&&!exclusion_reasons.length&&total>=t.min_candidate_score,production_ready,hold_reasons,exclusion_reasons};
}

export function rankScoredLeads(leads) {
  return [...leads].sort((a,b)=>(b.fit_score??b.total)-(a.fit_score??a.total)||(String(a.account_id??a.id)<String(b.account_id??b.id)?-1:String(a.account_id??a.id)>String(b.account_id??b.id)?1:0));
}
