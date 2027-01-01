// Notifications only. Nothing is cached, so every visit still loads the current workboard.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{let m={};try{m=e.data.json();}catch{}e.waitUntil(self.registration.showNotification(m.title||'작업판 알림',{body:m.body||'',tag:m.tag,icon:'/icon-192.png',badge:'/icon-192.png',data:{url:m.url||'/'}}));});
self.addEventListener('notificationclick',e=>{e.notification.close();const url=new URL(e.notification.data?.url||'/',self.location.origin);if(url.origin!==self.location.origin)return;
 e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async list=>{const open=list.find(c=>new URL(c.url).pathname==='/');if(open){await open.focus();return open.navigate(url.href);}return self.clients.openWindow(url.href);}));});
