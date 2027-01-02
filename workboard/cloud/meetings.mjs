import { randomUUID, timingSafeEqual } from 'node:crypto';
import { HttpError } from './store.mjs';
import { POSTS, noteGone } from './posts.mjs';
export const CHANNELS=['일반','기획','개발','피드백','체크인'];
const DAY=86400000, BUCKET='workboard-meetings';
const uuid=value=>{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value||''))throw new HttpError(400,'항목 ID를 확인해주세요.');return value;};
const text=(value,max,required=false)=>{if(typeof value!=='string'||value.length>max||(required&&!value.trim()))throw new HttpError(400,'입력한 내용의 길이와 형식을 확인해주세요.');return value.trim();};
const now=()=>new Date().toISOString();
export function cronAuthorized(header,secret) {
 const a=Buffer.from(header||''),b=Buffer.from(`Bearer ${secret||''}`);
 return Boolean(secret)&&a.length===b.length&&timingSafeEqual(a,b);
}
// 모두 나가고 이만큼 아무도 돌아오지 않으면 회의가 끝난 것으로 본다. 새로고침이나 잠깐 끊긴 연결은 끝이 아니다.
const EMPTY=600000;
// 혼자 연달아 쓴 글은 2분에 한 번만 알린다. 누가 대답하면 다시 센다. newest는 최근 글부터 늘어놓은 목록이다.
const QUIET=120000,WATCHING=30000;
export function rings(newest,id,user){
 const at=newest.findIndex(m=>m.id===id);if(at<0)return true;const run=[];for(const m of newest.slice(at)){if(m.user_id!==user)break;run.unshift(Date.parse(m.created_at));}
 let last=-Infinity,ring=false;for(const t of run){ring=t-last>=QUIET;if(ring)last=t;}return ring;
}
// 답을 먼저 보내고 나머지를 마저 한다. Vercel은 waitUntil에 맡긴 일이 끝날 때까지 서버를 멈추지 않는다. 그런 곳이 아니면 끝나기를 기다린다.
const later=job=>{const keep=globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil;if(!keep)return job;keep(job);};
export function createMeetings(store,env=process.env,{tell,forget=async()=>{}}={}) {
 const scope={board_id:`eq.${store.boardId}`};
 async function storage(path,{method='GET',body,headers={}}={}) {
  const response=await fetch(`${env.SUPABASE_URL}/storage/v1/${path}`,{method,headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,...headers},body,signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new HttpError(503,'파일 저장소에 연결하지 못했어요. 다시 시도해주세요.');
  return response;
 }
 async function room(id) {const row=await store.first('rooms',{...scope,id:`eq.${uuid(id)}`});if(!row)throw new HttpError(404,'회의를 찾을 수 없어요.');return row;}
 async function media(id) {const row=await store.first('media',{...scope,id:`eq.${uuid(id)}`});if(!row)throw new HttpError(404,'파일을 찾을 수 없어요.');return row;}
 async function peer(user,id,roomId) {const row=await store.first('call_peers',{id:`eq.${uuid(id)}`,user_id:`eq.${user.id}`,room_id:`eq.${uuid(roomId)}`});if(!row||Date.parse(row.seen_at)<Date.now()-45000)throw new HttpError(409,'통화 연결이 만료됐어요. 다시 입장해주세요.');return row;}
 // 녹음하지 않았고 대화·파일·요약도 없는 회의는 끝나면 목록에 쌓지 않는다. 표시는 새로 만든 회의방에만 있어 예전 회의는 그대로 보인다.
 const empty=r=>r.summary?.unrecorded===true&&r.summary_version===0;
 const used=async r=>{if(empty(r))await store.patch('rooms',{...scope,id:`eq.${r.id}`,summary_version:'eq.0'},{summary:{...r.summary,unrecorded:undefined}});};
 async function list() {return {rooms:(await store.rows('rooms',{...scope,order:'created_at.desc',limit:200})).filter(r=>!r.ended_at||!empty(r)).slice(0,100),channels:CHANNELS};}
 // 지금 통화 중인 사람과 그 방. 채팅창이 "참여 · 2명"을 보여주는 데 쓴다.
 async function live() {
  const peers=await store.rows('call_peers',{seen_at:`gt.${new Date(Date.now()-45000).toISOString()}`,order:'joined_at.asc'});if(!peers.length)return {room:null,people:[]};
  const open=await store.rows('rooms',{...scope,id:`in.(${[...new Set(peers.map(p=>p.room_id))].join(',')})`,ended_at:'is.null'}),r=open.find(r=>r.id===peers.find(p=>open.some(o=>o.id===p.room_id))?.room_id);
  return r?{room:{id:r.id,title:r.title,recording:r.recording},people:peers.filter(p=>p.room_id===r.id).map(p=>({userId:p.user_id,muted:p.muted}))}:{room:null,people:[]};
 }
 // 채팅창의 "음성": 통화 중인 회의방이 있으면 그 방, 없으면 아직 끝나지 않은 음성 방, 그것도 없으면 새 방.
 async function voice(user) {
  const now=await live();if(now.room)return {room:await room(now.room.id)};
  const waiting=async()=>(await store.rows('rooms',{...scope,ended_at:'is.null',created_at:`gt.${new Date(Date.now()-DAY).toISOString()}`,order:'created_at.asc,id.asc',limit:200})).find(r=>r.summary?.voice===true);
  const found=await waiting();if(found)return {room:found};
  const id=randomUUID(),title=new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+' 음성회의';
  const [made]=await store.insert('rooms',{id,board_id:store.boardId,title,created_by:user.id,summary:{unrecorded:true,voice:true}}),first=await waiting()||made;
  if(first.id!==id)await store.remove('rooms',{...scope,id:`eq.${id}`}); // 둘이 같은 순간에 눌러도 방은 하나
  return {room:first};
 }
 async function detail(id) {
  const r=await room(id);
  const [clips,messages,peers,edits]=await Promise.all([
   store.rows('media',{...scope,room_id:`eq.${r.id}`,ready:'eq.true',order:'started_at.asc,created_at.asc',limit:3000}),
   chat({roomId:r.id}),store.rows('call_peers',{room_id:`eq.${r.id}`,order:'joined_at.asc'}),
   store.rows('meeting_edits',{room_id:`eq.${r.id}`,order:'created_at.desc',limit:30})]);
  return {room:r,media:clips.map(({object_path,...m})=>m),messages:messages.messages,participants:peers,edits};
 }
 // Recordings are 20-second pieces per person. An AI gets them as one conversation in time order, in parts it can read whole.
 async function forAi({roomId,part=1}={}) {
  const {room:r,media:clips,messages,participants,edits}=await detail(roomId),audio=clips.filter(c=>c.kind==='audio'),origin=Math.min(...audio.map(c=>Date.parse(c.started_at)));
  const said=audio.flatMap(c=>(c.transcript?.segments||[]).map(s=>({at:(Date.parse(c.started_at)-origin)/1000+s.start,who:c.author,text:s.text}))).sort((a,b)=>a.at-b.at),lines=[];
  for(const s of said){const last=lines.at(-1);if(last&&last.who===s.who&&last.text.length+s.text.length<600)last.text+=' '+s.text;else lines.push({...s});}
  const parts=[''];for(const l of lines){const line=`[${Math.floor(l.at/60)}:${String(Math.floor(l.at%60)).padStart(2,'0')}] ${l.who}: ${l.text}\n`;if(parts.at(-1)&&parts.at(-1).length+line.length>12000)parts.push('');parts[parts.length-1]+=line;}
  if(!Number.isInteger(part)||part<1||part>parts.length)throw new HttpError(400,`회의록은 1~${parts.length}번 부분으로 나뉘어 있어요.`);
  const waiting=audio.filter(c=>!c.transcript);
  return {room:r,participants:[...new Set(participants.map(p=>p.name))],recordings:{pieces:audio.length,not_transcribed:waiting.length,not_transcribed_but_deleted:waiting.filter(c=>c.deleted_at).length},transcript:parts[part-1],part,parts:parts.length,next_part:part<parts.length?part+1:null,...(part===1?{messages:messages.filter(m=>!m.deleted).map(m=>({author:m.author,text:m.text,created_at:m.created_at})),summary_edits:edits.map(e=>({actor:e.actor,created_at:e.created_at}))}:{})};
 }
 async function chat({channel='일반',roomId,before}={}) {
  if(roomId)await room(roomId);else if(!CHANNELS.includes(channel))throw new HttpError(400,'채널을 확인해주세요.');
  const query={...scope,channel:`eq.${roomId?'회의':channel}`,room_id:roomId?`eq.${uuid(roomId)}`:'is.null',order:'created_at.desc,id.desc',limit:100};
  if(before){if(!Number.isFinite(Date.parse(before)))throw new HttpError(400,'이전 메시지 시간을 확인해주세요.');query.created_at=`lt.${before}`;}
  const messages=(await store.rows('chat',query)).map(gone);return {messages:messages.reverse(),hasMore:messages.length===100};
 }
 // 열려 있는 채팅창이 1~2초마다 묻는 것: 마지막으로 받은 뒤의 새 글과, 요청에 새 답이 있었는지.
 async function since({channel='일반',after}) {
  if(!CHANNELS.includes(channel)||!Number.isFinite(Date.parse(after)))throw new HttpError(400,'새 글을 확인할 시간을 알려주세요.');
  const rows=await store.rows('chat',{...scope,room_id:'is.null',created_at:`gt.${new Date(after).toISOString()}`,order:'created_at.asc',limit:200});
  return {messages:rows.filter(m=>m.channel===channel).map(gone),others:rows.filter(m=>m.channel===POSTS).map(m=>m.id),at:rows.at(-1)?.created_at||after};
 }
 // The daily two lines may be corrected by whoever wrote them, on the same day.
 async function editCheckin(user,b){const body=text(b?.text||'',6000);if(!body)throw new HttpError(400,'오늘 한 것을 적어주세요.');const rows=await store.patch('chat',{...scope,id:`eq.${uuid(b.id)}`,user_id:`eq.${user.id}`,channel:'eq.체크인',created_at:`gt.${new Date(Date.now()-864e5).toISOString()}`},{text:body});if(!rows?.length)throw new HttpError(404,'고칠 두 줄을 찾지 못했어요.');return {ok:true};}
 const watchKey=id=>`watch|${store.boardId}|${id}`;
 // 지금 어느 채팅을 보고 있는지. 보고 있는 사람의 폰은 울리지 않는다.
 async function watch(user,b){
  const channel=b?.channel??null;if(channel!==null&&!CHANNELS.includes(channel))throw new HttpError(400,'채널을 확인해주세요.');
  await store.rest('workboard_presence',{on_conflict:'client_id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{board_id:store.boardId,client_id:watchKey(user.id),user_id:user.id,name:user.username,color:'#2563eb',editing:channel,mode:null,seen_at:now()}});return {ok:true};
 }
 async function ring(user,message,channel){
  const [people,profile,recent]=await Promise.all([store.rows('members',{enabled:'eq.true',select:'id'}),store.first('profiles',{...scope,user_id:`eq.${user.id}`,select:'display_name'}),store.rows('chat',{...scope,channel:`eq.${channel}`,room_id:'is.null',select:'id,user_id,created_at',order:'created_at.desc,id.desc',limit:100})]);
  const others=people.map(p=>p.id).filter(id=>id!==user.id);if(!others.length||!rings(recent,message.id,user.id))return;
  const here=(await store.rows('presence',{...scope,client_id:`in.(${others.map(watchKey).join(',')})`,editing:`eq.${channel}`,seen_at:`gt.${new Date(Date.now()-WATCHING).toISOString()}`,select:'user_id'})).map(r=>r.user_id),to=others.filter(id=>!here.includes(id));
  if(to.length)await tell(to,{by:user.id,title:(profile?.display_name||user.username)+(channel==='일반'?'':' · '+channel),body:(message.text||`파일을 보냈어요: ${message.attachments[0]?.name||''}`).slice(0,200),url:`/?chat=${encodeURIComponent(channel)}#today`,tag:'chat-'+message.id});
 }
 // 지운 글은 내용과 파일을 비우고 자리만 남긴다. 그래야 달린 답장과 순서가 깨지지 않는다.
 const gone=m=>m.attachments?.[0]?.deleted?{...m,text:'',attachments:[],deleted:true}:m;
 async function erase(user,b) {
  const m=await store.first('chat',{...scope,id:`eq.${uuid(b?.id)}`});if(!m||![...CHANNELS,'회의'].includes(m.channel))throw new HttpError(404,'메시지를 찾을 수 없어요.');
  if(m.user_id!==user.id)throw new HttpError(403,'내가 쓴 글만 지울 수 있어요.');if(gone(m).deleted)return {ok:true};
  const words=m.text.slice(0,200),ids=m.attachments.map(f=>f.id).filter(Boolean),files=ids.length?await store.rows('media',{...scope,id:`in.(${ids.join(',')})`,user_id:`eq.${user.id}`,kind:'eq.attachment',deleted_at:'is.null'}):[];
  await store.patch('chat',{...scope,id:`eq.${m.id}`,user_id:`eq.${user.id}`},{text:'',attachments:[{deleted:true}]});
  // 같은 파일을 다른 글에도 넣었을 수 있으니, 아무 데도 남지 않은 파일만 지운다.
  if(files.length){const rest=await store.rows('chat',{...scope,user_id:`eq.${user.id}`,select:'attachments',order:'created_at.desc',limit:1000}),last=files.filter(f=>!rest.some(r=>r.attachments?.some(a=>a.id===f.id)));
   if(last.length)try{await storage(`object/${BUCKET}`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefixes:last.map(f=>f.object_path).filter(Boolean)})});await store.patch('media',{...scope,id:`in.(${last.map(f=>f.id).join(',')})`},{deleted_at:now()});}catch(error){console.error('Chat file removal failed',error?.status||error?.name);}}
  await Promise.all([forget(user,'chat-'+m.id,words),noteGone(store,user)]);return {ok:true};
 }
 async function send(user,b) {
  const id=uuid(b.id),channel=b.roomId?'회의':b.channel||'일반';
  const inside=b.roomId?await room(b.roomId):null;if(!inside&&!CHANNELS.includes(channel))throw new HttpError(400,'채널을 확인해주세요.');
  const previous=await store.first('chat',{id:`eq.${id}`});
  const attachments=Array.isArray(b.attachments)?b.attachments.map(uuid):[];
  if(attachments.length>5)throw new HttpError(400,'파일은 한 번에 5개까지 첨부해주세요.');
  const body=text(b.text||'',6000);if(!body&&!attachments.length)throw new HttpError(400,'내용이나 파일을 넣어주세요.');
  if(previous){if(previous.user_id!==user.id||previous.board_id!==store.boardId||previous.text!==body||previous.channel!==channel||previous.room_id!==(b.roomId||null)||previous.reply_to!==(b.replyTo||null)||JSON.stringify(previous.attachments.map(a=>a.id))!==JSON.stringify(attachments))throw new HttpError(409,'이미 사용한 메시지 ID입니다.');return {message:previous};}
  const files=[];
  for(const fileId of attachments){const f=await media(fileId);if(f.user_id!==user.id||!f.ready||f.kind!=='attachment'||f.deleted_at)throw new HttpError(400,'첨부 파일을 확인해주세요.');files.push({id:f.id,name:f.name,mime:f.mime,size:f.size});}
  if(b.replyTo){const parent=await store.first('chat',{...scope,id:`eq.${uuid(b.replyTo)}`,channel:`eq.${channel}`,room_id:b.roomId?`eq.${b.roomId}`:'is.null'});if(!parent)throw new HttpError(400,'이 채널의 메시지에 답글을 남겨주세요.');}
  const rows=await store.insert('chat',{id,board_id:store.boardId,channel,room_id:b.roomId||null,user_id:user.id,author:user.username,text:body,reply_to:b.replyTo||null,attachments:files});
  if(inside)await used(inside);
  // 회의 중 대화와 체크인은 조용히 둔다. 알림이 실패해도 보낸 글은 그대로 남는다. 알림은 답을 먼저 보낸 뒤에 마저 보낸다.
  if(tell&&!inside&&channel!=='체크인')await later(ring(user,rows[0],channel).catch(error=>{console.error('Chat notification failed',error?.status||error?.name);}));
  return {message:rows[0]};
 }
 async function createRoom(user,b) {
  const id=uuid(b.id),title=text(b.title,120,true),existing=await store.first('rooms',{id:`eq.${id}`});
  if(existing){if(existing.created_by!==user.id||existing.board_id!==store.boardId||existing.title!==title)throw new HttpError(409,'이미 사용한 회의 ID입니다.');return {room:existing};}
  return {room:(await store.insert('rooms',{id,board_id:store.boardId,title,created_by:user.id,summary:{unrecorded:true}}))[0]};
 }
 // 회의의 시작과 끝을 팀에 알린다. (room_id,stage)가 하나뿐이라 동시에 들어오거나 다시 들어와도 한 번만 간다. 개인 설정으로 끌 수 없다.
 async function announce(r,stage,actor) {
  const title=`${stage==='started'?'음성회의가 시작됐어요':'음성회의가 끝났어요'} · ${r.title}`;
  try{
   const [notice]=await store.rest('workboard_meeting_notices',{on_conflict:'room_id,stage'},{method:'POST',prefer:'resolution=ignore-duplicates,return=representation',body:{board_id:store.boardId,room_id:r.id,stage,title}})||[];
   if(!notice)return false;
   if(actor)await readNotice(actor,{id:notice.id});
   const people=await store.rows('members',{enabled:'eq.true',select:'id'});
   await tell?.(people.map(p=>p.id).filter(id=>id!==actor?.id),{by:actor?.id,title:title.split(' · ')[0],body:r.title,url:'/#meetings/'+r.id,tag:'room-'+r.id});return true;
  }catch(error){console.error('회의 알림을 보내지 못했어요.',error.message);return false;} // 알림 때문에 회의에 못 들어가면 안 된다.
 }
 // 종료를 누르지 않고 모두 나가거나 창을 닫은 회의를 5분마다 도는 예약 작업이 마무리한다.
 async function closeEmpty(clock=Date.now()) {
  const rooms=await store.rows('rooms',{...scope,ended_at:'is.null',limit:200});if(!rooms.length)return 0;
  const started=await store.rows('meeting_notices',{...scope,stage:'eq.started',room_id:`in.(${rooms.map(r=>r.id).join(',')})`,select:'room_id'}),ids=new Set(started.map(n=>n.room_id));let closed=0;
  for(const r of rooms.filter(r=>ids.has(r.id))){
   const last=await store.first('call_peers',{room_id:`eq.${r.id}`,order:'seen_at.desc'});if(!last||Date.parse(last.seen_at)>clock-EMPTY)continue;
   const [done]=await store.patch('rooms',{...scope,id:`eq.${r.id}`,ended_at:'is.null'},{ended_at:new Date(clock).toISOString(),recording:false});
   // 오래전에 비어 있던 옛 회의는 조용히 닫는다. 뒤늦은 알림은 사람을 헷갈리게만 한다.
   if(done){if(Date.parse(last.seen_at)>clock-60*60000)await announce(done,'ended');closed++;}
  }
  return closed;
 }
 async function updateRoom(user,b) {
  const r=await room(b.roomId);const fields={};
  if(b.action==='end'){fields.ended_at=r.ended_at||now();fields.recording=false;}
  else if(b.action==='record'){if(r.ended_at)throw new HttpError(409,'끝난 회의입니다.');await peer(user,b.peerId,r.id);fields.recording=b.recording===true;
   // 누가 켜고 껐는지 방에 남긴다. 사람이나 AI가 쓴 요약이 있으면 건드리지 않는다.
   if(r.summary_version===0){const {unrecorded,...kept}=r.summary||{};fields.summary={...kept,[fields.recording?'recordedBy':'stoppedBy']:user.id};if(fields.recording)delete fields.summary.stoppedBy;}
  }
  else if(b.action==='links'){
   if(!Array.isArray(b.links)||b.links.length>30)throw new HttpError(400,'연결은 30개까지 추가해주세요.');
   const {board}=await store.snapshot(),ids=new Set(board.spatial.nodes.map(n=>n.id));
   if(b.links.some(id=>!ids.has(id)))throw new HttpError(400,'작업판 항목을 선택해주세요.');fields.links=[...new Set(b.links)];
  }else throw new HttpError(400,'지원하지 않는 회의 변경입니다.');
  const saved=(await store.patch('rooms',{...scope,id:`eq.${r.id}`},fields))[0];
  // 아무도 들어오지 않은 회의방을 닫은 것은 회의가 끝난 것이 아니다.
  if(b.action==='end'&&!r.ended_at&&await store.first('call_peers',{room_id:`eq.${r.id}`}))await announce(r,'ended',user);
  return {room:saved};
 }
 async function summary(user,b,channel='web') {
  const r=await room(b.roomId);
  if(!Number.isInteger(b.expectedVersion))throw new HttpError(400,'조회한 요약 버전이 필요해요.');
  const value={};for(const key of ['overview','decisions','openQuestions','actions'])value[key]=text(b.summary?.[key]||'',12000);
  if(!await store.rpc('workboard_save_meeting_summary',{p_room:r.id,p_version:b.expectedVersion,p_value:value,p_actor:user.username+(channel==='mcp'?' · AI':'')}))throw new HttpError(409,'요약이 변경됐어요. 최신 내용을 읽고 다시 저장해주세요.','conflict');
  return {ok:true,version:b.expectedVersion+1};
 }
 const livePeers=(roomId,clock=Date.now())=>store.rows('call_peers',{room_id:`eq.${roomId}`,seen_at:`gt.${new Date(clock-45000).toISOString()}`,order:'joined_at.asc'});
 async function call(user,b) {
  let r=await room(b.roomId);const id=uuid(b.peerId);
  if(b.action==='join'){
   const result=await store.rpc('workboard_join_call',{p_room:r.id,p_peer:id,p_user:user.id});
   if(result.error)throw new HttpError(409,({full:'통화는 세 명까지 입장할 수 있어요.',duplicate:'다른 창에서 이미 통화 중이에요. 먼저 나가주세요.',closed:'끝난 회의입니다.'})[result.error]||'통화에 입장하지 못했어요.');
   // 녹음은 들어온 뒤 누가 켤 때만 한다. 모두 나간 뒤 다시 모이면 켜져 있던 녹음도 꺼진 채로 시작한다.
   if(r.recording&&!(await livePeers(r.id)).some(p=>p.id!==id))r=(await store.patch('rooms',{...scope,id:`eq.${r.id}`,ended_at:'is.null'},{recording:false}))[0]||r;
   await announce(r,'started',user);
  }else if(b.action==='leave'){
   // 바로 나간 것으로 보이면서, 언제까지 있었는지는 남는다.
   await store.patch('call_peers',{id:`eq.${id}`,room_id:`eq.${r.id}`,user_id:`eq.${user.id}`},{seen_at:new Date(Date.now()-60000).toISOString(),sharing:false,muted:true});return {ok:true};
  }else{
   await peer(user,id,r.id);
   if(b.action==='signal'){
    const recipient=uuid(b.to);const target=await store.first('call_peers',{id:`eq.${recipient}`,room_id:`eq.${r.id}`,seen_at:`gt.${new Date(Date.now()-45000).toISOString()}`});
    if(!target)throw new HttpError(409,'상대가 통화에서 나갔어요.');
    if(!b.payload||JSON.stringify(b.payload).length>100000||!['offer','answer','candidate'].includes(b.payload.type))throw new HttpError(400,'통화 연결 정보를 확인해주세요.');
    await store.insert('call_signals',{room_id:r.id,sender:id,recipient,payload:b.payload});return {ok:true};
   }
   if(b.action!=='poll')throw new HttpError(400,'지원하지 않는 통화 요청입니다.');
   // Only one participant shares a screen at a time; peers resolve a rare simultaneous request in the UI.
   // A heartbeat that read the peer before leave must not revive the departed seat.
   const updated=await store.patch('call_peers',{id:`eq.${id}`,user_id:`eq.${user.id}`,seen_at:`gt.${new Date(Date.now()-45000).toISOString()}`},{seen_at:now(),muted:b.muted===true,sharing:b.sharing===true});
   if(!updated.length)throw new HttpError(409,'통화에서 나갔어요. 다시 입장해주세요.');
  }
  const cursor=Number(b.cursor)||0;
  const [peers,signals]=await Promise.all([store.rows('call_peers',{room_id:`eq.${r.id}`,seen_at:`gt.${new Date(Date.now()-45000).toISOString()}`,order:'joined_at.asc'}),store.rows('call_signals',{room_id:`eq.${r.id}`,recipient:`eq.${id}`,id:`gt.${cursor}`,order:'id.asc',limit:200})]);
  return {room:r,peers,signals,cursor:signals.at(-1)?.id||cursor,serverTime:now()};
 }
 async function upload(user,b) {
  const id=uuid(b.id),kind=b.kind==='audio'?'audio':'attachment';
  const previous=await store.first('media',{id:`eq.${id}`});
  if(previous){if(previous.user_id!==user.id||previous.board_id!==store.boardId)throw new HttpError(409,'이미 사용한 파일 ID입니다.');if(previous.deleted_at)throw new HttpError(410,'보관 기간이 끝난 녹음입니다.');if(previous.ready)return {id,ready:true};}
  const name=text(b.name,180,true),mime=text(b.mime||'application/octet-stream',120,true);
  if(!/^[\w.+-]+\/[\w.+-]+(?:;[\w= -]+)?$/.test(mime))throw new HttpError(400,'파일 형식을 확인해주세요.');
  if(typeof b.data!=='string'||b.data.length>1500000||!/^[A-Za-z0-9+/]*={0,2}$/.test(b.data))throw new HttpError(413,'파일 조각은 1MB 이하로 올려주세요.');
  const bytes=Buffer.from(b.data,'base64');if(!bytes.length||bytes.length>1000000)throw new HttpError(413,'파일은 1MB 이하로 올려주세요.');
  let r=null;if(b.roomId)r=await room(b.roomId);
  let started=null,duration=null;
  if(kind==='audio'){
   if(!r||!mime.startsWith('audio/'))throw new HttpError(400,'녹음할 회의와 음성 파일을 확인해주세요.');
   if(Date.parse(r.created_at)+30*DAY<=Date.now())throw new HttpError(410,'이 회의의 녹음 보관 기간이 끝났어요. 새 회의를 만들어주세요.');
   started=Number.isFinite(Date.parse(b.startedAt))?new Date(b.startedAt).toISOString():now();duration=Number(b.duration);
   if(!Number.isFinite(duration)||duration<=0||duration>120||Date.parse(started)<Date.parse(r.created_at)-DAY||Date.parse(started)>Date.now()+60000)throw new HttpError(400,'음성 조각의 시간 정보를 확인해주세요.');
  }
  const objectPath=`${store.boardId}/${id}`;
  if(!previous)await store.insert('media',{id,board_id:store.boardId,room_id:r?.id||null,user_id:user.id,author:user.username,kind,name,mime,size:bytes.length,object_path:objectPath,started_at:started,duration,expires_at:kind==='audio'?new Date(Date.parse(r.created_at)+30*DAY).toISOString():null});
  if(r)await used(r);
  await storage(`object/${BUCKET}/${objectPath}`,{method:'POST',headers:{'Content-Type':mime,'x-upsert':'true'},body:bytes});
  await store.patch('media',{...scope,id:`eq.${id}`},{ready:true});return {id,ready:true};
 }
 async function prepareFile(user,b) {
  const id=uuid(b.id),name=text(b.name,180,true),mime=text(b.mime||'application/octet-stream',120,true),size=Number(b.size);
  if(!/^[\w.+-]+\/[\w.+-]+$/.test(mime)||!Number.isSafeInteger(size)||size<1||size>10*1024*1024)throw new HttpError(400,'첨부 파일은 10MB 이하로 선택해주세요.');
  if(b.roomId)await used(await room(b.roomId));
  const old=await store.first('media',{id:`eq.${id}`});
  if(old)throw new HttpError(409,'이미 사용한 파일 ID입니다.');
  const objectPath=`${store.boardId}/${id}`;
  await store.insert('media',{id,board_id:store.boardId,room_id:b.roomId||null,user_id:user.id,author:user.username,kind:'attachment',name,mime,size,object_path:objectPath});
  const signed=await(await storage(`object/upload/sign/${BUCKET}/${objectPath}`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).json();
  return {id,url:`${env.SUPABASE_URL}/storage/v1${signed.url}`};
 }
 async function completeFile(user,b) {
  const f=await media(b.id);if(f.user_id!==user.id||f.kind!=='attachment')throw new HttpError(403,'본인이 올린 파일만 완료할 수 있어요.');
  const info=await(await storage(`object/info/${BUCKET}/${f.object_path}`)).json();const size=Number(info.size??info.metadata?.size);
  if(size!==f.size||size>10*1024*1024)throw new HttpError(400,'업로드된 파일 크기가 맞지 않아요. 다시 올려주세요.');
  await store.patch('media',{...scope,id:`eq.${f.id}`},{ready:true});return {ok:true};
 }
 async function download(id) {
  const f=await media(id);if(!f.ready||f.deleted_at)throw new HttpError(410,'원본 파일이 삭제됐어요. 회의록과 요약은 계속 볼 수 있어요.');
  const result=await(await storage(`object/sign/${BUCKET}/${f.object_path}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:300})})).json();
  return {url:`${env.SUPABASE_URL}/storage/v1${result.signedURL}`,name:f.name,mime:f.mime};
 }
 // 맥의 변환 프로그램이 한 번에 읽는 할 일: 글로 바꿀 조각, 지금 녹음 중인지, 모두 글로 바뀌어 정리할 회의.
 async function pending(clock=Date.now()) {
  const rooms=await store.rows('rooms',{...scope,created_at:`gte.${new Date(clock-2*DAY).toISOString()}`,order:'created_at.desc',limit:20});
  const clips=await store.rows('media',{...scope,kind:'eq.audio',ready:'eq.true',deleted_at:'is.null',transcript:'is.null',select:'id,room_id,duration,transcript_version,started_at',order:'started_at.desc',limit:200});
  const waiting=new Set(clips.map(c=>c.room_id)),toSummarize=[],live=new Set();
  // 녹음을 끄지 않고 모두 나가면 녹음 표시가 남는다. 표시가 아니라 통화 중인 사람이 있는지로 진행 중인지 본다.
  for(const r of rooms)if(!r.ended_at&&(await livePeers(r.id,clock)).length)live.add(r.id);
  for(const r of rooms){
   if(r.summary_version!==0||live.has(r.id)||waiting.has(r.id))continue;
   const last=await store.first('media',{...scope,kind:'eq.audio',ready:'eq.true',room_id:`eq.${r.id}`,select:'started_at',order:'started_at.desc'});
   // 종료를 누르지 않은 회의도 모두 나가고 마지막 녹음에서 10분이 지나면 끝난 것으로 본다. 종료 직후에는 늦게 올라오는 조각을 2분 기다린다.
   if(last&&(r.ended_at?Date.parse(r.ended_at)<clock-120000:Date.parse(last.started_at)<clock-600000))toSummarize.push({id:r.id,title:r.title});
  }
  return {clips,recording:rooms.some(r=>r.recording&&live.has(r.id)),toSummarize};
 }
 async function transcript(user,b) {
  const f=await media(b.mediaId);if(f.kind!=='audio')throw new HttpError(400,'음성 파일만 글로 변환할 수 있어요.');
  if(!Number.isInteger(b.expectedVersion)||!Array.isArray(b.segments)||b.segments.length>500)throw new HttpError(400,'회의록 형식을 확인해주세요.');
  const segments=b.segments.map(s=>{const start=Number(s.start),end=Number(s.end);if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start||end>f.duration+3)throw new HttpError(400,'회의록의 시간을 확인해주세요.');return {start,end,text:text(s.text,3000,true)};});
  if(JSON.stringify(segments).length>100000)throw new HttpError(413,'회의록이 너무 큽니다.');
  const changed=await store.patch('media',{...scope,id:`eq.${f.id}`,transcript_version:`eq.${b.expectedVersion}`},{transcript:{segments,model:text(b.model||'직접 수정',120)},transcript_version:b.expectedVersion+1,transcript_by:user.username,transcript_at:now()});
  if(!changed.length)throw new HttpError(409,'회의록이 변경됐어요. 다시 불러와주세요.','conflict');return {ok:true};
 }
 async function notices(user) {
  const rows=await store.rows('meeting_notices',{...scope,order:'created_at.desc',limit:100});
  const read=await store.rows('meeting_reads',{user_id:`eq.${user.id}`,select:'notice_id',limit:1000});const ids=new Set(read.map(r=>r.notice_id));
  return {notices:rows.map(n=>({...n,read:ids.has(n.id)}))};
 }
 async function readNotice(user,b) {
  const n=await store.first('meeting_notices',{...scope,id:`eq.${uuid(b.id)}`});if(!n)throw new HttpError(404,'알림을 찾을 수 없어요.');
  await store.rest('workboard_meeting_reads',{on_conflict:'notice_id,user_id'},{method:'POST',prefer:'resolution=ignore-duplicates,return=minimal',body:{notice_id:n.id,user_id:user.id}});return {ok:true};
 }
 async function maintenance(clock=Date.now()) {
  const due=await store.rows('media',{...scope,kind:'eq.audio',deleted_at:'is.null',expires_at:`lte.${new Date(clock+3*DAY).toISOString()}`,order:'expires_at.asc',limit:3000});
  const rooms=new Map();for(const f of due)if(!rooms.has(f.room_id))rooms.set(f.room_id,await room(f.room_id));
  let deleted=0;
  for(const [id,r] of rooms){
   const expiry=Math.min(...due.filter(f=>f.room_id===id).map(f=>Date.parse(f.expires_at)));
   const stage=expiry<=clock+DAY?'one-day':'three-days';
   await store.rest('workboard_meeting_notices',{on_conflict:'room_id,stage'},{method:'POST',prefer:'resolution=ignore-duplicates,return=minimal',body:{board_id:store.boardId,room_id:id,stage,title:`「${r.title}」 원본 녹음이 ${new Date(expiry).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})} 삭제 예정이에요. 필요한 파일을 미리 내려받으세요.`}});
   // A missed scheduler never silently deletes without at least 24h of warning.
   const warning=await store.first('meeting_notices',{...scope,room_id:`eq.${id}`,stage:'in.(three-days,one-day)',created_at:`lte.${new Date(clock-DAY).toISOString()}`,order:'created_at.asc'});
   if(!warning)continue;
   const expired=due.filter(f=>f.room_id===id&&Date.parse(f.expires_at)<=clock);
   for(let i=0;i<expired.length;i+=100){const batch=expired.slice(i,i+100);if(!batch.length)continue;
    await storage(`object/${BUCKET}`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefixes:batch.map(f=>f.object_path)})});
    await store.patch('media',{...scope,id:`in.(${batch.map(f=>f.id).join(',')})`},{deleted_at:new Date(clock).toISOString()});deleted+=batch.length;
   }
  }
  // Signal payloads are ephemeral, and never part of a meeting archive.
  const boardRooms=await store.rows('rooms',{...scope,select:'id',limit:1000});
  if(boardRooms.length)await store.remove('call_signals',{room_id:`in.(${boardRooms.map(r=>r.id).join(',')})`,created_at:`lt.${new Date(clock-DAY).toISOString()}`});
  return {ok:true,deleted};
 }
 // 회의 기록 삭제: 저장소의 녹음·첨부 파일을 지우고 회의 행을 지운다. 대화·참여자·신호·회의록 수정 이력·알림은 DB에서 함께 지워진다(on delete cascade).
 async function deleteRoom(user,b={}) {
  const r=await room(b.roomId);
  if(b.title!==r.title)throw new HttpError(409,'회의 제목이 바뀌었어요. 새로고침한 뒤 다시 시도해주세요.');
  const live=await store.rows('call_peers',{room_id:`eq.${r.id}`,seen_at:`gt.${new Date(Date.now()-45000).toISOString()}`,limit:1});
  if(live.length)throw new HttpError(409,'아직 통화 중인 사람이 있어요. 모두 나간 뒤 삭제해주세요.');
  const files=await store.rows('media',{...scope,room_id:`eq.${r.id}`,deleted_at:'is.null',limit:3000});
  for(let i=0;i<files.length;i+=100){const batch=files.slice(i,i+100).map(f=>f.object_path).filter(Boolean);if(batch.length)await storage(`object/${BUCKET}`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefixes:batch})});}
  await store.remove('rooms',{...scope,id:`eq.${r.id}`});
  return {ok:true,deleted:{id:r.id,title:r.title,files:files.length,by:user.username}};
 }
 return {closeEmpty,list,detail,forAi,chat,since,live,watch,voice,send,erase,editCheckin,createRoom,updateRoom,deleteRoom,summary,call,upload,prepareFile,completeFile,download,pending,transcript,notices,readNotice,maintenance};
}
