// What others wait for from me, answered right where it is listed. Each kind has its own small form; saving uses the same functions as the full screens.
import {identity} from './transport.js';
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {loadPosts} from './team-posts.js';
import {teamPolls,logo} from './team-polls.js';
import {moment} from './my-time.js';
import {nameTag} from './people.js';
import {teamProfiles} from './profiles.js';
import {taskState} from './task-state.js';
import {resultsView} from './result-files.js';
import {threadOf} from './task-pack.js';
import {isOpen,sortAsks} from './work-order.js';
import {isStep} from './plan-number.js';
let seen=[],found=[],posts=[],polls=[];
const label={안건:'안건 읽기',이슈:'이슈 읽기'},kindOf={ask:'부탁',agenda:'안건',news:'이슈'},FRESH=12096e5;
export const setSeen=list=>{seen=list||[];};
const saveSeen=async list=>{seen=(await teamApi('prefs',{seen:list.slice(-100)})).seen;};
export async function loadAsks(){
 const me=identity?.id,[votes,all,sent]=await Promise.all([teamPolls().catch(()=>polls),loadPosts().catch(()=>posts),teamApi('notify/list').catch(()=>({items:[]}))]),forMe=x=>!x.to||x.to.includes(me);posts=all;polls=votes;
 found=[...sent.items.filter(n=>n.status==='sent'&&n.author_id!==me&&n.recipients.includes(me)&&!seen.includes(n.id)&&Date.now()-Date.parse(n.sent_at||n.send_at)<1728e5).map(n=>({id:'notice:'+n.id,kind:'알림',title:n.body,at:n.sent_at||n.send_at,data:n})),
  ...polls.filter(p=>!p.closed&&p.myChoice===null&&(p.canClose||forMe(p))).map(p=>({id:'poll:'+p.id,kind:'투표',title:p.question,by:p.endsAt,at:p.createdAt,sample:p.sample,data:p})),
  ...posts.filter(p=>kindOf[p.kind]&&p.state==='open'&&p.author_id!==me&&forMe(p)&&!p.read.includes(me)&&(p.kind!=='news'||Date.now()-Date.parse(p.created_at)<FRESH)).map(p=>({id:'topic:'+p.id,kind:kindOf[p.kind],title:p.title,at:p.created_at,who:p.author_id,sample:p.sample,data:p}))];
}
// Work I gave that is stuck or handed in comes from the board itself, so it is always current.
export function askList({items,notes},again){
 const me=identity?.id,given=items.filter(i=>isOpen(i)&&i.created_by===me&&i.owner_id&&i.owner_id!==me).map(i=>({i,state:taskState(i,notes)})).filter(x=>['blocked','review'].includes(x.state)).map(({i,state})=>({id:state+':'+i.id,kind:state==='review'?'확인':'막힘',title:i.title,who:i.owner_id,by:i.due_date?new Date(i.due_date+'T23:59:00+09:00').toISOString():null,at:notes.find(n=>n.item_id===i.id)?.created_at,item:i}));
 // Read ahead: the words must be there when the row opens.
 for(const g of given)threadOf(g.item,notes);
 return sortAsks([...(again&&!found.some(a=>a.id===again.id)?[again]:[]),...found,...given]);
}
const box=(name,label,rows=2,max=1000,must=true)=>`<label>${label}<textarea name="${name}" rows="${rows}" maxlength="${max}" ${must?'required':''}></textarea></label>`,send=text=>`<button type="submit" class="primary-button">${text}</button>`;
export function askForm(a,context){
 const wrap=body=>`<form class="ask-form" data-answer="${a.id}">${body}<p class="ask-say" role="status"></p></form>`;
 if(a.kind==='투표')return wrap(`<fieldset><legend class="sr-only">${esc(a.title)}</legend>${a.data.options.map((o,i)=>`<label class="ask-option"><input type="radio" name="choice" value="${i}" required>${logo(o)}<span>${esc(o)}</span></label>`).join('')}</fieldset>${send('투표하기')}`);
 if(['부탁','안건','이슈'].includes(a.kind))return wrap(`${a.data.body?`<p class="ask-body">${esc(a.data.body)}</p>`:''}${a.data.link?`<p><a href="${esc(a.data.link)}" target="_blank" rel="noopener noreferrer">링크 열기 ↗</a></p>`:''}${a.kind==='이슈'?'':box('text',a.kind==='부탁'?'답 · 안 적어도 돼요':'내 생각 · 안 적어도 돼요',2,1000,false)}${send(a.kind==='부탁'?'확인했어요':'읽었어요')}`);
 if(a.kind==='알림')return wrap(`<p class="ask-body">${esc(a.data.body)}</p>${send('확인했어요')}`);
 const thread=threadOf(a.item,context.notes),can=context.canManage||!isStep(a.item);
 if(a.kind==='막힘')return wrap(`<p class="ask-body">${esc(thread.filter(n=>n.kind==='blocked').at(-1)?.body||'')}</p>${box('body','답이나 다음에 해볼 것',2,900)}${send('답 남기기')}`);
 return wrap(`${a.item.done_when?`<p class="ask-body"><b>끝의 기준</b> ${esc(a.item.done_when)}</p>`:''}${resultsView(thread.filter(n=>n.kind==='result').slice(-1))}${can?`<button type="button" class="primary-button" data-ask-done="${a.item.id}">확인했어요 · 완료</button>`:''}<details data-list="fix:${a.item.id}"><summary>다시 부탁하기</summary>${box('body','고칠 점 한 가지',2,900)}<button type="submit">보내기</button></details>`);
}
// One id per answer, so pressing twice or trying again never saves it twice.
const ids=new Map(),idOf=a=>{if(!ids.has(a.id))ids.set(a.id,a.sent||crypto.randomUUID());return ids.get(a.id);};
// Saves the answer and says what can still be changed: nothing, taking it back, or writing it again.
export async function answer(a,v){
 if(a.kind==='투표'){await teamApi('lab/vote',{pollId:a.data.id,choice:Number(v.choice)});found=found.filter(x=>x.id!==a.id);return {said:`"${a.data.options[Number(v.choice)]}"에 투표했어요.`,again:a};}
 if(['부탁','안건','이슈'].includes(a.kind)){await teamApi('posts/reply',{postId:a.data.id,text:v.text||''});found=found.filter(x=>x.id!==a.id);return {said:v.text?.trim()?'답을 보냈어요.':a.kind==='부탁'?'확인했다고 알렸어요.':'읽었다고 표시했어요.',again:a.kind==='이슈'?undefined:a};}
 if(a.kind==='알림'){await saveSeen([...seen,a.data.id]);found=found.filter(x=>x.id!==a.id);return {said:'알림을 확인했어요.',back:()=>saveSeen(seen.filter(id=>id!==a.data.id))};}
 await teamApi('planning/note',{id:idOf(a),itemId:a.item.id,kind:a.kind==='막힘'?'answer':'fix',body:v.body});ids.delete(a.id);return {said:a.kind==='막힘'?'답을 남겼어요. 맡은 사람에게 알려요.':'다시 부탁했어요. 맡은 사람에게 알려요.'};
}
export const askRow=(a,open,owner)=>`<li data-ask="${a.id}" class="${open?'is-open':''}"><button type="button" class="flow-row" data-open="${a.id}" aria-expanded="${open}"><span>${label[a.kind]||a.kind}</span><strong>${esc(a.title)}</strong>${a.sample?'<i class="sample">예시</i>':''}${a.who?nameTag(a.who,owner(a.who)):''}${a.by?`<span class="flow-due">${a.kind==='투표'?esc(moment(a.by)):`${Number(a.item.due_date.slice(5,7))}/${Number(a.item.due_date.slice(8))}`}까지</span>`:''}</button>`;
// What I sent, and who has answered so far.
export function sentView(owner){
 const me=identity?.id,recent=at=>Date.now()-Date.parse(at)<FRESH,others=x=>x.to||teamProfiles().map(p=>p.userId).filter(id=>id!==me),line=(id,said)=>`<p>${nameTag(id,owner(id))} ${said?esc(said):'<span>아직</span>'}</p>`;
 const mine=[...posts.filter(p=>kindOf[p.kind]&&p.author_id===me&&p.state==='open'&&recent(p.created_at)).map(p=>({id:p.id,at:p.created_at,kind:kindOf[p.kind],title:p.title,sample:p.sample,done:p.read.length,who:others(p).map(id=>line(id,p.read.includes(id)?p.thoughts.find(t=>t.user_id===id)?.text||(p.kind==='ask'?'확인했어요':'읽었어요'):'')),tools:p.kind==='ask'?`<button type="button" data-sent-mark="done" data-post="${p.id}">끝내기</button><button type="button" data-sent-mark="removed" data-post="${p.id}">지우기</button>`:`<a href="#todos/${p.kind==='news'?'issues':'posts'}/${p.id}">자세히 보기</a>`})),
  ...polls.filter(p=>p.canClose&&!p.closed).map(p=>({id:p.id,at:p.createdAt,kind:'투표',title:p.question,sample:p.sample,done:p.voters.filter(id=>id!==me).length,who:others(p).map(id=>line(id,p.voters.includes(id)?'투표했어요':'')),tools:`<a href="#todos/vote/${p.id}">표 보기 · 마감하기</a>`}))].sort((a,b)=>b.at.localeCompare(a.at));
 const answers=mine.reduce((n,x)=>n+x.done,0);
 return mine.length?`<details class="flow-part flow-done flow-sent" data-list="sent"><summary>보낸 것 <span>${mine.length}${answers?` · 답 ${answers}개`:''}</span></summary>${mine.map(x=>`<article data-sent="${x.id}"><h3><span>${x.kind}</span>${esc(x.title)}${x.sample?'<i class="sample">예시</i>':''}</h3>${x.who.join('')}<div>${x.tools}</div></article>`).join('')}</details>`:'';
}
