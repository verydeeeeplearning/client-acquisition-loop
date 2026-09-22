import { createHash, randomUUID } from 'node:crypto';
export const id = (prefix='') => prefix + randomUUID();
export const iso = value => new Date(value).toISOString();
export const hours = (date,n) => iso(new Date(date).getTime()+n*3600000);
export function canonical(value) {
  if(value instanceof Date)return JSON.stringify(value.toISOString());
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value && typeof value==='object')return '{'+Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
  return JSON.stringify(value);
}
export const hash = value => createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:canonical(value)).digest('hex');
export function requireValue(condition, message, code='INVALID_INPUT') {
  if(!condition)throw Object.assign(new Error(message),{code});
}
export const escaped = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function safeError(error) {
  return String(error?.message??error).replace(/(?:Bearer\s+|(?:api[_-]?key|password|secret)=)[^\s&,]+/gi,'[redacted]').slice(0,500);
}
export async function audit(tx,type,data={},now=new Date()) {
  await tx.query('INSERT INTO audit_events(id,type,account_id,batch_id,data,created_at) VALUES($1,$2,$3,$4,$5,$6)',[id(),type,data.account_id??null,data.batch_id??null,data,iso(now)]);
}
