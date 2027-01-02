// The first screen: a box for saying something to the team, what others wait for, and my work. The parts update separately so a half-written line survives.
import {copied,received} from './done-mark.js';
import {identity} from './transport.js';
import {picked,pick,onPick,loadPick} from './focus.js';
import {nowView} from './now-card.js';
import {phone} from './feel.js';
import {sortWork} from './work-order.js';
import {askAbout,missing} from './bundle.js';
import {packOf,savePack,onPack,threadOf as noteThread} from './task-pack.js';
import {askEvents} from './ask-box.js';
import {saw} from './seen.js';
import {loadAsks,askList,newsView,waitView,confirmNews,setBoard,answer as reply,setSeen} from './my-asks.js';
import {numberPlan,children,progress,stepState} from './plan-number.js';
import {isSample,isSampleStep} from './plan-number.js';
// A real owner or date replaces the sample one.
const real=i=>isSample(i)&&!isSampleStep(i)?{notes:i.notes.split('\n').slice(1).join('\n')}:{};
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {myToday as koreaToday} from './my-time.js';
import {settingsCard} from './my-settings.js';
import {aiCard,refreshAi,copyPrompt,COPIED,BLOCKED,SAVED} from './connect-ai.js';
import {phoneCard,refreshPhone} from './phone-setup.js';
import {resultsView,showPictures,downloadFile} from './result-files.js';
import {goalsPage,moveLine,nextStatus,words,MAP_PHASE} from './project-map.js';
const box=document.createElement('div');box.className='today-space';
box.innerHTML='<div class="today-undo" hidden></div><section class="goals-page" hidden></section><div class="today-tasks"></div><section class="today-card my-settings" hidden></section><section class="today-card today-setup"><div class="today-phone"></div><div class="today-ai"></div></section>';
const $=s=>box.querySelector(s),put=(s,html)=>{const e=$(s);if(e.dataset.html!==html){e.dataset.html=html;e.innerHTML=html;}};
const day=d=>new Date(d+'T00:00:00Z').toLocaleDateString('ko-KR',{timeZone:'UTC',month:'long',day:'numeric',weekday:'short'});
export const todayTitle=()=>new Date(koreaToday()+'T00:00:00Z').toLocaleDateString('ko-KR',{timeZone:'UTC',month:'long',day:'numeric',weekday:'long'});
askEvents.addEventListener('sent',()=>asks().catch(()=>{}));
askEvents.addEventListener('answers',()=>{if(context)draw();});
let timer=null;settingsCard($('.my-settings'));aiCard($('.today-ai'));phoneCard($('.today-phone'));
const live=()=>{asks().catch(()=>{});refreshAi($('.today-ai')).then(showSetup).catch(()=>{});};
function showSetup(){$('.today-setup').hidden=context?.mode!=='setup';}
// What others wait for. `opened` is the one open row; until something is pressed it is the first task.
let opened,again=null;
const asks=()=>loadAsks().then(draw);
const list=()=>askList(context,again);
const openRow=()=>{const work=sortWork(context,identity?.id),first=work[0]&&!phone()?'task:'+work[0].id:null;if(opened===null)return null;return opened&&(work.some(i=>'task:'+i.id===opened)||list().some(a=>a.id===opened))?opened:first;};
const threadOf=item=>noteThread(item,context.notes);
// Half-written answers are kept here, so a refresh or folding a row never loses them.
const drafts=new Map();
function restore(){for(const f of box.querySelectorAll('[data-answer]'))for(const [k,v] of Object.entries(drafts.get(f.dataset.answer)||{})){const e=f.elements[k];if(e)e.value=v;}}
const typing=()=>document.activeElement?.closest?.('.today-tasks')&&document.activeElement.matches('input,textarea');
// The map and the big card: what is picked is kept per person on the server, what is folded open only in this browser.
let context=null,busy=false,undo=null;
const byId=id=>context.items.find(i=>i.id===id);
function draw(){
 if(!context)return;const {items,order,mode}=context,goals=mode==='goals',setup=mode==='setup',open=[...box.querySelectorAll('details[data-list][open]')].map(d=>d.dataset.list),known=[...box.querySelectorAll('details[data-list]')].map(d=>d.dataset.list);context.numbers=numberPlan(items,order);
 box.dataset.mode=mode;$('.goals-page').hidden=!goals;$('.today-tasks').hidden=mode!=='today';$('.my-settings').hidden=!setup;showSetup();
 if(goals){if(!document.activeElement?.matches('.goals-page input,.goals-page select'))put('.goals-page',goalsPage(context,picked(),resultsView(threadOf(byId(picked())))));}else if(!setup){if(typing())return;const was=$('.today-tasks').dataset.html;put('.today-tasks',nowView(context,{opened:openRow(),asks:list(),news:newsView(context.owner),wait:waitView(context.owner),pack:i=>packOf(i,context)}));if($('.today-tasks').dataset.html!==was)restore();}
 showPictures(box);
 box.querySelectorAll('details[data-list]').forEach(d=>{d.open=known.includes(d.dataset.list)?open.includes(d.dataset.list):d.open;});
}
onPick(draw);onPack(draw);
async function change(id,edit,said,extra){
 const before=byId(id),item={...before,...edit};await teamApi('planning/save',{id,expectedVersion:before.version,item});await context.reload();
 after=null;undo={id,keys:Object.fromEntries(Object.keys(edit).map(k=>[k,before[k]])),after:edit,line:extra};
 const bar=$('.today-undo');bar.hidden=false;bar.innerHTML=`<span role="status">${esc(said)}</span>${extra?'<form><input name="answer" maxlength="200" aria-label="무엇으로 정했나요?" placeholder="무엇으로 정했나요? (안 적어도 돼요)"><button type="submit">적기</button></form>':''}<button type="button" data-undo>되돌리기</button>`;
}
const gaps=i=>{const g=missing(i,packOf(i,context).materials.length>0);return g.length?` 빠진 것: ${g.join(', ')}.`:'';};
const hideUndo=()=>{undo=null;after=null;$('.today-undo').hidden=true;$('.today-undo').innerHTML='';};
async function run(work){if(busy)return;busy=true;try{await work();}catch(error){context.status(error.message);await context.reload().catch(()=>{});}finally{busy=false;}}
box.addEventListener('click',e=>{
 const b=e.target.closest('button,a[data-now]');if(!b||!context)return;const d=b.dataset;
 if(d.step)run(()=>pick(picked()===d.step?null:d.step));
 else if(d.move)run(async()=>{const item=byId(d.move),list=children(context.items,context.order,item.parent_id||null).map(i=>i.id),at=list.indexOf(item.id),to=at+Number(d.by);if(to<0||to>=list.length)return;list.splice(at,1);list.splice(to,0,item.id);await teamApi('planning/order',{parentId:item.parent_id,ids:list});await context.reload();context.status('순서를 바꿨어요.');});
 else if(d.file)downloadFile(d.file).then(()=>b.matches('.result-picture')?received(null):received(b)).catch(error=>context.status(error.message));
 else if('more' in d)b.setAttribute('aria-expanded',b.getAttribute('aria-expanded')!=='true');
 else if(d.mapNext)run(()=>{const i=byId(d.mapNext),to=nextStatus[stepState(progress(context.items,context.order,i))]||'todo';return change(i.id,{status:to},`"${i.title}" 상태를 '${words[to]}'으로 바꿨어요.`);});
 else if(d.line)run(()=>{const phase=byId(MAP_PHASE),notes=moveLine(phase.notes,Number(d.line),d.text,d.to);if(notes===null)throw new Error('그사이 내용이 바뀌었어요. 다시 눌러주세요.');return change(phase.id,{notes},d.to==='정함'?`"${d.text}"을(를) 정한 것으로 옮겼어요.`:`"${d.text}"을(를) 안 정한 것으로 옮겼어요.`,d.to==='정함'?{n:Number(d.line),text:d.text}:null);});
 else if(d.open){opened=openRow()===d.open?null:d.open;document.activeElement?.blur();if(d.open.startsWith('task:')&&opened)pick(d.open.slice(5)).catch(()=>{});draw();const asked=opened&&list().find(a=>a.id===opened);if(asked&&/^(poll|topic):/.test(asked.id))saw([asked.data.id]);if(opened&&!opened.startsWith('task:'))box.querySelector('[data-answer] :is(textarea,input)')?.focus({preventScroll:true});}
 else if(d.pin)run(async()=>{await teamApi('planning/pin',{itemId:d.pin,on:d.on==='true'});await context.reload();context.status(d.on==='true'?'먼저 할 일로 올렸어요.':'원래 순서로 돌렸어요.');});
 else if(d.askDone)run(()=>change(d.askDone,{status:'done'},`"${byId(d.askDone).title}"을(를) 확인하고 끝냈어요.`));
 else if(d.confirm||'confirmAll' in d)run(async()=>{b.disabled=true;const n=await confirmNews(d.confirm);if(!d.confirm)context.status(`${n}개를 확인했어요.`);});
 else if(d.sentMark){if(d.sentMark==='removed'&&!confirm('이 부탁을 지울까요? 받은 사람에게서도 사라져요.'))return;run(async()=>{await teamApi('posts/mark',{postId:d.post,state:d.sentMark});await asks();context.status(d.sentMark==='done'?'부탁을 끝냈어요.':'지웠어요.');});}
 else if('again' in d){const a=after.again;hideUndo();again=a;opened=a.id;draw();box.querySelector('[data-answer] :is(textarea,input)')?.focus();}
 else if('back' in d)run(async()=>{const {back}=after;hideUndo();await back();await asks();context.status('되돌렸어요.');});
 else if('undo' in d)run(async()=>{const u=undo,now=byId(u.id);if(Object.entries(u.after).some(([k,v])=>now[k]!==v))throw new Error('그사이 다른 변경이 있어서 되돌리지 않았어요.');await teamApi('planning/save',{id:u.id,expectedVersion:now.version,item:{...now,...u.keys}});hideUndo();await context.reload();context.status('되돌렸어요.');});
 else if(d.now){
  const item=byId(d.itemId||picked())||sortWork(context,identity?.id)[0];if(!item)return;if(picked()!==item.id)pick(item.id).catch(()=>{});const pack=packOf(item,context);
  if(d.now==='copy')copyPrompt(askAbout(item,pack),b.closest('.flow-open')?.querySelector('.prompt-place')||$('.today-ai [role=status]')).then(ok=>{const said=ok?COPIED:BLOCKED;context.status(ok?'':said);if(ok)copied(b);if(item.status==='todo'&&item.owner_id===identity?.id)run(()=>change(item.id,{status:'doing'},ok?'이 일을 "하는 중"으로 바꿨어요.':BLOCKED));});
  else if(d.now==='save'){b.disabled=true;context.status('파일을 모으는 중이에요.');savePack(item,pack).then(()=>{context.status(SAVED);received(b);if(item.status==='todo'&&item.owner_id===identity?.id)run(()=>change(item.id,{status:'doing'},'이 일을 "하는 중"으로 바꿨어요.'));}).catch(error=>context.status(error.message)).finally(()=>{b.disabled=false;});}
  else context.openSheet(item.id,d.now);
 }
});
box.addEventListener('change',e=>{
 const {give,due}=e.target.dataset,value=e.target.value;if(!give&&!due)return;const i=byId(give||due);
 if(give){e.target.blur();run(()=>change(i.id,{owner_id:value||null,...real(i)},value?`"${i.title}"을(를) ${context.owner(value)}님에게 맡겼어요.${value===identity?.id?'':' 알림을 켰으면 폰으로 알려요.'}${gaps(i)}`:`"${i.title}"의 담당을 비웠어요.`));}
});
// A date is typed in parts, so it is saved when the field is left.
box.addEventListener('focusout',e=>{const id=e.target.dataset?.due;if(!id)return;const i=byId(id),value=e.target.value||null;if(!i||(i.due_date||null)===value){setTimeout(draw);return;}run(()=>change(id,{due_date:value,...real(i),...(value?{}:{due_time:null})},value?`"${i.title}"의 마감을 ${value.slice(5).replace('-','/')}로 정했어요.`:`"${i.title}"의 마감을 비웠어요.`));});
let after=null;
box.addEventListener('input',e=>{const f=e.target.closest('[data-answer]');if(f)drafts.set(f.dataset.answer,Object.fromEntries(new FormData(f)));});
box.addEventListener('focusout',()=>setTimeout(()=>{if(context&&!typing())draw();}));
box.addEventListener('submit',e=>{
 const f=e.target.closest('[data-answer]');if(f){e.preventDefault();const a=list().find(x=>x.id===f.dataset.answer),v=Object.fromEntries(new FormData(f)),b=f.querySelector('[type=submit]');if(!a||b.disabled)return;b.disabled=true;
  reply(a,v).then(async done=>{if(done.again)drafts.set(a.id,v);else drafts.delete(a.id);document.activeElement?.blur();again=null;opened=undefined;undo=null;after=done;const bar=$('.today-undo');bar.hidden=false;bar.innerHTML=`<span role="status">${esc(done.said)}</span>${done.again?'<button type="button" data-again>고치기</button>':done.back?'<button type="button" data-back>되돌리기</button>':''}`;draw();await context.reload().catch(()=>{});await asks().catch(()=>{});}).catch(error=>{b.disabled=false;const say=f.querySelector('.ask-say');if(say)say.textContent=error.message;context.status(error.message);});return;}
 if(!e.target.closest('.today-undo'))return;e.preventDefault();const answer=new FormData(e.target).get('answer').trim();if(!answer||!undo?.line)return;
 run(async()=>{const {line}=undo,phase=byId(MAP_PHASE),notes=moveLine(phase.notes,line.n,line.text,'정함',answer);if(notes===null)throw new Error('그사이 내용이 바뀌었어요. 고치기에서 적어주세요.');const first=undo.keys;await change(phase.id,{notes},`"${line.text}"을(를) "${answer}"(으)로 정했어요.`);undo.keys=first;});
});
export function showToday(element,given){
 const {items,visible}=given;context=given;setBoard(given);
 if(given.mode==='today'&&visible()&&!document.hidden)saw(items.filter(i=>!i.archived&&i.owner_id===identity?.id&&i.created_by!==identity?.id&&['todo','doing'].includes(i.status)).map(i=>i.id).slice(0,50));
 if(box.parentElement!==element)element.replaceChildren(box);
 draw();
 if(!timer){loadPick();live();refreshPhone().catch(()=>{});teamApi('prefs').then(p=>{setSeen(p.seen);asks();}).catch(()=>{});timer=setInterval(()=>{if(visible()&&!document.hidden)live();},30000);}else asks().catch(()=>{});
}
