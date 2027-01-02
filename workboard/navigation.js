// Seven places instead of thirteen menus. Every old address keeps working; this only decides where it is listed.
import {choose,move,phone} from './feel.js';
const icon=d=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const planes=[['idea','기획'],['ux','UI/UX'],['mcp','MCP'],['backend','백엔드']];
export const sections=[
 {label:'할 일',href:'today',icon:icon('<path d="m4 6 1.5 1.5L8 5M4 12.5 5.5 14 8 11.5M4 19l1.5 1.5L8 18M12 6.5h8M12 13h8M12 19.5h8"/>'),subs:[['today','내 할 일 · 알림'],['todos/tasks','모두의 할 일'],['todos/archive','보관함']]},
 {label:'목표·페이즈',short:'페이즈',href:'todos/goals',icon:icon('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>'),subs:[['todos/goals','목표·페이즈']]},
 {label:'달력',href:'todos/calendar',icon:icon('<path d="M4 6h16v14H4zM4 10.5h16M8 3.5V8M16 3.5V8M8 14h2M14 14h2M8 17h2"/>'),subs:[['todos/calendar','달력'],['todos/startup','창업 일정']]},
 {label:'회의·대화',short:'회의',href:'meetings',icon:icon('<path d="M4 5h16v11H9l-5 4z"/>'),subs:[['meetings','회의방 · 기록'],['todos/posts','회의 안건'],['todos/vote','투표'],['todos/time','회의 시간 정하기'],['chat/일반','채팅'],['todos/notify','알림 보내기'],['todos/log','알림 로그']]},
 {label:'이슈',href:'todos/issues',icon:icon('<path d="M5 4h11v16H7a2 2 0 0 1-2-2zM16 9h3v9a2 2 0 0 1-2 2M8 8h5M8 12h5M8 16h3"/>'),subs:[['todos/issues','이슈']]},
 {label:'만들기',href:'make',icon:icon('<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>'),subs:[['make','소개'],['lab','실험실'],['wireframe','와이어프레임'],['flow','흐름도'],['prototype','목업'],['spatial','관계 지도']]},
 {label:'피드백',href:'todos/feedback',icon:icon('<path d="m4 20 1-4.5L15.5 5 19 8.5 8.5 19zM13 7.5l3.5 3.5M13 20h7"/>'),subs:[['todos/feedback','피드백']]}];
export function locate(hash){
 let path=hash.replace(/^#/,'')||'today';try{path=decodeURIComponent(path);}catch{}
 if(path==='home')path='make';const [route,rest='']=path.split('/');let sub=path;
 if(route==='todos')sub='todos/'+(['goals','setup','calendar','startup','archive','time','vote','notify','log','posts','feedback','issues'].includes(rest)?rest:'tasks');
 if(route==='chat')sub='chat/일반';
 if(route==='meetings'||planes.some(([k])=>k===route)||route==='spatial')sub=route;
 const plane=route==='spatial'||planes.some(([k])=>k===route),section=sections.find(s=>s.subs.some(([k])=>k===sub))||sections.find(s=>s.href===(plane?'make':'today'));
 return {section,sub,subs:plane?[...section.subs,...planes]:section.subs};
}
// How many answers have come in that are not put away yet; shown beside 할 일.
let count=0;
const tell=()=>{const a=document.querySelector('.nav-item[href="#today"]');if(!a)return;a.dataset.count=count||'';a.setAttribute('aria-label',count?`할 일, 새 답 ${count}개`:'할 일');};
export function setCount(n){count=n;tell();}
// A phone is for seeing what came in and answering it: four places in one oval at the bottom, the chat in its own round button beside it.
const SMALL=['today','todos/calendar','todos/goals'],chatIcon=icon('<path d="M4 5h16v11H10l-5 4v-4H4zM8 9.3h8M8 12.3h5"/>'),moreIcon=icon('<path d="M4 7h16M4 12h16M4 17h16"/>');
let unread='';const tellChat=()=>{const b=document.querySelector('.nav-chat');if(!b)return;b.dataset.count=unread;b.setAttribute('aria-label',unread?`채팅, 안 읽은 글 ${unread}개`:'채팅');};
export function setUnread(n){unread=n||'';tellChat();}
async function press(e){
 // The menu stays under the open chat. Pressing the place we are already at only puts the chat away.
 const at=e.target.closest('a.nav-item');if(at&&phone()&&document.documentElement.classList.contains('chat-open')&&at.classList.contains('active')){e.preventDefault();document.querySelector('#chat-float')?.click();return;}
 if(e.target.closest('.nav-chat'))document.querySelector('#chat-float')?.click();
 else if(e.target.closest('.nav-more')){const to=await choose('어디로 갈까요?',sections.filter(s=>!SMALL.includes(s.href)).map(s=>[s.href,s.label]));if(to)location.hash=to;}
}
export function drawNavigation(nav,subnav,hash){
 const {section,sub,subs}=locate(hash);
 const html=sections.map(s=>`<a href="#${s.href}" class="nav-item ${s===section?'active':''} ${SMALL.includes(s.href)?'':'in-more'}" ${s===section?'aria-current="page"':''} title="${s.label}" aria-label="${s.label}"><span class="nav-icon">${s.icon}</span><span ${s.short?`data-short="${s.short}"`:''}>${s.label}</span></a>`).join('')+`<button type="button" class="nav-item nav-chat"><span class="nav-icon">${chatIcon}</span><span>채팅</span></button><button type="button" class="nav-item nav-more ${SMALL.includes(section.href)?'':'active'}" aria-haspopup="dialog"><span class="nav-icon">${moreIcon}</span><span>기타</span></button>`,spot=['today','todos/calendar','todos/goals'].indexOf(section.href),now=spot<0?3:spot,from=nav.now??now;
 // Drawn again only when something changed, so the round mark can glide to the new place undisturbed.
 if(nav.made!==html){nav.onclick=press;nav.made=html;nav.now=now;nav.innerHTML=`<i class="nav-glow" style="--at:${now}" aria-hidden="true"></i>`+html;if(from!==now&&phone())move(nav.firstElementChild,{transform:`translateX(${(from-now)*100}%)`},{transform:'none'},220);}
 tell();tellChat();
 subnav.hidden=subs.length<2;subnav.innerHTML=subs.map(([k,label])=>`<a href="#${encodeURI(k)}" data-sub="${k}" class="${planes.some(([p])=>p===k)?'sub-plane':''}" ${k===sub?'aria-current="page"':''}>${label}</a>`).join('');
 const current=subnav.querySelector('[aria-current]');if(current)subnav.scrollLeft=Math.max(0,current.offsetLeft-subnav.clientWidth/2+current.offsetWidth/2);
 return section.label;
}
