// The task itself: why it matters, when it is finished, and the talk between whoever gave it and whoever does it.
import {copied,received} from './done-mark.js';
import {identity} from './transport.js';
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {dateLabel} from './planning-dates.js';
import {myToday,localItem,both,myZone} from './my-time.js';
import {taskState} from './task-state.js';
import {copyPrompt,COPIED,BLOCKED,SAVED} from './connect-ai.js';
import {askAbout,readBundle,isMaterial} from './bundle.js';
import {packOf,attached,savePack} from './task-pack.js';
import {bundleParts} from './project-map.js';
import {fileView,showPictures,downloadFile,uploadFile} from './result-files.js';
import {pick} from './focus.js';
export {taskState};
const states={blocked:'막힘',review:'확인 요청',fix:'고치는 중'},kinds={idea:'제안',blocked:'막혔어요',answer:'답',result:'결과물',fix:'고칠 점'};
const forms={
 idea:{title:'의도에 더 맞추려면?',fields:[['body','이런 부분을 더하거나 바꿔보면 어떨까요?']],send:'제안 남기기'},
 blocked:{title:'어디에서 막혔나요?',fields:[['try','하려던 것'],['did','해본 것'],['need','필요한 것']],send:'막혔다고 알리기'},
 answer:{title:'막힌 부분에 답하기',fields:[['body','답이나 다음에 해볼 것']],send:'답 남기기'},
 result:{title:'결과 올리기',fields:[['file','파일'],['body','한 줄 설명'],['url','링크 · 안 넣어도 돼요']],send:'올리기'},
 material:{title:'자료 넣기',fields:[['file','파일'],['body','무슨 자료인가요?'],['url','링크 · 안 넣어도 돼요']],send:'넣기'},
 fix:{title:'고칠 점 남기기',fields:[['body','기준과 다른 점 한 가지']],send:'고칠 점 보내기'}};
