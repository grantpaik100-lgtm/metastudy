// The task itself: why it matters, when it is finished, and the talk between whoever gave it and whoever does it.
import {identity} from './transport.js';
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {dateLabel,koreaToday} from './planning-dates.js';
import {taskState} from './task-state.js';
import {askAbout,aiLinked,claude,claudeWeb} from './connect-ai.js';
export {taskState};
const states={blocked:'막힘',review:'확인 요청',fix:'고치는 중'},kinds={idea:'제안',blocked:'막혔어요',answer:'답',result:'결과물',fix:'고칠 점'};
const forms={
 idea:{title:'의도에 더 맞추려면?',fields:[['body','이런 부분을 더하거나 바꿔보면 어떨까요?']],send:'제안 남기기'},
 blocked:{title:'어디에서 막혔나요?',fields:[['try','하려던 것'],['did','해본 것'],['need','필요한 것']],send:'막혔다고 알리기'},
 answer:{title:'막힌 부분에 답하기',fields:[['body','답이나 다음에 해볼 것']],send:'답 남기기'},
 result:{title:'결과물 올리기',fields:[['url','결과물 링크 (문서, 화면, PR)'],['document','링크가 없으면 결과물 내용을 붙여넣어 주세요'],['body','기준에 맞는지 어떻게 확인했나요?']],send:'확인 요청하기'},
 fix:{title:'고칠 점 남기기',fields:[['body','기준과 다른 점 한 가지']],send:'고칠 점 보내기'}};
