// Things to raise with the team: meeting topics, wishes for this workspace, and one piece of news each.
// Kept in the chat table under a channel of its own, so no new table is needed. The details sit in the first attachment.
import {createHash,randomUUID} from 'node:crypto';
import {HttpError} from './store.mjs';
import {koreaToday} from '../planning-dates.js';
import {wall,instant,HOME} from '../my-time.js';
import {prefsKey,readPrefs} from './prefs.mjs';
import {createSeen} from './seen.mjs';
import {CHOICES,buildInbox} from '../inbox.js';
export const POSTS='올리기',KINDS={ask:'부탁',agenda:'회의 안건',wish:'피드백',news:'이슈',time:'회의 시간'};
const STATES={time:['open','done'],ask:['open','done'],agenda:['open','done'],wish:['open','seen','doing','later','no','fixed'],news:['open','done']};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid=v=>{if(typeof v!=='string'||!UUID.test(v))throw new HttpError(400,'항목 ID를 확인해주세요.');return v.toLowerCase();};
const text=(v,n,label,required)=>{if(v==null&&!required)return '';if(typeof v!=='string'||v.trim().length>n||required&&!v.trim())throw new HttpError(400,`${label} ${n}자 안으로 적어주세요.`);return v.trim();};
function link(v){const value=text(v,2000,'링크를');if(!value)return '';try{const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();return url.href;}catch{throw new HttpError(400,'링크는 http 또는 https 주소로 넣어주세요.');}}
// One thought per person and post: the same id every time, so writing again replaces it.
const thoughtId=(post,user)=>idFrom(`thought|${post}|${user}`),idFrom=key=>{const h=createHash('sha256').update(key).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
// A time request asks about chosen Korean dates, in half hours from 9:00 until 2:00 the next night.
const dayAfter=(date,n=1)=>new Date(Date.parse(date)+n*864e5).toISOString().slice(0,10);
export function cleanDates(value,today=koreaToday()){
 const list=Array.isArray(value)?[...new Set(value)].sort():[];
 if(!list.length||list.length>7||!list.every(d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d&&d>=today&&d<=dayAfter(today,60)))throw new HttpError(400,'날짜를 오늘부터 60일 안에서 1~7개 골라주세요.');
 return list;
}
export const inDates=(slot,dates)=>{const m=typeof slot==='string'&&/^(\d{4}-\d\d-\d\d)T(\d\d):(00|30)$/.exec(slot);if(!m||Number(m[2])>23||!Number.isFinite(Date.parse(m[1])))return false;return Number(m[2])>=9?dates.includes(m[1]):Number(m[2])<2&&dates.includes(dayAfter(m[1],-1));};
// Who something is for: null means everyone. Kept with the post itself, so no new column is needed.
export function receivers(to,members,user){
 if(to==null)return null;if(!Array.isArray(to)||!to.length)throw new HttpError(400,'받는 사람을 골라주세요.');
 const ids=[...new Set(to.map(uuid))].filter(id=>id!==user.id);if(!ids.length||!ids.every(id=>members.some(m=>m.id===id)))throw new HttpError(400,'받는 사람을 다시 골라주세요.');
 return ids.length===members.filter(m=>m.id!==user.id).length?null:ids;
}
// A vote for some of the team leaves a small row here under the vote's own id.
export async function pollNotes(store,ids){if(!ids.length)return new Map();return new Map((await store.rows('chat',{board_id:`eq.${store.boardId}`,channel:`eq.${POSTS}`,id:`in.(${ids.join(',')})`,select:'id,attachments'})).map(r=>[r.id,r.attachments?.[0]||{}]));}
// Open chat windows only ask for new rows. This empty one, which no list shows, tells them that something was deleted.
export const noteGone=(store,user)=>store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=ignore-duplicates,return=minimal',body:{id:randomUUID(),board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:'',reply_to:null,attachments:[{kind:'gone'}]}}).catch(()=>{});
// The one person who arranges the goals and answers wishes. Without the setting it is whoever joined first.
export const managerId=(members,env=process.env)=>env.WORKBOARD_OWNER_ID||members[0]?.id;
// Whoever asked hears at once that someone answered, and who is still missing. Changing an answer soon after stays quiet.
export async function hear(store,tell,user,x,did,words,answered){
 if(x.author===user.id)return;
 try{
  const [members,profiles]=await Promise.all([store.rows('members',{enabled:'eq.true',select:'id,username',order:'created_at.asc'}),store.rows('profiles',{board_id:`eq.${store.boardId}`,select:'user_id,display_name'})]),name=id=>profiles.find(p=>p.user_id===id)?.display_name||members.find(m=>m.id===id)?.username||user.username;
  const asked=(x.to||members.map(m=>m.id)).filter(id=>id!==x.author),left=asked.filter(id=>id!==user.id&&!answered.includes(id)),rest=asked.length<2?'':!left.length?'모두 답했어요':left.length===1?`${name(left[0])}님만 남았어요`:`${left.length}명 남았어요`;
  await tell([x.author],{by:user.id,only:true,title:`${name(user.id)}님이 ${did}`,body:[words||x.title,rest].filter(Boolean).join(' · '),url:'/#today',tag:'reply-'+x.id+user.id.slice(0,8),quiet:600000});
 }catch(error){console.error('Reply notification failed',error?.status||error?.name);}
}
export function createPosts(store,{tell=async()=>{},forget=async()=>{},env=process.env}={}){
 const scope={board_id:`eq.${store.boardId}`,channel:`eq.${POSTS}`,room_id:'is.null'};
 const seen=createSeen(store),look=()=>seen.all().catch(()=>null);
 const people=()=>store.rows('members',{enabled:'eq.true',select:'id,username',order:'created_at.asc'});
 const ownerId=members=>managerId(members,env);
 async function names(){const [members,profiles]=await Promise.all([people(),store.rows('profiles',{board_id:scope.board_id,select:'user_id,display_name'})]);return {members:members.map(m=>({id:m.id,name:profiles.find(p=>p.user_id===m.id)?.display_name||m.username})),owner:ownerId(members)};}
 const find=async id=>{const row=await store.first('chat',{...scope,id:`eq.${uuid(id)}`,reply_to:'is.null'});if(!row||row.attachments?.[0]?.removed)throw new HttpError(404,'올린 글을 찾을 수 없어요.');return row;};
 async function list(user){
  const [{members,owner},rows,marks]=await Promise.all([names(),store.rows('chat',{...scope,order:'created_at.desc',limit:500}),look()]);
  const name=id=>members.find(m=>m.id===id)?.name||'이전 팀원';
  return {members,owner,canManage:owner===user.id,ack:marks?.marks[user.id]?.ack||{},posts:rows.filter(r=>!r.reply_to&&Object.hasOwn(KINDS,r.attachments?.[0]?.kind)&&!r.attachments[0].removed).map(r=>{const {kind,title,link:url,meeting,state,to,sample,dates,decided}=r.attachments[0];return {id:r.id,...(kind==='time'?{dates,decided:decided||null,answers:rows.filter(t=>t.reply_to===r.id).map(t=>({user_id:t.user_id,slots:t.attachments?.[0]?.slots||[]}))}:{}),to:to||null,sample:sample===true,...(r.user_id===user.id?{seen:marks?.who(r.id)||{}}:{}),read:rows.filter(t=>t.reply_to===r.id).map(t=>t.user_id),kind,title,body:r.text,link:url,meeting_id:meeting,state,author_id:r.user_id,author:name(r.user_id),created_at:r.created_at,thoughts:rows.filter(t=>t.reply_to===r.id&&t.text).map(t=>({user_id:t.user_id,name:name(t.user_id),text:t.text})).reverse()};})};
 }
 async function add(user,b){
  const id=uuid(b?.id),kind=b.kind;if(!Object.hasOwn(KINDS,kind))throw new HttpError(400,'무엇을 올릴지 골라주세요.');
  const dates=kind==='time'?cleanDates(b.dates):null;if(dates)b={...b,title:b.title?.trim()||'회의 시간 정하기',to:null};
  const title=text(b.title,120,'제목을',true),body=text(b.body,3000,'내용을'),url=link(b.link),{members}=await names(),to=receivers(b.to,members,user),meeting=b.meetingId&&kind!=='wish'?uuid(b.meetingId):null;
  if(meeting){const event=await store.first('plan_items',{board_id:scope.board_id,id:`eq.${meeting}`,select:'kind'});if(event?.kind!=='event')throw new HttpError(400,'어느 회의인지 다시 골라주세요.');}
  const meta={kind,title,link:url,meeting,state:'open',...(to?{to}:{}),...(dates?{dates}:{})};
  const saved=await store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=ignore-duplicates,return=representation',body:{id,board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:body,reply_to:null,attachments:[meta]}});
  if(!saved?.length){const old=await store.first('chat',{...scope,id:`eq.${id}`});if(!old||old.user_id!==user.id||old.text!==body||old.attachments?.[0]?.title!==title)throw new HttpError(409,'다른 글에 사용된 ID예요. 새 ID로 보내주세요.');return {ok:true,id,duplicate:true};}
  // A phone that cannot be reached must never undo the saved post.
  try{await tell(to||members.map(m=>m.id).filter(m=>m!==user.id),{by:user.id,only:Boolean(to),title:`${members.find(m=>m.id===user.id)?.name||user.username}님이 ${kind==='time'?'회의 시간을 물어봤어요':kind==='ask'?'부탁했어요':`${KINDS[kind]}${['agenda','ask'].includes(kind)?'을':'를'} 올렸어요`}`,body:dates?`${title} · ${dates.map(d=>`${Number(d.slice(5,7))}/${Number(d.slice(8))}`).join(', ')}`:title,url:kind==='ask'?'/#today':`/#todos/${{time:'time',agenda:'posts',news:'issues',wish:'feedback'}[kind]}/`+id,tag:'post-'+id});}catch(error){console.error('Post notification failed',error?.status||error?.name);}
  return {ok:true,id};
 }
 async function think(user,b){
  const post=await find(b?.postId);if(post.attachments[0].kind!=='agenda')throw new HttpError(400,'미리 생각은 회의 안건에만 적을 수 있어요.');
  const body=text(b.text,1000,'미리 생각을'),old=await store.first('chat',{...scope,id:`eq.${thoughtId(post.id,user.id)}`});
  await store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{id:thoughtId(post.id,user.id),board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:body,reply_to:post.id,attachments:[]}});if(body&&old?.text!==body)await heard(user,post,'생각을 적었어요',body);return {ok:true};
 }
 // Everyone who gave this post a real answer: words for a topic, any reply for a favour or a time question.
 const heard=async(user,post,did,words)=>hear(store,tell,user,{id:post.id,author:post.user_id,title:post.attachments[0].title,to:post.attachments[0].to},did,words,(await store.rows('chat',{...scope,reply_to:`eq.${post.id}`,select:'user_id,text'})).filter(r=>post.attachments[0].kind!=='agenda'||r.text).map(r=>r.user_id));
 // "I have seen it", with words if there are any. An earlier thought is never wiped by only reading.
 async function reply(user,b){
  const post=await find(b?.postId),meta=post.attachments[0],body=text(b.text,1000,'답을');if(!['ask','agenda','news'].includes(meta.kind))throw new HttpError(400,'여기에는 답할 수 없어요.');
  if(post.user_id===user.id)throw new HttpError(400,'내가 보낸 글이에요.');
  const id=thoughtId(post.id,user.id),old=await store.first('chat',{...scope,id:`eq.${id}`});if(old&&(!body||old.text===body))return {ok:true};
  await store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{id,board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:body,reply_to:post.id,attachments:[]}});
  // Words make a sound. Only having looked does not: that is shown on the asker's screen.
  if(body&&meta.kind!=='news')await heard(user,post,meta.kind==='ask'?'답했어요':'생각을 적었어요',body);
  return {ok:true};
 }
 async function mark(user,b,saveItem){
  const post=await find(b?.postId),meta=post.attachments[0],state=b.state;
  if(state==='removed'){if(post.user_id!==user.id)throw new HttpError(403,'올린 사람만 지울 수 있어요.');
   // A meeting this very question put in the calendar goes to the archive with it. Any other event is left alone.
   const event=meta.decided?.event,old=event&&event===idFrom(`time-event|${post.id}`)?await store.first('plan_items',{board_id:scope.board_id,id:`eq.${event}`}):null,archived=Boolean(old&&!old.archived&&saveItem);
   if(archived)await saveItem(user,{id:old.id,expectedVersion:old.version,item:{...old,archived:true}});
   await store.patch('chat',{...scope,id:`eq.${post.id}`},{attachments:[{...meta,removed:true}]});await Promise.all([forget(user,'post-'+post.id),noteGone(store,user)]);return {ok:true,...(archived?{archived_event:old.title}:{})};}
  if(meta.kind==='ask'&&post.user_id!==user.id)throw new HttpError(403,'부탁한 사람만 끝낼 수 있어요.');
  if(meta.kind==='time'&&!await decides(user,post))throw new HttpError(403,ONLY_ASKER);
  if(!STATES[meta.kind].includes(state))throw new HttpError(400,'상태를 확인해주세요.');
  if(meta.kind==='wish'&&ownerId(await people())!==user.id)throw new HttpError(403,'피드백 상태는 워크스페이스를 맡은 사람만 바꿀 수 있어요.');
  await store.patch('chat',{...scope,id:`eq.${post.id}`},{attachments:[{...meta,state}]});
  if(meta.kind==='wish'&&state==='fixed'&&meta.state!=='fixed')await hear(store,tell,user,{id:post.id,author:post.user_id,title:meta.title,to:[user.id]},'피드백을 고쳤어요',meta.title,[user.id]);
  return {ok:true};
 }
 // One decision about a wish, with a few words. "할게요" puts it on the manager's own list, once, however often it is pressed.
 async function decide(user,b,saveItem){
  const post=await find(b?.postId),meta=post.attachments[0],choice=b.choice,body=text(b.text,1000,'한마디를');
  if(meta.kind!=='wish')throw new HttpError(400,'피드백이 아니에요.');const {members,owner}=await names();if(owner!==user.id)throw new HttpError(403,'피드백 상태는 워크스페이스를 맡은 사람만 바꿀 수 있어요.');if(!Object.hasOwn(CHOICES,choice))throw new HttpError(400,'할게요, 나중에, 안 할래요 중에서 골라주세요.');
  const id=idFrom(`wish-task|${post.id}`),old=await store.first('plan_items',{board_id:scope.board_id,id:`eq.${id}`}),reply=thoughtId(post.id,user.id),said=await store.first('chat',{...scope,id:`eq.${reply}`}),by=members.find(m=>m.id===post.user_id)?.name||post.author;
  if(choice==='doing'&&(!old||old.archived))await saveItem(user,{id,expectedVersion:old?.version||0,item:old?{...old,archived:false}:{kind:'task',title:meta.title,why:post.text,notes:`피드백에서 온 일 · 남긴 사람: ${by}`,owner_id:user.id,url:meta.link,status:'todo'}});
  if(choice!=='doing'&&old&&!old.archived&&old.status==='todo')await saveItem(user,{id,expectedVersion:old.version,item:{...old,archived:true}});
  if(meta.state===choice&&(said?.text||'')===body)return {ok:true,task:choice==='doing'?id:null};
  await store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{id:reply,board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:body,reply_to:post.id,attachments:[]}});
  await store.patch('chat',{...scope,id:`eq.${post.id}`},{attachments:[{...meta,state:choice}]});
  await hear(store,tell,user,{id:post.id,author:post.user_id,title:meta.title,to:[user.id]},'피드백에 답했어요',[CHOICES[choice],body].filter(Boolean).join(' · '),[user.id]);
  return {ok:true,task:choice==='doing'?id:null};
 }
 const ONLY_ASKER='물어본 사람과 목표를 정리하는 사람만 정할 수 있어요.';
 const decides=async(user,post)=>post.user_id===user.id||ownerId(await people())===user.id;
 // The times one person can make. Saved again on every change; no times at all is an answer too.
 async function free(user,b){
  const post=await find(b?.postId),meta=post.attachments[0];if(meta.kind!=='time')throw new HttpError(400,'회의 시간을 묻는 글이 아니에요.');if(meta.state!=='open')throw new HttpError(409,'이미 정해진 회의예요.');
  if(!Array.isArray(b.slots)||b.slots.length>300||!b.slots.every(s=>inDates(s,meta.dates)))throw new HttpError(400,'가능한 시간을 다시 골라주세요.');
  const slots=[...new Set(b.slots)].sort(),first=!await store.first('chat',{...scope,id:`eq.${thoughtId(post.id,user.id)}`});
  await store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{id:thoughtId(post.id,user.id),board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:'',reply_to:post.id,attachments:[{slots}]}});if(first)await heard(user,post,slots.length?'회의 시간을 적었어요':'되는 시간이 없다고 했어요');return {ok:true,slots};
 }
 // Times said in words: for each date, from–to in Korean time. What the table has no room for is left out and named.
 async function answerTimes(user,b){
  const post=await find(b?.postId),meta=post.attachments[0];if(meta.kind!=='time')throw new HttpError(400,'회의 시간을 묻는 글이 아니에요.');
  const days=b.slots,clock=/^([01]\d|2[0-3]):[0-5]\d$/,slots=[],left_out=[];if(!Array.isArray(days)||!days.length||days.length>7)throw new HttpError(400,'날짜마다 되는 시간을 적어주세요.');
  for(const d of days){
   if(!meta.dates.includes(d?.date))throw new HttpError(400,`이 질문에 있는 날짜는 ${meta.dates.join(', ')}이에요.`);if(!Array.isArray(d.ranges)||d.ranges.length>12)throw new HttpError(400,'되는 시간을 [시작, 끝]으로 적어주세요.');
   for(const r of d.ranges){
    const [from,to]=Array.isArray(r)?r:[];if(!clock.test(from||'')||!(to==='24:00'||clock.test(to||'')))throw new HttpError(400,'시각은 09:00처럼 적어주세요. 하루의 끝은 24:00이에요.');
    const min=t=>Number(t.slice(0,2))*60+Number(t.slice(3)),a=min(from),z=min(to)<=a?min(to)+1440:min(to);let miss=null;const note=()=>{if(miss){left_out.push({date:miss[0].slice(0,10),from:miss[0].slice(11),to:miss[1].slice(11)});miss=null;}};
    for(let m=Math.floor(a/30)*30;m<z;m+=30){const at=m=>`${m<1440?d.date:dayAfter(d.date)}T${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`,slot=at(m);if(m>=a&&m+30<=z&&inDates(slot,meta.dates)){note();slots.push(slot);}else{const s=at(Math.max(m,a)),e=at(Math.min(m+30,z));miss=miss?[miss[0],e]:[s,e];}}note();
   }
  }
  const done=await free(user,{postId:post.id,slots:[...new Set(slots)]});return {ok:true,saved:stretch(done.slots),left_out,...(left_out.length?{note:'회의 시간 표는 한국 시각 09:00부터 다음 날 02:00까지, 30분 단위만 적을 수 있어요.'}:{})};
 }
 const stretch=slots=>{const ranges=[];for(const s of [...slots].sort()){const from=instant(...s.split('T'),HOME),last=ranges.at(-1);if(last?.to===from){last.to+=18e5;last.minutes+=30;}else ranges.push({start:s,to:from+18e5,minutes:30});}return ranges.map(({to,...r})=>({...r,end:Object.values(wall(to,HOME)).join('T')}));};
 // Puts the meeting in the calendar and tells the others, each in their own time.
 async function settle(user,b,saveItem,clock=Date.now()){
  const post=await find(b?.postId),meta=post.attachments[0];if(meta.kind!=='time')throw new HttpError(400,'회의 시간을 묻는 글이 아니에요.');if(!await decides(user,post))throw new HttpError(403,ONLY_ASKER);
  const minutes=b.minutes,start=b.start;if(!inDates(start,meta.dates)||!Number.isInteger(minutes)||minutes<30||minutes>240||minutes%30)throw new HttpError(400,'회의 시각과 길이를 다시 골라주세요.');
  const [date,time]=start.split('T'),from=instant(date,time,HOME);if(from<=clock)throw new HttpError(400,'이미 지난 시각이에요. 다른 시각을 골라주세요.');
  if(meta.state==='done'&&meta.decided?.start===start&&meta.decided.minutes===minutes)return {ok:true,event:meta.decided.event};
  const end=wall(from+minutes*6e4,HOME),event=idFrom(`time-event|${post.id}`),old=await store.first('plan_items',{board_id:scope.board_id,id:`eq.${event}`});
  await saveItem(user,{id:event,expectedVersion:old?.version||0,item:{...(old||{}),kind:'event',title:old?.title||meta.title,category:'team',event_type:'회의',start_date:date,start_time:time,due_date:end.date,due_time:end.time,status:'todo',archived:false}});
  await store.patch('chat',{...scope,id:`eq.${post.id}`},{attachments:[{...meta,state:'done',decided:{start,minutes,event}}]});
  const others=(await people()).map(m=>m.id).filter(id=>id!==user.id);
  try{
   const rows=await store.rows('presence',{board_id:scope.board_id,client_id:`in.(${others.map(id=>prefsKey(store.boardId,id)).join(',')})`,select:'user_id,editing'}),day=w=>`${Number(w.date.slice(5,7))}/${Number(w.date.slice(8))} ${w.time}`;
   await tell(others,id=>{const row=rows.find(r=>r.user_id===id),here=day(wall(from,row?readPrefs(row).zone:HOME)),home=day(wall(from,HOME));return {by:user.id,title:'회의 시간이 정해졌어요',body:`${meta.title} · ${here===home?home:`${here} (한국 ${home})`}`,url:'/#todos/'+event,tag:'time-'+post.id};});
  }catch(error){console.error('Time notification failed',error?.status||error?.name);}
  return {ok:true,event};
 }
 // The same questions put into words for a connected AI: who answered, and the stretches that fit everyone who did.
 async function times(user){
  const data=await list(user),name=id=>data.members.find(m=>m.id===id)?.name||'이전 팀원';
  return {timeZone:HOME,members:data.members.map(m=>m.name),questions:data.posts.filter(p=>p.kind==='time').slice(0,10).map(p=>{
   const sets=p.answers.map(a=>new Set(a.slots)),common=sets.length?[...sets[0]].filter(s=>sets.every(x=>x.has(s))&&instant(...s.split('T'),HOME)>Date.now()).sort():[];
   return {id:p.id,title:p.title,dates:p.dates,state:p.state,asked_by:p.author,answered:p.answers.map(a=>({name:name(a.user_id),no_time:!a.slots.length})),not_answered:data.members.filter(m=>!p.answers.some(a=>a.user_id===m.id)).map(m=>m.name),common_times:stretch(common),my_times:stretch(p.answers.find(a=>a.user_id===user.id)?.slots||[]),decided:p.decided,can_decide:p.author_id===user.id||data.canManage,link:'/#todos/time/'+p.id};})};
 }
 // What this person asked and who has answered so far, in names a connected AI can repeat.
 async function sent(user,polls=[]){
  const data=await list(user),name=id=>data.members.find(m=>m.id===id)?.name||'이전 팀원',asked=x=>x.to||data.members.map(m=>m.id).filter(id=>id!==user.id),row=(x,kind,title,at,answer)=>{const ids=asked(x);return {seen_only:ids.filter(id=>answer(id)==null&&x.seen?.[id]).map(id=>({name:name(id),seen_at:x.seen[id]})),not_seen:ids.filter(id=>answer(id)==null&&!x.seen?.[id]).map(name),id:x.id,kind,title,sent_at:at,answered:ids.filter(id=>answer(id)!=null).map(id=>({name:name(id),answer:answer(id)})),not_answered:ids.filter(id=>answer(id)==null).map(name)};};
  const open=[...data.posts.filter(p=>p.author_id===user.id&&p.state==='open'&&p.kind!=='wish').map(p=>row(p,KINDS[p.kind],p.title,p.created_at,id=>p.read.includes(id)?p.thoughts.find(t=>t.user_id===id)?.text||(p.kind==='time'?'시간을 적었어요':'확인했어요'):null)),
   ...polls.filter(p=>p.createdBy===user.id&&!p.closed).map(p=>row(p,'투표',p.question,p.createdAt,id=>p.voters.includes(id)?'투표했어요':null))].sort((a,b)=>b.sent_at.localeCompare(a.sent_at)).slice(0,50);
  return {waiting:open.filter(x=>x.not_answered.length),all_answered:open.filter(x=>!x.not_answered.length)};
 }
 // The three lists of the 할 일 screen, in names a connected AI can repeat.
 async function inbox(user,polls,plan){
  const data=await list(user),name=id=>data.members.find(m=>m.id===id)?.name||'이전 팀원',box=buildInbox({me:user.id,people:data.members.map(m=>m.id),manager:data.owner,posts:data.posts,polls,items:plan.items,notes:plan.notes,ack:data.ack});
  const state=p=>p.answer||(p.read?'읽었어요':p.doing?'하는 중':p.fix?'다시 부탁함':p.seen?'봤음':'아직 안 봄'),base=x=>({id:x.item?.id||x.id.replace(/^.*:/,''),kind:x.kind,title:x.title,at:x.at||null}),folk=x=>x.people.map(p=>({name:name(p.id),state:state(p),...(p.seen&&!p.answer?{seen_at:p.seen}:{})}));
  return {to_answer:box.answer.slice(0,50).map(x=>({...base(x),from:x.who?name(x.who):null,due:x.by||null,body:(x.data?.body||'').slice(0,1000)})),new:box.news.slice(0,50).map(x=>({...base(x),...(x.people?{people:folk(x)}:{from:x.who?name(x.who):null,says:x.says||null})})),waiting:box.waiting.slice(0,50).map(x=>({...base(x),people:folk(x)}))};
 }
 return {list,decide,inbox,add,think,reply,mark,free,settle,times,answerTimes,sent};
}
