// Things to raise with the team: meeting topics, wishes for this workspace, and one piece of news each.
// Kept in the chat table under a channel of its own, so no new table is needed. The details sit in the first attachment.
import {createHash} from 'node:crypto';
import {HttpError} from './store.mjs';
export const POSTS='올리기',KINDS={ask:'부탁',agenda:'회의 안건',wish:'피드백',news:'이슈'};
const STATES={ask:['open','done'],agenda:['open','done'],wish:['open','seen','fixed'],news:['open','done']};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid=v=>{if(typeof v!=='string'||!UUID.test(v))throw new HttpError(400,'항목 ID를 확인해주세요.');return v.toLowerCase();};
const text=(v,n,label,required)=>{if(v==null&&!required)return '';if(typeof v!=='string'||v.trim().length>n||required&&!v.trim())throw new HttpError(400,`${label} ${n}자 안으로 적어주세요.`);return v.trim();};
function link(v){const value=text(v,2000,'링크를');if(!value)return '';try{const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();return url.href;}catch{throw new HttpError(400,'링크는 http 또는 https 주소로 넣어주세요.');}}
// One thought per person and post: the same id every time, so writing again replaces it.
const thoughtId=(post,user)=>{const h=createHash('sha256').update(`thought|${post}|${user}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;};
// Who something is for: null means everyone. Kept with the post itself, so no new column is needed.
export function receivers(to,members,user){
 if(to==null)return null;if(!Array.isArray(to)||!to.length)throw new HttpError(400,'받는 사람을 골라주세요.');
 const ids=[...new Set(to.map(uuid))].filter(id=>id!==user.id);if(!ids.length||!ids.every(id=>members.some(m=>m.id===id)))throw new HttpError(400,'받는 사람을 다시 골라주세요.');
 return ids.length===members.filter(m=>m.id!==user.id).length?null:ids;
}
// A vote for some of the team leaves a small row here under the vote's own id.
export async function pollNotes(store,ids){if(!ids.length)return new Map();return new Map((await store.rows('chat',{board_id:`eq.${store.boardId}`,channel:`eq.${POSTS}`,id:`in.(${ids.join(',')})`,select:'id,attachments'})).map(r=>[r.id,r.attachments?.[0]||{}]));}
// The one person who arranges the goals and answers wishes. Without the setting it is whoever joined first.
export const managerId=(members,env=process.env)=>env.WORKBOARD_OWNER_ID||members[0]?.id;
export function createPosts(store,{tell=async()=>{},env=process.env}={}){
 const scope={board_id:`eq.${store.boardId}`,channel:`eq.${POSTS}`,room_id:'is.null'};
 const people=()=>store.rows('members',{enabled:'eq.true',select:'id,username',order:'created_at.asc'});
 const ownerId=members=>managerId(members,env);
 async function names(){const [members,profiles]=await Promise.all([people(),store.rows('profiles',{board_id:scope.board_id,select:'user_id,display_name'})]);return {members:members.map(m=>({id:m.id,name:profiles.find(p=>p.user_id===m.id)?.display_name||m.username})),owner:ownerId(members)};}
 const find=async id=>{const row=await store.first('chat',{...scope,id:`eq.${uuid(id)}`,reply_to:'is.null'});if(!row||row.attachments?.[0]?.removed)throw new HttpError(404,'올린 글을 찾을 수 없어요.');return row;};
 async function list(user){
  const [{members,owner},rows]=await Promise.all([names(),store.rows('chat',{...scope,order:'created_at.desc',limit:500})]);
  const name=id=>members.find(m=>m.id===id)?.name||'이전 팀원';
  return {members,canManage:owner===user.id,posts:rows.filter(r=>!r.reply_to&&Object.hasOwn(KINDS,r.attachments?.[0]?.kind)&&!r.attachments[0].removed).map(r=>{const {kind,title,link:url,meeting,state,to,sample}=r.attachments[0];return {id:r.id,to:to||null,sample:sample===true,read:rows.filter(t=>t.reply_to===r.id).map(t=>t.user_id),kind,title,body:r.text,link:url,meeting_id:meeting,state,author_id:r.user_id,author:name(r.user_id),created_at:r.created_at,thoughts:rows.filter(t=>t.reply_to===r.id&&t.text).map(t=>({user_id:t.user_id,name:name(t.user_id),text:t.text})).reverse()};})};
 }
 async function add(user,b){
  const id=uuid(b?.id),kind=b.kind;if(!Object.hasOwn(KINDS,kind))throw new HttpError(400,'무엇을 올릴지 골라주세요.');
  const title=text(b.title,120,'제목을',true),body=text(b.body,3000,'내용을'),url=link(b.link),{members}=await names(),to=receivers(b.to,members,user),meeting=b.meetingId&&kind!=='wish'?uuid(b.meetingId):null;
  if(meeting){const event=await store.first('plan_items',{board_id:scope.board_id,id:`eq.${meeting}`,select:'kind'});if(event?.kind!=='event')throw new HttpError(400,'어느 회의인지 다시 골라주세요.');}
  const meta={kind,title,link:url,meeting,state:'open',...(to?{to}:{})};
  const saved=await store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=ignore-duplicates,return=representation',body:{id,board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:body,reply_to:null,attachments:[meta]}});
  if(!saved?.length){const old=await store.first('chat',{...scope,id:`eq.${id}`});if(!old||old.user_id!==user.id||old.text!==body||old.attachments?.[0]?.title!==title)throw new HttpError(409,'다른 글에 사용된 ID예요. 새 ID로 보내주세요.');return {ok:true,id,duplicate:true};}
  // A phone that cannot be reached must never undo the saved post.
  try{await tell(to||members.map(m=>m.id).filter(m=>m!==user.id),{title:`${members.find(m=>m.id===user.id)?.name||user.username}님이 ${kind==='ask'?'부탁했어요':`${KINDS[kind]}${['agenda','ask'].includes(kind)?'을':'를'} 올렸어요`}`,body:title,url:kind==='ask'?'/#today':`/#todos/${{agenda:'posts',news:'issues',wish:'feedback'}[kind]}/`+id,tag:'post-'+id});}catch(error){console.error('Post notification failed',error?.status||error?.name);}
  return {ok:true,id};
 }
 async function think(user,b){
  const post=await find(b?.postId);if(post.attachments[0].kind!=='agenda')throw new HttpError(400,'미리 생각은 회의 안건에만 적을 수 있어요.');
  const body=text(b.text,1000,'미리 생각을');
  await store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{id:thoughtId(post.id,user.id),board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:body,reply_to:post.id,attachments:[]}});return {ok:true};
 }
 // "I have seen it", with words if there are any. An earlier thought is never wiped by only reading.
 async function reply(user,b){
  const post=await find(b?.postId),meta=post.attachments[0],body=text(b.text,1000,'답을');if(!['ask','agenda','news'].includes(meta.kind))throw new HttpError(400,'여기에는 답할 수 없어요.');
  if(post.user_id===user.id)throw new HttpError(400,'내가 보낸 글이에요.');
  const id=thoughtId(post.id,user.id),old=await store.first('chat',{...scope,id:`eq.${id}`});if(old&&(!body||old.text===body))return {ok:true};
  await store.rest('workboard_chat',{on_conflict:'id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{id,board_id:store.boardId,channel:POSTS,room_id:null,user_id:user.id,author:user.username,text:body,reply_to:post.id,attachments:[]}});
  // Whoever asked hears about the answer. Reading a topic or an issue makes no sound.
  if(meta.kind==='ask')try{const {members}=await names();await tell([post.user_id],{title:`${members.find(m=>m.id===user.id)?.name||user.username}님이 ${body?'답했어요':'확인했어요'}`,body:body||meta.title,url:'/#today',tag:'reply-'+post.id+user.id.slice(0,8)});}catch(error){console.error('Reply notification failed',error?.status||error?.name);}
  return {ok:true};
 }
 async function mark(user,b){
  const post=await find(b?.postId),meta=post.attachments[0],state=b.state;
  if(state==='removed'){if(post.user_id!==user.id)throw new HttpError(403,'올린 사람만 지울 수 있어요.');await store.patch('chat',{...scope,id:`eq.${post.id}`},{attachments:[{...meta,removed:true}]});return {ok:true};}
  if(meta.kind==='ask'&&post.user_id!==user.id)throw new HttpError(403,'부탁한 사람만 끝낼 수 있어요.');
  if(!STATES[meta.kind].includes(state))throw new HttpError(400,'상태를 확인해주세요.');
  if(meta.kind==='wish'&&ownerId(await people())!==user.id)throw new HttpError(403,'피드백 상태는 워크스페이스를 맡은 사람만 바꿀 수 있어요.');
  await store.patch('chat',{...scope,id:`eq.${post.id}`},{attachments:[{...meta,state}]});return {ok:true};
 }
 return {list,add,think,reply,mark};
}