export const stateChip=state=>state?`<span class="task-chip ${state}">${states[state]}</span>`:'';
function due(item){
 if(!item.due_date)return '마감 미정';const days=Math.round((Date.parse(item.due_date)-Date.parse(koreaToday()))/864e5),time=item.due_time?' '+item.due_time:'';
 if(item.status==='done')return item.due_date;return days<0?`${-days}일 지남`:days===0?`오늘${time}까지`:days===1?`내일${time}까지`:`${Number(item.due_date.slice(5,7))}월 ${Number(item.due_date.slice(8))}일까지 (${days}일 남음)`;
}
const late=item=>item.due_date&&item.due_date<koreaToday()&&!['done','cancelled'].includes(item.status);
export function mineView(items,notes,owner){
 const me=identity?.id,work=items.filter(i=>!i.archived&&i.kind!=='event'&&i.status!=='cancelled').sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999'));
 const mine=work.filter(i=>i.owner_id===me),given=work.filter(i=>i.created_by===me&&i.owner_id&&i.owner_id!==me&&i.status!=='done'),waiting=given.filter(i=>['blocked','review'].includes(taskState(i,notes)));
 const row=(i,who)=>`<button class="mine-card" ${['goal','task'].includes(i.kind)?'data-open-task':'data-edit-plan'}="${i.id}"><span class="mine-top"><span class="mine-due ${late(i)?'late':''}">${esc(due(i))}</span>${stateChip(taskState(i,notes))}</span><strong>${esc(i.title)}</strong>${i.why?`<span class="mine-why">${esc(i.why)}</span>`:''}${who?`<small>${esc(owner(i.owner_id))}</small>`:''}</button>`;
 const list=(title,data,who,empty)=>data.length||empty?`<section class="mine-group"><h2>${title} <span>${data.length}</span></h2>${data.map(i=>row(i,who)).join('')||`<p class="planning-empty">${empty}</p>`}</section>`:'';
 const done=mine.filter(i=>i.status==='done');
 return `<div class="mine-space">${list('내 답을 기다려요',waiting,true)}${list('내 할 일',mine.filter(i=>i.status!=='done'),false,'지금 맡은 일이 없어요.')}${list('맡긴 일',given.filter(i=>!waiting.includes(i)),true)}${done.length?`<details class="plan-past"><summary>끝낸 일 ${done.length}개</summary>${done.map(i=>row(i,false)).join('')}</details>`:''}</div>`;
}
const agenda=text=>esc(text).replace(/^\d+\. .*$/gm,'<strong>$&</strong>');
export function taskSheet(root,context){
 const dialog=document.createElement('dialog');dialog.id='task-sheet';dialog.setAttribute('aria-labelledby','task-title');dialog.innerHTML='<div class="sheet-top"></div><div class="sheet-thread"></div><form class="sheet-form" hidden></form><p class="sheet-status" role="status"></p><div class="sheet-actions"></div>';root.append(dialog);
 const $=s=>dialog.querySelector(s);let id=null,thread=[],mode=null,noteId=null,seen='';const say=m=>{$('.sheet-status').textContent=m;};
 const signature=()=>JSON.stringify([context.get(id),context.notes().filter(n=>n.item_id===id)]);
 // An event is read, not handed over: its time and the full notes, with editing one step away.
 function drawEvent(item){
  $('.sheet-top').innerHTML=`<header><div class="plan-meta"><span>${esc(item.event_type||'일정')}</span></div><button type="button" data-sheet="close" aria-label="닫기">×</button></header><h2 id="task-title">${esc(item.title)}</h2><p class="sheet-meta">${esc(dateLabel(item))}${item.owner_id?` · 담당 ${esc(context.owner(item.owner_id))}`:''}</p><section><h3>${item.event_type==='회의'?'회의 주제':'메모'}</h3><p>${item.notes?agenda(item.notes):'<em>아직 안 적었어요.</em>'}</p></section>${item.url?`<p><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">관련 링크 ↗</a></p>`:''}`;
  $('.sheet-thread').innerHTML='';$('.sheet-actions').innerHTML=`${item.event_type==='회의'?'<a class="sheet-link" href="#meetings">회의방 열기 →</a>':''}<button type="button" data-edit-plan="${id}">편집</button><button type="button" data-copy-plan="${id}">공유</button>`;$('.sheet-actions').hidden=false;seen=signature();
 }
 function draw(){
  const item=context.get(id);if(!item)return;if(item.kind==='event')return drawEvent(item);const me=identity.id,mine=item.owner_id===me,gave=item.created_by===me,state=taskState(item,context.notes()),open=!['done','cancelled'].includes(item.status);
  $('.sheet-top').innerHTML=`<header><div class="plan-meta">${stateChip(state)}<span>${{todo:'예정',doing:'진행 중',done:'완료',cancelled:'취소'}[item.status]}</span></div><button type="button" data-sheet="close" aria-label="닫기">×</button></header><h2 id="task-title">${esc(item.title)}</h2><p class="sheet-meta"><span class="${late(item)?'late':''}">${esc(due(item))}</span> · 담당 ${esc(context.owner(item.owner_id))} · 맡긴 사람 ${esc(context.owner(item.created_by))}</p><section><h3>왜 하나요?</h3><p>${item.why?esc(item.why):'<em>아직 안 적었어요. 의도가 헷갈리면 시작하기 전에 물어보세요.</em>'}</p></section><section><h3>끝의 기준</h3><p>${item.done_when?esc(item.done_when):'<em>아직 안 적었어요.</em>'}</p></section>${item.notes?`<section><h3>메모</h3><p>${esc(item.notes)}</p></section>`:''}${item.url?`<p><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">관련 링크 ↗</a></p>`:''}`;
  $('.sheet-thread').innerHTML=thread.length?`<h3>주고받은 내용</h3>${thread.map(n=>`<article class="sheet-note ${n.kind}"><small><b>${kinds[n.kind]}</b> · ${esc(n.author)}${n.channel==='mcp'?' · AI':''} · ${esc(new Date(n.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}))}</small><p>${esc(n.body)}</p>${n.url?`<a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">결과물 열기 ↗</a>`:''}${n.document?`<details><summary>결과물 내용 보기</summary><p>${esc(n.document)}</p></details>`:''}</article>`).join('')}`:'';
  const button=(action,label,primary)=>`<button type="button" data-sheet="${action}" class="${primary?'primary-button':''}">${label}</button>`,actions=[];
  if(open){
   if(state==='blocked')actions.push(button('answer',mine?'풀렸어요 · 답 남기기':'답하기',true));
   if(state==='review'&&(gave||!mine))actions.push(button('done','기준에 맞아요 · 완료',true),button('fix','고칠 점'));
   if(mine&&item.status==='todo')actions.push(button('start','시작하기',true));
   if(mine&&state!=='review')actions.push(aiLinked()?`<a class="sheet-link" href="${esc(claude(askAbout(item)))}">Claude 앱에서 하기 ↗</a><a class="sheet-link" href="${esc(claudeWeb(askAbout(item)))}" target="_blank" rel="noopener noreferrer">웹에서 하기 ↗</a>`:button('ai','내 AI와 하기'));
   if(mine&&state!=='review')actions.push(button('result','결과물 올리기',item.status==='doing'&&state!=='blocked'));
   if(mine&&state!=='blocked')actions.push(button('blocked','막혔어요'));
   actions.push(button('idea',mine?'제안하기':'의견 남기기'));
   if(gave&&state!=='review')actions.push(button('done','완료'));
  }else if(gave||!mine)actions.push(button('reopen','다시 열기'));
  $('.sheet-actions').innerHTML=actions.join('')+`<button type="button" data-edit-plan="${id}">편집</button><button type="button" data-copy-plan="${id}">공유</button>`;$('.sheet-actions').hidden=Boolean(mode);seen=signature();
 }
 function form(next){
  mode=next;noteId=crypto.randomUUID();const f=$('.sheet-form');f.hidden=!mode;f.innerHTML='';$('.sheet-actions').hidden=Boolean(mode);say('');if(!mode)return;
  f.innerHTML=`<h3>${forms[mode].title}</h3>${forms[mode].fields.map(([name,label])=>name==='url'?`<label>${label}<input name="url" type="url" maxlength="2000" placeholder="https://"></label>`:name==='document'?`<label>${label}<textarea name="document" rows="4" maxlength="60000"></textarea></label>`:`<label>${label}<textarea name="${name}" rows="${mode==='blocked'?2:4}" required maxlength="900"></textarea></label>`).join('')}<div class="plan-form-actions"><button type="button" data-sheet="cancel">취소</button><button type="submit" class="primary-button">${forms[mode].send}</button></div>`;f.querySelector('textarea,input').focus();f.scrollIntoView({block:'nearest'});
 }
 async function fetchNotes(){if(context.get(id)?.kind==='event')return;const wanted=id,data=await teamApi('planning/notes?item='+wanted);if(wanted===id){thread=data.notes;draw();}}
 async function setStatus(status){const item=context.get(id);await teamApi('planning/save',{id,expectedVersion:item.version,item:{...item,status}});await context.reload();draw();}
 dialog.addEventListener('click',async e=>{
  const b=e.target.closest('[data-sheet]');if(!b)return;const action=b.dataset.sheet;
  if(action==='close')return dialog.close();if(action==='cancel')return form(null);if(forms[action])return form(action);if(action==='ai'){dialog.close();location.hash='today';setTimeout(()=>document.querySelector('.today-ai')?.scrollIntoView({block:'center'}),300);return;}
  b.disabled=true;try{await setStatus({start:'doing',done:'done',reopen:'doing'}[action]);say(action==='done'?'완료로 바꿨어요.':'저장했어요.');}catch(error){say(error.message);}finally{b.disabled=false;}
 });
 $('.sheet-form').addEventListener('submit',async e=>{
  e.preventDefault();const b=e.submitter||$('.sheet-form [type=submit]'),v=Object.fromEntries(new FormData(e.target)),target=id;b.disabled=true;
  try{await teamApi('planning/note',{id:noteId,itemId:target,kind:mode,url:v.url||'',document:v.document||'',body:mode==='blocked'?`하려던 것: ${v.try}\n해본 것: ${v.did}\n필요한 것: ${v.need}`:v.body});if(target===id)form(null);await context.reload();if(target===id){await fetchNotes();say('남겼어요. 관련된 팀원에게 알려요.');}}
  catch(error){if(target===id)say(error.message);}finally{b.disabled=false;}
 });
 dialog.addEventListener('close',()=>{const closed=id;id=null;mode=null;context.closed(closed);});
 return {
  open(next){id=next;thread=[];form(null);draw();if(!dialog.open)dialog.showModal();dialog.scrollTop=0;fetchNotes().catch(error=>say(error.message));},
  close(){if(dialog.open)dialog.close();},
  refresh(){if(id&&context.get(id)&&seen!==signature()){draw();fetchNotes().catch(()=>{});}}
 };
}
