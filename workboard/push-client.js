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
export async function pushOn(){
 // Permission must be asked straight from the tap, before any other waiting.
 if(await Notification.requestPermission()!=='granted')throw new Error('알림이 허용되지 않았어요. 기기 설정에서 허용한 뒤 다시 눌러주세요.');
 const {publicKey}=await teamApi('push/config');await navigator.serviceWorker.register('/sw.js');const registration=await navigator.serviceWorker.ready;
 const old=await registration.pushManager.getSubscription();
 const subscription=old||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(publicKey)});
 await teamApi('push/subscribe',{subscription:subscription.toJSON()});
}
export async function pushOff(){
 const registration=await navigator.serviceWorker.getRegistration('/'),subscription=await registration?.pushManager.getSubscription();
 if(subscription){await teamApi('push/unsubscribe',{endpoint:subscription.endpoint});await subscription.unsubscribe();}
}
export const pushTest=()=>teamApi('push/test',{});
