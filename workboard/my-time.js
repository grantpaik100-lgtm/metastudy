// Everything is stored in Korean time. This file only decides how a time looks to the person reading it.
export const HOME='Asia/Seoul';
export const deviceZone=()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||HOME;}catch{return HOME;}};
let zone=deviceZone();
export const setZone=next=>{zone=next||deviceZone();};
export const myZone=()=>zone;
const formats=new Map();
// What the clock on the wall shows in a zone at one instant.
export function wall(ms,where=zone){
 if(!formats.has(where))formats.set(where,new Intl.DateTimeFormat('en-US',{timeZone:where,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}));
 const p=Object.fromEntries(formats.get(where).formatToParts(new Date(ms)).map(v=>[v.type,v.value]));return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`};
}
const utc=(date,time)=>Date.parse(`${date}T${time}:00Z`);
// The instant when the clock in a zone shows this date and time.
export function instant(date,time,where=zone){const want=utc(date,time);let ms=want;for(let i=0;i<3;i++){const w=wall(ms,where),off=want-utc(w.date,w.time);if(!off)break;ms+=off;}return ms;}
export const away=(ms=Date.now())=>{const a=wall(ms),b=wall(ms,HOME);return a.date!==b.date||a.time!==b.time;};
export const fromKorea=(date,time)=>wall(instant(date,time,HOME));
export const myToday=()=>wall(Date.now()).date;
const short=d=>`${Number(d.slice(5,7))}/${Number(d.slice(8))}`;
// "16:00 (한국 23:00)", with the Korean date when it is another day.
export function both(date,time){const mine=fromKorea(date,time);return mine.date===date&&mine.time===time?time:`${mine.time} (한국 ${mine.date===date?'':short(date)+' '}${time})`;}
// A dated copy as this person sees it. Days without a clock time, such as deadlines, never move.
export function localItem(item){
 if(!item.start_time&&!item.due_time)return item;const next={...item};
 if(item.start_date&&item.start_time){const m=fromKorea(item.start_date,item.start_time);next.start_date=m.date;next.start_time=m.time;if(!item.due_time&&item.due_date===item.start_date)next.due_date=m.date;}
 if(item.due_date&&item.due_time){const m=fromKorea(item.due_date,item.due_time);next.due_date=m.date;next.due_time=m.time;if(!item.start_time&&item.start_date===item.due_date)next.start_date=m.date;}
 return next;
}
// An instant from the server, shown the same way.
export function moment(value){const ms=Date.parse(value),m=wall(ms),k=wall(ms,HOME);return `${short(m.date)} ${m.time}${away(ms)?` (한국 ${k.date===m.date?'':short(k.date)+' '}${k.time})`:''}`;}
