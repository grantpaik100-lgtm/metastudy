// My page: one list to answer and one numbered list of work. A row opens in place.
import {identity} from './transport.js';
import {escapeProfile as esc} from './profiles.js';
import {isStep,isSample} from './plan-number.js';
import {readBundle,missing,isMaterial} from './bundle.js';
import {sortWork,isOpen} from './work-order.js';
import {askRow,askForm} from './my-asks.js';
import {fileView} from './result-files.js';
import {attached} from './task-pack.js';
import {phone} from './feel.js';
const sample=i=>isSample(i)?'<i class="sample">예시</i>':'',lateChip=i=>isLate(i)?'<span class="late-chip">늦음</span>':'';
import {taskState,stateChip,dueText,isLate} from './team-tasks.js';
const soon=(a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999');
const line=(name,value)=>`<div class="now-why"><b>${name}</b>${value?`<button type="button" data-more aria-expanded="false">${esc(value)}</button>`:'<span>아직 없어요.</span>'}</div>`;
const said={idea:'제안',blocked:'막힘',answer:'답',result:'결과',fix:'고칠 점'};
// Everything that goes into the prompt, folded away because the card itself should stay short.
export function bundleView(item,pack,can){
 const b=readBundle(item.notes),row=(n,v)=>v?`<div><dt>${n}</dt><dd>${esc(v)}</dd></div>`:'';
 return `<dl>${row('배경',b.background)}${row('풀 문제',b.problem)}${row('재료',b.material)}${pack.materials.map(n=>`<div><dt>자료</dt><dd>${esc(n.body.replace(/^자료: /,''))}${n.url?` <a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">링크 열기 ↗</a>`:''}${fileView(n.file)}</dd></div>`).join('')}${pack.before.map(p=>`<div><dt>앞 단계 결과</dt><dd>${esc(p.item.title)}${p.notes.map(n=>fileView(n.file)).join('')}</dd></div>`).join('')}${row('하는 순서',b.steps)}${row('결과물 모양',b.shape)}${row('하지 말 것',b.avoid)}${row('메모',b.memo)}${pack.thread.filter(n=>!isMaterial(n)).map(n=>`<div><dt>${said[n.kind]||'메모'} · ${esc(n.author)}</dt><dd>${esc(n.body)}${n.url?` <a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">링크 열기 ↗</a>`:''}${n.document?`\n${esc(n.document)}`:''}${fileView(n.file)}</dd></div>`).join('')}</dl><p class="bundle-auto">서비스 방향과 위 단계는 자동으로 들어가요.</p><div class="bundle-tools">${can?`<button type="button" data-edit-plan="${item.id}">채우기 · 고치기</button>`:''}<button type="button" data-now="material" data-item-id="${item.id}">자료 넣기</button></div>`;
}
// The whole page: what others wait for, then my work numbered from 1. One row is open at a time.
export function nowView(context,{opened,asks,pack,news='',wait=''}){
 const {items,notes,numbers,owner,canManage,order}=context,me=identity?.id,work=sortWork(context,me),done=items.filter(i=>!i.archived&&i.kind!=='event'&&i.owner_id===me&&i.status==='done');
 const part=(title,count,body,tool='')=>`<section class="flow-part"><h2>${title} <span>${count}</span>${tool}</h2>${body}</section>`,none=t=>`<p class="now-blank">${t}</p>`,due=i=>`<span class="flow-due ${isLate(i)?'late':''}">${i.due_date?`${Number(i.due_date.slice(5,7))}/${Number(i.due_date.slice(8))}까지`:'마감 미정'}</span>${lateChip(i)}`,pinned=i=>(order.first||[]).includes(i.id);
 const card=(i,n)=>{const p=pack(i),can=!isStep(i)||canManage,gaps=missing(i,p.materials.length>0),b=(act,text,main)=>`<button type="button" class="${main?'primary-button':''}" data-now="${act}" data-item-id="${i.id}">${text}</button>`;const more=(pinned(i)?`<button type="button" data-pin="${i.id}" data-on="false">고정 풀기</button>`:n?`<button type="button" data-pin="${i.id}" data-on="true">맨 위로 올리기</button>`:'')+(i.created_by!==me&&!['blocked','review'].includes(taskState(i,notes))?b('blocked','막혔어요 · 도움 요청'):'');const doing=`<div class="now-actions">${attached(p).length?b('save','프롬프트와 파일 받기',true):b('copy','프롬프트 복사',true)}${taskState(i,notes)==='review'?'':b('result','끝냈어요 · 결과 올리기')}</div><div class="prompt-place"></div>`;return `<div class="flow-open">${line('왜',i.why)}${line('끝',i.done_when)}${gaps.length?`<p class="bundle-gap">빠진 것: ${gaps.join(', ')}${can?` <button type="button" data-edit-plan="${i.id}">채우기</button>`:''}</p>`:''}${phone()?'':doing}<details class="bundle" data-list="bundle:${i.id}"><summary>자세히</summary>${phone()?doing:''}${bundleView(i,p,can)}</details>${more?`<div class="flow-more">${more}</div>`:''}</div>`;};
 const row=(i,n)=>{const open=opened==='task:'+i.id;return `<li data-item="${i.id}" class="${open?'is-open':''}"><button type="button" class="flow-row" data-open="task:${i.id}" aria-expanded="${open}"><i>${n+1}</i>${numbers.get(i.id)?`<b class="step-no">${numbers.get(i.id)}</b>`:''}<strong>${esc(i.title)}</strong>${sample(i)}${pinned(i)?'<span class="pin-chip">먼저</span>':''}${stateChip(taskState(i,notes))}${due(i)}</button>${open?card(i,n):''}</li>`;};
 const askItem=a=>askRow(a,opened===a.id,owner)+(opened===a.id?`<div class="flow-open">${askForm(a,context)}</div>`:'')+'</li>',shown=asks.slice(0,5),rest=asks.slice(5);
 const calm=phone()&&!asks.length&&!news?'<p class="flow-calm">지금 답할 것도, 새로 온 것도 없어요.</p>':'';
 return calm+(asks.length?part('내가 답할 것',asks.length,`<ul class="flow-list">${shown.map(askItem).join('')}</ul>${rest.length?`<details class="flow-more" data-list="more-asks"><summary>${rest.length}개 더 보기</summary><ul class="flow-list">${rest.map(askItem).join('')}</ul></details>`:''}`):'')+news+part('내 할 일',work.length,work.length?`<ol class="flow-list">${work.map(row).join('')}</ol>`:none('지금 맡은 일이 없어요.'),'<button type="button" class="flow-add" data-add-kind="task">＋ 새 할 일</button>')+wait+(done.length?`<details class="flow-part flow-done" data-list="done"><summary>끝낸 일 <span>${done.length}</span></summary>${done.map(i=>`<button type="button" class="now-done" data-open-task="${i.id}">${esc(i.title)}</button>`).join('')}</details>`:'');
}
// Everyone's open work, by person.
export function teamView({items,notes,owner,numbers,members}){
 const work=items.filter(isOpen).sort(soon),row=i=>`<li data-item="${i.id}"><button type="button" data-open-task="${i.id}">${numbers.get(i.id)?`<b class="step-no">${numbers.get(i.id)}</b>`:''}<strong>${esc(i.title)}</strong>${sample(i)}${stateChip(taskState(i,notes))}${i.status==='doing'?'<span>하는 중</span>':''}<span class="${isLate(i)?'late':''}">${esc(dueText(i))}</span>${lateChip(i)}</button></li>`;
 const group=(name,data,none)=>data.length||none?`<section class="now-list"><h3>${esc(name)} <span>${data.length}</span></h3>${data.length?`<ul>${data.map(row).join('')}</ul>`:`<p class="now-blank">${none}</p>`}</section>`:'';
 return `<div class="today-tasks">${members.map(m=>group(m.name,work.filter(i=>i.owner_id===m.id),'지금 맡은 일이 없어요.')).join('')}${group('맡은 사람이 없는 일',work.filter(i=>!i.owner_id&&i.kind==='task'))}</div>`;
}
