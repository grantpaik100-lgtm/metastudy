// Weekly availability and phone reminders. All dates and times are Asia/Seoul.
import {HttpError} from './store.mjs';
import {koreaToday} from '../planning-dates.js';
import {sendPush,validEndpoint,validKeys} from './push.mjs';
const MINUTE=60000,DAY=86400000;
export const FIRST_HOUR=9,LAST_HOUR=23,MEETING_LEAD=30,CHECKIN_FROM=21*60+30,CHECKIN_UNTIL=22*60;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid=v=>{if(typeof v!=='string'||!UUID.test(v))throw new HttpError(400,'항목 ID를 확인해주세요.');return v.toLowerCase();};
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
 // Messages a teammate chooses to send, now or later.
 function sendTime(value,clock){
  if(value==null||value==='')return null;
  const at=typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(value)?Date.parse(value):NaN;
  if(!Number.isFinite(at)||at<=clock||at>clock+90*DAY)throw new HttpError(400,'보낼 시각은 지금부터 90일 안으로 정해주세요.');
  return at;
 }
 async function dispatch(row,clock){
  // Claiming the row first means two overlapping runs cannot both send it.
  const claimed=await store.patch('announcements',{...scope,id:`eq.${row.id}`,status:'eq.pending'},{status:'sent',sent_at:new Date(clock).toISOString()});
  if(!claimed?.length)return null;
  const [people,devices]=await Promise.all([members(),store.rows('push_subscriptions',{...scope,limit:200})]),result={};
  await Promise.all(row.recipients.filter(id=>people.some(p=>p.id===id)).map(async id=>{
   const own=devices.filter(d=>d.user_id===id),sent=await deliver(own,{title:row.author+'님의 알림',body:row.body,url:'/#todos/notify',tag:'notice-'+row.id},14400);
   result[id]=sent.includes('sent')?'sent':sent.includes('failed')?'failed':'no_device';
  }));
  await store.patch('announcements',{...scope,id:`eq.${row.id}`},{result});return result;
 }
 async function announce(user,b,channel='web',clock=Date.now()){
  ready();const id=uuid(b?.id),body=typeof b.message==='string'?b.message.trim():'';
  if(!body||body.length>200)throw new HttpError(400,'알림 내용을 200자 안으로 적어주세요.');
  const at=sendTime(b.sendAt,clock),[people,profiles,recent]=await Promise.all([members(),store.rows('profiles',{...scope,select:'user_id,display_name'}),store.rows('announcements',{...scope,author_id:`eq.${user.id}`,created_at:`gte.${new Date(clock-MINUTE).toISOString()}`,select:'id'})]);
  if(b.recipientIds!=null&&(!Array.isArray(b.recipientIds)||!b.recipientIds.length))throw new HttpError(400,'받는 사람을 골라주세요.');
  const recipients=[...new Set(b.recipientIds?b.recipientIds.map(uuid):people.map(p=>p.id))].sort();
  if(!recipients.every(r=>people.some(p=>p.id===r)))throw new HttpError(400,'받는 사람을 다시 골라주세요.');
  if(recent.length>=10&&!recent.some(r=>r.id===id))throw new HttpError(429,'알림을 너무 자주 보내고 있어요. 1분 뒤에 다시 보내주세요.');
  const row={id,board_id:store.boardId,author_id:user.id,author:profiles.find(p=>p.user_id===user.id)?.display_name||user.username,channel,body,recipients,send_at:new Date(at??clock).toISOString(),status:'pending',created_at:new Date(clock).toISOString()};
  const saved=await store.rest('workboard_announcements',{on_conflict:'id'},{method:'POST',prefer:'resolution=ignore-duplicates,return=representation',body:row});
  if(!saved?.length){
   const old=await store.first('announcements',{...scope,id:`eq.${id}`});
   if(!old||old.author_id!==user.id||old.body!==body||JSON.stringify(old.recipients)!==JSON.stringify(recipients)||at&&Date.parse(old.send_at)!==at)throw new HttpError(409,'다른 알림에 사용된 ID예요. 새 ID로 보내주세요.');
   return {ok:true,id,status:old.status,sendAt:old.send_at,result:old.result||null,duplicate:true};
  }
  const result=at?null:await dispatch(row,clock);
  return {ok:true,id,status:at?'pending':'sent',sendAt:row.send_at,result};
 }
 async function announcements(){
  const [people,profiles,devices,items]=await Promise.all([members(),store.rows('profiles',{...scope,select:'user_id,display_name'}),store.rows('push_subscriptions',{...scope,select:'user_id'}),store.rows('announcements',{...scope,order:'created_at.desc',limit:30})]);
  return {members:people.map(m=>({id:m.id,name:profiles.find(p=>p.user_id===m.id)?.display_name||m.username,notificationsOn:devices.some(d=>d.user_id===m.id)})),items,timeZone:'Asia/Seoul'};
 }
 async function cancelAnnouncement(user,b){
  const changed=await store.patch('announcements',{...scope,id:`eq.${uuid(b?.id)}`,author_id:`eq.${user.id}`,status:'eq.pending'},{status:'cancelled'});
  if(!changed?.length)throw new HttpError(409,'이미 보냈거나, 다른 사람이 예약한 알림이에요.');return {ok:true};
 }
 async function runAnnouncements(clock){
  let count=0;const due=await store.rows('announcements',{...scope,status:'eq.pending',send_at:`lte.${new Date(clock).toISOString()}`,order:'send_at.asc',limit:20});
  for(const row of due){
   // After a long outage an old message would only confuse people.
   if(Date.parse(row.send_at)<clock-60*MINUTE)await store.patch('announcements',{...scope,id:`eq.${row.id}`,status:'eq.pending'},{status:'missed'});
   else if(await dispatch(row,clock))count++;
  }
  return count;
 }
 // Used by other features to reach specific teammates; people without a device are skipped.
 async function tell(ids,message){
  if(!vapid)return;const [people,devices]=await Promise.all([members(),store.rows('push_subscriptions',{...scope,limit:200})]);
  await deliver(devices.filter(d=>ids.includes(d.user_id)&&people.some(p=>p.id===d.user_id)),message,14400);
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
  // Last, so a problem here never holds back the meeting and check-in reminders above.
  let announced=null;try{announced=await runAnnouncements(clock);}catch(error){if(!(error instanceof HttpError))throw error;}
  return {ok:true,sent,failed,announced};
 }
 return {availability,saveAvailability,pushConfig,subscribe,unsubscribe,test,run,tell,announce,announcements,cancelAnnouncement};
}
