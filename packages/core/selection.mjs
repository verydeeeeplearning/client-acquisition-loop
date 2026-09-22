import {requireValue} from './util.mjs';

export function selectAccounts(accounts,audience){
 const ranked=[...accounts].sort((a,b)=>(b.fit_score??b.store_count??0)-(a.fit_score??a.store_count??0)||a.id.localeCompare(b.id));
 const total=audience.max_new_accounts_per_week;
 if(audience.allocation!=='balanced')return ranked.slice(0,total);
 const groups=audience.industry_ids.map(industry=>({industry,items:ranked.filter(a=>a.industry_id===industry),selected:0,cap:audience.category_limits?.[industry]?.max_per_batch??total}));
 for(const group of groups)requireValue(Number.isInteger(group.cap)&&group.cap>=0,'Invalid category cap: '+group.industry);
 const selected=[];
 while(selected.length<total){
  let changed=false;
  for(const group of groups){if(selected.length===total)break;if(group.selected<group.cap&&group.items.length){selected.push(group.items.shift());group.selected++;changed=true;}}
  if(!changed)break;
 }
 return selected;
}
