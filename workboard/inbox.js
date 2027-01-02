// What one person has to answer, what is new for them, and what they are waiting for.
// Plain rules over the saved rows, shared by the 할 일 screen and the AI connection, so both always say the same thing.
import {taskState} from './task-state.js';
import {sortAsks,isOpen} from './work-order.js';
export const FRESH=12096e5;
// The lists opened at this moment. Older news is not poured out at once; answers and unfinished tasks given to me still show.
const OPENED=Date.parse('2027-01-01T15:46:00Z');
const PUT={idea:'자료나 생각을 올렸어요',answer:'답을 남겼어요',fix:'고칠 점을 남겼어요',result:'결과물을 올렸어요',blocked:'막혔다고 남겼어요'};
export const KIND={time:'회의 시간',ask:'부탁',agenda:'안건',news:'이슈',wish:'피드백'};
export const CHOICES={doing:'할게요',later:'나중에 할게요',no:'이번에는 안 할래요'},WISH={...CHOICES,seen:'받았어요',fixed:'고쳤어요'};
const mark=list=>{let h=5381;for(const c of JSON.stringify(list))h=(h*33^c.codePointAt(0))>>>0;return 'a'+h.toString(36);};
// people: ids of the team. seenNotices: plain alerts this person already put away. ack: which news was put away, by id.
export function buildInbox({me,people,manager,posts=[],polls=[],items=[],notes=[],notices=[],seenNotices=[],ack={},now=Date.now()}){
 const recent=at=>now-Date.parse(at)<FRESH,lately=at=>recent(at)&&Date.parse(at)>=OPENED,forMe=x=>!x.to||x.to.includes(me),others=x=>x.to||people.filter(id=>id!==me),mine=manager===me;
 const given=items.filter(i=>!i.archived&&i.kind!=='event'&&i.created_by===me&&i.owner_id&&i.owner_id!==me),state=i=>taskState(i,notes);
 const answer=sortAsks([
  ...polls.filter(p=>!p.closed&&p.myChoice===null&&(p.createdBy===me||p.canClose||forMe(p))).map(p=>({id:'poll:'+p.id,kind:'투표',title:p.question,who:p.createdBy===me?undefined:p.createdBy,by:p.endsAt,at:p.createdAt,sample:p.sample,data:p})),
  ...posts.filter(p=>['ask','agenda','time'].includes(p.kind)&&p.state==='open'&&(p.author_id!==me||p.kind==='time')&&forMe(p)&&!p.read.includes(me)).map(p=>({id:'topic:'+p.id,kind:KIND[p.kind],title:p.title,at:p.created_at,who:p.author_id,sample:p.sample,data:p})),
  ...posts.filter(p=>mine&&p.kind==='wish'&&p.state==='open'&&p.author_id!==me).map(p=>({id:'topic:'+p.id,kind:'피드백',title:p.title,at:p.created_at,who:p.author_id,sample:p.sample,data:p})),
  ...given.filter(i=>isOpen(i)&&['blocked','review'].includes(state(i))).map(i=>({id:state(i)+':'+i.id,kind:state(i)==='review'?'확인':'막힘',title:i.title,who:i.owner_id,by:i.due_date?new Date(i.due_date+'T23:59:00+09:00').toISOString():null,at:notes.find(n=>n.item_id===i.id)?.created_at,item:i}))]);
 const sent=(x,kind,title,at,ids,says)=>{const list=ids.map(id=>({id,...says(id),seen:x.seen?.[id]})),answers=list.filter(p=>p.answer),sig=mark(answers.map(p=>[p.id,p.answer]));return {type:'sent',key:x.id,id:x.id,kind,title,at,sample:x.sample,people:list,sig,all:list.every(p=>p.answer||p.read),fresh:answers.length>0&&ack[x.id]!==sig};};
 const asked=[
  ...posts.filter(p=>['time','ask','agenda','news'].includes(p.kind)&&p.author_id===me&&p.state==='open'&&recent(p.created_at)).map(p=>sent(p,KIND[p.kind],p.title,p.created_at,others(p),id=>{const said=p.thoughts.find(t=>t.user_id===id)?.text,read=p.read.includes(id);return {answer:said||(read&&p.kind==='ask'?'확인했어요':read&&p.kind==='time'?p.answers?.find(a=>a.user_id===id)?.slots.length===0?'되는 시간이 없어요':'시간을 적었어요':''),read};})),
  ...posts.filter(p=>p.kind==='wish'&&p.author_id===me&&manager&&!mine).map(p=>sent(p,'피드백',p.title,p.created_at,[manager],id=>{const said=p.thoughts.find(t=>t.user_id===id)?.text;return {answer:WISH[p.state]?WISH[p.state]+(said&&p.state!=='fixed'?` · ${said}`:''):'',read:false};})),
  ...polls.filter(p=>(p.canClose||p.createdBy===me)&&!p.closed).map(p=>sent(p,'투표',p.question,p.createdAt,others(p),id=>({answer:p.voters.includes(id)?'투표했어요':'',read:false})))];
 const progress=given.filter(i=>i.updated_by===i.owner_id&&lately(i.updated_at)&&['doing','done'].includes(i.status)&&!['blocked','review'].includes(state(i))&&ack[i.id]!=='s'+i.status);
 // Something put on a task I gave or do. A result or a block on work I gave waits in the first list instead.
 const put=notes.flatMap(n=>{const i=n.author_id===me||!lately(n.created_at)||!n.id||ack[n.id]?null:items.find(i=>i.id===n.item_id&&!i.archived&&(i.owner_id===me||i.created_by===me));return i&&(i.owner_id===me||!['result','blocked'].includes(n.kind))?[{type:'note',key:n.id,id:n.id,kind:i.owner_id===me?'내 할 일':'맡긴 일',title:i.title,at:n.created_at,who:n.author_id,sig:'n',says:PUT[n.kind]||'글을 남겼어요',item:i}]:[];});
 const newest=(a,b)=>String(b.at||'').localeCompare(String(a.at||''));
 const news=[...asked.filter(x=>x.fresh),
  ...posts.filter(p=>p.kind==='news'&&p.state==='open'&&p.author_id!==me&&forMe(p)&&!p.read.includes(me)&&lately(p.created_at)).map(p=>({type:'issue',key:p.id,id:p.id,kind:'이슈',title:p.title,at:p.created_at,who:p.author_id,sample:p.sample,data:p})),
  ...items.filter(i=>isOpen(i)&&i.owner_id===me&&i.created_by!==me&&i.updated_by!==me&&i.status==='todo'&&recent(i.updated_at)&&!ack[i.id]).map(i=>({type:'task',key:i.id,id:i.id,kind:'새 할 일',title:i.title,at:i.updated_at,who:i.updated_by,sig:'new',item:i})),
  ...put,
  ...progress.map(i=>({type:'progress',key:i.id,id:i.id,kind:'맡긴 일',title:i.title,at:i.updated_at,who:i.owner_id,sig:'s'+i.status,says:i.status==='done'?'끝냈어요':'시작했어요',item:i})),
  ...notices.filter(n=>n.status==='sent'&&n.author_id!==me&&n.recipients.includes(me)&&!seenNotices.includes(n.id)&&lately(n.sent_at||n.send_at)&&now-Date.parse(n.sent_at||n.send_at)<1728e5).map(n=>({type:'notice',key:n.id,id:n.id,kind:'알림',title:n.body,at:n.sent_at||n.send_at,who:n.author_id,data:n}))].sort(newest);
 const waiting=[...asked.filter(x=>!x.fresh&&(!x.all||x.kind==='회의 시간')).sort(newest),
  ...given.filter(i=>isOpen(i)&&!['blocked','review'].includes(state(i))&&!progress.includes(i)).map(i=>({type:'given',key:i.id,id:i.id,kind:'맡긴 일',title:i.title,at:i.updated_at,people:[{id:i.owner_id,doing:i.status==='doing',fix:state(i)==='fix',seen:i.seen?.[i.owner_id]}],item:i}))];
 return {answer,news,waiting};
}
