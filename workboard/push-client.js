import {teamApi} from './team-api.js';
const bytes=v=>Uint8Array.from(atob(v.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const apple=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
// 'on' | 'off' | 'install' (iPhone needs the Home Screen first) | 'blocked' | 'unsupported' | 'unready'
export async function pushState(){
 if(apple()&&!standalone())return 'install';
 if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))return 'unsupported';
 if(!(await teamApi('push/config')).publicKey)return 'unready';
 if(Notification.permission==='denied')return 'blocked';
 const registration=await navigator.serviceWorker.getRegistration('/');
 return Notification.permission==='granted'&&await registration?.pushManager.getSubscription()?'on':'off';
}
async function pushOn(){
 // Permission must be asked straight from the tap, before any other waiting.
 if(await Notification.requestPermission()!=='granted')throw new Error('알림이 허용되지 않았어요. 기기 설정에서 허용한 뒤 다시 눌러주세요.');
 const {publicKey}=await teamApi('push/config');await navigator.serviceWorker.register('/sw.js');const registration=await navigator.serviceWorker.ready;
 const old=await registration.pushManager.getSubscription();
 const subscription=old||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(publicKey)});
 await teamApi('push/subscribe',{subscription:subscription.toJSON()});
}
async function pushOff(){
 const registration=await navigator.serviceWorker.getRegistration('/'),subscription=await registration?.pushManager.getSubscription();
 if(subscription){await teamApi('push/unsubscribe',{endpoint:subscription.endpoint});await subscription.unsubscribe();}
}
export function pushCard(push){
 const text={on:'이 기기로 알림을 받고 있어요. 회의 30분 전, 그리고 평일 밤 9시 30분에 두 줄을 아직 안 썼을 때 보내요.',off:'회의 30분 전, 그리고 평일 밤 9시 30분에 두 줄을 아직 안 썼을 때 알려드려요.',install:'아이폰은 먼저 Safari의 공유 버튼에서 “홈 화면에 추가”를 눌러주세요. 새로 생긴 아이콘으로 열고 로그인하면 여기서 알림을 켤 수 있어요.',blocked:'알림이 차단되어 있어요. 기기나 브라우저 설정에서 이 사이트의 알림을 허용해주세요.',unsupported:'이 브라우저는 알림을 지원하지 않아요. 안드로이드는 Chrome이나 삼성 인터넷에서 열어주세요.',unready:'알림 설정이 아직 끝나지 않았어요.'}[push];
 return text?`<section class="push-card" data-state="${push}"><div><h2>폰으로 알림 받기</h2><p>${text}</p></div>${push==='off'?'<button class="primary-button" data-push="on">알림 켜기</button>':push==='on'?'<div class="push-actions"><button data-push="test">시험 알림</button><button data-push="off">끄기</button></div>':''}</section>`:'';
}
export async function pushAction(action){if(action==='on')await pushOn();if(action==='off')await pushOff();if(action==='test'){await teamApi('push/test',{});return '시험 알림을 보냈어요.';}return '';}
