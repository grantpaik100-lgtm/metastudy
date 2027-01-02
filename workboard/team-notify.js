// Send a phone notification to teammates now, or schedule it. Times are Asia/Seoul.
import {identity} from './transport.js';
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {koreaToday} from './planning-dates.js';
import {moment,away,fromKorea} from './my-time.js';
import {split,askEvents} from './ask-box.js';
import {pushState,pushCard,pushAction} from './push-client.js';
let root,context,members=[],items=[],push='',loaded=false,id=crypto.randomUUID(),timer=null;
let draft={answer:false,message:'',to:null,when:'now',date:'',time:''};
const when=v=>away()?moment(v):new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false});
const name=v=>members.find(m=>m.id===v)?.name||'이전 팀원';
export function showNotify(element,options){
 context=options;if(root!==element){root=element;root.addEventListener('submit',submit);root.addEventListener('input',input);root.addEventListener('click',click);}
 draw();refresh().catch(e=>context.status(e.message));pushState().then(s=>{push=s;draw();}).catch(()=>{});
 timer??=setInterval(()=>{if(context.visible()&&!document.hidden)refresh().catch(()=>{});},30000);
}
async function refresh(){const data=await teamApi('notify/list'),changed=JSON.stringify([data.members,data.items])!==JSON.stringify([members,items])||!loaded;members=data.members;items=data.items;loaded=true;draft.to??=new Set(members.map(m=>m.id));if(changed)draw();}
function outcome(item){
 if(item.status==='pending')return `${when(item.send_at)} 예약`;if(item.status==='cancelled')return '예약 취소';if(item.status==='missed')return '제때 보내지 못했어요';
 const by=s=>Object.entries(item.result||{}).filter(([,v])=>v===s).map(([k])=>name(k)),none=by('no_device'),failed=by('failed'),sent=by('sent');
 return [`${when(item.sent_at||item.send_at)} 보냄`,sent.length?`${sent.join(', ')}에게 전달`:'',none.length?`${none.join(', ')}은(는) 알림을 안 켰어요`:'',failed.length?`${failed.join(', ')}에게는 전달 실패`:''].filter(Boolean).join(' · ');
}
const mineLine=()=>{if(!away()||!draft.date||!draft.time)return '';const m=fromKorea(draft.date,draft.time);return ` 내 시각으로는 ${m.date.slice(5).replace('-','/')} ${m.time}이에요.`;};
function draw(){
 if(!root||!context.visible())return;const old=root.querySelector('#notify-message'),focused=old&&document.activeElement===old?[old.selectionStart,old.selectionEnd]:null;
 root.innerHTML=`<div class="time-space notify-space">${pushCard(push)}<form id="notify-form" class="notify-form"><h2>팀원에게 알림 보내기</h2><label>내용<textarea id="notify-message" name="message" rows="3" maxlength="200" required placeholder="예: 6시 30분에 회의 시작해요">${esc(draft.message)}</textarea></label><fieldset><legend>받는 사람</legend>${members.map(m=>`<label><input type="checkbox" name="to" value="${m.id}" ${draft.to?.has(m.id)?'checked':''}> ${esc(m.name)}${m.id===identity.id?' (나)':''}${m.notificationsOn?'':' <small>알림 안 켬</small>'}</label>`).join('')}</fieldset><fieldset><legend>보낼 때</legend><label><input type="radio" name="when" value="now" ${draft.when==='now'?'checked':''}> 지금 바로</label><label><input type="radio" name="when" value="later" ${draft.when==='later'?'checked':''}> 시간 예약</label></fieldset><label ${draft.when==='later'?'hidden':''}><input type="checkbox" name="answer" ${draft.answer?'checked':''}> 답이 필요해요 <small>받은 사람의 할 일에 답 칸이 생기고, 답은 내 할 일의 ‘답이 온 것’에 모여요.</small></label><div class="notify-when" ${draft.when==='later'?'':'hidden'}><label>날짜<input type="date" name="date" min="${koreaToday()}" value="${esc(draft.date)}"></label><label>시각<input type="time" name="time" step="300" value="${esc(draft.time)}"></label><p class="plan-help">한국 시간이에요. 5분마다 확인해서 최대 5분 늦을 수 있어요.<b data-mine>${mineLine()}</b></p></div><button type="submit" class="primary-button" ${loaded?'':'disabled'}>${draft.when==='later'?'예약하기':'지금 보내기'}</button></form><section class="notify-list"><h2>보낸 알림과 예약</h2>${items.map(i=>`<article data-status="${i.status}"><p>${esc(i.body)}</p><small>${esc(i.author)}${i.channel==='mcp'?' · AI':''} · ${esc(outcome(i))}</small>${i.status==='pending'&&i.author_id===identity.id?`<button data-notify-cancel="${i.id}">예약 취소</button>`:''}</article>`).join('')||`<p class="planning-empty">${loaded?'아직 보낸 알림이 없어요.':'불러오는 중이에요.'}</p>`}</section></div>`;
 if(focused){const next=root.querySelector('#notify-message');next.focus();next.setSelectionRange(...focused);}
}
function input(e){
 const form=e.target.closest('#notify-form');if(!form)return;const data=new FormData(form),mode=draft.when;
 draft={answer:data.has('answer'),message:data.get('message'),to:new Set(data.getAll('to')),when:data.get('when'),date:data.get('date')||'',time:data.get('time')||''};
 const line=form.querySelector('[data-mine]');if(line)line.textContent=mineLine();
 if(mode!==draft.when){if(draft.when==='later')draft.date||=koreaToday();draw();}
}
async function submit(e){
 if(e.target.id!=='notify-form')return;e.preventDefault();const button=e.submitter||root.querySelector('#notify-form [type=submit]'),later=draft.when==='later';
 if(!draft.to?.size)return context.status('받는 사람을 골라주세요.');if(later&&(!draft.date||!draft.time))return context.status('보낼 날짜와 시각을 정해주세요.');
 button.disabled=true;
 try{
  // Something that needs an answer is a favour: it already has a place to answer and a place to see who did.
  if(draft.answer&&!later){
   const to=[...draft.to].filter(v=>v!==identity.id);if(!to.length)return context.status('나 말고 받는 사람을 골라주세요.');
   await teamApi('posts/add',{id,kind:'ask',...split(draft.message),link:'',to});id=crypto.randomUUID();draft={...draft,answer:false,message:''};askEvents.dispatchEvent(new Event('sent'));context.status('보냈어요. 답이 오면 내 할 일의 ‘답이 온 것’과 알림 로그에서 볼 수 있어요.');draw();return;
  }
  // The same id is kept until the server answers, so a retry never sends twice.
  const result=await teamApi('notify/send',{id,message:draft.message,recipientIds:[...draft.to],sendAt:later?`${draft.date}T${draft.time}:00+09:00`:null});
  const sent=Object.values(result.result||{}).filter(v=>v==='sent').length;id=crypto.randomUUID();draft={...draft,message:'',when:'now',date:'',time:''};
  context.status(later?`${when(result.sendAt)}에 보내도록 예약했어요.`:sent?`${sent}명에게 보냈어요.`:'받은 사람이 없어요. 알림을 켠 팀원이 있는지 확인해주세요.');draw();await refresh();
 }catch(error){context.status(error.message);if(/ID/.test(error.message))id=crypto.randomUUID();}finally{button.disabled=false;}
}
async function click(e){
 const b=e.target.closest('button');if(!b||!root.querySelector('.notify-space'))return;
 try{
  if(b.dataset.notifyCancel){b.disabled=true;await teamApi('notify/cancel',{id:b.dataset.notifyCancel});context.status('예약을 취소했어요.');await refresh();}
  if(b.dataset.push){b.disabled=true;const message=await pushAction(b.dataset.push);if(message)context.status(message);push=await pushState();draw();await refresh();}
 }catch(error){context.status(error.message);}finally{b.disabled=false;}
}
