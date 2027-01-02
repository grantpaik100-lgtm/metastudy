// When can we meet? Someone asks about a few dates, everyone marks half hours, and the overlap becomes a meeting in the calendar.
// Cells are Korean date and time, which is what is saved. Only the labels change for someone elsewhere.
import {identity} from './transport.js';
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {away,both,fromKorea,instant,wall,HOME} from './my-time.js';
import {colorOf,nameTag,nick} from './people.js';
import {askBox,askEvents,dayLabel} from './ask-box.js';
import {saw} from './seen.js';
const ROWS=Array.from({length:34},(_,i)=>540+i*30),two=n=>String(n).padStart(2,'0'); // 9:00 until 1:30 the next night
const slotOf=(date,m)=>`${m<1440?date:new Date(Date.parse(date)+864e5).toISOString().slice(0,10)}T${two(Math.floor(m/60)%24)}:${two(m%60)}`;
const at=slot=>instant(...slot.split('T'),HOME),after=(slot,minutes)=>wall(at(slot)+minutes*6e4,HOME),key=w=>`${w.date}T${w.time}`;
let root,box,context,data={posts:[],members:[],canManage:false},shown=null,draft=null,dirty=false,saving=null,timer=null,poll=null,paint=null,last=null,hold=null,pick=null,seen='',say='';
const $=s=>box.querySelector(s),post=()=>data.posts.find(p=>p.id===shown),mine=p=>p.answers.find(a=>a.user_id===identity.id),free=(p,slot)=>p.answers.filter(a=>a.user_id===identity.id?draft?.has(slot):a.slots.includes(slot)).map(a=>a.user_id);
const decides=p=>p.author_id===identity.id||data.canManage,asked=()=>data.posts.filter(p=>p.kind==='time');
const wanted=()=>location.hash.split('/')[2]||'';
export function showMeetingTime(element,options){
 context=options;if(!box)mount();root=element;
 if(box.parentElement!==element){element.replaceChildren(box);seen='';load().catch(e=>context.status(e.message));}
 poll??=setInterval(()=>{if(context.visible()&&!document.hidden&&!dirty&&!saving&&paint===null)load().catch(()=>{});},4000);
}
addEventListener('hashchange',()=>{if(box?.isConnected&&wanted()){flush();shown=wanted();open();}});
function mount(){
 box=document.createElement('div');box.className='time-space';box.innerHTML='<div class="time-now"></div><details class="time-new"><summary>＋ 날짜를 골라 물어보기</summary></details><div class="time-old"></div>';
 const form=askBox({only:'time',sent:id=>{$('.time-new').open=false;shown=id;pick=null;load().then(()=>context.status('물어봤어요. 나머지 두 사람에게 알림이 가요.')).catch(e=>context.status(e.message));},cancel:()=>{$('.time-new').open=false;}});$('.time-new').append(form);
 box.addEventListener('click',click);box.addEventListener('change',e=>{if(pick&&e.target.matches('[data-start],[data-length]')){pick={...pick,start:$('[data-start]').value,minutes:Number($('[data-length]').value)};draw();}});
 box.addEventListener('pointerdown',start);box.addEventListener('pointermove',move);window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop);
 // A finger scrolls the page; held still for a moment it marks instead.
 box.addEventListener('touchmove',e=>{if(paint!==null)e.preventDefault();},{passive:false});box.addEventListener('contextmenu',e=>{if(e.target.closest('[data-slot]'))e.preventDefault();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
}
async function load(){const next=await teamApi('posts/list');if(dirty||saving||paint!==null)return;data=next;open();}
function open(){
 const list=asked();if(wanted()&&list.some(p=>p.id===wanted())&&!shown)shown=wanted();
 if(!list.some(p=>p.id===shown))shown=(list.find(p=>p.state==='open')||list[0])?.id||null;
 const p=post();if(p&&!dirty)draft=mine(p)?new Set(mine(p).slots):new Set();draw();if(p&&p.author_id!==identity.id)saw([p.id]);
}
// Half hours that fit everyone who has answered, joined into stretches.
function stretches(p){
 const all=p.answers.length,list=[];if(!all)return list;
 for(const d of p.dates){let from=null,n=0;for(const m of [...ROWS,null]){const slot=m===null?null:slotOf(d,m),ok=slot&&at(slot)>Date.now()&&free(p,slot).length===all;if(ok){from??=slot;n++;}else if(from){list.push({date:d,start:from,minutes:n*30});from=null;n=0;}}}
 return list;
}
const short=d=>`${Number(d.slice(5,7))}/${Number(d.slice(8))}`,clock=slot=>both(...slot.split('T'));
function label(date,m){
 const slot=slotOf(date,m),time=slot.slice(11),here=fromKorea(...slot.split('T')),whole=m%60===0;
 const day=(d,base)=>d<base?'전날 ':d>base?'다음 날 ':'';
 if(!away())return whole?`<b>${day(slot.slice(0,10),date)}${Number(time.slice(0,2))}시</b>`:'<i>30분</i>';
 return whole?`<b>${day(here.date,date)}${here.time}</b><small>한국 ${day(slot.slice(0,10),date)}${Number(time.slice(0,2))}시</small>`:'';
}
function grid(p){
 const total=data.members.length,closed=p.state!=='open',shifts=away()&&new Set(p.dates.map(d=>fromKorea(d,'12:00').time)).size>1;
 const cell=(d,m)=>{const slot=slotOf(d,m),who=free(p,slot),on=draft.has(slot),past=at(slot)<=Date.now(),all=who.length===total;
  return `<button type="button" class="time-cell ${all?'all':''}" data-slot="${slot}" aria-pressed="${on}" ${past||closed?'disabled':''} aria-label="${dayLabel(slot.slice(0,10))} ${clock(slot)}, ${who.length}명 가능">${who.filter(id=>id!==identity.id).map(id=>`<i class="${colorOf(id)}">${esc([...nick(id,nameOf(id))][0])}</i>`).join('')}</button>`;};
 return `${shifts?'<p class="plan-help">고른 날짜 사이에 서머타임이 바뀌어요. 왼쪽 내 시각은 첫 날짜 기준이에요.</p>':''}<div class="time-grid dated ${away()?'away':''}" style="--days:${p.dates.length}"><span></span>${p.dates.map(d=>`<strong>${dayLabel(d)}</strong>`).join('')}${ROWS.map(m=>`<span class="time-hour">${label(p.dates[0],m)}</span>${p.dates.map(d=>cell(d,m)).join('')}`).join('')}</div>`;
}
const nameOf=id=>data.members.find(m=>m.id===id)?.name||'';
function overlap(p){
 const waiting=data.members.filter(m=>!p.answers.some(a=>a.user_id===m.id)),list=stretches(p),can=decides(p);if(!p.answers.length)return '';
 const end=s=>key(after(s.start,s.minutes)).slice(11),text=s=>`${dayLabel(s.start.slice(0,10))} ${s.start.slice(11)}~${end(s)}`,mineText=s=>{const a=fromKorea(...s.start.split('T')),b=wall(at(s.start)+s.minutes*6e4);return away()?`${dayLabel(a.date)} ${a.time}~${b.time} <small>한국 ${text(s)}</small>`:text(s);};
 const chosen=pick&&list.find(s=>s.start===pick.from);if(pick&&!chosen)pick=null;
 const starts=chosen?Array.from({length:chosen.minutes/30},(_,i)=>key(after(chosen.start,i*30))):[],room=chosen?(at(chosen.start)+chosen.minutes*6e4-at(pick.start))/6e4:0,lengths=[30,60,90,120,180].filter(n=>n<=room);if(chosen&&!lengths.includes(pick.minutes))pick.minutes=lengths.at(-1);
 return `<section class="time-both"><h3>${waiting.length?'지금까지 적은 사람이 모두 되는 시간':'셋 다 되는 시간'}</h3>${list.length?`<div class="time-options">${list.map(s=>can?`<button type="button" data-range="${s.start}" aria-expanded="${chosen===s}">${mineText(s)}</button>`:`<span>${mineText(s)}</span>`).join('')}</div>`:`<p>${waiting.length?'아직 겹치는 시간이 없어요.':'모두 되는 시간이 없어요. 시간을 더 눌러보거나 다른 날짜를 물어봐 주세요.'}</p>`}${chosen?`<div class="time-confirm"><label>시작<select data-start>${starts.map(s=>`<option value="${s}" ${s===pick.start?'selected':''}>${clock(s)}</option>`).join('')}</select></label><label>길이<select data-length>${lengths.map(n=>`<option value="${n}" ${n===pick.minutes?'selected':''}>${n<60?'30분':n%60?`${Math.floor(n/60)}시간 30분`:`${n/60}시간`}</option>`).join('')}</select></label><button type="button" class="primary-button" data-settle>이 시간으로 정하기</button><p>달력에 회의가 들어가고, 나머지 두 사람에게 알림이 가요.</p></div>`:''}${waiting.length?`<p class="time-people">아직 안 적은 사람: ${waiting.map(m=>nameTag(m.id,m.name)).join(' ')}</p>`:''}</section>`;
}
function draw(){
 if(!box||!context.visible())return;const p=post(),list=asked(),next=JSON.stringify([p,[...(draft||[])],pick,list.map(x=>[x.id,x.state]),data.members,context.zone,away(),say,Math.floor(Date.now()/3e5)]);if(next===seen)return;seen=next;
 const done=p?.state==='done',d=p?.decided,was=$('.time-grid')?.getBoundingClientRect().top;
 $('.time-now').innerHTML=!p?'<p class="planning-empty">아직 물어본 회의 시간이 없어요.<br>아래에서 날짜를 골라 물어보세요.</p>':`<header class="time-title"><h2>${p.title==='회의 시간 정하기'?`${p.dates.map(dayLabel).join(', ')} 중에 언제 될까요?`:esc(p.title)}${p.sample?'<i class="sample">예시</i>':''}</h2><p>${nameTag(p.author_id,p.author)} 님이 물어봤어요</p></header>${done?`<div class="time-done"><p><b>${d?`${dayLabel(d.start.slice(0,10))} ${clock(d.start)}`:'끝난 질문이에요'}</b>${d?'로 정했어요.':''}</p>${d?`<a href="#todos/${d.event}">달력에 넣은 회의 보기</a>`:''}${p.author_id===identity.id?'<button type="button" data-remove>질문 지우기</button>':''}${decides(p)?'<button type="button" data-reopen>시간 다시 정하기</button>':''}</div>`:`${overlap(p)}<p class="plan-help">되는 시간을 누르거나 끌어주세요. 바로 저장돼요.${away()?' 왼쪽 큰 글씨가 내 시각이고, 날짜는 한국 기준이에요.':''}</p>`}${grid(p)}${done?'':`<div class="time-save"><span role="status">${esc(say)}</span>${mine(p)?draft.size?'<button type="button" data-clear>모두 지우기</button>':'<span>되는 시간이 없다고 적었어요.</span>':'<button type="button" data-none>되는 시간이 없어요</button>'}${p.author_id===identity.id?'<button type="button" data-remove>질문 지우기</button>':''}</div>`}`;
 // The list above the table grows and shrinks; the table stays under the finger.
 const now=$('.time-grid')?.getBoundingClientRect().top;if(was<innerHeight*.5&&now!==was)scrollBy({top:now-was,behavior:'instant'});
 const rest=list.filter(x=>x.id!==shown);$('.time-old').innerHTML=rest.length?`<h3>다른 질문</h3>${rest.map(x=>`<button type="button" data-show="${x.id}"><b>${esc(x.title)}</b> ${x.dates.map(short).join(', ')} · ${x.state==='done'?'정했어요':'묻는 중'}</button>`).join('')}`:'';
}
function change(slot,on){const p=post();if(!p||p.state!=='open')return;on?draft.add(slot):draft.delete(slot);if(!mine(p))p.answers.push({user_id:identity.id,slots:[]});const cell=box.querySelector(`[data-slot="${slot}"]`);cell?.setAttribute('aria-pressed',String(on));cell?.classList.toggle('all',free(p,slot).length===data.members.length);later();}
function later(){dirty=true;say='저장하는 중…';clearTimeout(timer);timer=setTimeout(flush,700);}
// Saves what is marked now. Marks made meanwhile are saved right after.
async function flush(){
 if(!dirty||saving||paint!==null)return;clearTimeout(timer);const id=shown,slots=[...draft];dirty=false;
 saving=teamApi('posts/free',{postId:id,slots});
 try{await saving;const p=data.posts.find(x=>x.id===id),a=p&&mine(p);if(a)a.slots=slots;say='저장했어요.';askEvents.dispatchEvent(new Event('sent'));}
 catch(error){if(shown===id){dirty=true;say=error.message+' 잠시 뒤 다시 저장할게요.';timer=setTimeout(flush,4000);}}
 finally{saving=null;draw();if(dirty&&say==='저장했어요.')later();}
}
function start(e){
 const cell=e.target.closest('[data-slot]');if(!cell||cell.disabled||e.button!==0)return;const slot=cell.dataset.slot;
 const begin=()=>{hold=null;paint=!draft.has(slot);last=slot;change(slot,paint);};if(e.pointerType==='mouse'){e.preventDefault();begin();}else hold={timer:setTimeout(()=>{begin();navigator.vibrate?.(10);},260),slot,x:e.clientX,y:e.clientY};
}
function move(e){
 if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>9){clearTimeout(hold.timer);hold=null;}if(paint===null)return;
 const cell=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-slot]');if(!cell||!box.contains(cell)||cell.dataset.slot===last)return;
 // A quick drag skips cells, so everything between the last one and this one in the same column is marked too.
 const p=post(),column=p.dates.map(d=>ROWS.map(m=>slotOf(d,m))).find(c=>c.includes(last)&&c.includes(cell.dataset.slot)),[from,to]=column?[column.indexOf(last),column.indexOf(cell.dataset.slot)].sort((a,b)=>a-b):[];last=cell.dataset.slot;
 for(const slot of column?column.slice(from,to+1):[last])if(draft.has(slot)!==paint&&at(slot)>Date.now())change(slot,paint);
}
let painted=0;
function stop(e){if(hold){clearTimeout(hold.timer);hold=null;}if(paint!==null){paint=null;painted=Date.now();draw();later();}}
async function click(e){
 const cell=e.target.closest('[data-slot]');if(cell){if(Date.now()-painted>350||e.detail===0){change(cell.dataset.slot,!draft.has(cell.dataset.slot));draw();}return;}
 const b=e.target.closest('button');if(!b||b.closest('.time-new'))return;const d=b.dataset,p=post();
 try{
  if(d.show){await flush();shown=d.show;pick=null;say='';open();box.scrollIntoView({block:'start'});}
  else if(d.range){pick=pick?.from===d.range?null:{from:d.range,start:d.range,minutes:60};draw();}
  else if('clear' in d){draft.clear();draw();later();}
  else if('none' in d){p.answers.push({user_id:identity.id,slots:[]});draw();later();}
  else if('settle' in d){b.disabled=true;await flush();await teamApi('posts/settle',{postId:p.id,start:pick.start,minutes:pick.minutes});pick=null;await Promise.all([load(),context.reload()]);context.status('회의 시간을 정했어요. 달력에 넣고 두 사람에게 알렸어요.');askEvents.dispatchEvent(new Event('sent'));}
  else if('reopen' in d){b.disabled=true;await teamApi('posts/mark',{postId:p.id,state:'open'});await load();}
  else if('remove' in d){if(!confirm(`이 질문을 지울까요? 모두에게서 사라져요.${p.decided?' 달력에 넣은 이 회의도 보관함으로 옮겨요.':''}`))return;await teamApi('posts/mark',{postId:p.id,state:'removed'});shown=null;dirty=false;await load();}
 }catch(error){context.status(error.message);b.disabled=false;}
}
