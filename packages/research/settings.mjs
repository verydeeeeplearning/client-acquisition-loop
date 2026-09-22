import defaultPolicy from '../../config/scoring.default.json' with {type:'json'};
import defaultTaxonomy from '../../config/taxonomy.default.json' with {type:'json'};
import {validateScoringPolicy,validateTaxonomy} from './scoring.mjs';
import {requireValue} from '../core/util.mjs';
import {kstParts} from '../core/time.mjs';

export const researchMonth=now=>kstParts(now).date.slice(0,7);
export function researchSettings(config){
 const supplied=config.monthly_research??{};
 const value={enabled:false,max_accounts:200,max_age_days:45,category_sample_size:8,lease_seconds:300,...supplied,
  policy:structuredClone(supplied.scoring_policy??defaultPolicy),taxonomy:structuredClone(supplied.taxonomy??defaultTaxonomy)};
 validateScoringPolicy(value.policy);validateTaxonomy(value.taxonomy);
 for(const [name,max] of [['max_accounts',5000],['max_age_days',90],['category_sample_size',30],['lease_seconds',3600]])requireValue(Number.isInteger(value[name])&&value[name]>0&&value[name]<=max,'Invalid monthly_research.'+name);
 return value;
}
