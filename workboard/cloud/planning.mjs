import {HttpError} from './store.mjs';
import {taskState} from '../task-state.js';
import {koreaToday} from '../planning-dates.js';
import {isStep,numberPlan} from '../plan-number.js';
import {managerId,receivers,pollNotes,POSTS,hear} from './posts.mjs';
import {createSeen} from './seen.mjs';
const uuid=v=>{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v||''))throw new HttpError(400,'항목 ID를 확인해주세요.');return v;};
const text=(v,n,required=false)=>{if(typeof v!=='string'||v.length>n||(required&&!v.trim()))throw new HttpError(400,'입력한 내용의 길이를 확인해주세요.');return v.trim();};
const version=v=>{if(!Number.isInteger(v)||v<0||v>2147483646)throw new HttpError(400,'조회한 버전이 필요해요.');return v;};
const oneOf=(v,options)=>{if(!options.includes(v))throw new HttpError(400,'선택한 값을 확인해주세요.');return v;};
function date(v){if(v===''||v==null)return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'2000-01-01'||v>'2199-12-31'||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)throw new HttpError(400,'날짜를 확인해주세요.');return v;}
function time(v){if(v===''||v==null)return null;if(typeof v!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))throw new HttpError(400,'시간을 확인해주세요.');return v;}
function link(v){const value=text(v||'',2000);if(!value)return '';try{const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();return url.href;}catch{throw new HttpError(400,'관련 링크는 http 또는 https 주소로 입력해주세요.');}}
const NOTES={idea:'제안을 남겼어요',blocked:'막혔어요',answer:'답을 남겼어요',result:'결과물을 올렸어요',fix:'고칠 점을 남겼어요'};
const ONLY_MANAGER='목표와 단계는 정리하는 사람만 고칠 수 있어요. 바꾸고 싶은 점은 의견으로 남겨주세요.';
export function createPlanning(store,{tell=async()=>{},env=process.env}={}){
 const scope={board_id:`eq.${store.boardId}`};
 const seen=createSeen(store);
 // Team-wide polls share the lab's tables under one fixed id.
 async function experiment(id){if(id==='team')return {id,title:'팀 투표'};const {board}=await store.snapshot();const found=board.experiments.find(e=>e.id===id);if(!found)throw new HttpError(404,'실험을 찾을 수 없어요.');return found;}
 // Only one person arranges the goals. Everyone else looks, and reports on the steps handed to them.
 const manages=async user=>managerId(await store.rows('members',{enabled:'eq.true',select:'id',order:'created_at.asc'}),env)===user?.id;
 const orderKey=`order|${store.boardId}`;
 async function readOrder(){const row=await store.first('presence',{client_id:`eq.${orderKey}`,select:'editing'});try{return JSON.parse(row.editing)||{};}catch{return {};}}
 const writeOrder=(user,order)=>store.rest('workboard_presence',{on_conflict:'client_id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{board_id:store.boardId,client_id:orderKey,user_id:user.id,name:user.username,color:'#2563eb',editing:JSON.stringify(order),mode:null,seen_at:new Date().toISOString()}});
 async function arrange(user,b){
  if(!await manages(user))throw new HttpError(403,ONLY_MANAGER);
  if(!Array.isArray(b?.ids)||!b.ids.length||b.ids.length>200)throw new HttpError(400,'순서를 다시 정해주세요.');
  const ids=b.ids.map(uuid),parent=b.parentId?uuid(b.parentId):'',found=await store.rows('plan_items',{...scope,id:`in.(${ids.join(',')})`,select:'id,parent_id'});
  if(new Set(ids).size!==ids.length||found.length!==ids.length||found.some(i=>(i.parent_id||'')!==parent))throw new HttpError(409,'그사이 단계가 바뀌었어요. 다시 옮겨주세요.');
  await writeOrder(user,{...await readOrder(),[parent]:ids});return {ok:true};
 }
 // Do this one first. Whoever does the work decides; the person who arranges the goals may decide for anyone.
 async function pin(user,b){
  const item=await store.first('plan_items',{...scope,id:`eq.${uuid(b?.itemId)}`});if(!item||item.archived||item.kind==='event')throw new HttpError(404,'할 일을 찾을 수 없어요.');
  if(item.owner_id!==user.id&&!await manages(user))throw new HttpError(403,'내가 맡은 일만 먼저로 고정할 수 있어요.');
  const order=await readOrder(),first=(order.first||[]).filter(id=>id!==item.id);if(b.on===true)first.push(item.id);await writeOrder(user,{...order,first:first.slice(-100)});return {ok:true};
 }
 async function list(user){const [rows,members,profiles,notes,order,marks]=await Promise.all([store.rows('plan_items',{...scope,order:'created_at.asc',limit:1000}),store.rows('members',{enabled:'eq.true',select:'id,username',order:'created_at.asc'}),store.rows('profiles',{...scope,select:'user_id,display_name'}),recentNotes(),readOrder(),user?seen.all().catch(()=>null):null]);const canManage=user?await manages(user):false;const items=marks?rows.map(i=>i.created_by===user.id&&i.owner_id&&i.owner_id!==user.id?{...i,seen:marks.who(i.id)}:i):rows;return {items,notes,order,canManage,members:members.map(m=>({id:m.id,name:profiles.find(p=>p.user_id===m.id)?.display_name||m.username})),limitReached:items.length===1000,timeZone:'Asia/Seoul'};}
 // The board still opens if cloud/tasks.sql has not been applied yet.
 async function recentNotes(){try{return await store.rows('plan_notes',{...scope,select:'id,item_id,author_id,kind,created_at',order:'created_at.desc',limit:1000});}catch(error){if(error instanceof HttpError)return [];throw error;}}
 // A phone that cannot be reached must never undo or block the saved change.
 async function inform(user,ids,item,action,tag){
  const to=[...new Set(ids)].filter(id=>id&&id!==user.id);if(!to.length)return;
  try{const profile=await store.first('profiles',{...scope,user_id:`eq.${user.id}`,select:'display_name'});await tell(to,{by:user.id,only:item.only===true,title:`${profile?.display_name||user.username}님이 ${action}`,body:item.title,url:item.path||'/#todos/'+item.id,tag});}catch(error){console.error('Task notification failed',error?.status||error?.name);}
 }
 // A file handed over with a note is stored under the id of its note, so no extra column is needed.
 async function notes(id){
  uuid(id);const list=await store.rows('plan_notes',{...scope,item_id:`eq.${id}`,select:'*',order:'created_at.asc',limit:300}),ids=list.map(n=>n.id);
  const files=ids.length?await store.rows('media',{...scope,id:`in.(${ids.join(',')})`,kind:'eq.attachment',ready:'eq.true',select:'id,name,mime,size,user_id'}):[];
  return {notes:list.map(n=>{const f=files.find(f=>f.id===n.id&&f.user_id===n.author_id);return f?{...n,file:{id:f.id,name:f.name,mime:f.mime,size:Number(f.size)}}:n;})};
 }
 async function note(user,b,channel='web'){
  const id=uuid(b?.id),kind=oneOf(b.kind,Object.keys(NOTES)),body=text(b.body,3000,true),url=link(b.url),document=text(b.document||'',60000);
  if(kind==='result'&&!url&&!document&&!await store.first('media',{...scope,id:`eq.${id}`,user_id:`eq.${user.id}`,kind:'eq.attachment',ready:'eq.true',select:'id'}))throw new HttpError(400,'결과 파일이나 링크를 넣어주세요.');
  const item=await store.first('plan_items',{...scope,id:`eq.${uuid(b.itemId)}`});
  if(!item||item.archived||item.kind==='event')throw new HttpError(404,'할 일을 찾을 수 없어요.');
  const profile=await store.first('profiles',{...scope,user_id:`eq.${user.id}`,select:'display_name'});
  const saved=await store.rest('workboard_plan_notes',{on_conflict:'id'},{method:'POST',prefer:'resolution=ignore-duplicates,return=representation',body:{id,board_id:store.boardId,item_id:item.id,author_id:user.id,author:profile?.display_name||user.username,channel,kind,body,url,...(document?{document}:{})}});
  if(!saved?.length){const old=await store.first('plan_notes',{...scope,id:`eq.${id}`});if(!old||old.author_id!==user.id||old.item_id!==item.id||old.kind!==kind||old.body!==body||old.url!==url||(old.document||'')!==document)throw new HttpError(409,'다른 글에 사용된 ID예요. 새 ID로 보내주세요.');return {ok:true,id,duplicate:true};}
  await inform(user,[item.owner_id,item.created_by],item,kind==='idea'&&body.startsWith('자료: ')?'자료를 넣었어요':NOTES[kind],'task-'+id);return {ok:true,id};
 }
 // What one person has to do, in the words of whoever gave it. This is what a connected AI reads first.
 const brief=(i,{items,notes,members,order})=>{const name=id=>members.find(m=>m.id===id)?.name||null,parent=items.find(p=>p.id===i.parent_id);return {id:i.id,step:numberPlan(items,order).get(i.id)||null,title:i.title,why:i.why||'',done_when:i.done_when||'',notes:i.notes,url:i.url,status:i.status,state:taskState(i,notes),due_date:i.due_date,due_time:i.due_time,overdue:Boolean(i.due_date&&i.due_date<koreaToday()),given_by:name(i.created_by),owner:name(i.owner_id),part_of:parent?{title:parent.title,why:parent.why||'',done_when:parent.done_when||''}:null};};
 async function mine(user){
  const data=await list(),open=data.items.filter(i=>!i.archived&&i.kind!=='event'&&['todo','doing'].includes(i.status)).sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999')||(a.status==='doing'?0:1)-(b.status==='doing'?0:1)),own=open.filter(i=>i.owner_id===user.id),state=i=>taskState(i,data.notes),show=i=>brief(i,data);
  return {me:data.members.find(m=>m.id===user.id)?.name||user.username,today:koreaToday(),timeZone:'Asia/Seoul',to_do:own.filter(i=>state(i)!=='review').map(show),waiting_for_review:own.filter(i=>state(i)==='review').map(show),needs_my_answer:open.filter(i=>i.created_by===user.id&&i.owner_id&&i.owner_id!==user.id&&['blocked','review'].includes(state(i))).map(show)};
 }
 async function owned(user,itemId){
  const item=await store.first('plan_items',{...scope,id:`eq.${uuid(itemId)}`});
  if(!item||item.archived||item.kind==='event')throw new HttpError(404,'할 일을 찾을 수 없어요.');
  if(item.owner_id!==user.id)throw new HttpError(403,'내가 맡은 할 일이 아니에요. 담당자를 먼저 확인해주세요.');
  if(['done','cancelled'].includes(item.status))throw new HttpError(409,'이미 끝났거나 취소된 할 일이에요.');return item;
 }
 // Only the status moves here, so nothing the giver wrote can be lost.
 async function begin(user,item,channel){if(item.status==='todo')await save(user,{id:item.id,expectedVersion:item.version,item:{...item,status:'doing'}},channel);}
 async function start(user,b,channel='mcp'){const item=await owned(user,b?.itemId);await begin(user,item,channel);const data=await list();return {task:brief(data.items.find(i=>i.id===item.id),data),conversation:(await notes(item.id)).notes};}
 async function submit(user,b,channel='mcp'){const item=await owned(user,b?.itemId),saved=await note(user,{...b,kind:'result'},channel);await begin(user,item,channel);return {...saved,state:'review',link:'/#todos/'+item.id};}
 async function save(user,b,channel='web'){
  if(!b||typeof b!=='object')throw new HttpError(400,'일정 내용을 확인해주세요.');
  const v=b.item||{},kind=oneOf(v.kind,['phase','goal','task','event']);
  const data={kind,parent_id:v.parent_id?uuid(v.parent_id):null,title:text(v.title,160,true),notes:text(v.notes||'',8000),owner_id:v.owner_id?uuid(v.owner_id):null,start_date:date(v.start_date),due_date:date(v.due_date),start_time:time(v.start_time),due_time:time(v.due_time),category:oneOf(v.category||'team',['team','startup']),event_type:oneOf(v.event_type||'기타',['기타','회의','출시','내부 마감','지원사업','공모전·대회','교육·행사']),url:link(v.url),status:oneOf(v.status||'todo',['todo','doing','done','cancelled']),archived:v.archived===true};
  // Omitted means unchanged, so older clients and AI edits cannot erase the reason for the work.
  for(const key of ['why','done_when'])if(v[key]!=null)data[key]=text(v[key],4000);
  if(['phase','event'].includes(kind)&&data.parent_id)throw new HttpError(400,'이 항목에는 상위 목표를 지정할 수 없어요.');
  if(data.owner_id&&!await store.first('members',{id:`eq.${data.owner_id}`,enabled:'eq.true',select:'id'}))throw new HttpError(400,'담당자를 다시 선택해주세요.');
  if(kind==='event'&&!data.start_date&&!data.due_date)throw new HttpError(400,'공유할 일정의 날짜를 지정해주세요.');
  if(data.start_time&&!data.start_date||data.due_time&&!data.due_date)throw new HttpError(400,'시간을 넣으려면 날짜도 필요해요.');
  if(data.start_date&&data.due_date&&(data.start_date>data.due_date||data.start_date===data.due_date&&data.start_time&&data.due_time&&data.start_time>data.due_time))throw new HttpError(400,'종료는 시작보다 늦게 지정해주세요.');
  // Steps of the plan: whoever does one may move its status, nothing else.
  const step=isStep(data),saved=kind==='event'?null:await store.first('plan_items',{...scope,id:`eq.${uuid(b.id)}`});
  if((step||saved&&isStep(saved))&&!await manages(user)){
   const same=saved&&Object.keys(data).every(k=>k==='status'||String(saved[k]??'').trim()===String(data[k]??'').trim());
   if(!same||saved.owner_id!==user.id)throw new HttpError(403,ONLY_MANAGER);
  }
  const assigns=kind!=='event'&&data.owner_id&&data.owner_id!==user.id&&!data.archived&&['todo','doing'].includes(data.status),before=assigns?saved:null;
  const result=await store.rpc('workboard_save_plan_item',{p_board:store.boardId,p_id:uuid(b.id),p_version:version(b.expectedVersion),p_user:user.id,p_actor:user.username,p_channel:channel,p_value:data});
  if(result.error)throw new HttpError(409,({conflict:'다른 사람이 먼저 수정했어요. 최신 내용을 확인한 뒤 다시 저장해주세요.',kind:'항목 종류는 만든 뒤 바꿀 수 없어요.',parent:'같은 작업판의 올바른 상위 목표를 선택해주세요.',children:'하위 목표를 먼저 보관하거나 다른 목표로 옮겨주세요.'})[result.error]||'변경을 저장하지 못했어요.');
  if(assigns&&before?.owner_id!==data.owner_id)await inform(user,[data.owner_id],{id:b.id,title:data.title},'일을 맡겼어요','task-'+b.id);
  return result;
 }
 // What this person is looking at. It lives in the presence table as one row per person and is only ever read back by that person.
 const focusKey=user=>`focus|${store.boardId}|${user.id}`;
 async function focus(user){
  const row=await store.first('presence',{client_id:`eq.${focusKey(user)}`,user_id:`eq.${user.id}`,select:'editing,seen_at'}),item=row?.editing?await store.first('plan_items',{...scope,id:`eq.${row.editing}`}):null;
  if(!item||item.archived)return {focus:null};
  return {focus:{id:item.id,kind:item.kind,title:item.title,why:item.why||'',done_when:item.done_when||'',due_date:item.due_date,due_time:item.due_time,status:item.status,state:taskState(item,await recentNotes()),version:item.version,picked_at:row.seen_at,stale:Date.now()-Date.parse(row.seen_at)>30*60e3,
   // Every field a save needs, so changing one never empties the others.
   item:Object.fromEntries(['kind','parent_id','title','why','done_when','notes','owner_id','start_date','due_date','start_time','due_time','category','event_type','url','status','archived'].map(k=>[k,item[k]??null]))}};
 }
 async function setFocus(user,b){
  const id=b?.itemId==null?null:uuid(b.itemId);if(id){const item=await store.first('plan_items',{...scope,id:`eq.${id}`,select:'id,archived'});if(!item||item.archived)throw new HttpError(404,'항목을 찾을 수 없어요.');}
  await store.rest('workboard_presence',{on_conflict:'client_id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{board_id:store.boardId,client_id:focusKey(user),user_id:user.id,name:user.username,color:'#2563eb',editing:id,mode:null,seen_at:new Date().toISOString()}});return {ok:true};
 }
 async function history(id){uuid(id);return {changes:await store.rows('plan_edits',{...scope,item_id:`eq.${id}`,select:'actor,channel,before_value,after_value,created_at',order:'id.desc',limit:30})};}
 async function discussion(user,experimentId){
  const item=await experiment(experimentId);
  const [polls,feedback]=await Promise.all([store.rows('polls',{...scope,experiment_id:`eq.${item.id}`,order:'created_at.desc',limit:100}),store.rows('anonymous_feedback',{...scope,experiment_id:`eq.${item.id}`,select:'id,body',order:'id.asc',limit:500})]);
  const votes=polls.length?await store.rows('votes',{poll_id:`in.(${polls.map(p=>p.id).join(',')})`,select:'poll_id,user_id,choice'}):[],[notes,marks]=item.id==='team'?await Promise.all([pollNotes(store,polls.map(p=>p.id)),createSeen(store).all().catch(()=>null)]):[new Map(),null];
  return {experiment:{id:item.id,title:item.title},polls:polls.map(p=>{const ownVotes=votes.filter(v=>v.poll_id===p.id);return {id:p.id,question:p.question,createdAt:p.created_at,options:p.options,endsAt:p.ends_at,closed:p.closed||Boolean(p.ends_at&&Date.parse(p.ends_at)<=Date.now()),version:p.version,canClose:p.created_by===user.id,createdBy:p.created_by,...(p.created_by===user.id?{seen:marks?.who(p.id)||{}}:{}),to:notes.get(p.id)?.to||null,sample:notes.get(p.id)?.sample===true,voters:ownVotes.map(v=>v.user_id),total:ownVotes.length,counts:p.options.map((_,i)=>ownVotes.filter(v=>v.choice===i).length),myChoice:ownVotes.find(v=>v.user_id===user.id)?.choice??null};}),feedback,feedbackLimitReached:feedback.length===500};
 }
 async function createPoll(user,b){
  await experiment(b.experimentId);const id=uuid(b.id),question=text(b.question,200,true);
  if(!Array.isArray(b.options)||b.options.length<2||b.options.length>6)throw new HttpError(400,'선택지는 2~6개로 적어주세요.');
  const options=b.options.map(v=>text(v,120,true));if(new Set(options.map(v=>v.toLowerCase())).size!==options.length)throw new HttpError(400,'선택지를 서로 다르게 적어주세요.');
  let endsAt=null;if(b.endsAt){if(typeof b.endsAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{3})?)?(Z|\+09:00)$/.test(b.endsAt)||!Number.isFinite(Date.parse(b.endsAt))||Date.parse(b.endsAt)<=Date.now())throw new HttpError(400,'투표 마감은 현재보다 이후로 지정해주세요.');date(b.endsAt.slice(0,10));time(b.endsAt.slice(11,16));endsAt=new Date(b.endsAt).toISOString();}
  const members=b.experimentId==='team'?await store.rows('members',{enabled:'eq.true',select:'id'}):[],to=b.experimentId==='team'?receivers(b.to,members,user):null;
  // Written before the vote itself: a vote must never appear without saying whom it is for.
  if(to)await store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=ignore-duplicates,return=minimal',body:{id,board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:'',reply_to:null,attachments:[{kind:'poll',to}]}});
  const rows=await store.rest('workboard_polls',{on_conflict:'id'},{method:'POST',prefer:'resolution=ignore-duplicates,return=representation',body:{id,board_id:store.boardId,experiment_id:b.experimentId,question,options,ends_at:endsAt,created_by:user.id}});
  if(!rows.length){const old=await store.first('polls',{...scope,id:`eq.${id}`});if(!old||old.created_by!==user.id||old.experiment_id!==b.experimentId||old.question!==question||JSON.stringify(old.options)!==JSON.stringify(options)||(old.ends_at?Date.parse(old.ends_at):null)!==(endsAt?Date.parse(endsAt):null))throw new HttpError(409,'다른 요청에 사용된 투표 ID예요.');}
  else if(b.experimentId==='team')await inform(user,to||members.map(m=>m.id),{title:question,path:'/#todos/vote/'+id,only:Boolean(to)},'투표를 만들었어요','poll-'+id);
  return {ok:true,id};
 }
 async function vote(user,b){
  if(b.choice!==null&&!Number.isInteger(b.choice))throw new HttpError(400,'투표할 선택지를 골라주세요.');
  const before=b.choice===null?true:await store.first('votes',{poll_id:`eq.${uuid(b.pollId)}`,user_id:`eq.${user.id}`});
  const result=await store.rpc('workboard_cast_vote',{p_board:store.boardId,p_poll:uuid(b.pollId),p_user:user.id,p_choice:b.choice});
  if(result.error)throw new HttpError(result.error==='missing'?404:409,({closed:'마감된 투표예요.',choice:'선택지를 다시 확인해주세요.',missing:'투표를 찾을 수 없어요.'})[result.error]);
  if(!before){const poll=await store.first('polls',{...scope,id:`eq.${b.pollId}`});if(poll?.experiment_id==='team'){const [votes,notes]=await Promise.all([store.rows('votes',{poll_id:`eq.${poll.id}`,select:'user_id'}),pollNotes(store,[poll.id])]);await hear(store,tell,user,{id:poll.id,author:poll.created_by,title:poll.question,to:notes.get(poll.id)?.to},'투표했어요','',votes.map(v=>v.user_id));}}
  return result;
 }
 async function closePoll(user,b){const rows=await store.patch('polls',{...scope,id:`eq.${uuid(b.pollId)}`,created_by:`eq.${user.id}`,version:`eq.${version(b.expectedVersion)}`},{closed:true,version:b.expectedVersion+1});if(!rows.length)throw new HttpError(409,'투표를 만든 사람만 마감할 수 있어요. 최신 내용을 확인해주세요.');return {ok:true};}
 async function feedback(user,b){
  await experiment(b.experimentId);const id=uuid(b.id),body=text(b.body,3000,true);
  const rows=await store.rest('workboard_anonymous_feedback',{on_conflict:'id'},{method:'POST',prefer:'resolution=ignore-duplicates,return=representation',body:{id,board_id:store.boardId,experiment_id:b.experimentId,body}});
  if(!rows.length){const old=await store.first('anonymous_feedback',{...scope,id:`eq.${id}`,select:'experiment_id,body'});if(!old||old.experiment_id!==b.experimentId||old.body!==body)throw new HttpError(409,'다른 의견에 사용된 요청 ID예요.');}return {ok:true};
 }
 return {arrange,pin,list,focus,setFocus,save,notes,note,mine,start,submit,history,discussion,createPoll,vote,closePoll,feedback};
}
