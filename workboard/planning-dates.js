import {away,localItem} from './my-time.js';
export function koreaToday(now=new Date()){const p=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);return ['year','month','day'].map(t=>p.find(v=>v.type===t).value).join('-');}
export function monthDays(month){const [y,m]=month.split('-').map(Number),first=new Date(Date.UTC(y,m-1,1)),start=1-first.getUTCDay();return Array.from({length:42},(_,i)=>new Date(Date.UTC(y,m-1,start+i)).toISOString().slice(0,10));}
export function moveMonth(month,direction){const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m-1+direction,1)).toISOString().slice(0,7);}
export function onDate(item,day){const start=item.start_date||item.due_date,end=item.due_date||item.start_date;return Boolean(start&&start<=day&&end>=day);}
// Reads as this person's own clock, with the Korean time beside it. A day without a time never moves.
export function dateLabel(item){
 const plain=label(item),mine=item.start_time||item.due_time?label(localItem(item)):plain;if(!away()||mine===plain)return plain;
 const day=(item.start_date||item.due_date),sameDay=mine.startsWith(day+' ')&&plain.startsWith(day+' ')&&!plain.includes(' ~ '+(item.due_date||day));
 return `${mine} (한국 ${sameDay?plain.slice(day.length+1):plain})`;
}
function label(item){const first=item.start_date||item.due_date,last=item.due_date||item.start_date;if(!first)return '날짜 미정';if(first===last){const times=[item.start_time,item.due_time].filter(Boolean);return first+(times.length?' '+[...new Set(times)].join(' ~ '):'');}return first+(item.start_time?' '+item.start_time:'')+' ~ '+last+(item.due_time?' '+item.due_time:'');}
