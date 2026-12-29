// Weekly availability and phone reminders. All dates and times are Asia/Seoul.
import {HttpError} from './store.mjs';
import {koreaToday} from '../planning-dates.js';
import {sendPush,validEndpoint,validKeys} from './push.mjs';
const MINUTE=60000,DAY=86400000;
export const FIRST_HOUR=9,LAST_HOUR=23,MEETING_LEAD=30,CHECKIN_FROM=21*60+30,CHECKIN_UNTIL=22*60;
export function cleanSlots(value){
 if(!Array.isArray(value)||value.length>7*24||!value.every(v=>Number.isInteger(v)&&v>=0&&v<7*24&&v%24>=FIRST_HOUR&&v%24<=LAST_HOUR))throw new HttpError(400,'가능한 시간을 다시 골라주세요.');
 return [...new Set(value)].sort((a,b)=>a-b);
}
export function createSchedule(store,{env=process.env,origin='',request=fetch}={}){
 const scope={board_id:`eq.${store.boardId}`};
 const vapid=env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY?{publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY,subject:origin}:null;
 const ready=()=>{if(!vapid)throw new HttpError(503,'알림 설정이 아직 끝나지 않았어요.');};
 const members=()=>store.rows('members',{enabled:'eq.true',select:'id,username'});
 async function availability(){
  const [people,profiles,rows]=await Promise.all([members(),store.rows('profiles',{...scope,select:'user_id,display_name'}),store.rows('availability',{...scope,select:'user_id,slots,updated_at'})]);
  return {members:people.map(m=>{const row=rows.find(r=>r.user_id===m.id);return {id:m.id,name:profiles.find(p=>p.user_id===m.id)?.display_name||m.username,slots:row?.slots??null,updatedAt:row?.updated_at??null};}),firstHour:FIRST_HOUR,lastHour:LAST_HOUR};
 }
 async function saveAvailability(user,b){
  const slots=cleanSlots(b?.slots);
  await store.rest('workboard_availability',{on_conflict:'board_id,user_id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{board_id:store.boardId,user_id:user.id,slots,updated_at:new Date().toISOString()}});
  return {ok:true,slots};
 }
 const pushConfig=()=>({publicKey:vapid?.publicKey||null});
 async function subscribe(user,b){
  ready();const {endpoint,keys}=b?.subscription||{};
  if(!validEndpoint(endpoint)||!validKeys(keys?.p256dh,keys?.auth))throw new HttpError(400,'이 기기의 알림 주소를 확인하지 못했어요.');
  // One device belongs to whoever turned notifications on last.
  await store.rest('workboard_push_subscriptions',{on_conflict:'endpoint'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{endpoint,board_id:store.boardId,user_id:user.id,p256dh:keys.p256dh,auth:keys.auth}});
  return {ok:true};
 }
 async function unsubscribe(user,b){
  if(!validEndpoint(b?.endpoint))throw new HttpError(400,'이 기기의 알림 주소를 확인하지 못했어요.');
  await store.remove('push_subscriptions',{...scope,endpoint:`eq.${b.endpoint}`,user_id:`eq.${user.id}`});return {ok:true};
 }
 async function deliver(devices,message,ttl){
  const results=await Promise.all(devices.map(d=>sendPush(d,message,vapid,{request,ttl})));
  await Promise.all(devices.filter((_,i)=>results[i]==='gone').map(d=>store.remove('push_subscriptions',{...scope,endpoint:`eq.${d.endpoint}`})));
  return results;
 }
 async function test(user){
  ready();const devices=await store.rows('push_subscriptions',{...scope,user_id:`eq.${user.id}`});
  const results=await deliver(devices,{title:'알림이 잘 와요',body:'회의 30분 전과 평일 밤 두 줄 쓸 시간에 알려드릴게요.',url:'/#todos/time',tag:'test'},300);
  if(!results.includes('sent'))throw new HttpError(409,'알림을 보낸 기기가 없어요. 이 기기에서 알림을 다시 켜주세요.');
  return {ok:true,sent:results.filter(r=>r==='sent').length};
 }
 // Called every five minutes. A claimed key makes repeated or overlapping runs send once.
 async function run(clock=Date.now()){
  ready();const today=koreaToday(new Date(clock)),tomorrow=koreaToday(new Date(clock+DAY)),jobs=[];
  const [people,devices,events]=await Promise.all([members(),store.rows('push_subscriptions',{...scope,limit:200}),store.rows('plan_items',{...scope,kind:'eq.event',event_type:'eq.회의',archived:'eq.false',start_date:`in.(${today},${tomorrow})`})]);
  const active=devices.filter(d=>people.some(p=>p.id===d.user_id)),users=[...new Set(active.map(d=>d.user_id))];
  for(const e of events){
   if(!e.start_time||['done','cancelled'].includes(e.status))continue;
   const left=Date.parse(`${e.start_date}T${e.start_time}:00+09:00`)-clock;if(left<=0||left>MEETING_LEAD*MINUTE)continue;
   for(const user of users)jobs.push({user,key:`meeting:${e.id}:${e.start_date}T${e.start_time}:${user}`,ttl:Math.ceil(left/1000),message:{title:`${e.start_time} 회의 · ${Math.ceil(left/MINUTE)}분 전`,body:e.title,url:'/#todos/'+e.id,tag:'meeting-'+e.id}});
  }
  const midnight=Date.parse(today+'T00:00:00+09:00'),minute=(clock-midnight)/MINUTE,weekday=new Date(today).getUTCDay();
  if(minute>=CHECKIN_FROM&&minute<CHECKIN_UNTIL&&weekday>0&&weekday<6){
   const posts=await store.rows('chat',{...scope,channel:'eq.체크인',room_id:'is.null',reply_to:'is.null',created_at:`gte.${new Date(midnight).toISOString()}`,select:'user_id'});
   for(const user of users)if(!posts.some(p=>p.user_id===user))jobs.push({user,key:`checkin:${today}:${user}`,ttl:Math.ceil((CHECKIN_UNTIL-minute)*60),message:{title:'오늘 두 줄 남길 시간이에요',body:'오늘 한 것, 막힌 것을 밤 10시까지 적어주세요.',url:'/#chat/체크인',tag:'checkin'}});
  }
  let sent=0,failed=0;
  for(const job of jobs){
   const claimed=await store.rest('workboard_push_sent',{on_conflict:'board_id,key'},{method:'POST',prefer:'resolution=ignore-duplicates,return=representation',body:{board_id:store.boardId,key:job.key}});
   if(!claimed?.length)continue;
   const results=await deliver(active.filter(d=>d.user_id===job.user),job.message,job.ttl);
   if(results.includes('sent'))sent++;
   else if(results.includes('failed')){failed++;await store.remove('push_sent',{...scope,key:`eq.${job.key}`});}
  }
  await store.remove('push_sent',{...scope,created_at:`lt.${new Date(clock-30*DAY).toISOString()}`});
  return {ok:true,sent,failed};
 }
 return {availability,saveAvailability,pushConfig,subscribe,unsubscribe,test,run};
}
