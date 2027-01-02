// What each person has looked at: how far they read each chat channel, which requests they opened, and which answers they put away.
// One private row per person in the presence table, next to their settings, so no new table is needed.
import {HttpError} from './store.mjs';
import {prefsKey,readPrefs} from './prefs.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,KEEP=300;
export const seenKey=(board,user)=>`seen|${board}|${user}`;
const parse=row=>{try{return {read:{},items:{},ack:{},...JSON.parse(row.editing)};}catch{return {read:{},items:{},ack:{}};}};
const last=(o,n=KEEP)=>Object.fromEntries(Object.entries(o).slice(-n));
export function createSeen(store){
 const scope={board_id:`eq.${store.boardId}`};let team=null,teamAt=0;
 const people=async()=>{if(!team||Date.now()-teamAt>60000){team=(await store.rows('members',{enabled:'eq.true',select:'id'})).map(m=>m.id);teamAt=Date.now();}return team;};
 // Everyone's marks, and the time zone each person's own clock shows. A zone is saved only once it is not Korea.
 async function all(){
  const ids=await people(),rows=ids.length?await store.rows('presence',{...scope,client_id:`in.(${ids.flatMap(id=>[seenKey(store.boardId,id),prefsKey(store.boardId,id)]).join(',')})`,select:'client_id,user_id,editing'}):[],of=(key,id)=>rows.find(r=>r.client_id===key(store.boardId,id));
  const marks=Object.fromEntries(ids.map(id=>[id,parse(of(seenKey,id))]));
  return {marks,zones:Object.fromEntries(ids.map(id=>[id,readPrefs(of(prefsKey,id)).zone])),
   reads:channel=>Object.fromEntries(ids.filter(id=>marks[id].read[channel]).map(id=>[id,marks[id].read[channel]])),
   who:item=>Object.fromEntries(ids.filter(id=>marks[id].items[item]).map(id=>[id,marks[id].items[item]]))};
 }
 async function save(user,b,channels,clock=Date.now()){
  const mine=parse(await store.first('presence',{client_id:`eq.${seenKey(store.boardId,user.id)}`,user_id:`eq.${user.id}`,select:'editing'})),now=new Date(clock).toISOString();
  if(b?.channel!==undefined){
   const at=Date.parse(b.at);if(!channels.includes(b.channel)||!Number.isFinite(at))throw new HttpError(400,'읽은 곳을 확인해주세요.');
   const old=mine.read[b.channel],next=at>clock?now:b.at;if(!old||Date.parse(next)>Date.parse(old.at))mine.read[b.channel]={from:old?.from||next,at:next};
  }
  if(b?.ids!==undefined){if(!Array.isArray(b.ids)||b.ids.length>50||!b.ids.every(id=>UUID.test(id)))throw new HttpError(400,'본 글을 확인해주세요.');for(const id of b.ids)mine.items[id]??=now;mine.items=last(mine.items);}
  if(b?.ack!==undefined){const list=Array.isArray(b.ack)?b.ack:[b.ack];if(!list.length||list.length>100||!list.every(a=>UUID.test(a?.id||'')&&/^[\w-]{1,40}$/.test(a?.sig||'')))throw new HttpError(400,'확인한 답을 다시 눌러주세요.');for(const a of list){delete mine.ack[a.id];mine.ack[a.id]=a.sig;}mine.ack=last(mine.ack);}
  await store.rest('workboard_presence',{on_conflict:'client_id'},{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{board_id:store.boardId,client_id:seenKey(store.boardId,user.id),user_id:user.id,name:user.username,color:'#2563eb',editing:JSON.stringify(mine),mode:null,seen_at:now}});
  return {ok:true};
 }
 return {all,save};
}
