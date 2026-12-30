// The first screen: my work, today's schedule and the daily two lines. The parts update separately so a half-written line survives.
import {mineView} from './team-tasks.js';
import {escapeProfile as esc,teamProfiles} from './profiles.js';
import {checkinsToday,postCheckin} from './meetings.js';
import {koreaToday,onDate} from './planning-dates.js';
import {aiCard,refreshAi} from './connect-ai.js';
import {phoneCard,refreshPhone} from './phone-setup.js';
const box=document.createElement('div');box.className='today-space';
box.innerHTML='<div class="today-tasks"></div><aside class="today-side"><section class="today-card today-setup"><div class="today-phone"></div><div class="today-ai"></div></section><section class="today-card"><h2>오늘 일정</h2><div class="today-events"></div></section><section class="today-card"><h2>매일 두 줄</h2><p class="today-people"></p><form class="today-lines"><label>오늘 한 것<input name="done" maxlength="500" required></label><label>막힌 것<input name="blocked" maxlength="500" placeholder="없으면 비워두세요"></label><button type="submit" class="primary-button">남기기</button><p role="status"></p></form><a href="#chat/체크인">지난 두 줄 보기 →</a></section></aside>';
const $=s=>box.querySelector(s),put=(s,html)=>{const e=$(s);if(e.dataset.html!==html){e.dataset.html=html;e.innerHTML=html;}};
const day=d=>new Date(d+'T00:00:00Z').toLocaleDateString('ko-KR',{timeZone:'UTC',month:'long',day:'numeric',weekday:'short'});
export const todayTitle=()=>new Date(koreaToday()+'T00:00:00Z').toLocaleDateString('ko-KR',{timeZone:'UTC',month:'long',day:'numeric',weekday:'long'});
let timer=null;aiCard($('.today-ai'));phoneCard($('.today-phone'));
const live=()=>{people().catch(()=>{});refreshAi($('.today-ai')).catch(()=>{});};
async function people(){
 const posted=await checkinsToday(),me=teamProfiles();
 put('.today-people',me.map(p=>`<span data-done="${posted.has(p.userId)}">${esc(p.displayName)} ${posted.has(p.userId)?'남김':'아직'}</span>`).join(''));
}
export function showToday(element,{items,notes,owner,visible}){
 if(box.parentElement!==element)element.replaceChildren(box);
 put('.today-tasks',mineView(items,notes,owner));
 const today=koreaToday(),events=items.filter(i=>i.kind==='event'&&!i.archived&&i.status!=='cancelled'),now=events.filter(i=>onDate(i,today)).sort((a,b)=>(a.start_time||'99').localeCompare(b.start_time||'99')),next=events.filter(i=>(i.start_date||i.due_date)>today).sort((a,b)=>(a.start_date||a.due_date).localeCompare(b.start_date||b.due_date)).slice(0,3);
 const row=(i,when)=>`<button data-open-task="${i.id}"><span>${esc(when)}</span><strong>${esc(i.title)}</strong></button>`;
 put('.today-events',(now.map(i=>row(i,i.start_time||'시각 미정')).join('')||'<p>오늘은 일정이 없어요.</p>')+(now.some(i=>i.event_type==='회의')?'<a class="today-join" href="#meetings">회의방 열기 →</a>':'')+(next.length?`<h3>다가오는 일정</h3>${next.map(i=>row(i,day(i.start_date||i.due_date))).join('')}`:''));
 if(!timer){live();refreshPhone().catch(()=>{});timer=setInterval(()=>{if(visible()&&!document.hidden)live();},30000);}else people().catch(()=>{});
}
$('form').addEventListener('submit',async e=>{
 e.preventDefault();const form=e.target,button=$('[type=submit]'),say=$('.today-lines [role=status]'),v=new FormData(form);button.disabled=true;
 try{await postCheckin(v.get('done'),v.get('blocked'));form.reset();say.textContent='오늘 두 줄을 남겼어요.';await people();}catch(error){say.textContent=error.message;}finally{button.disabled=false;}
});
