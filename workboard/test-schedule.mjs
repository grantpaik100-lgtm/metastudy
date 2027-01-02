// Real screens and the real schedule service over an in-memory store: no accounts, DB or push services are contacted.
import assert from 'node:assert/strict';
import http from 'node:http';
import {createECDH,createPublicKey,randomBytes,randomUUID,verify} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createHandler} from './cloud/handler.mjs';
import {createSchedule,cleanSlots} from './cloud/schedule.mjs';
import {createVapid,encrypt,validEndpoint,vapidHeader} from './cloud/push.mjs';
import {handleMcp} from './cloud/mcp.mjs';
import {createPlanning} from './cloud/planning.mjs';
import {createPosts} from './cloud/posts.mjs';
import {normalizeBoard} from './board-ops.js';
import {koreaToday} from './planning-dates.js';
import {assets,mime} from './cloud/assets.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const people=['가','나','다'].map((n,i)=>({id:`00000000-0000-4000-8000-00000000000${i+1}`,username:'검증 '+n}));
const board=normalizeBoard(JSON.parse(await readFile(new URL('study-spatial-seed.json',import.meta.url),'utf8'))),checks=[],errors=[];
const db={members:people,profiles:[],availability:[],push_subscriptions:[],push_sent:[],announcements:[],plan_items:[],plan_notes:[],chat:[],presence:[],polls:[],votes:[]};
const test=(row,k,v)=>v==='is.null'?row[k]==null:v.startsWith('eq.')?String(row[k])===v.slice(3):v.startsWith('in.(')?v.slice(4,-1).split(',').includes(String(row[k])):v.startsWith('gte.')?row[k]>=v.slice(4):v.startsWith('lte.')?row[k]<=v.slice(4):v.startsWith('lt.')?row[k]<v.slice(3):true;
const matches=(row,q)=>Object.entries(q).every(([k,v])=>['order','limit','select','enabled'].includes(k)||test(row,k,v));
const rows=async(n,q={})=>db[n].filter(r=>matches(r,q)).map(r=>({...r}));
const store={boardId:'test',rows,first:async(n,q)=>(await rows(n,q))[0]||null,
 remove:async(n,q)=>{db[n]=db[n].filter(r=>!matches(r,q));},
 patch:async(n,q,body)=>db[n].filter(r=>matches(r,q)).map(r=>({...Object.assign(r,body)})),
 rest:async(n,q,{body,prefer=''})=>{const t=db[n.replace('workboard_','')],keys=q.on_conflict.split(','),old=t.find(r=>keys.every(k=>r[k]===body[k]));if(old){if(prefer.includes('ignore'))return [];Object.assign(old,body);return [old];}const row={created_at:new Date().toISOString(),...body};t.push(row);return [row];},
 rpc:async(_n,p)=>{const old=db.plan_items.find(i=>i.id===p.p_id);if((old?.version||0)!==p.p_version)return {error:'conflict'};const item={...old,...p.p_value,id:p.p_id,board_id:'test',version:p.p_version+1};if(old)Object.assign(old,item);else db.plan_items.push(item);return {item};}};
