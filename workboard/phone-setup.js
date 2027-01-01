// Putting the workspace on a phone and turning notifications on, next to "내 AI" on the first screen. Shows only the steps this device still needs.
import {copied} from './done-mark.js';
import {teamApi} from './team-api.js';
import {identity} from './transport.js';
import {escapeProfile as esc} from './profiles.js';
import {pushState,pushAction,standalone,apple} from './push-client.js';
const android=()=>/Android/.test(navigator.userAgent),phone=()=>apple()||android();
// Links opened inside a chat app can be read there, but not installed or notified.
const inApp=()=>/KAKAOTALK|Instagram|NAVER\(inapp|FBAN|FBAV|\bLine\//i.test(navigator.userAgent);
export const phoneReady=()=>push?push==='on':null;
let install=null,card=null,shown='',members=[],push='';
addEventListener('beforeinstallprompt',e=>{e.preventDefault();install=e;draw();});
addEventListener('appinstalled',()=>{install=null;draw();});
const ios='<ol><li>아이폰 <b>Safari</b>로 이 주소를 열어요.</li><li>주소창 옆 <b>⋯</b>을 누르고 <b>공유</b>를 골라요. 예전 버전은 화면 아래에 공유 버튼이 바로 보여요.</li><li>목록을 내려 <b>홈 화면에 추가</b>를 누르고, 웹 앱으로 열기가 보이면 켜 둔 채 추가해요.</li><li>홈 화면에 생긴 <b>스터디메타</b> 아이콘으로 열고, 로그인 창이 나오면 로그인해요.</li><li>이 칸에서 <b>알림 켜기</b>를 누르고 허용해요.</li></ol>';
const droid='<ol><li>안드로이드 <b>Chrome</b>으로 이 주소를 열고 로그인해요.</li><li>이 칸에서 <b>알림 켜기</b>를 누르고 허용해요.</li><li>오른쪽 위 <b>⋮</b>에서 <b>홈 화면에 추가</b>를 누르면 앱처럼 열 수 있어요.</li></ol>';
const address=()=>`<code>${esc(location.origin)}</code><button type="button" data-phone="copy">주소 복사</button>`;
const button=(action,label,main)=>`<button type="button" data-phone="${action}"${main?' class="primary-button"':''}>${label}</button>`;
const team=()=>members.length?`<p class="phone-team">${members.map(m=>`<span data-done="${m.notificationsOn}">${esc(m.name)} ${m.notificationsOn?'알림 켬':'알림 꺼짐'}</span>`).join('')}</p>`:'';
function body(){
 const when='<p>팀원이 말을 걸거나 답했을 때, 회의 30분 전과 회의가 시작하고 끝날 때 알려줘요.</p>';
 if(inApp())return `<p>지금은 다른 앱 안에서 열려 있어서 알림을 켤 수 없어요. ${apple()?'공유 버튼에서 <b>Safari</b>를 골라':'더보기 메뉴에서 <b>다른 브라우저로 열기</b>를 눌러'} 다시 열어주세요.</p>${address()}`;
 if(push==='on')return `<p>이 기기로 알림을 받고 있어요.</p><div class="phone-actions">${button('test','시험 알림')}${install&&!standalone()?button('install','앱으로 설치'):''}${button('off','끄기')}</div>`;
 if(push==='install')return when+ios;
 if(push==='blocked')return `<p>이 기기에서 알림이 차단되어 있어요. ${standalone()&&apple()?'아이폰 설정 → 알림 → 스터디메타에서 허용한 뒤 다시 열어주세요.':'브라우저 설정에서 이 사이트의 알림을 허용한 뒤 새로고침해주세요.'}</p>`;
 if(push==='unready')return '<p>알림 설정이 아직 끝나지 않았어요.</p>';
 if(push==='unsupported'&&phone())return `<p>${apple()?'이 아이폰은 알림을 지원하지 않아요. iOS 16.4 이상으로 업데이트해주세요.':'이 브라우저는 알림을 지원하지 않아요. Chrome에서 이 주소를 열어주세요.'}</p>${address()}`;
 if(phone())return `${when}<div class="phone-actions">${button('on','알림 켜기',true)}${install&&!standalone()?button('install','앱으로 설치'):''}</div>${standalone()||install?'':'<p>Chrome 오른쪽 위 ⋮에서 홈 화면에 추가를 누르면 앱처럼 열 수 있어요.</p>'}`;
 return `${when}<p>폰에서 이 주소를 열어주세요.</p>${address()}<details name="phone-kind"><summary>아이폰에서 하는 순서</summary>${ios}</details><details name="phone-kind"><summary>안드로이드에서 하는 순서</summary>${droid}</details>${push==='off'?button('on','이 컴퓨터로도 알림 받기'):''}`;
}
function draw(){
 if(!card||!push)return;const html=`<h2>폰 앱과 알림${push==='on'&&!inApp()?' <span class="ai-on">켜짐</span>':''}</h2>${body()}${team()}`;
 if(html===shown)return;shown=html;card.querySelector('.setup-body').innerHTML=html;
}
export async function refreshPhone(){
 push=await pushState().catch(()=>push||'unready');draw();
 members=(await teamApi('notify/list')).members.sort((a,b)=>(b.id===identity.id)-(a.id===identity.id));draw();
}
export function phoneCard(element){
 card=element;card.innerHTML='<div class="setup-body"></div><p role="status"></p>';const say=t=>{card.querySelector('[role=status]').textContent=t;};
 card.addEventListener('click',async e=>{
  const b=e.target.closest('[data-phone]');if(!b)return;const action=b.dataset.phone;b.disabled=true;say('');
  try{
   if(action==='copy'){try{await navigator.clipboard.writeText(location.origin);copied(b,'주소를 복사했어요.');}catch{say('복사가 안 됐어요. 주소를 길게 눌러 선택해 주세요.');}}
   else if(action==='install'){const ask=install;install=null;await ask?.prompt();draw();}
   else{const done=await pushAction(action);say(done||(action==='on'?'알림을 켰어요. 시험 알림을 눌러 확인해보세요.':'이 기기의 알림을 껐어요.'));if(action!=='test')await refreshPhone().catch(()=>{});}
  }catch(error){say(error.message);await refreshPhone().catch(()=>{});}finally{b.disabled=false;}
 });
 const back=()=>{if(card.isConnected&&!document.hidden)refreshPhone().catch(()=>{});};document.addEventListener('visibilitychange',back);
}
