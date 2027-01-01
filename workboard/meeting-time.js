// Everyone marks free hours; the overlap becomes the time of the upcoming weekly meetings.
import {identity} from './transport.js';
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {koreaToday} from './planning-dates.js';
import {away,both,fromKorea,instant,wall,HOME} from './my-time.js';
import {pushState,pushCard,pushAction} from './push-client.js';
const days=[1,2,3,4,5,6,0],names='일월화수목금토',clock=h=>String(h).padStart(2,'0')+':00',hours=()=>Array.from({length:last-first+1},(_,i)=>first+i);
// The cells stay Korean weekday and hour, which is what is saved. Only the label on the left changes.
const hourLabel=h=>{const today=koreaToday(),m=fromKorea(today,clock(h));return away()?`${m.date<today?'전날 ':m.date>today?'다음 날 ':''}${m.time.endsWith(':00')?Number(m.time.slice(0,2))+'시':m.time}<small>한국 ${h}시</small>`:`${h}시`;};
const dateFor=d=>{const t=Date.parse(koreaToday());return new Date(t+((d-new Date(t).getUTCDay()+7)%7)*864e5).toISOString().slice(0,10);};
const shifts=()=>{const gap=ms=>instant(wall(ms).date,wall(ms).time,HOME)-ms;return gap(Date.now())!==gap(Date.now()+182*864e5);};
const weekday=date=>new Date(date).getUTCDay();
let root,context,members=[],first=9,last=23,draft=null,view='mine',push='',pick=null,paint=null;
const mine=()=>members.find(m=>m.id===identity.id),answered=()=>members.filter(m=>m.slots);
const free=slot=>answered().filter(m=>m.slots.includes(slot));
const saved=()=>[...(mine()?.slots||[])].sort((a,b)=>a-b).join();
const dirty=()=>draft&&[...draft].sort((a,b)=>a-b).join()!==saved();
export function meetingsOn(items,day,today=koreaToday()){return items.filter(i=>!i.archived&&i.kind==='event'&&i.category==='team'&&i.event_type==='회의'&&!['done','cancelled'].includes(i.status)&&i.start_date>=today&&(!i.due_date||i.due_date===i.start_date)&&weekday(i.start_date)===day).sort((a,b)=>a.start_date.localeCompare(b.start_date));}
export function withTime(item,time){return {...item,start_time:time,due_time:item.due_time&&item.due_time>time?item.due_time:null,notes:(item.notes||'').replace(/^시각 미정\.\s*/,'')};}
export function showMeetingTime(element,options){
 context=options;
 if(root!==element){root=element;root.addEventListener('click',click);root.addEventListener('pointerdown',start);root.addEventListener('pointerover',drag);window.addEventListener('pointerup',()=>{paint=null;setTimeout(()=>root.querySelector('[data-painted]')?.removeAttribute('data-painted'));});}
 draw();refresh().catch(e=>context.status(e.message));
 pushState().then(s=>{push=s;draw();}).catch(()=>{});
}
async function refresh(){const data=await teamApi('schedule/availability'),keep=dirty();members=data.members;first=data.firstHour;last=data.lastHour;if(!keep)draft=new Set(mine()?.slots||[]);draw();}
const active=()=>root?.querySelector('.time-space');
function grid(){
 const total=answered().length;
 const cell=(d,h)=>{const slot=d*24+h,label=`${names[d]}요일 ${both(dateFor(d),clock(h))}`;
  if(view==='mine'){const on=draft?.has(slot);return `<button class="time-cell" data-slot="${slot}" aria-pressed="${Boolean(on)}" aria-label="${label} 가능"></button>`;}
  const who=free(slot),all=total&&who.length===total;return `<span class="time-cell team ${all?'all':''}" style="--share:${total?who.length/total:0}" role="img" aria-label="${label}, ${who.length}명 가능" title="${esc(who.map(m=>m.name).join(', ')||'가능한 사람 없음')}">${who.length||''}</span>`;};
 return `<div class="time-grid ${away()?'away':''}"><span></span>${days.map(d=>`<strong>${names[d]}</strong>`).join('')}${hours().map(h=>`<span class="time-hour">${hourLabel(h)}</span>${days.map(d=>cell(d,h)).join('')}`).join('')}</div>`;
}
function choices(){
 const total=answered().length,rows=days.map(d=>({d,meetings:meetingsOn(context.items,d)})).filter(r=>r.meetings.length);
 if(!rows.length)return '<p class="planning-empty">앞으로 남은 팀 회의가 없어요.<br>일정 달력에서 ‘회의’ 일정을 먼저 추가해주세요.</p>';
 return rows.map(({d,meetings})=>{const open=hours().filter(h=>total&&free(d*24+h).length===total),times=[...new Set(meetings.map(m=>m.start_time||'미정'))];
  return `<article class="time-choice"><h3>${names[d]}요일 회의 <span>${meetings.length}개 · 지금 ${esc(times.map(t=>t==='미정'?t:both(dateFor(d),t)).join(', '))}</span></h3><div class="time-options">${open.map(h=>`<button data-pick="${d*24+h}" aria-pressed="${pick===d*24+h}">${both(dateFor(d),clock(h))}</button>`).join('')||`<p>${total?'모두 되는 시간이 아직 없어요. 표에서 숫자가 큰 시간을 보고 조정해주세요.':'시간을 적은 사람이 아직 없어요.'}</p>`}</div>${pick!==null&&Math.floor(pick/24)===d?`<div class="time-confirm"><p>아래 회의를 ${both(dateFor(d),clock(pick%24))}로 정해요.</p>${meetings.map(m=>`<label><input type="checkbox" data-meeting="${m.id}" checked> ${esc(m.start_date.slice(5).replace('-','/'))} ${esc(m.title)}</label>`).join('')}<button class="primary-button" data-confirm>이 시각으로 확정</button></div>`:''}</article>`;}).join('');
}
function draw(){
 if(!root||!context.visible())return;const waiting=members.filter(m=>!m.slots);
 root.innerHTML=`<div class="time-space">${pushCard(push)}<div class="time-head"><div class="plan-tabs"><button data-time-view="mine" aria-pressed="${view==='mine'}">내 시간 적기</button><button data-time-view="team" aria-pressed="${view==='team'}">겹치는 시간 보기</button></div><p class="plan-help">${view==='mine'?'매주 회의할 수 있는 시간을 모두 눌러주세요. 한 칸은 1시간이에요. '+(away()?'왼쪽 큰 글씨가 내 시각이고, 요일은 한국 기준이에요.'+(shifts()?' 서머타임이 바뀌면 내 시각이 1시간 달라지니 그때 다시 확인해주세요.':''):'한국 시간이에요.'):`숫자는 그 시간에 되는 사람 수예요. 진한 칸은 적은 사람 모두가 돼요.`}</p></div>${grid()}${view==='mine'?`<div class="time-save"><button data-time-clear ${draft?.size?'':'disabled'}>모두 지우기</button><button class="primary-button" data-time-save ${members.length&&(dirty()||!mine()?.slots)?'':'disabled'}>내 시간 저장</button></div>`:''}<p class="time-people">${members.length?waiting.length?`아직 안 적은 사람: ${waiting.map(m=>esc(m.name)).join(', ')}`:'모두 시간을 적었어요.':''}</p>${view==='team'?`<section class="time-choices"><h2>회의 시각 정하기</h2>${waiting.length&&answered().length?`<p class="plan-help">${waiting.length}명이 아직 안 적어서, 지금 보이는 시간은 바뀔 수 있어요.</p>`:''}${choices()}</section>`:''}</div>`;
}
function toggle(slot,on){on?draft.add(slot):draft.delete(slot);const cell=root.querySelector(`[data-slot="${slot}"]`);cell?.setAttribute('aria-pressed',String(on));const save=root.querySelector('[data-time-save]'),clear=root.querySelector('[data-time-clear]');if(save)save.disabled=!members.length||!(dirty()||!mine()?.slots);if(clear)clear.disabled=!draft.size;}
// Mouse drags paint; touch keeps scrolling the page and toggles by tap.
function start(e){const cell=e.target.closest('[data-slot]');if(!cell||e.pointerType!=='mouse'||e.button!==0||!draft)return;paint=!draft.has(Number(cell.dataset.slot));toggle(Number(cell.dataset.slot),paint);cell.dataset.painted='1';}
function drag(e){const cell=e.target.closest('[data-slot]');if(paint===null||!cell)return;toggle(Number(cell.dataset.slot),paint);}
async function click(e){
 if(!active())return;const cell=e.target.closest('[data-slot]');
 if(cell){if(cell.dataset.painted){delete cell.dataset.painted;return;}if(draft)toggle(Number(cell.dataset.slot),!draft.has(Number(cell.dataset.slot)));return;}
 const b=e.target.closest('button');if(!b)return;
 try{
  if(b.dataset.timeView){view=b.dataset.timeView;pick=null;draw();if(view==='team')await refresh();return;}
  if(b.hasAttribute('data-time-clear')){draft.clear();draw();return;}
  if(b.dataset.pick){pick=pick===Number(b.dataset.pick)?null:Number(b.dataset.pick);draw();return;}
  b.disabled=true;
  if(b.hasAttribute('data-time-save')){const result=await teamApi('schedule/availability',{slots:[...draft]});mine().slots=result.slots;draw();context.status('내 시간을 저장했어요. 바뀌면 언제든 다시 고칠 수 있어요.');}
  if(b.hasAttribute('data-confirm')){
   const time=clock(pick%24),ids=[...root.querySelectorAll('[data-meeting]:checked')].map(i=>i.dataset.meeting);if(!ids.length){context.status('시각을 넣을 회의를 골라주세요.');return;}
   let count=0;try{for(const id of ids){const item=context.items.find(i=>i.id===id);await teamApi('planning/save',{id,expectedVersion:item.version,item:withTime(item,time)});count++;}pick=null;}
   finally{await context.reload();context.status(count===ids.length?`회의 ${count}개를 한국 ${time}로 정했어요. 일정 달력에도 반영됐어요.`:`회의 ${ids.length}개 중 ${count}개만 저장했어요. 다시 확정해주세요.`);}
   draw();
  }
  if(b.dataset.push){const message=await pushAction(b.dataset.push);if(message)context.status(message);push=await pushState();draw();}
 }catch(error){context.status(error.message);}finally{b.disabled=false;}
}
