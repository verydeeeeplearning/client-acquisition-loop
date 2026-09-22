import { iso, requireValue } from './util.mjs';
const OFFSET=9*3600000;
const WEEKDAYS=['SUN','MON','TUE','WED','THU','FRI','SAT'];
export function kstParts(now) {
 const d=new Date(new Date(now).getTime()+OFFSET);
 return {date:d.toISOString().slice(0,10),time:d.toISOString().slice(11,16),weekday:WEEKDAYS[d.getUTCDay()]};
}
export function weekStart(now) {
 const d=new Date(new Date(now).getTime()+OFFSET);
 d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));d.setUTCHours(0,0,0,0);
 return iso(d.getTime()-OFFSET);
}
export function inWindow(now,delivery) {
 const p=kstParts(now);
 return delivery.allowed_weekdays.includes(p.weekday) && !(delivery.holidays??[]).includes(p.date) &&
 p.time>=delivery.local_window_start && p.time<delivery.local_window_end;
}
export function nextWindow(now,delivery) {
 if(inWindow(now,delivery))return iso(now);
 const p=kstParts(now);const [h,m]=delivery.local_window_start.split(':').map(Number);
 let candidate=new Date(p.date+'T00:00:00.000Z').getTime()-OFFSET+h*3600000+m*60000;
 if(candidate<new Date(now).getTime())candidate+=86400000;
 for(let i=0;i<370;i++,candidate+=86400000)if(inWindow(candidate,delivery))return iso(candidate);
 throw new Error('No sending window exists within one year');
}
export function businessDaysAfter(now,n,delivery) {
 requireValue(Number.isInteger(n)&&n>=0,'Business day interval must be nonnegative');
 let candidate=new Date(now).getTime();
 while(n>0){candidate+=86400000;const p=kstParts(candidate);if(!['SAT','SUN'].includes(p.weekday)&&!(delivery.holidays??[]).includes(p.date))n--;}
 return nextWindow(candidate,delivery);
}
