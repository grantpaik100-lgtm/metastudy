// What others wait for from me, answered right where it is listed. Each kind has its own small form; saving uses the same functions as the full screens.
import {identity} from './transport.js';
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {loadPosts,myAck,owner} from './team-posts.js';
import {buildInbox,CHOICES} from './inbox.js';
import {phone} from './feel.js';
import {teamPolls,logo} from './team-polls.js';
import {moment} from './my-time.js';
import {dayLabel,askEvents} from './ask-box.js';
import {putAway} from './seen.js';
import {setCount} from './navigation.js';
import {nameTag} from './people.js';
import {teamProfiles} from './profiles.js';
import {resultsView} from './result-files.js';
import {threadOf} from './task-pack.js';
import {isStep} from './plan-number.js';
let seen=[],notices=[],posts=[],polls=[],ack={},board=null,boardAt=0;const hidden=new Set();
const label={안건:'안건 읽기'},SHOW=3;
export const setSeen=list=>{seen=list||[];};
const saveSeen=async list=>{seen=(await teamApi('prefs',{seen:list.slice(-100)})).seen;};
const all=()=>buildInbox({me:identity?.id,people:teamProfiles().map(p=>p.userId),manager:owner(),posts,polls,items:board?.items||[],notes:board?.notes||[],notices,seenNotices:seen,ack});
let inbox={answer:[],news:[],waiting:[]};
function count(){inbox=all();inbox.answer=inbox.answer.filter(a=>!hidden.has(a.id));setCount(inbox.answer.length+inbox.news.length);return inbox;}
// The plan this screen already has; other menus ask for it now and then, so the number beside 할 일 stays right everywhere.
export function setBoard({items,notes}){board={items,notes};boardAt=Date.now();count();}
async function freshen(){
 if(Date.now()-boardAt<60000)return;boardAt=Date.now();
 const [plan,sent,prefs]=await Promise.all([teamApi('planning/items').catch(()=>null),teamApi('notify/list').catch(()=>null),teamApi('prefs').catch(()=>null)]);if(plan)board={items:plan.items,notes:plan.notes||[]};if(sent)notices=sent.items;if(prefs)seen=prefs.seen||[];count();askEvents.dispatchEvent(new Event(NEW));
}
export async function loadAsks(){
 const [votes,list,sent]=await Promise.all([teamPolls().catch(()=>polls),loadPosts().catch(()=>posts),teamApi('notify/list').catch(()=>({items:notices}))]);hidden.clear();notices=sent.items;feed({posts:list,polls:votes,ack:myAck()});
}
export function askList({notes},again){
 // Read ahead: the words must be there when the row opens.
 for(const g of inbox.answer)if(g.item)threadOf(g.item,notes);
 return [...(again&&!inbox.answer.some(a=>a.id===again.id)?[again]:[]),...inbox.answer];
}
const box=(name,label,rows=2,max=1000,must=true)=>`<label>${label}<textarea name="${name}" rows="${rows}" maxlength="${max}" ${must?'required':''}></textarea></label>`,send=text=>`<button type="submit" class="primary-button">${text}</button>`;
export function askForm(a,context){
 const wrap=body=>`<form class="ask-form" data-answer="${a.id}">${body}<p class="ask-say" role="status"></p></form>`;
 if(a.kind==='투표')return wrap(`<fieldset><legend class="sr-only">${esc(a.title)}</legend>${a.data.options.map((o,i)=>`<label class="ask-option"><input type="radio" name="choice" value="${i}" required>${logo(o)}<span>${esc(o)}</span></label>`).join('')}</fieldset>${send('투표하기')}`);
 if(a.kind==='피드백')return wrap(`${a.data.body?`<p class="ask-body">${esc(a.data.body)}</p>`:''}${a.data.link?`<p><a href="${esc(a.data.link)}" target="_blank" rel="noopener noreferrer">링크 열기 ↗</a></p>`:''}<fieldset><legend class="sr-only">어떻게 할까요?</legend>${Object.entries(CHOICES).map(([k,v],i)=>`<label class="ask-option"><input type="radio" name="choice" value="${k}" required ${i?'':'checked'}><span>${v}${i?'':' <small>내 할 일에 넣어요</small>'}</span></label>`).join('')}</fieldset>${box('text','한마디 · 안 적어도 돼요',2,1000,false)}${send('답 보내기')}`);
 if(['부탁','안건'].includes(a.kind))return wrap(`${a.data.body?`<p class="ask-body">${esc(a.data.body)}</p>`:''}${a.data.link?`<p><a href="${esc(a.data.link)}" target="_blank" rel="noopener noreferrer">링크 열기 ↗</a></p>`:''}${box('text',a.kind==='부탁'?'답 · 안 적어도 돼요':'내 생각 · 안 적어도 돼요',2,1000,false)}${send(a.kind==='부탁'?'확인했어요':'읽었어요')}`);
 if(a.kind==='회의 시간')return wrap(`<p class="ask-body">${a.data.dates.map(dayLabel).join(', ')} 중에 되는 시간을 적어주세요.</p><a class="primary-button" href="#todos/time/${a.data.id}">시간 적기</a>`);
 const thread=threadOf(a.item,context.notes),can=context.canManage||!isStep(a.item);
 if(a.kind==='막힘')return wrap(`<p class="ask-body">${esc(thread.filter(n=>n.kind==='blocked').at(-1)?.body||'')}</p>${box('body','답이나 다음에 해볼 것',2,900)}${send('답 남기기')}`);
 return wrap(`${a.item.done_when?`<p class="ask-body"><b>끝의 기준</b> ${esc(a.item.done_when)}</p>`:''}${resultsView(thread.filter(n=>n.kind==='result').slice(-1))}${can?`<button type="button" class="primary-button" data-ask-done="${a.item.id}">확인했어요 · 완료</button>`:''}<details data-list="fix:${a.item.id}"><summary>다시 부탁하기</summary>${box('body','고칠 점 한 가지',2,900)}<button type="submit">보내기</button></details>`);
}
// One id per answer, so pressing twice or trying again never saves it twice.
const ids=new Map(),idOf=a=>{if(!ids.has(a.id))ids.set(a.id,a.sent||crypto.randomUUID());return ids.get(a.id);};
// Saves the answer and says what can still be changed: nothing, taking it back, or writing it again.
export async function answer(a,v){
 if(a.kind==='투표'){await teamApi('lab/vote',{pollId:a.data.id,choice:Number(v.choice)});hidden.add(a.id);count();return {said:`"${a.data.options[Number(v.choice)]}"에 투표했어요.`,again:a};}
 if(a.kind==='피드백'){await teamApi('posts/decide',{postId:a.data.id,choice:v.choice,text:v.text||''});hidden.add(a.id);count();return {said:v.choice==='doing'?'할게요라고 답하고, 내 할 일에 넣었어요.':`"${CHOICES[v.choice]}"라고 답했어요.`,again:a};}
 if(['부탁','안건'].includes(a.kind)){await teamApi('posts/reply',{postId:a.data.id,text:v.text||''});hidden.add(a.id);count();return {said:v.text?.trim()?'답을 보냈어요.':a.kind==='부탁'?'확인했다고 알렸어요.':'읽었다고 표시했어요.',again:a};}
 await teamApi('planning/note',{id:idOf(a),itemId:a.item.id,kind:a.kind==='막힘'?'answer':'fix',body:v.body});ids.delete(a.id);return {said:a.kind==='막힘'?'답을 남겼어요. 맡은 사람에게 알려요.':'다시 부탁했어요. 맡은 사람에게 알려요.'};
}
export const askRow=(a,open,owner)=>`<li data-ask="${a.id}" class="${open?'is-open':''}"><button type="button" class="flow-row" data-open="${a.id}" aria-expanded="${open}"><span>${label[a.kind]||a.kind}</span><strong>${esc(a.title)}</strong>${a.sample?'<i class="sample">예시</i>':''}${a.who?nameTag(a.who,owner(a.who)):''}${a.by?`<span class="flow-due">${a.kind==='투표'?esc(moment(a.by)):`${Number(a.item.due_date.slice(5,7))}/${Number(a.item.due_date.slice(8))}`}까지</span>`:''}</button>`;
// Everything that came in meanwhile and everything still on its way, as short cards.
const NEW='answers';
export function feed(got){if(got.posts)posts=got.posts;if(got.polls)polls=got.polls;if(got.ack)ack=got.ack;count();askEvents.dispatchEvent(new Event(NEW));freshen().catch(()=>{});}
const person=(p,who)=>`<p>${nameTag(p.id,who(p.id))} ${p.answer?esc(p.answer):`<span>${p.read?'읽었어요':p.doing?'하는 중이에요':p.fix?'다시 부탁했어요':p.seen?`봤어요 · ${esc(moment(p.seen))}`:'아직 안 봤어요'}</span>`}</p>`;
const where={투표:['vote','표 보기'],'회의 시간':['time','시간 보기'],안건:['posts','자세히 보기'],이슈:['issues','자세히 보기'],피드백:['feedback','자세히 보기']};
const says={task:()=>'새로 맡겼어요',issue:x=>x.data.body||'이슈를 올렸어요',notice:()=>'알림을 보냈어요',progress:x=>x.says,note:x=>x.says};
function card(x,who,fresh){
 const open=x.item?`<button type="button" data-open-task="${x.item.id}">열어 보기</button>`:'',ok=fresh?`<button type="button" data-confirm="${x.key}">확인</button>`:'';
 if(x.type!=='sent'&&x.type!=='given')return `<article data-news="${x.key}"><h3><span>${x.kind}</span>${esc(x.title)}${x.sample?'<i class="sample">예시</i>':''}</h3><p>${x.who?nameTag(x.who,who(x.who)):''} ${esc(says[x.type](x).slice(0,200))}</p><div>${x.data?.link?`<a href="${esc(x.data.link)}" target="_blank" rel="noopener noreferrer">링크 열기 ↗</a>`:''}${open}${ok}</div></article>`;
 const ask=x.kind==='부탁',end=ask&&x.all,link=where[x.kind],decide=x.kind==='회의 시간'&&x.all;
 const tools=x.item?open:(decide?`<a href="#todos/time/${x.id}">시간 정하기</a>`:link?`<a href="#todos/${link[0]}/${x.id}">${link[1]}</a>`:'')+(end?'':ok)+(ask?`<button type="button" data-sent-mark="done" data-post="${x.id}">끝내기</button>${fresh?'':`<button type="button" data-sent-mark="removed" data-post="${x.id}">지우기</button>`}`:'');
 return `<article data-sent="${x.id}"><h3><span>${x.kind}</span>${esc(x.title)}${x.sample?'<i class="sample">예시</i>':''}</h3>${x.people.map(p=>person(p,who)).join('')}<div>${tools}</div></article>`;
}
// A long list shows its first few; the rest opens in place.
export const some=(list,view,name,show=phone()?6:SHOW)=>list.slice(0,show).map(view).join('')+(list.length>show?`<details class="flow-more" data-list="more-${name}"><summary>${list.length-show}개 더 보기</summary>${list.slice(show).map(view).join('')}</details>`:'');
export function newsView(who){const list=inbox.news;return list.length?`<section class="flow-part flow-sent flow-news"><h2>새로 온 것 <span>${list.length}</span>${list.length>1?'<button type="button" class="flow-add" data-confirm-all>모두 확인</button>':''}</h2>${some(list,x=>card(x,who,true),'news')}</section>`:'';}
export function waitView(who){const list=inbox.waiting;return list.length?`<details class="flow-part flow-done flow-sent" data-list="sent" open><summary>기다리는 것 <span>${list.length}</span></summary>${list.map(x=>card(x,who,false)).join('')}</details>`:'';}
// Put away: gone from my screen only. An issue also counts as read, as on its own screen.
export async function confirmNews(key){
 const list=inbox.news.filter(x=>!key||x.key===key),signed=list.filter(x=>x.sig),told=list.filter(x=>x.type==='notice').map(x=>x.id),issues=list.filter(x=>x.type==='issue');
 if(signed.length)await putAway(signed.map(x=>({id:x.id,sig:x.sig})));if(told.length)await saveSeen([...seen,...told]);for(const x of issues){await teamApi('posts/reply',{postId:x.id});x.data.read=[...x.data.read,identity.id];}
 feed({ack:{...ack,...Object.fromEntries(signed.map(x=>[x.id,x.sig]))}});return list.length;
}