const keys=createVapid(),env={VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,CRON_SECRET:'cron-test',SUPABASE_URL:'http://127.0.0.1:9',SUPABASE_SERVICE_ROLE_KEY:'x'};
let sends=[],reply=()=>201;const request=async(url,options)=>{sends.push({url,options});const status=reply(url);return {ok:status<300,status};};
const service=createSchedule(store,{env,origin:'https://board.example',request}),planning=createPlanning(store),posts=createPosts(store,{env:{}});
const device=n=>{const ec=createECDH('prime256v1');ec.generateKeys();return {endpoint:'https://fcm.googleapis.com/fcm/send/'+n,keys:{p256dh:ec.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};};
const at=(day,time)=>Date.parse(`${day}T${time}:00+09:00`),meeting=(day,extra={})=>({id:randomUUID(),board_id:'test',kind:'event',parent_id:null,title:'월요일 계획',notes:'시각 미정. 할 일 정하기',owner_id:null,start_date:day,due_date:day,start_time:null,due_time:null,category:'team',event_type:'회의',url:'',status:'todo',archived:false,version:1,...extra});
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost'),path=url.pathname,user=people[Number(req.headers['x-test-user']||0)];
 const json=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
 try{
  let body;if(req.method==='POST'){let raw='';for await(const c of req)raw+=c;body=JSON.parse(raw);}
  if(path==='/api/config')return json({cloud:true});
  if(path==='/api/session')return json({user:{id:user.id,name:user.username,username:user.username,mustChangePassword:false}});
  if(path==='/api/profiles')return json({profiles:[]});
  if(path==='/api/state')return json({board,rev:1});
  if(path==='/api/presence')return json({peers:{}});
  if(path==='/api/meetings/notices')return json({notices:[]});
  if(path==='/api/planning/items')return json(await planning.list());
  if(path==='/api/planning/save')return json(await planning.save(user,body));
  if(path==='/api/schedule/availability')return json(body?await service.saveAvailability(user,body):await service.availability());
  if(path==='/api/posts/list')return json(await posts.list(user));
  if(path==='/api/posts/free')return json(await posts.free(user,body));
  if(path==='/api/posts/settle')return json(await posts.settle(user,body,planning.save));
  if(path==='/api/posts/mark')return json(await posts.mark(user,body));
  if(path==='/api/notify/list')return json(await service.announcements());
  if(path==='/api/notify/send')return json(await service.announce(user,body));
  if(path==='/api/notify/cancel')return json(await service.cancelAnnouncement(user,body));
  if(path==='/api/push/config')return json(service.pushConfig());
  if(path.startsWith('/api/'))return json({message:'unexpected '+path},404);
  const file=path==='/'?'index.html':path.slice(1);if(!assets.includes(file)){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':mime(file)});res.end(await readFile(new URL(file,import.meta.url)));
 }catch(e){json({message:e.message},e.status||500);}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const out=new URL('test-output/',import.meta.url);await mkdir(out,{recursive:true});let browser;
try{
 // Published example, RFC 8291 appendix A.
 assert.equal(encrypt('When I grow up, I want to be a watermelon',{p256dh:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',auth:'BTBZMqHH6r4Tts7J_aSIgg'},{key:'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',salt:'DGv6ra1nlYgDCS1FRnbzlw'}).toString('base64url'),'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
 const header=vapidHeader('https://web.push.apple.com/abc',{...keys,subject:'https://board.example'}),token=header.match(/t=([^,]+)/)[1],[h,p,s]=token.split('.'),pub=Buffer.from(keys.publicKey,'base64url');
 assert(verify('sha256',Buffer.from(h+'.'+p),{key:createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')}}),dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')));
 assert.equal(JSON.parse(Buffer.from(p,'base64url')).aud,'https://web.push.apple.com');checks.push('푸시 암호화가 표준 예제와 일치·서명 검증');
 for(const bad of ['http://fcm.googleapis.com/x','https://127.0.0.1/x','https://fcm.googleapis.com.evil.com/x','https://evilpush.apple.com/x','https://fcm.googleapis.com:8443/x','x',null])assert.equal(validEndpoint(bad),false,String(bad));
 for(const bad of [null,[1],[33.5],[-1],[168],['33'],Array(200).fill(33)])assert.throws(()=>cleanSlots(bad));
 await assert.rejects(service.subscribe(people[0],{subscription:{...device('x'),endpoint:'https://example.com/x'}}));checks.push('푸시 서비스가 아닌 주소와 잘못된 시간 거절');
 // Reminders: 2027-01-04 is a Monday, 2027-01-09 a Saturday.
 const day='2027-01-04',event=meeting(day,{start_time:'21:00'});db.plan_items.push(event,meeting(day,{start_time:'21:00',status:'cancelled'}),meeting(day));
 for(const [i,p] of people.entries())await service.subscribe(p,{subscription:device(i)});
 await service.run(at(day,'20:29'));assert.equal(sends.length,0);
 assert.equal((await service.run(at(day,'20:31'))).sent,3);await service.run(at(day,'20:36'));assert.equal(sends.length,3);checks.push('회의 30분 전 한 번씩만·취소되거나 시각 없는 회의는 제외');
 sends=[];for(const t of ['21:29','21:30','21:35','22:00'])await service.run(at(day,t));assert.equal(sends.length,0);checks.push('평일 밤 두 줄 알림은 더 보내지 않음');
 reply=()=>500;const next='2027-01-05';db.plan_items.push(meeting(next,{start_time:'22:00'}));assert.equal((await service.run(at(next,'21:31'))).failed,3);reply=u=>u.endsWith('1')?410:201;sends=[];assert.equal((await service.run(at(next,'21:35'))).sent,2);assert.equal(db.push_subscriptions.length,2);checks.push('실패하면 다시 시도·해지된 기기는 삭제');
 const late=meeting('2027-01-06',{start_time:'00:10'});db.plan_items.push(late);reply=()=>201;sends=[];await service.run(at('2027-01-05','23:45'));assert.equal(sends.length,2);checks.push('자정을 넘는 회의도 알림');
 const handler=createHandler({store,origin:'https://board.example',env}),call=async headers=>{let status;await handler({method:'GET',url:'/api/reminders/run',headers,socket:{}},{writeHead:s=>{status=s;},end(){}});return status;};
 assert.equal(await call({}),401);assert.equal(await call({authorization:'Bearer wrong'}),401);checks.push('예약 주소는 비밀값 없이는 거절');
 // Messages teammates send themselves.
 db.push_subscriptions=[];await service.subscribe(people[0],{subscription:device(0)});await service.subscribe(people[1],{subscription:device(1)});sends=[];
 const now=at('2027-01-06','12:00'),first=randomUUID(),say=(extra={},clock=now)=>service.announce(people[0],{id:randomUUID(),message:'회의 시작해요',...extra},'web',clock);
 assert.deepEqual((await say({id:first})).result,{[people[0].id]:'sent',[people[1].id]:'sent',[people[2].id]:'no_device'});assert((await say({id:first})).duplicate);assert.equal(sends.length,2);
 await assert.rejects(say({id:first,message:'다른 내용'}));await assert.rejects(service.announce(people[1],{id:first,message:'회의 시작해요'},'web',now));
 for(const bad of [{message:' '},{message:'가'.repeat(201)},{recipientIds:[]},{recipientIds:[randomUUID()]},{sendAt:'2027-01-06T11:00:00+09:00'},{sendAt:'2027-01-07T11:00:00'},{sendAt:'2028-01-07T11:00:00+09:00'},{id:'x'}])await assert.rejects(say(bad),e=>e.status===400,JSON.stringify(bad));checks.push('직접 보내는 알림: 바로 보내기·재시도해도 한 번·알림 안 켠 사람 표시·잘못된 값 거절');
 sends=[];const soon={sendAt:'2027-01-06T12:30:00+09:00',recipientIds:[people[1].id]},booked=await say(soon),dropped=await say(soon);await assert.rejects(service.cancelAnnouncement(people[1],{id:dropped.id}));await service.cancelAnnouncement(people[0],{id:dropped.id});
 await service.run(at('2027-01-06','12:29'));assert.equal(sends.length,0);await Promise.all([service.run(at('2027-01-06','12:30')),service.run(at('2027-01-06','12:30'))]);assert.equal(sends.length,1);assert(sends[0].url.endsWith('1'));await assert.rejects(service.cancelAnnouncement(people[0],{id:booked.id}));
 const stale=await say(soon,now+60000);await service.run(at('2027-01-06','14:00'));assert.equal(db.announcements.find(a=>a.id===stale.id).status,'missed');assert.equal(sends.length,1);checks.push('예약: 정한 사람에게 한 번만·취소는 예약한 사람만·오래 밀리면 보내지 않음');
 db.announcements=[];for(let n=0;n<10;n++)await say({},now+n);await assert.rejects(say({},now+20),e=>e.status===429);checks.push('1분에 10개까지만');
 const mcp=(name,args,scope='workboard:read workboard:write')=>handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},{user:people[0],session:{scope}},store,null,null,service);
 db.announcements=[];assert((await mcp('send_team_notification',{id:randomUUID(),message:'AI로 보냄'},'workboard:read')).result.isError);assert.equal((await mcp('send_team_notification',{id:randomUUID(),message:'AI로 보냄',recipientIds:[people[1].id]})).result.structuredContent.result[people[1].id],'sent');assert.equal((await mcp('list_team_notifications',{})).result.structuredContent.items[0].channel,'mcp');checks.push('AI 연결로 보내기·읽기 권한만으로는 거절');
 const broken=createSchedule({...store,rows:async(n,q)=>{if(n==='announcements'){const {HttpError}=await import('./cloud/store.mjs');throw new HttpError(503,'x');}return rows(n,q);}},{env,origin:'https://board.example',request});assert.equal((await broken.run(at('2027-01-06','12:00'))).announced,null);checks.push('새 테이블이 없어도 기존 회의·두 줄 알림은 동작');
 db.announcements=[];
 // Screens, with meetings on the next two Mondays.
 const today=koreaToday(),monday=n=>{const d=new Date(today);d.setUTCDate(d.getUTCDate()+((8-d.getUTCDay())%7||7)+7*n);return d.toISOString().slice(0,10);};
 const ask=randomUUID(),d1=monday(0),d2=monday(1);db.plan_items=[];await posts.add(people[0],{id:ask,kind:'time',dates:[d1,d2]});
 browser=await chromium.launch(process.env.TEST_BROWSER?{channel:process.env.TEST_BROWSER}:{});
 const open=async(i,options={viewport:{width:1280,height:1300}})=>{const c=await browser.newContext({deviceScaleFactor:2,...options,extraHTTPHeaders:{'x-test-user':String(i)}});await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());const page=await c.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/#todos/time');await page.locator('[data-slot]').first().waitFor();return page;};
 const slot=(d,h)=>`[data-slot="${d}T${h}"]`,a=await open(0),b=await open(1),answer=n=>db.chat.find(r=>r.reply_to===ask&&r.user_id===people[n].id)?.attachments[0].slots;
 const box=async(p,s)=>{await p.locator(s).scrollIntoViewIfNeeded();const r=await p.locator(s).boundingBox();return [r.x+r.width/2,r.y+r.height/2];},saved=p=>p.getByText('저장했어요.',{exact:true}).waitFor();
 await a.mouse.move(...await box(a,slot(d1,'20:00')));await a.mouse.down();await a.mouse.move(...await box(a,slot(d1,'21:30')));await a.mouse.up();await saved(a);assert.deepEqual(answer(0),['20:00','20:30','21:00','21:30'].map(h=>`${d1}T${h}`));checks.push('날짜별로 끌어서 적기·바로 저장');
 await b.locator(slot(d1,'21:00')).click();await b.locator(slot(d1,'21:30')).click();await saved(b);
 await a.reload();await a.locator('[data-range]').waitFor();assert.equal(await a.locator('[data-range]').count(),1);assert.equal(await a.locator('.time-people .name-tag').count(),1);checks.push('겹치는 시간과 안 적은 사람 표시');
 await a.locator('[data-range]').click();await a.screenshot({path:fileURLToPath(new URL('schedule-team.png',out)),fullPage:true});await a.locator('[data-settle]').click();await a.locator('.time-done').waitFor();
 assert.deepEqual(db.plan_items.map(i=>[i.start_date,i.start_time,i.due_time]),[[d1,'21:00','22:00']]);await posts.mark(people[0],{postId:ask,state:'open'});checks.push('정하면 달력에 회의 하나');
 await a.evaluate(()=>{location.hash='todos/calendar';});await a.locator('#plan-add').waitFor();
 await a.evaluate(()=>{location.hash='todos/notify';});await a.locator('#notify-message').fill('6시 30분에 <b>회의</b> 시작해요');await a.locator('#notify-form [value="'+people[2].id+'"]').uncheck();await a.locator('#notify-form [type=submit]').click();await a.getByText('2명에게 보냈어요.').waitFor();await a.getByText('6시 30분에 <b>회의</b> 시작해요').waitFor();
 await a.locator('[name=when][value=later]').check();await a.locator('#notify-message').fill('내일 자료 가져와 주세요');await a.locator('#notify-form [name=date]').fill(monday(0));await a.locator('#notify-form [name=time]').fill('18:00');await a.screenshot({path:fileURLToPath(new URL('notify.png',out)),fullPage:true});await a.locator('#notify-form [type=submit]').click();await a.locator('[data-notify-cancel]').click();await a.getByText('예약을 취소했어요.').waitFor();assert.equal(new Date(db.announcements[1].send_at).toISOString(),monday(0)+'T09:00:00.000Z');assert.equal(db.announcements[1].status,'cancelled');checks.push('알림 화면에서 보내기·예약·취소');
 const phone={viewport:{width:390,height:844},isMobile:true,hasTouch:true},m=await open(2,phone);await m.locator(slot(d2,'21:00')).tap();await m.locator(slot(d2,'22:00')).tap();assert.equal(await m.locator('[data-slot][aria-pressed=true]').count(),2);assert(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await m.screenshot({path:fileURLToPath(new URL('schedule-mobile.png',out)),fullPage:true});await m.evaluate(()=>{location.hash='todos/notify';});await m.locator('#notify-form [type=submit]:enabled').waitFor();assert(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await m.screenshot({path:fileURLToPath(new URL('notify-mobile.png',out)),fullPage:true});checks.push('모바일에서 눌러 적기·가로 넘침 없음');
 const i=await open(2,{...phone,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'});await i.locator('.push-card[data-state=install]').waitFor();checks.push('아이폰에는 홈 화면 추가 안내');
 await a.evaluate(()=>navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready));const manifest=await (await fetch(origin+'/manifest.webmanifest')).json();for(const icon of manifest.icons)assert.equal((await fetch(origin+icon.src)).status,200);checks.push('서비스 워커 등록·앱 정보와 아이콘 제공');
 assert.deepEqual(errors,[]);console.log(checks.map(c=>'✓ '+c).join('\n'));
}finally{await browser?.close();server.close();server.closeAllConnections();}
