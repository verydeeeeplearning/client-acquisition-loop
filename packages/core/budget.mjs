import {requireValue} from './util.mjs';
// Reserves `amount` on every scope inside an open transaction. All scopes are checked
// before any is updated; `exhausted` names the first scope without room.
export async function reserveBudgetIn(tx,requestId,scopes,amount) {
 requireValue(Number.isFinite(amount)&&amount>=0,'Invalid budget amount');
 const previous=(await tx.query('SELECT * FROM budget_reservations WHERE id=$1',[requestId])).rows;
 if(previous.length){
  requireValue(previous.length===scopes.length&&previous.every(row=>scopes.some(scope=>scope.id===row.scope)&&Number(row.amount_usd)===amount&&row.status==='reserved'),'Budget request ID cannot be reused for changed scope, amount or a settled call','BUDGET_ID_CONFLICT');
  return {reused:true};
 }
 const ordered=[...scopes].sort((a,b)=>a.id.localeCompare(b.id));
 for(const scope of ordered){
  requireValue(Number.isFinite(scope.limit)&&scope.limit>0,'A positive budget limit is required','BUDGET_REQUIRED');
  await tx.query('INSERT INTO budgets(scope,limit_usd) VALUES($1,$2) ON CONFLICT DO NOTHING',[scope.id,scope.limit]);
  const room=(await tx.query('SELECT spent_usd+reserved_usd+$2::numeric<=$3::numeric AS fits FROM budgets WHERE scope=$1 FOR UPDATE',[scope.id,amount,scope.limit])).rows[0];
  if(!room.fits)return {reused:false,exhausted:scope.id};
 }
 for(const scope of ordered){
  await tx.query('UPDATE budgets SET limit_usd=$3,reserved_usd=reserved_usd+$2 WHERE scope=$1',[scope.id,amount,scope.limit]);
  await tx.query('INSERT INTO budget_reservations(id,scope,amount_usd) VALUES($1,$2,$3)',[requestId,scope.id,amount]);
 }
 return {reused:false};
}
export async function reserveBudget(db,requestId,scopes,amount) {
 return db.transaction(async tx=>{
  const result=await reserveBudgetIn(tx,requestId,scopes,amount);
  requireValue(!result.exhausted,'Budget exhausted: '+result.exhausted,'BUDGET_EXHAUSTED');
  return result;
 });
}
export async function settleBudget(db,requestId,actual) {
 if(actual===undefined||actual===null)return {status:'usage_unknown_reservation_retained'};
 requireValue(Number.isFinite(actual)&&actual>=0,'Invalid actual cost');
 return db.transaction(async tx=>{
  const rows=(await tx.query("SELECT * FROM budget_reservations WHERE id=$1 AND status='reserved' ORDER BY scope FOR UPDATE",[requestId])).rows;
  for(const row of rows){
   await tx.query('UPDATE budgets SET reserved_usd=reserved_usd-$2,spent_usd=spent_usd+$3 WHERE scope=$1',[row.scope,row.amount_usd,actual]);
   await tx.query("UPDATE budget_reservations SET status='settled',actual_usd=$3 WHERE id=$1 AND scope=$2",[requestId,row.scope,actual]);
  }
  return {status:'settled'};
 });
}
