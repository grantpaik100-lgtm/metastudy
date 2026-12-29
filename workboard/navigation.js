// Five places instead of thirteen menus. Every old address keeps working; this only decides where it is listed.
const icon=d=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const planes=[['idea','기획'],['ux','UI/UX'],['mcp','MCP'],['backend','백엔드']];
export const sections=[
 {label:'오늘',href:'today',icon:icon('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>'),subs:[]},
 {label:'할 일',href:'todos',icon:icon('<path d="m4 6 1.5 1.5L8 5M4 12.5 5.5 14 8 11.5M4 19l1.5 1.5L8 18M12 6.5h8M12 13h8M12 19.5h8"/>'),subs:[['todos/tasks','전체'],['todos/calendar','달력'],['todos/startup','창업 일정'],['todos/archive','보관함']]},
 {label:'회의',href:'meetings',icon:icon('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),subs:[['meetings','회의방 · 기록'],['todos/time','회의 시간 정하기']]},
 {label:'대화',href:'chat',icon:icon('<path d="M4 5h16v11H9l-5 4z"/>'),subs:[['chat/일반','채팅'],['chat/체크인','매일 두 줄'],['todos/notify','알림 보내기']]},
 {label:'만들기',href:'home',icon:icon('<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>'),subs:[['home','소개'],['lab','실험실'],['wireframe','와이어프레임'],['flow','흐름도'],['prototype','목업'],['spatial','관계 지도']]}];
export function locate(hash){
 let path=hash.replace(/^#/,'')||'today';try{path=decodeURIComponent(path);}catch{}
 const [route,rest='']=path.split('/');let sub=path;
 if(route==='todos'&&!['calendar','startup','archive','time','notify'].includes(rest))sub='todos/tasks';
 if(route==='chat')sub=rest==='체크인'?path:'chat/일반';
 if(route==='meetings'||planes.some(([k])=>k===route)||route==='spatial')sub=route;
 const plane=route==='spatial'||planes.some(([k])=>k===route),section=route==='today'?sections[0]:sections.find(s=>s.subs.some(([k])=>k===sub))||(plane?sections[4]:sections[0]);
 return {section,sub,subs:plane?[...section.subs,...planes]:section.subs};
}
export function drawNavigation(nav,subnav,hash){
 const {section,sub,subs}=locate(hash);
 nav.innerHTML=sections.map(s=>`<a href="#${s.href}" class="nav-item ${s===section?'active':''}" ${s===section?'aria-current="page"':''}><span class="nav-icon">${s.icon}</span><span>${s.label}</span></a>`).join('');
 subnav.hidden=!subs.length;subnav.innerHTML=subs.map(([k,label])=>`<a href="#${encodeURI(k)}" data-sub="${k}" class="${planes.some(([p])=>p===k)?'sub-plane':''}" ${k===sub?'aria-current="page"':''}>${label}</a>`).join('');
 const current=subnav.querySelector('[aria-current]');if(current)subnav.scrollLeft=Math.max(0,current.offsetLeft-subnav.clientWidth/2+current.offsetWidth/2);
 return section.label;
}
