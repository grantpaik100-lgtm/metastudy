// Settings that belong to one person: colour, time zone and repeating reminders. Saved on the server, so they follow to every device.
import {cloud} from './transport.js';
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {deviceZone,setZone,wall,myZone,HOME} from './my-time.js';
export const settingsEvents=new EventTarget();
const themes=[['purple','보라'],['blue','파랑'],['green','초록'],['pink','분홍'],['orange','주황'],['gray','회색'],['rainbow','무지개']],names='일월화수목금토',everyday=[0,1,2,3,4,5,6],weekdays=[1,2,3,4,5];
const zones=()=>[['auto',`이 기기에 맞춤 (${zoneName(deviceZone())})`],[HOME,'한국'],['Europe/Helsinki','핀란드']];
const zoneName=z=>({[HOME]:'한국','Europe/Helsinki':'핀란드'})[z]||z.split('/').pop().replaceAll('_',' ');
let prefs={theme:'purple',tz:'auto',zone:HOME,reminders:[]},card=null,editing=null,busy=false;
// The last colour is remembered here only so the page does not flash purple first.
function paint(theme){document.documentElement.dataset.theme=theme;try{localStorage.setItem('workboard-theme',theme);}catch{}}
function use(next){prefs=next;paint(prefs.theme);const before=myZone();setZone(prefs.tz==='auto'?deviceZone():prefs.tz);if(before!==myZone())settingsEvents.dispatchEvent(new Event('zone'));draw();}
async function save(change){use(await teamApi('prefs',change));}
async function load(){use(await teamApi('prefs'));if(prefs.tz==='auto'&&prefs.zone!==deviceZone())await save({zone:deviceZone()});}
if(cloud){load().catch(()=>{});addEventListener('focus',()=>{if(prefs.tz==='auto'&&prefs.zone!==deviceZone())load().catch(()=>{});});}
const repeat=d=>d.length===7?'매일':String(d)===String(weekdays)?'평일':d.map(n=>names[n]).join('·');
const kindOf=d=>d.length===7?'day':String(d)===String(weekdays)?'week':'pick';
function form(){
 if(!editing)return '<button type="button" data-remind="new">＋ 반복 알림 만들기</button>';const kind=editing.kind;
 return `<form class="remind-form"><label>알림 문구<input name="text" required maxlength="100" value="${esc(editing.text)}" placeholder="예: 영어 20분"></label><label>시각<input name="time" type="time" required value="${editing.time}"></label><fieldset><legend>언제 반복할까요?</legend>${[['day','매일'],['week','평일'],['pick','요일 고르기']].map(([v,t])=>`<label><input type="radio" name="kind" value="${v}" ${kind===v?'checked':''}> ${t}</label>`).join('')}</fieldset>${kind==='pick'?`<fieldset><legend>요일</legend>${[1,2,3,4,5,6,0].map(d=>`<label><input type="checkbox" name="days" value="${d}" ${editing.days.includes(d)?'checked':''}> ${names[d]}</label>`).join('')}</fieldset>`:''}<div class="plan-form-actions"><button type="button" data-remind="cancel">취소</button><button type="submit" class="primary-button">저장하기</button></div></form>`;
}
function draw(){
 if(!card)return;const now=wall(Date.now()),korea=wall(Date.now(),HOME);
 card.querySelector('.settings-body').innerHTML=`<h2>내 화면 색</h2><p>나한테만 이 색으로 보여요. 다른 기기에서도 그대로예요.</p><div class="theme-list" role="group" aria-label="내 화면 색">${themes.map(([v,t])=>`<button type="button" data-theme-pick="${v}" aria-pressed="${prefs.theme===v}"><i data-swatch="${v}"></i>${t}</button>`).join('')}</div>
 <h2>내 시간대</h2><p>지금 내 시각은 <b>${now.time}</b>${now.time===korea.time&&now.date===korea.date?'':`, 한국은 <b>${korea.time}</b>`}이에요. 회의와 일정은 내 시각과 한국 시각을 함께 보여줘요.</p><select name="tz" aria-label="내 시간대">${zones().map(([v,t])=>`<option value="${esc(v)}" ${prefs.tz===v?'selected':''}>${esc(t)}</option>`).join('')}</select>
 <h2>나한테 오는 반복 알림</h2><p>내가 있는 곳 시각에 하루 한 번 와요. 5분마다 확인해서 조금 늦을 수 있어요. 받으려면 이 화면 아래에서 폰 알림을 켜두세요.</p><ul class="remind-list">${prefs.reminders.map(r=>`<li data-on="${r.on}"><label><input type="checkbox" data-remind-on="${esc(r.id)}" ${r.on?'checked':''} aria-label="${esc(r.text)} 켜기"></label><button type="button" data-remind-edit="${esc(r.id)}"><strong>${esc(r.text)}</strong><span>${repeat(r.days)} ${r.time}${r.on?'':' · 꺼짐'}</span></button><button type="button" data-remind-delete="${esc(r.id)}" aria-label="${esc(r.text)} 지우기">지우기</button></li>`).join('')}</ul>${form()}`;
}
const say=t=>{card.querySelector('[role=status]').textContent=t;};
async function run(work,done){if(busy)return;busy=true;try{await work();say(done);}catch(error){say(error.message);draw();}finally{busy=false;}}
const read=f=>{const v=new FormData(f);return {...editing,text:v.get('text'),time:v.get('time'),kind:v.get('kind'),days:v.get('kind')==='day'?everyday:v.get('kind')==='week'?weekdays:v.has('days')?v.getAll('days').map(Number):editing.days};};
export function settingsCard(element){
 card=element;card.innerHTML='<div class="settings-body"></div><p role="status"></p>';draw();
 card.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;const d=b.dataset;
  if(d.themePick)run(()=>save({theme:d.themePick}),'색을 바꿨어요.');
  else if(d.remind==='new'){editing={id:crypto.randomUUID(),text:'',time:'09:00',days:everyday,kind:'day',on:true};draw();card.querySelector('.remind-form input').focus();}
  else if(d.remind==='cancel'){editing=null;draw();}
  else if(d.remindEdit){const r=prefs.reminders.find(x=>x.id===d.remindEdit);editing={...r,kind:kindOf(r.days)};draw();card.querySelector('.remind-form').scrollIntoView({block:'nearest'});}
  else if(d.remindDelete&&confirm('이 반복 알림을 지울까요?'))run(()=>save({reminders:prefs.reminders.filter(r=>r.id!==d.remindDelete)}),'지웠어요.');
 });
 card.addEventListener('change',e=>{
  if(e.target.name==='tz')run(()=>save({tz:e.target.value,...(e.target.value==='auto'?{zone:deviceZone()}:{})}),'시간대를 바꿨어요.');
  else if(e.target.dataset.remindOn)run(()=>save({reminders:prefs.reminders.map(r=>r.id===e.target.dataset.remindOn?{...r,on:e.target.checked}:r)}),e.target.checked?'켰어요.':'껐어요.');
  else if(e.target.name==='kind'){editing=read(e.target.form);if(editing.kind==='pick'&&editing.days.length===7)editing.days=[];draw();}
 });
 card.addEventListener('submit',e=>{e.preventDefault();editing=read(e.target);const v=new FormData(e.target);if(editing.kind==='pick')editing.days=v.getAll('days').map(Number);
  if(!editing.days.length)return say('요일을 하나 이상 골라주세요.');const {kind,...item}=editing;
  run(async()=>{const known=prefs.reminders.some(r=>r.id===item.id);await save({reminders:known?prefs.reminders.map(r=>r.id===item.id?item:r):[...prefs.reminders,item]});editing=null;draw();},'반복 알림을 저장했어요.');});
}
