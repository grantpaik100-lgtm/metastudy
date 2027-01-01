// One place to say something to a teammate: a favour, a meeting topic, a vote or an issue. It sits on top of my tasks, and behind "+" everywhere else.
import {cloud,identity} from './transport.js';
import {teamApi} from './team-api.js';
import {teamProfiles,profileEvents,escapeProfile as esc} from './profiles.js';
import {nick} from './people.js';
import {sayBelow} from './done-mark.js';
export const askEvents=new EventTarget();
const kinds={ask:['부탁','예: 이 화면 좀 봐줘'],agenda:['회의 안건','예: 과목을 하나로 줄일까?'],poll:['투표','예: 다음 회의는 언제가 좋을까?'],news:['이슈','예: 이 소식 우리 서비스에 써볼 만해요']};
const chips=(name,list,on)=>list.map(([v,t])=>`<label class="ask-chip"><input type="radio" name="${name}" value="${v}" ${v===on?'checked':''}><span>${esc(t)}</span></label>`).join('');
// The first line is the title; anything after it is the body.
export function split(text){const [first,...rest]=text.trim().split('\n'),title=first.trim();return title.length>120?{title:title.slice(0,117)+'…',body:text.trim()}:{title,body:rest.join('\n').trim()};}
export function askBox({always=false,sent=()=>{}}={}){
 const box=document.createElement('form');let id=crypto.randomUUID(),busy=false;box.className='ask-box';box.noValidate=true;box.dataset.open=String(always);
 box.innerHTML=`<textarea name="text" rows="1" maxlength="3000" aria-label="팀원에게 할 말" placeholder="팀원에게 할 말이 있나요?"></textarea><div class="ask-more"><fieldset class="ask-chips"><legend>종류</legend>${chips('ask-kind',Object.entries(kinds).map(([k,[t]])=>[k,t]),'ask')}</fieldset><div data-for="poll" class="ask-extra"><label>선택지 · 한 줄에 하나씩, 2~6개<textarea name="options" rows="3" maxlength="725"></textarea></label><label>마감 · 한국 시간, 비워도 돼요<input name="endsAt" type="datetime-local"></label></div><div data-for="news" class="ask-extra"><label>링크 · 안 넣어도 돼요<input name="link" type="url" maxlength="2000" placeholder="https://"></label></div><fieldset class="ask-chips" data-people></fieldset><p class="ask-say" role="status"></p><div class="ask-send"><button type="submit" class="primary-button">보내기</button>${always?'':'<button type="button" data-fold>접기</button>'}</div></div>`;
 const f=box.elements,area=f.text,kind=()=>f['ask-kind'].value;
 function people(){const on=f.to?.value||'all';box.querySelector('[data-people]').innerHTML='<legend>누구에게</legend>'+chips('to',[['all','모두'],...teamProfiles().filter(p=>p.userId!==identity?.id).map(p=>[p.userId,nick(p.userId,p.displayName)])],on);if(!f.to.value)box.querySelector('[name=to]').checked=true;}
 function show(){const k=kind();box.querySelectorAll('[data-for]').forEach(e=>{e.hidden=e.dataset.for!==k;});area.placeholder=box.dataset.open==='true'?kinds[k][1]:'팀원에게 할 말이 있나요?';area.rows=box.dataset.open==='true'?3:1;}
 const fold=open=>{box.dataset.open=String(open||always);show();};
 people();show();profileEvents.addEventListener('change',people);
 area.addEventListener('focus',()=>fold(true));
 box.addEventListener('change',show);
 // Enter only makes a new line. Sending is always the button.
 box.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('input'))e.preventDefault();});
 box.addEventListener('click',e=>{if(e.target.closest('[data-fold]')){document.activeElement?.blur();fold(false);}});
 box.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;const say=box.querySelector('.ask-say'),button=box.querySelector('[type=submit]'),k=kind(),text=area.value.trim(),to=f.to.value==='all'?null:[f.to.value];
  const options=f.options.value.split('\n').map(o=>o.trim()).filter(Boolean),wrong=!text?'할 말을 적어주세요.':k==='poll'&&text.length>200?'투표 질문은 200자 안으로 적어주세요.':k==='poll'&&(options.length<2||options.length>6)?'선택지를 한 줄에 하나씩 2~6개 적어주세요.':'';
  say.textContent=wrong;if(wrong)return;busy=button.disabled=true;
  try{
   if(k==='poll')await teamApi('lab/poll',{id,experimentId:'team',question:text,options,endsAt:f.endsAt.value?f.endsAt.value+':00+09:00':null,to});
   else await teamApi('posts/add',{id,kind:k,...split(text),link:k==='news'?f.link.value.trim():'',to});
   id=crypto.randomUUID();box.reset();document.activeElement?.blur();fold(false);sayBelow('✓ 보냈어요. 답은 할 일의 "보낸 것"에서 볼 수 있어요.');askEvents.dispatchEvent(new Event('sent'));sent();
  }catch(error){say.textContent=error.message;}finally{busy=button.disabled=false;}
 });
 return box;
}
// My tasks already show the box, so the round button is for every other screen.
export function startAskButton(){
 if(!cloud||document.querySelector('#ask-float'))return;
 const button=Object.assign(document.createElement('button'),{id:'ask-float',type:'button',textContent:'+',title:'팀원에게 말하기'}),dialog=Object.assign(document.createElement('dialog'),{className:'ask-dialog'});button.setAttribute('aria-label','팀원에게 말하기');dialog.setAttribute('aria-label','팀원에게 말하기');
 dialog.innerHTML='<header><h2>팀원에게 말하기</h2><button type="button" data-shut aria-label="닫기">×</button></header>';dialog.append(askBox({always:true,sent:()=>dialog.close()}));document.body.append(button,dialog);
 button.onclick=()=>{dialog.showModal();dialog.querySelector('textarea').focus();};
 dialog.addEventListener('click',e=>{if(e.target===dialog||e.target.closest('[data-shut]'))dialog.close();});
 const place=()=>{button.hidden=['','#','#today'].includes(location.hash);};addEventListener('hashchange',place);place();
}
