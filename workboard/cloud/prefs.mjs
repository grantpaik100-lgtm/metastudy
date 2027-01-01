// Settings of one person: colour, time zone and repeating reminders. One private row per person in the presence table.
import {HttpError} from './store.mjs';
export const THEMES=['purple','blue','green','pink','orange','gray','rainbow'],HOME='Asia/Seoul';
export const prefsKey=(board,user)=>`prefs|${board}|${user}`;
export const validZone=zone=>{try{new Intl.DateTimeFormat('en-US',{timeZone:zone});return typeof zone==='string'&&zone.length<60;}catch{return false;}};
export const DEFAULTS={theme:'purple',tz:'auto',zone:HOME,reminders:[],seen:[]};
export const readPrefs=row=>{try{return {...DEFAULTS,...JSON.parse(row.editing)};}catch{return {...DEFAULTS};}};
export function createPrefs(store){
 const read=async user=>readPrefs(await store.first('presence',{client_id:`eq.${prefsKey(store.boardId,user.id)}`,user_id:`eq.${user.id}`,select:'editing'}));
 async function save(user,b,clock=Date.now()){
  const old=await read(user),next={...old};
  if(b?.theme!==undefined){if(!THEMES.includes(b.theme))throw new HttpError(400,'색을 다시 골라주세요.');next.theme=b.theme;}
  if(b?.tz!==undefined){if(!['auto',HOME,'Europe/Helsinki'].includes(b.tz))throw new HttpError(400,'시간대를 다시 골라주세요.');next.tz=b.tz;}
  if(b?.zone!==undefined){if(!validZone(b.zone))throw new HttpError(400,'이 기기의 시간대를 확인하지 못했어요.');next.zone=b.zone;}
  if(next.tz!=='auto')next.zone=next.tz;
  // Notices this person has already read.
  if(b?.seen!==undefined){if(!Array.isArray(b.seen)||b.seen.length>100||!b.seen.every(id=>typeof id==='string'&&/^[\w-]{8,40}$/.test(id)))throw new HttpError(400,'알림을 다시 확인해주세요.');next.seen=[...new Set(b.seen)];}
  if(b?.reminders!==undefined){
   if(!Array.isArray(b.reminders)||b.reminders.length>20)throw new HttpError(400,'반복 알림은 20개까지 만들 수 있어요.');
   next.reminders=b.reminders.map(r=>{
    const text=typeof r?.text==='string'?r.text.trim():'',days=Array.isArray(r?.days)?[...new Set(r.days)].sort():[];
    if(!text||text.length>100)throw new HttpError(400,'알림 문구를 100자 안으로 적어주세요.');
    if(typeof r.id!=='string'||!/^[\w-]{8,40}$/.test(r.id)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time||'')||!days.length||!days.every(d=>Number.isInteger(d)&&d>=0&&d<7))throw new HttpError(400,'알림 시각과 요일을 확인해주세요.');
    const item={id:r.id,text,time:r.time,days,on:r.on!==false},before=old.reminders.find(o=>o.id===r.id);
    // A new time counts from now, so setting 8:00 at 8:10 does not ring at once.
    const same=before&&['text','time','on'].every(k=>before[k]===item[k])&&String(before.days)===String(days);
    return {...item,since:same?before.since:new Date(clock).toISOString()};
   });
   if(new Set(next.reminders.map(r=>r.id)).size!==next.reminders.length)throw new HttpError(400,'알림을 다시 저장해주세요.');
  }
  await store.rest('workboard_presence',{on_conflict:'client_id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{board_id:store.boardId,client_id:prefsKey(store.boardId,user.id),user_id:user.id,name:user.username,color:'#2563eb',editing:JSON.stringify(next),mode:null,seen_at:new Date(clock).toISOString()}});
  return next;
 }
 return {read,save};
}
