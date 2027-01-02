// Questions the whole team decides by vote. Stored with the lab's polls under one fixed id, so no new table is needed.
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {moment,away,fromKorea} from './my-time.js';
import {saw} from './seen.js';
// Options that name a logo candidate show the picture itself.
const LOGOS={};
export const logo=o=>{const file=LOGOS[o.slice(0,4)];return file?`<span class="vote-logo"><img src="./${file}" alt="${esc(o)}" width="64" height="64"><img src="./${file}" alt="" width="24" height="24"></span>`:'';};
export const TEAM_POLLS='team';
const read=()=>teamApi('lab/discussion?experiment='+TEAM_POLLS);
export const pollCard=p=>`<article class="lab-poll" data-poll="${p.id}"><header><h4>${esc(p.question)}${p.sample?'<i class="sample">예시</i>':''}</h4><span>${p.closed?'마감됨':'투표 중'} · ${p.total}명 참여</span></header><fieldset ${p.closed?'disabled':''}><legend class="sr-only">${esc(p.question)}</legend>${p.options.map((option,i)=>`<label class="vote-option ${p.myChoice===i?'chosen':''}"><input type="radio" name="vote-${p.id}" data-vote="${p.id}" value="${i}" ${p.myChoice===i?'checked':''}>${logo(option)}<span class="vote-label">${esc(option)}</span><strong>${p.counts[i]}표</strong><span class="vote-bar" aria-hidden="true" style="width:${p.total?Math.round(p.counts[i]/p.total*100):0}%"></span></label>`).join('')}</fieldset><footer><span>${p.endsAt?(away()?esc(moment(p.endsAt))+' 마감':esc(new Date(p.endsAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+' 마감 · 한국 시간'):'마감 시각 미정'}</span>${!p.closed&&p.myChoice!==null?`<button type="button" data-cancel-vote="${p.id}">내 투표 취소</button>`:''}${!p.closed&&p.canClose?`<button type="button" data-close-poll="${p.id}" data-version="${p.version}">마감하기</button>`:''}</footer></article>`;
export async function teamPolls(){return (await read()).polls;}
let box,context,draft,busy=false,seen='',timer=null;
const $=s=>box.querySelector(s);
function mount(){
 if(box)return;draft=crypto.randomUUID();box=document.createElement('div');box.className='poll-space';
 box.innerHTML='<p class="plan-help">한 사람당 한 표예요. 고르면 바로 저장되고, 마감 전에는 바꾸거나 취소할 수 있어요. 투표를 만들면 나머지 두 사람에게 알림이 가고, 마감이 있으면 끝나기 전에 아직 안 한 사람에게 한 번 더 가요.</p><details class="poll-new"><summary>＋ 새 투표 만들기</summary><form><label>정할 질문<input name="question" required maxlength="200" placeholder="예: 다음 회의는 언제가 좋을까요?"></label><label>선택지 · 한 줄에 하나씩, 2~6개<textarea name="options" rows="4" required maxlength="725"></textarea></label><label>마감 시각 · 한국 시간, 비워도 돼요<input name="endsAt" type="datetime-local"><small data-mine></small></label><button type="submit" class="primary-button">투표 만들기</button></form></details><div class="poll-list"></div>';
 $('form').addEventListener('submit',e=>{e.preventDefault();const form=e.target,v=Object.fromEntries(new FormData(form));
  write(async()=>{await teamApi('lab/poll',{id:draft,experimentId:TEAM_POLLS,question:v.question,options:v.options.split('\n').map(o=>o.trim()).filter(Boolean),endsAt:v.endsAt?v.endsAt+':00+09:00':null});draft=crypto.randomUUID();form.reset();$('.poll-new').open=false;},'투표를 만들었어요. 각자 골라주세요.');});
 box.addEventListener('input',e=>{if(e.target.name!=='endsAt')return;const [d,t]=e.target.value.split('T'),m=d&&t&&away()?fromKorea(d,t):null;$('[data-mine]').textContent=m?`내 시각으로는 ${m.date.slice(5).replace('-','/')} ${m.time}이에요.`:'';});
 box.addEventListener('change',e=>{if(e.target.matches('[data-vote]'))write(()=>teamApi('lab/vote',{pollId:e.target.dataset.vote,choice:Number(e.target.value)}),'내 투표를 저장했어요.');});
 box.addEventListener('click',e=>{const b=e.target.closest('button');if(b?.dataset.cancelVote)write(()=>teamApi('lab/vote',{pollId:b.dataset.cancelVote,choice:null}),'내 투표를 취소했어요.');if(b?.dataset.closePoll)write(()=>teamApi('lab/close',{pollId:b.dataset.closePoll,expectedVersion:Number(b.dataset.version)}),'투표를 마감했어요.');});
}
async function write(run,done){
 if(busy)return;busy=true;const controls=[...box.querySelectorAll('button,[data-vote]')];controls.forEach(c=>{c.disabled=true;});
 try{await run();context.status(done);}catch(error){context.status(error.message);}
 finally{busy=false;controls.forEach(c=>{c.disabled=false;});seen='';await load().catch(error=>context.status(error.message));}
}
async function load(){
 const data=await read();if(busy)return;const next=JSON.stringify(data.polls);if(next===seen)return;seen=next;
 $('.poll-list').innerHTML=data.polls.map(pollCard).join('')||'<p class="planning-empty">아직 투표가 없어요. 함께 정할 질문을 올려보세요.</p>';
 saw(data.polls.filter(p=>!p.closed&&!p.canClose).map(p=>p.id));jump();
}
// An address ending in a poll's id, as in a notification, opens on that poll.
let jumped='';
function jump(){const id=location.hash.split('/')[2]||'';if(!id||id===jumped)return;const card=box.querySelector(`[data-poll="${CSS.escape(id)}"]`);if(!card)return;jumped=id;card.classList.add('opened-here');card.scrollIntoView({block:'center'});}
addEventListener('hashchange',()=>{jumped='';if(box?.isConnected)jump();});
export function showPolls(element,next){
 mount();context=next;if(box.parentElement!==element){element.replaceChildren(box);context.status('');load().catch(error=>context.status(error.message));}
 timer??=setInterval(()=>{if(context.visible()&&!document.hidden&&!busy)load().catch(()=>{});},5000);
}