export const stateChip=state=>state?`<span class="task-chip ${state}">${states[state]}</span>`:'';
export const dueText=item=>due(item);
function due(item){
 if(!item.due_date)return '마감 미정';const time=item.due_time?' '+both(item.due_date,item.due_time):'';item=localItem(item);const days=Math.round((Date.parse(item.due_date)-Date.parse(myToday()))/864e5);
 if(item.status==='done')return item.due_date;return days<0?`${-days}일 지남`:days===0?`오늘${time}까지`:days===1?`내일${time}까지`:`${Number(item.due_date.slice(5,7))}월 ${Number(item.due_date.slice(8))}일까지 (${days}일 남음)`;
}
export const isLate=item=>late(item);
const late=item=>item.due_date&&localItem(item).due_date<myToday()&&!['done','cancelled'].includes(item.status);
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
 const dialog=document.createElement('dialog');dialog.id='task-sheet';dialog.setAttribute('aria-labelledby','task-title');dialog.innerHTML='<div class="sheet-top"></div><div class="sheet-thread"></div><form class="sheet-form" hidden></form><p class="sheet-status" role="status"></p><div class="prompt-place"></div><div class="sheet-actions"></div>';root.append(dialog);
 const $=s=>dialog.querySelector(s);let id=null,thread=[],mode=null,noteId=null,seen='',sentFile=null;const say=m=>{$('.sheet-status').textContent=m;};
 const signature=()=>JSON.stringify([context.get(id),context.notes().filter(n=>n.item_id===id)]);
 // An event is read, not handed over: its time and the full notes, with editing one step away.
 function drawEvent(item){
  $('.sheet-top').innerHTML=`<header><div class="plan-meta"><span>${esc(item.event_type||'일정')}</span></div><button type="button" data-sheet="close" aria-label="닫기">×</button></header><h2 id="task-title">${esc(item.title)}</h2><p class="sheet-meta">${esc(dateLabel(item))}${item.owner_id?` · 담당 ${esc(context.owner(item.owner_id))}`:''}</p><section><h3>${item.event_type==='회의'?'회의 주제':'메모'}</h3><p>${item.notes?agenda(item.notes):'<em>아직 안 적었어요.</em>'}</p></section>${item.url?`<p><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">관련 링크 ↗</a></p>`:''}`;
  $('.sheet-thread').innerHTML='';$('.sheet-actions').innerHTML=`${item.event_type==='회의'?'<a class="sheet-link" href="#meetings">회의방 열기 →</a>':''}<button type="button" data-edit-plan="${id}">편집</button><button type="button" data-copy-plan="${id}">공유</button>`;$('.sheet-actions').hidden=false;seen=signature();
 }
 const ask=()=>askAbout(context.get(id),packOf(context.get(id),{...context.plan(),notes:context.notes()}));
 function draw(){
  const item=context.get(id);if(!item)return;if(item.kind==='event')return drawEvent(item);const me=identity.id,mine=item.owner_id===me,gave=item.created_by===me,state=taskState(item,context.notes()),open=!['done','cancelled'].includes(item.status),can=context.can(item);
  $('.sheet-top').innerHTML=`<header><div class="plan-meta">${stateChip(state)}<span>${{todo:'예정',doing:'진행 중',done:'완료',cancelled:'취소'}[item.status]}</span></div><button type="button" data-sheet="close" aria-label="닫기">×</button></header><h2 id="task-title">${esc(item.title)}</h2><p class="sheet-meta"><span class="${late(item)?'late':''}">${esc(due(item))}</span> · 담당 ${esc(context.owner(item.owner_id))} · 맡긴 사람 ${esc(context.owner(item.created_by))}</p><section><h3>왜 하나요?</h3><p>${item.why?esc(item.why):'<em>아직 안 적었어요. 의도가 헷갈리면 시작하기 전에 물어보세요.</em>'}</p></section><section><h3>끝의 기준</h3><p>${item.done_when?esc(item.done_when):'<em>아직 안 적었어요.</em>'}</p></section>${readBundle(item.notes).memo?`<section><h3>메모</h3><p>${esc(readBundle(item.notes).memo)}</p></section>`:''}${bundleParts(item)}${item.url?`<p><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">관련 링크 ↗</a></p>`:''}`;
  $('.sheet-thread').innerHTML=thread.length?`<h3>주고받은 내용</h3>${thread.map(n=>`<article class="sheet-note ${n.kind}"><small><b>${isMaterial(n)?'자료':kinds[n.kind]}</b> · ${esc(n.author)}${n.channel==='mcp'?' · AI':''} · ${esc(new Date(n.created_at).toLocaleString('ko-KR',{timeZone:myZone(),month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}))}</small><p>${esc(n.body.replace(/^자료: /,''))}</p>${n.url?`<a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">결과물 열기 ↗</a>`:''}${fileView(n.file)}${n.document?`<details><summary>결과물 내용 보기</summary><p>${esc(n.document)}</p></details>`:''}</article>`).join('')}`:'';
  const button=(action,label,primary)=>`<button type="button" data-sheet="${action}" class="${primary?'primary-button':''}">${label}</button>`,actions=[];
  if(open){
   if(state==='blocked')actions.push(button('answer',mine?'풀렸어요 · 답 남기기':'답하기',true));
   if(state==='review'&&(gave||!mine))actions.push(...(can?[button('done','기준에 맞아요 · 완료',true)]:[]),button('fix','고칠 점'));
   if(mine&&state!=='review')actions.push(attached(packOf(item,{...context.plan(),notes:context.notes()})).length?button('save','프롬프트와 파일 받기',true):button('copy','프롬프트 복사',true));
   if(mine&&state!=='review')actions.push(button('result','끝냈어요 · 결과 올리기'));
   if(mine&&!gave&&state!=='blocked')actions.push(button('blocked','막혔어요 · 도움 요청'));
   actions.push(button('idea',mine?'제안하기':'의견 남기기'));
   actions.push(button('material','자료 넣기'));if((mine||context.manages())&&state!=='review'){const on=(context.plan().order.first||[]).includes(id);actions.push(button(on?'unpin':'pin',on?'고정 풀기':'맨 위로 올리기'));}
   if(gave&&can&&state!=='review')actions.push(button('done','완료'));
  }else if((gave||!mine)&&can)actions.push(button('reopen','다시 열기'));
  $('.sheet-actions').innerHTML=actions.join('')+`${can?`<button type="button" data-edit-plan="${id}">편집</button>`:''}<button type="button" data-copy-plan="${id}">공유</button>`;$('.sheet-actions').hidden=Boolean(mode);seen=signature();
 }
 function form(next){
  mode=next;noteId=crypto.randomUUID();const f=$('.sheet-form');f.hidden=!mode;f.innerHTML='';$('.sheet-actions').hidden=Boolean(mode);say('');if(!mode)return;
  f.innerHTML=`<h3>${forms[mode].title}</h3>${forms[mode].fields.map(([name,label])=>name==='file'?`<label class="file-drop"><strong>파일을 끌어다 놓거나 눌러서 고르기</strong><span data-file-name>10MB까지 하나</span><input type="file" name="file"></label>`:name==='url'?`<label>${label}<input name="url" type="url" maxlength="2000" placeholder="https://"></label>`:name==='document'?`<label>${label}<textarea name="document" rows="4" maxlength="60000"></textarea></label>`:`<label>${label}<textarea name="${name}" rows="${['blocked','result','material'].includes(mode)?2:4}" required maxlength="900"></textarea></label>`).join('')}<div class="plan-form-actions"><button type="button" data-sheet="cancel">취소</button><button type="submit" class="primary-button">${forms[mode].send}</button></div>`;f.querySelector('textarea,input').focus();f.scrollIntoView({block:'nearest'});
 }
 async function fetchNotes(){if(context.get(id)?.kind==='event')return;const wanted=id,data=await teamApi('planning/notes?item='+wanted);if(wanted===id){thread=data.notes;draw();showPictures(dialog);}}
 async function setStatus(status){const item=context.get(id);await teamApi('planning/save',{id,expectedVersion:item.version,item:{...item,status}});await context.reload();draw();}
 dialog.addEventListener('click',async e=>{
  const f=e.target.closest('[data-file]');if(f)return downloadFile(f.dataset.file).then(()=>received(f.matches('.result-picture')?null:f)).catch(error=>say(error.message));
  const b=e.target.closest('[data-sheet]');if(!b)return;const action=b.dataset.sheet;
  if(action==='close')return dialog.close();if(action==='cancel')return form(null);if(forms[action])return form(action);if(action==='copy'){const ok=await copyPrompt(ask(),$('.prompt-place'));say(ok?'':BLOCKED);if(ok)copied(b);pick(id).catch(()=>{});if(context.get(id).status==='todo')await setStatus('doing').catch(error=>say(error.message));return;}
  if(action==='save'){b.disabled=true;say('파일을 모으는 중이에요.');try{await savePack(context.get(id),packOf(context.get(id),{...context.plan(),notes:context.notes()}));received(b);pick(id).catch(()=>{});if(context.get(id).status==='todo')await setStatus('doing');say(SAVED);}catch(error){say(error.message);}finally{b.disabled=false;}return;}
  if(action==='pin'||action==='unpin'){try{await teamApi('planning/pin',{itemId:id,on:action==='pin'});await context.reload();draw();say(action==='pin'?'먼저 할 일로 올렸어요.':'원래 순서로 돌렸어요.');}catch(error){say(error.message);}return;}
  b.disabled=true;try{await setStatus({start:'doing',done:'done',reopen:'doing'}[action]);say(action==='done'?'완료로 바꿨어요.':'저장했어요.');}catch(error){say(error.message);}finally{b.disabled=false;}
 });
 $('.sheet-form').addEventListener('submit',async e=>{
  e.preventDefault();const b=e.submitter||$('.sheet-form [type=submit]'),v=Object.fromEntries(new FormData(e.target)),target=id;b.disabled=true;
  const file=v.file?.size?v.file:null;if(['result','material'].includes(mode)&&!file&&!v.url){say('파일이나 링크 중 하나는 넣어주세요.');b.disabled=false;return;}
  try{
   // A second try after a lost answer must not upload the same file again.
   if(file&&sentFile!==noteId){say('파일을 올리는 중이에요.');await uploadFile(noteId,file);sentFile=noteId;}
   await teamApi('planning/note',{id:noteId,itemId:target,kind:mode==='material'?'idea':mode,url:v.url||'',document:v.document||'',body:mode==='blocked'?`하려던 것: ${v.try}\n해본 것: ${v.did}\n필요한 것: ${v.need}`:mode==='material'?'자료: '+v.body:v.body});const item=context.get(target),mine=item.owner_id===identity.id,mode0=mode;
   if(target===id)form(null);await context.reload();
   // My own work, given by me, needs nobody else's check. Everything else waits for the one who gave it.
   const alone=mine&&(item.created_by===identity.id||context.manages());
   if(mode0==='result'&&mine&&target===id&&(alone||item.status==='todo'))await setStatus(alone?'done':'doing');
   if(target===id){await fetchNotes();say(mode0==='material'?'자료를 넣었어요. 프롬프트에 함께 들어가요.':mode0!=='result'?'남겼어요. 관련된 팀원에게 알려요.':alone?'올렸어요. 끝난 일로 옮겼어요.':'올렸어요. 확인을 부탁하는 알림을 보내요.');}}
  catch(error){if(target===id)say(error.message);}finally{b.disabled=false;}
 });
 const named=()=>{const f=$('[name=file]').files[0];$('[data-file-name]').textContent=f?f.name:'10MB까지 하나';if(sentFile===noteId){noteId=crypto.randomUUID();}};
 dialog.addEventListener('change',e=>{if(e.target.name==='file')named();});
 for(const type of ['dragover','dragleave','drop'])dialog.addEventListener(type,e=>{const drop=e.target.closest?.('.file-drop');if(type!=='dragleave')e.preventDefault();if(!drop)return;drop.classList.toggle('over',type==='dragover');if(type==='drop'&&e.dataTransfer.files.length){const one=new DataTransfer();one.items.add(e.dataTransfer.files[0]);$('[name=file]').files=one.files;named();}});
 dialog.addEventListener('close',()=>{const closed=id;id=null;mode=null;context.closed(closed);});
 return {
  open(next,start=null){id=next;thread=[];form(null);draw();if(!dialog.open)dialog.showModal();dialog.scrollTop=0;if(start)form(start);fetchNotes().catch(error=>say(error.message));},
  close(){if(dialog.open)dialog.close();},
  refresh(){if(id&&context.get(id)&&seen!==signature()){draw();fetchNotes().catch(()=>{});}}
 };
}
