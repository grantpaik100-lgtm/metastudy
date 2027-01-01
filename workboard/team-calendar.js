// Two weeks at a time, so every name and title fits. A month is one press away. Pressing something shows what it is, right there.
import {escapeProfile as esc} from './profiles.js';
import {monthDays,moveMonth,onDate,dateLabel} from './planning-dates.js';
import {myToday,localItem,away} from './my-time.js';
import {numberPlan,isSample} from './plan-number.js';
import {nameTag,nick,colorOf} from './people.js';
import {isLate} from './team-tasks.js';
import {readBundle} from './bundle.js';
const add=(day,n)=>new Date(Date.parse(day)+n*864e5).toISOString().slice(0,10),week=day=>add(day,-new Date(day).getUTCDay()),short=d=>`${Number(d.slice(5,7))}/${Number(d.slice(8))}`,names=['일','월','화','수','목','금','토'];
let box,ctx,month=false,from=week(myToday()),filter='all',shown=null,html='';
// A meeting covers its days; work is shown only on the day it has to be finished.
const shows=(i,day)=>{const item=localItem(i);return item.kind==='event'?onDate(item,day):(item.due_date||item.start_date)===day;};
const who=i=>i.kind==='event'&&(!i.owner_id||i.event_type==='회의')?'shared':i.owner_id?colorOf(i.owner_id):'nobody',late=i=>i.kind!=='event'&&i.status!=='done'&&isLate(i);
const find=id=>ctx.items.find(i=>i.id===id);
function view(){
 const keys=[...ctx.members.map(m=>[m.id,colorOf(m.id),nick(m.id,m.name)]),['shared','shared','함께'],['nobody','nobody','담당 미정']],person=keys.some(([k])=>k===filter);
 const dated=ctx.items.filter(i=>!i.archived&&i.status!=='cancelled'&&(i.start_date||i.due_date)&&(filter==='all'||(person?filter===(who(i)==='shared'?'shared':i.owner_id||'nobody'):filter==='task'?i.kind!=='event':i.kind==='event'&&i.category===filter)));
 const numbers=numberPlan(ctx.items,ctx.order),middle=add(from,7).slice(0,7),days=month?monthDays(middle):Array.from({length:14},(_,i)=>add(from,i)),today=myToday();
 const chip=(i,day)=>`<button type="button" class="calendar-event who-${who(i)} ${i.status==='done'?'finished':late(i)?'late-event':''}" data-event="${i.id}" data-on="${day}" aria-haspopup="dialog"><b>${[i.kind!=='event'&&i.owner_id?esc(nick(i.owner_id,ctx.owner(i.owner_id))):'',numbers.get(i.id)||'',i.kind==='event'?localItem(i).start_time||'':''].filter(Boolean).join(' · ')}</b><span>${esc(i.title)}</span></button>`;
 return `<div class="plan-calendar"><header class="calendar-header"><div><button type="button" data-turn="-1" aria-label="${month?'이전 달':'2주 앞'}">‹</button><h2>${month?`${middle.slice(0,4)}년 ${Number(middle.slice(5))}월`:`${short(days[0])} ~ ${short(days[13])}`}</h2><button type="button" data-turn="1" aria-label="${month?'다음 달':'2주 뒤'}">›</button><button type="button" data-today>오늘</button></div><div><button type="button" class="calendar-span" data-span>${month?'2주 보기':'한 달 보기'}</button><label><span class="sr-only">보기</span><select data-filter>${[['all','모든 일정'],['task','할 일'],['team','팀 일정'],['startup','창업 일정']].map(([v,t])=>`<option value="${v}" ${filter===v?'selected':''}>${t}</option>`).join('')}</select></label></div></header>
 <div class="calendar-key" role="group" aria-label="사람별로 보기">${keys.map(([id,color,name])=>`<button type="button" data-who="${id}" aria-pressed="${filter===id}"><i class="who-dot ${color}"></i>${esc(name)}</button>`).join('')}${away()?'<small>내 시각</small>':''}</div>
 <div class="calendar-week" aria-hidden="true">${names.map(d=>`<span>${d}</span>`).join('')}</div><div class="calendar-grid ${month?'month':'two'}">${days.map(day=>{const list=dated.filter(i=>shows(i,day)).sort((a,b)=>(b.kind==='event')-(a.kind==='event')||(a.start_time||'99').localeCompare(b.start_time||'99')),n=Number(day.slice(8)),dots=list.slice(0,4).map(i=>`<i class="who-dot ${who(i)} ${i.status==='done'?'faded':late(i)?'late':''}"></i>`).join('')+(list.length>4?`+${list.length-4}`:'');
 return `<div class="calendar-day ${month&&day.slice(0,7)!==middle?'outside':''} ${day===today?'today':''} ${list.length?'':'empty'}">${month?`<button type="button" class="calendar-pick" data-two="${day}" aria-label="${short(day)}, ${list.length}개. 2주로 보기"><span class="calendar-number">${n}</span><span class="calendar-dots">${dots}</span></button>`:`<span class="calendar-number" ${day===today?'aria-current="date"':''}>${n===1||day===days[0]?short(day):n}<small>${names[new Date(day).getUTCDay()]}</small></span>`}<div class="calendar-events">${list.map(i=>chip(i,day)).join('')}</div></div>`;}).join('')}</div></div>`;
}
function card(i){
 const work=i.kind!=='event',row=(name,value)=>`<div><dt>${name}</dt><dd>${value}</dd></div>`,words=v=>v?esc(v):'<span>아직 없어요.</span>',opens=['goal','task','event'].includes(i.kind);
 return `<header><strong>${esc(i.title)}</strong>${isSample(i)?'<i class="sample">예시</i>':''}<button type="button" data-shut aria-label="닫기">×</button></header><dl>${row('담당',i.owner_id?nameTag(i.owner_id,ctx.owner(i.owner_id)):work?'<span>담당 미정</span>':'함께')}${row(work?'마감':'때',esc(dateLabel(work?{...i,start_date:null,start_time:null,due_date:i.due_date||i.start_date}:i))+(late(i)?' <span class="late-chip">늦음</span>':''))}${work?row('왜',words(i.why))+row('끝',words(i.done_when)):readBundle(i.notes).memo?row('메모',esc(readBundle(i.notes).memo)):''}</dl>${opens?`<button type="button" class="primary-button" data-open-task="${i.id}">${work?'할 일 열기':'일정 열기'}</button>`:ctx.canManage?`<button type="button" class="primary-button" data-edit-plan="${i.id}">열기</button>`:''}`;
}
// Beside what was pressed, and never past the edge of the window.
function place(){
 box.querySelector('.calendar-card')?.remove();if(!shown)return;const i=find(shown.id),chip=box.querySelector(`[data-event="${shown.id}"][data-on="${shown.day}"]`);if(!i||!chip){shown=null;return;}
 const e=document.createElement('div');e.className='calendar-card';e.setAttribute('role','dialog');e.setAttribute('aria-label',i.title);e.tabIndex=-1;e.innerHTML=card(i);box.append(e);
 const a=box.getBoundingClientRect(),c=chip.getBoundingClientRect(),floor=innerHeight-(innerWidth<620?84:12),below=c.bottom+6+e.offsetHeight<=floor,above=c.top-6-e.offsetHeight>=60;
 e.style.left=Math.max(0,Math.min(c.left-a.left,a.width-e.offsetWidth))+'px';e.style.top=(below||!above?c.bottom-a.top+6:c.top-a.top-6-e.offsetHeight)+'px';
}
const close=back=>{const was=shown;shown=null;place();if(back&&was)box.querySelector(`[data-event="${was.id}"][data-on="${was.day}"]`)?.focus();};
function draw(){const next=view();if(next!==html){html=next;box.firstChild.innerHTML=next;}place();}
function mount(){
 box=document.createElement('div');box.className='calendar-box';box.append(document.createElement('div'));
 box.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.closest('.calendar-card')&&!('shut' in b.dataset)){if(b)close();return;}const d=b.dataset;
  if('shut' in d)return close(true);
  if(d.event){const same=shown?.id===d.event&&shown.day===d.on;shown=same?null:{id:d.event,day:d.on};place();const c=box.querySelector('.calendar-card');if(c){c.scrollIntoView({block:'nearest'});c.focus({preventScroll:true});}return;}
  shown=null;
  if(d.turn)from=month?week(moveMonth(add(from,7).slice(0,7),Number(d.turn))+'-01'):add(from,14*Number(d.turn));
  else if('today' in d)from=week(myToday());
  else if('span' in d){month=!month;if(!month&&add(from,7).slice(0,7)===myToday().slice(0,7))from=week(myToday());}
  else if(d.two){month=false;from=week(d.two);}
  else if(d.who)filter=filter===d.who?'all':d.who;
  draw();});
 box.addEventListener('change',e=>{if(e.target.matches('[data-filter]')){filter=e.target.value;shown=null;draw();}});
 document.addEventListener('pointerdown',e=>{if(shown&&!e.target.closest?.('.calendar-card,[data-event]'))close();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&shown)close(true);});
 addEventListener('resize',()=>{if(shown&&box.isConnected)place();});
}
export function showCalendar(element,next){ctx=next;if(!box)mount();if(box.parentElement!==element){element.replaceChildren(box);shown=null;}draw();}
