// What we want to raise: meeting topics with everyone's first thoughts, wishes for this workspace, and one piece of news each.
import {identity} from './transport.js';
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {koreaToday} from './planning-dates.js';
import {nameTag} from './people.js';
import {saw} from './seen.js';
import {both,fromKorea,moment} from './my-time.js';
const kinds={agenda:'회의 안건',wish:'피드백',news:'이슈'},hints={agenda:'올리면 나머지 두 사람에게 알림이 가고, 각자 미리 생각을 적을 수 있어요.',wish:'이 워크스페이스에서 불편한 점이나 바라는 점을 적어주세요. 올리면 나머지 두 사람에게 알림이 가요.',news:'팀에 알리고 싶은 AI·기술 소식을 올려요. 회의를 시작할 때 한 사람이 하나씩 소개해요.'};
const states={agenda:{open:'남음',done:'다룸'},news:{open:'남음',done:'소개함'},wish:{open:'답 기다림',seen:'받음',doing:'할게요',later:'나중에',no:'안 해요',fixed:'고쳤음'}};
// Each kind has one place of its own. The next meeting also shows its issues, from the same list.
const groups={posts:['agenda'],feedback:['wish'],issues:['news']},placeOf={agenda:'posts',wish:'feedback',news:'issues'};
let mode='posts',data={posts:[],members:[],canManage:false},box,context,draft={kind:'agenda',id:crypto.randomUUID()},busy=false,seen='',jumped='',timer=null,loading=null;
const thoughts=new Map(),$=s=>box.querySelector(s),day=d=>`${Number(d.slice(5,7))}/${Number(d.slice(8))}`;
const meetings=items=>items.filter(i=>!i.archived&&i.kind==='event'&&i.event_type==='회의'&&!['done','cancelled'].includes(i.status)&&(i.start_date||i.due_date)>=koreaToday()).sort((a,b)=>(a.start_date+(a.start_time||'99')).localeCompare(b.start_date+(b.start_time||'99')));
const when=m=>`${day(m.start_time?fromKorea(m.start_date,m.start_time).date:m.start_date)} ${m.start_time?both(m.start_date,m.start_time):'시각 미정'}`;
async function load(){return loading??=teamApi('posts/list').then(next=>{data=next;}).finally(()=>{loading=null;});}
// Topics without a meeting, or left over from an earlier one, come up at the next meeting.
function upcoming(items){
 const [next,...later]=meetings(items),ahead=new Set(later.map(m=>m.id)),here=p=>!ahead.has(p.meeting_id);if(!next)return null;
 const left=data.posts.filter(p=>p.state==='open'&&here(p)),agenda=left.filter(p=>p.kind==='agenda'),news=left.filter(p=>p.kind==='news');
 return {next,agenda,news,missing:data.members.filter(m=>!news.some(n=>n.author_id===m.id)),thinking:agenda.filter(a=>!a.thoughts.some(t=>t.user_id===identity?.id)).length};
}
function brief(items){
 const u=upcoming(items);if(!u)return '';const line=p=>`<li><a href="#todos/${placeOf[p.kind]}/${p.id}">${esc(p.title)}</a> <span>${esc(p.author)}</span></li>`;
 return `<section class="today-card next-meeting"><h2>다음 회의 <span>${esc(when(u.next))}</span></h2><p>${esc(u.next.title)}</p><h3>남은 안건 ${u.agenda.length}개</h3>${u.agenda.length?`<ul>${u.agenda.slice(0,5).map(line).join('')}</ul>`:'<p>아직 올라온 안건이 없어요.</p>'}${u.thinking?`<p class="brief-think">내 미리 생각이 비어 있는 안건이 ${u.thinking}개 있어요.</p>`:''}<h3>이슈 ${u.news.length}개</h3>${u.news.length?`<ul>${u.news.map(line).join('')}</ul>`:''}${u.missing.length?`<p>아직 안 올린 사람: ${u.missing.map(m=>esc(m.name)).join(', ')}</p>`:'<p>세 사람 모두 올렸어요.</p>'}<a href="#todos/issues">이슈 모두 보기 →</a></section>`;
}
export const loadPosts=async()=>{await load();return data.posts;};
export const myAck=()=>data.ack||{},owner=()=>data.owner||null;
// Who still has to bring an issue to the next meeting.
function turn(items){const u=upcoming(items);return u?`<p class="issue-turn">다음 회의 <b>${esc(when(u.next))}</b> · ${u.missing.length?`아직 이슈를 안 올린 사람: ${u.missing.map(m=>nameTag(m.id,m.name)).join(' ')}`:'세 사람 모두 올렸어요.'}</p>`:'';}
function card(p){
 const mine=p.author_id===identity.id,label=states[p.kind][p.state],meeting=context.items.find(i=>i.id===p.meeting_id),button=(state,text,main)=>`<button type="button" data-mark="${state}" data-post="${p.id}" class="${main?'primary-button':''}">${text}</button>`,actions=[];
 if(p.kind==='wish'){if(data.canManage){if(p.state==='open'&&!mine)actions.push('<a class="primary-button" href="#today">할 일에서 답하기</a>');else if(p.state!=='fixed')actions.push(button('fixed','고쳤어요',true));if(p.state!=='open')actions.push(button('open','되돌리기'));}}
 else actions.push(p.state==='open'?button('done',p.kind==='agenda'?'다뤘어요':'소개했어요'):button('open','다시 남김'));
 if(!mine&&p.kind!=='wish'&&!p.read.includes(identity.id))actions.unshift(`<button type="button" class="primary-button" data-read="${p.id}">읽었어요</button>`);
 if(mine)actions.push(button('removed','지우기'));
 const read=p.kind==='wish'?'':`<p class="post-read">읽은 사람 ${p.read.filter(id=>id!==p.author_id).map(id=>nameTag(id,data.members.find(m=>m.id===id)?.name||'')).join(' ')||'아직 없어요'}</p>`;
 const think=p.kind==='agenda'?`<div class="post-thoughts"><h4>미리 생각</h4>${data.members.filter(m=>m.id!==identity.id).map(m=>{const t=p.thoughts.find(x=>x.user_id===m.id);return `<p><b>${esc(m.name)}</b> ${t?esc(t.text):'<em>아직 안 적었어요.</em>'}</p>`;}).join('')}<form data-think="${p.id}"><label><b>나</b><textarea name="text" rows="2" maxlength="1000" placeholder="회의 전에 떠오른 생각을 적어주세요.">${esc(thoughts.get(p.id)??p.thoughts.find(t=>t.user_id===identity.id)?.text??'')}</textarea></label><button type="submit">생각 저장</button></form></div>`:'';
 return `<article class="post-card" data-post-id="${p.id}"><p class="post-top"><b>${kinds[p.kind]}</b><span class="post-state" data-state="${p.state}">${label}</span><span>${esc(p.author)} · ${esc(moment(p.created_at))}</span>${meeting?`<span>${esc(when(meeting))} 회의</span>`:''}</p><h3>${esc(p.title)}${p.sample?'<i class="sample">예시</i>':''}</h3>${p.body?`<p class="post-body">${esc(p.body)}</p>`:''}${p.link?`<p><a href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">링크 열기 ↗</a></p>`:''}${read}${think}<div class="post-actions">${actions.join('')}</div></article>`;
}
function list(){
 const next=JSON.stringify([data,context.items.filter(i=>i.kind==='event').map(i=>[i.id,i.version])]);if(next===seen)return;
 // Someone typing keeps their place; the list catches up when they leave the field.
 const active=document.activeElement;if(active?.closest?.('[data-think]')&&box.contains(active))return;seen=next;
 const open=p=>p.kind==='wish'?!['fixed','no'].includes(p.state):p.kind==='news'||p.state==='open',group=k=>{const l=data.posts.filter(p=>p.kind===k&&open(p));return `<section><h2>${kinds[k]} <span>${l.length}</span></h2>${l.map(card).join('')||'<p class="now-blank">아직 없어요.</p>'}</section>`;},past=data.posts.filter(p=>groups[mode].includes(p.kind)&&!open(p)),was=$('.post-past')?.open;
 $('.post-brief').innerHTML=mode==='posts'?brief(context.items):mode==='issues'?turn(context.items):'';$('.post-list').innerHTML=groups[mode].map(group).join('')+(past.length?`<details class="plan-past post-past" ${was?'open':''}><summary>끝난 것 ${past.length}개</summary>${past.map(card).join('')}</details>`:'');saw(data.posts.filter(p=>groups[mode].includes(p.kind)&&open(p)&&p.author_id!==identity.id).map(p=>p.id));jump();
}
let offered='';
function form(){
 const f=$('.post-form'),old=Object.fromEntries(new FormData(f)),k=draft.kind,options=meetings(context.items);if(!offered)delete old.meetingId;offered=options.map(when).join();
 f.innerHTML=`${groups[mode].length>1?`<fieldset><legend>무엇을 올릴까요?</legend>${groups[mode].map(v=>`<label><input type="radio" name="kind" value="${v}" ${v===k?'checked':''}> ${kinds[v]}</label>`).join('')}</fieldset>`:`<input type="hidden" name="kind" value="${k}">`}<p class="plan-help">${hints[k]}</p><label>제목<input name="title" required maxlength="120" value="${esc(old.title||'')}"></label><label>내용 · 안 적어도 돼요<textarea name="body" rows="3" maxlength="3000">${esc(old.body||'')}</textarea></label><label>링크 · 안 넣어도 돼요<input name="link" type="url" maxlength="2000" placeholder="https://" value="${esc(old.link||'')}"></label>${k==='wish'?'':`<label>어느 회의에서 다룰까요?<select name="meetingId"><option value="">다음 회의 (아직 안 정함)</option>${options.map((m,i)=>`<option value="${m.id}" ${(old.meetingId??options[0]?.id)===m.id?'selected':''}>${esc(when(m))} ${esc(m.title)}</option>`).join('')}</select></label>`}<button type="submit" class="primary-button">올리기</button>`;
}
async function write(work,done){if(busy)return;busy=true;try{await work();context.status(done);}catch(error){context.status(error.message);}finally{busy=false;}await load().catch(()=>{});document.activeElement?.closest?.('[data-think]')&&document.activeElement.blur();seen='';list();}
function mount(){
 box=document.createElement('div');box.className='post-space';box.innerHTML='<div class="post-brief"></div><details class="post-new" open><summary>＋ 이슈 올리기</summary><form class="post-form"></form></details><div class="post-list"></div>';
 box.addEventListener('change',e=>{if(e.target.name==='kind'){draft.kind=e.target.value;form();}});
 box.addEventListener('input',e=>{const f=e.target.closest('[data-think]');if(f)thoughts.set(f.dataset.think,e.target.value);});
 box.addEventListener('focusout',()=>setTimeout(()=>{if(context.visible()&&!busy)list();}));
 box.addEventListener('submit',e=>{e.preventDefault();const f=e.target;
  if(f.dataset.think)return write(async()=>{await teamApi('posts/think',{postId:f.dataset.think,text:f.elements.text.value});thoughts.delete(f.dataset.think);},'내 생각을 저장했어요.');
  const v=Object.fromEntries(new FormData(f));write(async()=>{await teamApi('posts/add',{...v,id:draft.id,meetingId:v.meetingId||null});draft={kind:draft.kind,id:crypto.randomUUID()};f.reset();for(const n of ['title','body','link'])f.elements[n].value='';form();if(mode==='issues')$('.post-new').open=false;},`${kinds[v.kind]}${v.kind==='agenda'?'을':'를'} 올렸어요. 알림을 켠 팀원에게 알려요.`);});
 box.addEventListener('click',e=>{const r=e.target.closest('[data-read]');if(r)return write(()=>teamApi('posts/reply',{postId:r.dataset.read}),'읽었다고 표시했어요.');const b=e.target.closest('[data-mark]');if(!b)return;const state=b.dataset.mark;if(state==='removed'&&!confirm('이 글을 지울까요?'))return;write(()=>teamApi('posts/mark',{postId:b.dataset.post,state}),state==='removed'?'지웠어요.':'바꿨어요.');});
}
function jump(){const id=location.hash.split('/')[2]||'';if(!id||id===jumped||!context.items.length)return;
 // Feedback used to be listed with the topics; its old address leads to its new place.
 const post=data.posts.find(p=>p.id===id);if(placeOf[post?.kind]&&!groups[mode].includes(post.kind)){location.replace(`#todos/${placeOf[post.kind]}/${id}`);return;}
 const c=box.querySelector(`[data-post-id="${CSS.escape(id)}"]`);if(!c)return;jumped=id;const d=c.closest('details');if(d)d.open=true;c.classList.add('opened-here');c.scrollIntoView({block:'start'});}
addEventListener('hashchange',()=>{jumped='';if(box?.isConnected)jump();});
export function showPosts(element,next){
 context=next;if(!box)mount();const turned=mode!==next.mode;if(turned){mode=next.mode;jumped='';draft={kind:groups[mode][0],id:crypto.randomUUID()};$('.post-new').open=mode!=='issues';$('.post-new summary').hidden=mode!=='issues';$('.post-form').replaceChildren();seen='';form();}
if(box.parentElement!==element){element.replaceChildren(box);seen='';form();}
 else if(offered!==meetings(next.items).map(when).join()&&!document.activeElement?.closest('.post-form'))form();
 list();load().then(list).catch(error=>context.status(error.message));
 timer??=setInterval(()=>{if(context.visible()&&!document.hidden&&!busy)load().then(list).catch(()=>{});},7000);
}
