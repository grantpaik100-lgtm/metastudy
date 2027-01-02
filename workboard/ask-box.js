// One place to say something to a teammate: a favour, a meeting topic, a vote or an issue. It opens from "+" in the chat window.
import {identity} from './transport.js';
import {teamApi} from './team-api.js';
import {teamProfiles,profileEvents,escapeProfile as esc} from './profiles.js';
import {nick} from './people.js';
import {koreaToday} from './planning-dates.js';
export const askEvents=new EventTarget();
const kinds={ask:['부탁','예: 이 화면 좀 봐줘','해줬으면 하는 일'],agenda:['회의 안건','예: 과목을 하나로 줄일까?','회의에서 이야기할 것'],poll:['투표','예: 다음 회의는 언제가 좋을까?','함께 골라서 정할 것'],news:['이슈','예: 이 소식 우리 서비스에 써볼 만해요','팀에 알려 줄 소식'],time:['회의 시간','안 적어도 돼요. 예: 1월 첫 회의','되는 시간을 날짜별로 묻기']};
export const dayLabel=d=>`${Number(d.slice(5,7))}/${Number(d.slice(8))} ${'일월화수목금토'[new Date(d).getUTCDay()]}`;
const soon=()=>Array.from({length:14},(_,i)=>new Date(Date.parse(koreaToday())+i*864e5).toISOString().slice(0,10));
const chips=(name,list,on)=>list.map(([v,t,note])=>`<label class="ask-chip"><input type="radio" name="${name}" value="${v}" ${v===on?'checked':''}><span>${esc(t)}${note?`<small>${esc(note)}</small>`:''}</span></label>`).join('');
// The first line is the title; anything after it is the body.
export function split(text){const [first,...rest]=text.trim().split('\n'),title=first.trim();return title.length>120?{title:title.slice(0,117)+'…',body:text.trim()}:{title,body:rest.join('\n').trim()};}
export function askBox({sent=()=>{},cancel=()=>{},only=''}={}){
 const box=document.createElement('form');let id=crypto.randomUUID(),busy=false;box.className='ask-box';box.noValidate=true;
 box.innerHTML=`<div class="ask-more"><fieldset class="ask-chips ask-kinds" ${only?'hidden':''}><legend>무엇을 요청할까요?</legend>${chips('ask-kind',Object.entries(kinds).map(([k,[t,,note]])=>[k,t,note]),only||'ask')}</fieldset><textarea name="text" rows="2" maxlength="3000" aria-label="팀원에게 할 말"></textarea><div data-for="poll" class="ask-extra"><label>선택지 · 한 줄에 하나씩, 2~6개<textarea name="options" rows="3" maxlength="725"></textarea></label><label>마감 · 한국 시간, 비워도 돼요<input name="endsAt" type="datetime-local"></label></div><div data-for="news" class="ask-extra"><label>링크 · 안 넣어도 돼요<input name="link" type="url" maxlength="2000" placeholder="https://"></label></div><div data-for="time" class="ask-extra"><fieldset class="ask-chips ask-days"><legend>어느 날짜를 물어볼까요? · 한국 날짜, 7개까지</legend>${soon().map(d=>`<label class="ask-chip"><input type="checkbox" name="dates" value="${d}"><span>${dayLabel(d)}</span></label>`).join('')}</fieldset></div><fieldset class="ask-chips" data-people></fieldset><p class="ask-say" role="status"></p><div class="ask-send"><button type="submit" class="primary-button">보내기</button><button type="button" data-fold>취소</button></div></div>`;
 const f=box.elements,area=f.text,kind=()=>f['ask-kind'].value;
 function people(){const on=f.to?.value||'all';box.querySelector('[data-people]').innerHTML='<legend>누구에게</legend>'+chips('to',[['all','모두'],...teamProfiles().filter(p=>p.userId!==identity?.id).map(p=>[p.userId,nick(p.userId,p.displayName)])],on);if(!f.to.value)box.querySelector('[name=to]').checked=true;}
 function show(){const k=kind();box.querySelectorAll('[data-for]').forEach(e=>{e.hidden=e.dataset.for!==k;});box.querySelector('[data-people]').hidden=k==='time';area.placeholder=kinds[k][1];}
 people();show();profileEvents.addEventListener('change',people);
 box.addEventListener('change',show);
 // Enter only makes a new line. Sending is always the button.
 box.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('input'))e.preventDefault();});
 box.addEventListener('click',e=>{if(e.target.closest('[data-fold]'))cancel();});
 box.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;const say=box.querySelector('.ask-say'),button=box.querySelector('[type=submit]'),k=kind(),text=area.value.trim(),to=f.to.value==='all'?null:[f.to.value];
  const options=f.options.value.split('\n').map(o=>o.trim()).filter(Boolean),dates=[...box.querySelectorAll('[name=dates]:checked')].map(i=>i.value),wrong=k==='time'?dates.length<1||dates.length>7?'날짜를 1~7개 골라주세요.':text.length>120?'제목은 120자 안으로 적어주세요.':'':!text?'할 말을 적어주세요.':k==='poll'&&text.length>200?'투표 질문은 200자 안으로 적어주세요.':k==='poll'&&(options.length<2||options.length>6)?'선택지를 한 줄에 하나씩 2~6개 적어주세요.':'';
  say.textContent=wrong;if(wrong)return;busy=button.disabled=true;
  try{
   if(k==='poll')await teamApi('lab/poll',{id,experimentId:'team',question:text,options,endsAt:f.endsAt.value?f.endsAt.value+':00+09:00':null,to});
   else if(k==='time')await teamApi('posts/add',{id,kind:k,title:text,dates});
   else await teamApi('posts/add',{id,kind:k,...split(text),link:k==='news'?f.link.value.trim():'',to});
   const made=id;id=crypto.randomUUID();box.reset();show();askEvents.dispatchEvent(new Event('sent'));sent(made);
  }catch(error){say.textContent=error.message;}finally{busy=button.disabled=false;}
 });
 return box;
}
