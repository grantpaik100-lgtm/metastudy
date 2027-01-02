// Weekly availability and phone reminders. All dates and times are Asia/Seoul.
import {HttpError} from './store.mjs';
import {koreaToday} from '../planning-dates.js';
import {wall,instant,HOME} from '../my-time.js';
import {prefsKey,readPrefs} from './prefs.mjs';
import {randomUUID} from 'node:crypto';
import {sendPush,validEndpoint,validKeys} from './push.mjs';
import {pollNotes} from './posts.mjs';
export const LOG='알림기록';
const MINUTE=60000,DAY=86400000;
export const FIRST_HOUR=9,LAST_HOUR=23,MEETING_LEAD=30;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid=v=>{if(typeof v!=='string'||!UUID.test(v))throw new HttpError(400,'항목 ID를 확인해주세요.');return v.toLowerCase();};
export function cleanSlots(value){
 if(!Array.isArray(value)||value.length>7*24||!value.every(v=>Number.isInteger(v)&&v>=0&&v<7*24&&v%24>=FIRST_HOUR&&v%24<=LAST_HOUR))throw new HttpError(400,'가능한 시간을 다시 골라주세요.');
 return [...new Set(value)].sort((a,b)=>a-b);
}
// A reminder rings once on each chosen day, by the clock where that person is. Up to 30 minutes late is still useful.
export function dueReminders(prefs,clock){
 const now=wall(clock,prefs.zone),minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3)),list=[];
 for(const back of [0,1]){
  const date=new Date(Date.parse(now.date)-back*DAY).toISOString().slice(0,10);
  for(const r of prefs.reminders){const late=minute(now.time)+back*1440-minute(r.time);if(r.on&&late>=0&&late<30&&r.days.includes(new Date(date).getUTCDay())&&Date.parse(r.since)<=instant(date,r.time,prefs.zone)+59999)list.push({...r,date});}
 }
 return list;
}
// People who have not voted hear once more, 3 hours before the end or halfway through a short poll.
export const pollLead=p=>Math.min(180*MINUTE,(Date.parse(p.ends_at)-Date.parse(p.created_at))/2);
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
  const results=await deliver(devices,{title:'알림이 잘 와요',body:'팀원이 말을 걸거나 회의가 가까워지면 알려드릴게요.',url:'/#todos/time',tag:'test'},300);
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
  const [people,devices]=await Promise.all([members(),store.rows('push_subscriptions',{...scope,limit:200})]),to=ids.filter(id=>people.some(p=>p.id===id)),of=typeof message==='function'?message:()=>message,result={};if(!to.length)return;
  // The same thing said again within a few minutes does not ring twice.
  const first=of(to[0]);if(first.quiet&&(await store.rows('chat',{...scope,channel:`eq.${LOG}`,room_id:'is.null',created_at:`gt.${new Date(Date.now()-first.quiet).toISOString()}`,select:'attachments',limit:200})).some(r=>r.attachments?.[0]?.tag===first.tag))return;
  await Promise.all(to.map(async id=>{
   const {by,only,quiet,...words}=of(id),own=vapid?devices.filter(d=>d.user_id===id):[],results=await deliver(own,words,14400),again=own.filter((_,i)=>results[i]==='failed');
   if(again.length)results.push(...await deliver(again,words,14400));result[id]=outcome(results);
  }));
  const {by,only,title,body,url,tag}=first;await remember({title,body,url,tag,to,result,by:by||null,only:only===true});
 }
 const outcome=results=>results.includes('sent')?'sent':results.includes('failed')?'failed':'no_device';
 // Every automatic notification leaves one line in the chat table, in a channel no screen shows, so no new table is needed.
 async function remember(line){
  try{await store.insert('chat',{id:randomUUID(),board_id:store.boardId,channel:LOG,room_id:null,user_id:line.by||line.to[0],author:'자동',text:'',reply_to:null,attachments:[line]});}catch(error){console.error('Notification log failed',error?.status||error?.name);}
 }
 // Words that were deleted also leave the record. The phone may have shown them already; that cannot be taken back.
 async function forget(user,tag,words){
  try{for(const r of await store.rows('chat',{...scope,channel:`eq.${LOG}`,room_id:'is.null',order:'created_at.desc',limit:300})){const line=r.attachments?.[0];if(line?.tag===tag||line&&!line.tag&&line.by===user.id&&words&&line.body===words)await store.patch('chat',{...scope,id:`eq.${r.id}`},{attachments:[{...line,tag,body:'지운 글이에요',url:''}]});}}catch(error){console.error('Notification log cleanup failed',error?.status||error?.name);}
 }
 // What has been sent so far, newest first. Something meant for one person is only shown to the two it concerns.
 async function log(user){
  const [people,profiles,lines,sent]=await Promise.all([members(),store.rows('profiles',{...scope,select:'user_id,display_name'}),store.rows('chat',{...scope,channel:`eq.${LOG}`,room_id:'is.null',order:'created_at.desc',limit:300}),store.rows('announcements',{...scope,status:'in.(sent,missed)',order:'created_at.desc',limit:100})]);
  const auto=lines.map(r=>({...r.attachments[0],id:r.id,at:r.created_at,auto:true})).filter(l=>!l.only||l.by===user.id||l.to.includes(user.id));
  // Whoever was asked something may have answered since. The answers belong to the request the line came from.
  const asked=[...new Set(auto.map(l=>/^post-([0-9a-f-]{36})$/.exec(l.tag||'')?.[1]).filter(Boolean))].slice(0,60),said=asked.length?await store.rows('chat',{...scope,channel:'eq.올리기',reply_to:`in.(${asked.join(',')})`,select:'reply_to,user_id,text'}):[];
  for(const l of auto)if(asked.includes(l.tag?.slice(5))&&l.body!=='지운 글이에요')l.answers=Object.fromEntries(l.to.map(id=>[id,said.find(r=>r.reply_to===l.tag.slice(5)&&r.user_id===id)]).map(([id,r])=>[id,r?r.text||(l.url?.startsWith('/#todos/time/')?'시간을 적었어요':'확인했어요'):null]));
  const own=sent.map(a=>({id:a.id,at:a.sent_at||a.send_at,auto:false,by:a.author_id,title:'',body:a.body,to:a.recipients,result:a.status==='missed'?Object.fromEntries(a.recipients.map(id=>[id,'missed'])):a.result||{}}));
  return {members:people.map(m=>({id:m.id,name:profiles.find(p=>p.user_id===m.id)?.display_name||m.username})),items:[...auto,...own].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,200)};
 }
 // Personal reminders and polls are extras: if they cannot be read, meeting reminders still go out.
 const optional=async(table,query)=>{try{return await store.rows(table,query);}catch(error){if(!(error instanceof HttpError))throw error;return [];}};
 // Called every five minutes. A claimed key makes repeated or overlapping runs send once.
 async function run(clock=Date.now()){
  ready();const today=koreaToday(new Date(clock)),tomorrow=koreaToday(new Date(clock+DAY)),jobs=[];
  const [people,devices,events]=await Promise.all([members(),store.rows('push_subscriptions',{...scope,limit:200}),store.rows('plan_items',{...scope,kind:'eq.event',event_type:'eq.회의',archived:'eq.false',start_date:`in.(${today},${tomorrow})`})]);
  const active=devices.filter(d=>people.some(p=>p.id===d.user_id)),users=[...new Set(active.map(d=>d.user_id))];
  const prefs=users.length?await optional('presence',{...scope,client_id:`in.(${users.map(u=>prefsKey(store.boardId,u)).join(',')})`,select:'user_id,editing'}):[],of=user=>readPrefs(prefs.find(p=>p.user_id===user));
  const mine=(user,ms)=>{const here=wall(ms,of(user).zone).time,home=wall(ms,HOME).time;return here===home?home:`${here} (한국 ${home})`;};
  for(const user of users)for(const r of dueReminders(of(user),clock))jobs.push({user,key:`remind:${r.id}:${r.date}:${user}`,ttl:1800,only:true,message:{title:r.text,body:`${r.time} 반복 알림`,url:'/#todos/setup',tag:'remind-'+r.id}});
  for(const e of events){
   if(!e.start_time||['done','cancelled'].includes(e.status))continue;
   const left=Date.parse(`${e.start_date}T${e.start_time}:00+09:00`)-clock;if(left<=0||left>MEETING_LEAD*MINUTE)continue;
   for(const user of users)jobs.push({user,key:`meeting:${e.id}:${e.start_date}T${e.start_time}:${user}`,ttl:Math.ceil(left/1000),label:`회의 ${MEETING_LEAD}분 전`,message:{title:`${mine(user,clock+left)} 회의 · ${Math.ceil(left/MINUTE)}분 전`,body:e.title,url:'/#todos/'+e.id,tag:'meeting-'+e.id}});
  }
  const ending=(await optional('polls',{...scope,experiment_id:'eq.team',closed:'eq.false',ends_at:`gt.${new Date(clock).toISOString()}`})).filter(p=>Date.parse(p.ends_at)-clock<=pollLead(p));
  if(ending.length){
   const votes=await store.rows('votes',{poll_id:`in.(${ending.map(p=>p.id).join(',')})`,select:'poll_id,user_id'});
   const notes=await pollNotes(store,ending.map(p=>p.id));
   for(const p of ending)for(const user of users)if((!notes.get(p.id)?.to||p.created_by===user||notes.get(p.id).to.includes(user))&&!votes.some(v=>v.poll_id===p.id&&v.user_id===user))jobs.push({user,key:`poll:${p.id}:${user}`,ttl:Math.ceil((Date.parse(p.ends_at)-clock)/1000),only:Boolean(notes.get(p.id)?.to),message:{title:'아직 투표하지 않았어요',body:`${p.question} · ${mine(user,Date.parse(p.ends_at))} 마감`,url:'/#todos/vote/'+p.id,tag:'poll-'+p.id}});
  }
  let sent=0,failed=0;const told=new Map();
  for(const job of jobs){
   const claimed=await store.rest('workboard_push_sent',{on_conflict:'board_id,key'},{method:'POST',prefer:'resolution=ignore-duplicates,return=representation',body:{board_id:store.boardId,key:job.key}});
   if(!claimed?.length)continue;
   const results=await deliver(active.filter(d=>d.user_id===job.user),job.message,job.ttl);
   const line=told.get(job.message.tag)||{title:job.label||job.message.title,body:job.message.body,url:job.message.url,to:[],result:{},by:null,only:job.only===true};line.to.push(job.user);line.result[job.user]=outcome(results);told.set(job.message.tag,line);
   if(results.includes('sent'))sent++;
   else if(results.includes('failed')){failed++;await store.remove('push_sent',{...scope,key:`eq.${job.key}`});}
  }
  for(const line of told.values())await remember(line);
  await store.remove('push_sent',{...scope,created_at:`lt.${new Date(clock-30*DAY).toISOString()}`});
  // Last, so a problem here never holds back the meeting reminders above.
  let announced=null;try{announced=await runAnnouncements(clock);}catch(error){if(!(error instanceof HttpError))throw error;}
  return {ok:true,sent,failed,announced};
 }
 return {availability,saveAvailability,pushConfig,subscribe,unsubscribe,test,run,tell,announce,announcements,log,forget,cancelAnnouncement};
}
