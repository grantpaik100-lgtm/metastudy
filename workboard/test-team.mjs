// Posts, personal settings, repeating reminders and poll notices. In-memory store only; nothing is sent.
import assert from 'node:assert/strict';
import {createPosts} from './cloud/posts.mjs';
import {createMeetings,rings} from './cloud/meetings.mjs';
import {createPrefs,prefsKey} from './cloud/prefs.mjs';
import {createSeen} from './cloud/seen.mjs';
import {createPlanning} from './cloud/planning.mjs';
import {createSchedule,dueReminders,pollLead} from './cloud/schedule.mjs';
import {createECDH,randomBytes} from 'node:crypto';
import {handleMcp} from './cloud/mcp.mjs';
import {createVapid} from './cloud/push.mjs';
const [a,b,c]=[1,2,3].map(n=>({id:`00000000-0000-4000-8000-00000000000${n}`,username:'검증 '+n})),uid=n=>`10000000-0000-4000-8000-0000000000${String(n).padStart(2,'0')}`;
const db={};const T=n=>db[n]??=[];db.members=[a,b,c].map((m,i)=>({...m,enabled:true,created_at:`2026-01-0${i+1}`}));
const tests={eq:(x,y)=>String(x)===y,neq:(x,y)=>String(x)!==y,gt:(x,y)=>x>y,gte:(x,y)=>x>=y,lt:(x,y)=>x<y,lte:(x,y)=>x<=y,is:x=>x==null,in:(x,y)=>y.slice(1,-1).split(',').includes(String(x))};
const hit=(n,q={})=>T(n).filter(r=>Object.entries(q).every(([k,v])=>['select','order','limit','on_conflict'].includes(k)||tests[String(v).split('.')[0]](r[k],String(v).slice(String(v).indexOf('.')+1))));
const store={boardId:'test',rows:async(n,q)=>hit(n,q).map(r=>({...r})),first:async(n,q)=>hit(n,q)[0]||null,patch:async(n,q,v)=>hit(n,q).map(r=>Object.assign(r,v)),remove:async(n,q)=>{const gone=hit(n,q);db[n]=T(n).filter(r=>!gone.includes(r));},
 rest:async(n,q,{body,prefer=''})=>{const t=T(n.replace('workboard_','')),keys=(q.on_conflict||'id').split(','),old=t.find(r=>keys.every(k=>r[k]===body[k]));if(old&&prefer.includes('ignore'))return [];if(old)Object.assign(old,body);else t.push({created_at:new Date(n.endsWith('push_sent')?'2099-01-01':Date.now()).toISOString(),closed:false,...body});return [body];}};
const told=[],tell=async(ids,m)=>{told.push({ids,...m});},posts=createPosts(store,{tell,env:{}}),fails=(p,s)=>assert.rejects(p,e=>e.status===s);
{ // 음성: 대화창과 회의 메뉴가 같은 방을 쓴다. 녹음은 누가 켤 때만 하고, 녹음하지 않은 방은 끝나면 목록에 남지 않는다.
 const join=async(n,p)=>{T('call_peers').push({id:p.p_peer,room_id:p.p_room,user_id:p.p_user,name:'',muted:false,sharing:false,seen_at:new Date().toISOString(),joined_at:new Date(Date.now()+T('call_peers').length).toISOString()});return {ok:true};},m=createMeetings({...store,rpc:join,insert:async(n,v)=>{const r={created_at:new Date().toISOString(),ended_at:null,recording:false,summary_version:0,links:[],...v};T(n).push(r);return [r];}},{}),go=(u,action,peerId,roomId)=>m.call(u,{action,peerId,roomId}),record=(u,peerId,roomId,recording)=>m.updateRoom(u,{action:'record',peerId,roomId,recording});
 const [one,two]=await Promise.all([m.voice(a),m.voice(b)]);assert.equal(one.room.id,two.room.id);assert.equal(T('rooms').length,1);const id=one.room.id;
 assert.equal((await go(a,'join',uid(91),id)).room.recording,false);await go(b,'join',uid(92),id);assert.equal((await m.voice(c)).room.id,id);const now=await m.live();assert(now.room.id===id&&now.people.length===2&&!now.room.recording);assert.equal((await m.list()).rooms[0].id,id);
 const on=(await record(b,uid(92),id,true)).room;assert(on.recording&&on.summary.recordedBy===b.id);assert.equal((await go(c,'join',uid(93),id)).room.recording,true); // 늦게 들어와도 녹음 중
 const off=(await record(c,uid(93),id,false)).room;assert(!off.recording&&off.summary.stoppedBy===c.id&&off.summary.recordedBy===b.id);await record(a,uid(91),id,true);
 for(const [u,p] of [[a,91],[b,92],[c,93]])await go(u,'leave',uid(p),id);assert.equal((await go(a,'join',uid(94),id)).room.recording,false); // 모두 나갔다 다시 모이면 꺼진 채로
 await m.updateRoom(a,{roomId:id,action:'end'});assert.equal((await m.list()).rooms.length,1);await go(a,'leave',uid(94),id).catch(()=>{});
 const quiet=(await m.voice(a)).room;assert.notEqual(quiet.id,id);await m.updateRoom(a,{roomId:quiet.id,action:'end'});assert.equal((await m.list()).rooms.length,1);
 const said=(await m.voice(a)).room;await m.send(a,{id:uid(95),roomId:said.id,text:'회의 중 글'});await m.updateRoom(a,{roomId:said.id,action:'end'});assert.equal((await m.list()).rooms.length,2); // 글이 남은 방은 보인다
 db.rooms=[];db.call_peers=[];db.meeting_notices=[];db.meeting_reads=[];db.chat=[];
 // 알림이 늦어도 보낸 글의 답은 먼저 온다
 const late=[],key=Symbol.for('@vercel/request-context');globalThis[key]={get:()=>({waitUntil:p=>late.push(p)})};let rang=false;
 const slow=createMeetings({...store,insert:async(n,v)=>{const r={created_at:new Date().toISOString(),...v};T(n).push(r);return [r];}},{},{tell:async()=>{await new Promise(r=>setTimeout(r,60));rang=true;}});
 const mark=new Date(Date.now()-1000).toISOString();await slow.send(a,{id:uid(96),channel:'일반',text:'빨리'});assert(!rang&&late.length===1);await late[0];assert(rang);delete globalThis[key];
 T('chat').push({id:uid(97),board_id:'test',channel:'올리기',created_at:new Date().toISOString()});const fresh=await slow.since({channel:'일반',after:mark});assert.deepEqual([fresh.messages.map(x=>x.id),fresh.others],[[uid(96)],[uid(97)]]);await fails(slow.since({channel:'일반',after:'x'}),400);
 db.chat=[];
}
{ // 채팅 알림: 나머지 두 사람에게, 연달아 쓰면 2분에 한 번, 보고 있는 사람과 회의 중 대화·체크인은 조용히
 const rang=[],chat=createMeetings({...store,rows:async(n,q)=>n==='chat'?(await store.rows(n,q)).reverse():store.rows(n,q),insert:async(n,v)=>{const r={created_at:new Date().toISOString(),...v};T(n).push(r);return [r];}},{},{tell:async(ids,m)=>{rang.push({ids,...m});}}),say=(u,n,more={})=>chat.send(u,{id:uid(n),channel:'일반',text:'안녕 '+n,...more});
 await say(a,80);assert.deepEqual(rang.map(r=>r.ids),[[b.id,c.id]]);assert(rang[0].body==='안녕 80'&&new URL(rang[0].url,'https://x').searchParams.get('chat')==='일반');
 await say(a,80);await say(a,81);assert.equal(rang.length,1,'다시 보내기와 연달아 쓴 글은 조용히');
 await say(b,82,{replyTo:uid(81)});assert.deepEqual(rang[1].ids,[a.id,c.id]);await say(a,83);assert.equal(rang.length,3,'대답이 오가면 다시 알린다');
 await chat.watch(c,{channel:'일반'});await say(b,84);assert.deepEqual(rang[3].ids,[a.id]);await chat.watch(c,{channel:null});await say(a,85);assert.deepEqual(rang[4].ids,[b.id,c.id]);
 await chat.send(b,{id:uid(86),channel:'체크인',text:'한 것'});assert.equal(rang.length,5);T('rooms').push({id:uid(87),board_id:'test'});await chat.send(b,{id:uid(88),roomId:uid(87),text:'회의 중'});assert.equal(rang.length,5);
 const at=s=>new Date(1e12+s*1e3).toISOString(),line=[0,60,119,121,200,242].map((s,i)=>({id:String(i),user_id:a.id,created_at:at(s)}));assert.deepEqual(line.map((m,i)=>rings(line.slice(0,i+1).reverse(),m.id,a.id)),[true,false,false,true,false,true]);
 const broken=createMeetings({...store,insert:async(n,v)=>[v]},{},{tell:async()=>{throw Error('x');}}),log=console.error;console.error=()=>{};await broken.send(c,{id:uid(89),channel:'기획',text:'남는다'});console.error=log;db.chat=[];
}
// Posts
db.plan_items=[{id:uid(9),board_id:'test',kind:'event'}];
await posts.add(b,{id:uid(1),kind:'agenda',title:'안건 하나',body:'내용',link:'https://example.com',meetingId:uid(9)});await posts.add(b,{id:uid(1),kind:'agenda',title:'안건 하나',body:'내용',link:'https://example.com',meetingId:uid(9)});
assert.equal(told.length,1);assert.deepEqual(told[0].ids,[a.id,c.id]);assert(told[0].title.includes('안건을')&&told[0].url.endsWith(uid(1)));
await posts.think(a,{postId:uid(1),text:'처음'});await posts.think(a,{postId:uid(1),text:'고친 생각'});await posts.think(c,{postId:uid(1),text:'셋째'});
let list=await posts.list(c);assert.deepEqual(list.posts[0].thoughts.map(t=>[t.user_id,t.text]).sort(),[[a.id,'고친 생각'],[c.id,'셋째']]);
await posts.add(b,{id:uid(2),kind:'wish',title:'바라는 점'});await fails(posts.mark(b,{postId:uid(2),state:'fixed'}),403);await posts.mark(a,{postId:uid(2),state:'fixed'});assert.equal((await posts.list(a)).posts.find(p=>p.id===uid(2)).state,'fixed');
await fails(posts.mark(a,{postId:uid(1),state:'removed'}),403);
{ // 받는 사람이 정해진 부탁: 그 사람에게만 알리고, 답하면 보낸 사람에게 알린다. 읽기만 하면 앞서 적은 생각은 남는다.
 const n=told.length;await posts.add(a,{id:uid(70),kind:'ask',title:'이 화면 봐줘',to:[b.id]});assert.deepEqual(told[n].ids,[b.id]);assert.equal(told[n].url,'/#today');
 await fails(posts.add(a,{id:uid(71),kind:'ask',title:'x',to:[uid(99)]}),400);await fails(posts.reply(a,{postId:uid(70)}),400);
 await posts.reply(b,{postId:uid(70)});await posts.reply(b,{postId:uid(70)});assert.equal(told.length,n+1,'보기만 하면 조용히');
 await posts.reply(b,{postId:uid(70),text:'좋아요'});assert.equal(told.length,n+2);assert.deepEqual(told[n+1].ids,[a.id]);assert.match(told[n+1].title,/답했어요/);assert.equal(told[n+1].body,'좋아요');let p=(await posts.list(a)).posts.find(x=>x.id===uid(70));assert.deepEqual([p.read,p.thoughts.map(t=>t.text),p.to],[[b.id],['좋아요'],[b.id]]);
 await posts.reply(b,{postId:uid(70)});p=(await posts.list(a)).posts.find(x=>x.id===uid(70));assert.equal(p.thoughts[0].text,'좋아요');
 await fails(posts.mark(b,{postId:uid(70),state:'done'}),403);await posts.mark(a,{postId:uid(70),state:'removed'});
 await posts.add(a,{id:uid(72),kind:'ask',title:'모두',to:[b.id,c.id]});assert.equal((await posts.list(b)).posts.find(x=>x.id===uid(72)).to,null);await posts.mark(a,{postId:uid(72),state:'removed'});told.length=n;
}
await fails(posts.add(b,{id:uid(3),kind:'news',title:'x',link:'javascript:1'}),400);await posts.mark(b,{postId:uid(1),state:'removed'});assert.equal((await posts.list(a)).posts.length,1);
// The same through a connected AI, with read-only access refused
const call=(name,args,scope='workboard:read workboard:write')=>handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},{user:c,session:{scope}},store,null,null,null,posts).then(r=>r.result);
assert(!(await call('add_team_post',{id:uid(4),kind:'agenda',title:'AI로 올린 안건'})).isError);await call('save_agenda_thought',{postId:uid(4),text:'AI로 적은 생각'});assert.equal((await call('list_team_posts',{})).structuredContent.posts.find(p=>p.id===uid(4)).thoughts[0].text,'AI로 적은 생각');assert((await call('add_team_post',{id:uid(6),kind:'agenda',title:'x'},'workboard:read')).isError);
// Settings: private to one person, reminders by their own clock
const prefs=createPrefs(store),t0=Date.parse('2027-03-01T00:00:00Z'),r={id:'reminder-1',text:'약 먹기',time:'08:00',days:[0,1,2,3,4,5,6],on:true};
await prefs.save(b,{theme:'green',tz:'Europe/Helsinki',reminders:[r]},t0);assert.equal((await prefs.read(b)).zone,'Europe/Helsinki');assert.equal((await prefs.read(a)).theme,'purple');await fails(prefs.save(a,{theme:'x'}),400);await fails(prefs.save(a,{zone:'Mars/One'}),400);
const saved=await prefs.read(b),at=s=>dueReminders(saved,Date.parse(s)).length;
assert.deepEqual(['2027-03-10T05:59:00Z','2027-03-10T06:00:00Z','2027-03-10T06:29:00Z','2027-03-10T06:30:00Z'].map(at),[0,1,1,0]);
assert.deepEqual(['2027-04-10T05:00:00Z','2027-04-10T06:00:00Z'].map(at),[1,0]);// summer time: still 8:00 there
const late={...saved,reminders:[{...r,time:'23:58',days:[3],since:saved.reminders[0].since}]};assert.equal(dueReminders(late,Date.parse('2027-03-10T22:03:00Z'))[0].date,'2027-03-10');
assert.equal(dueReminders({...saved,reminders:[{...r,since:'2027-03-10T06:10:00Z'}]},Date.parse('2027-03-10T06:12:00Z')).length,0);assert.equal(dueReminders({...saved,reminders:[{...saved.reminders[0],on:false}]},Date.parse('2027-03-10T06:00:00Z')).length,0);
// Through the five-minute job: once only, to that person only
const vapid=createVapid(),env={VAPID_PUBLIC_KEY:vapid.publicKey,VAPID_PRIVATE_KEY:vapid.privateKey},ec=createECDH('prime256v1');ec.generateKeys();
const device={p256dh:ec.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')},hits=[];db.push_subscriptions=[a,b,c].map((m,i)=>({board_id:'test',user_id:m.id,endpoint:`https://fcm.googleapis.com/fcm/send/${i}`,...device}));
const schedule=createSchedule(store,{env,origin:'https://example.com',request:async url=>{hits.push(String(url).slice(-1));return new Response('',{status:201});}});
for(const s of ['2027-03-10T06:00:00Z','2027-03-10T06:05:00Z','2027-03-10T06:10:00Z'])await schedule.run(Date.parse(s));assert.deepEqual(hits,['1']);await schedule.run(Date.parse('2027-03-11T06:00:00Z'));assert.deepEqual(hits,['1','1']);
// Polls: the other two hear about it, then only whoever has not voted
told.length=0;const planning=createPlanning(store,{tell}),ends=new Date(Date.now()+24*36e5).toISOString();
await planning.createPoll(a,{id:uid(5),experimentId:'team',question:'언제 만날까요?',options:['토','일'],endsAt:ends});assert.deepEqual(told.map(t=>[t.ids,t.url]),[[[b.id,c.id],'/#todos/vote/'+uid(5)]]);
db.votes=[{poll_id:uid(5),user_id:a.id,choice:0},{poll_id:uid(5),user_id:b.id,choice:1}];db.presence=[];hits.length=0;const end=Date.parse(ends);assert.equal(pollLead(db.polls[0]),180*60000);
db.chat=[a,b,c].flatMap(m=>[0,1,2].map(d=>({id:m.id+d,board_id:'test',channel:'체크인',user_id:m.id,created_at:new Date(Date.now()+d*864e5).toISOString()})));
await schedule.run(end-200*60000);assert.deepEqual(hits,[]);await schedule.run(end-170*60000);await schedule.run(end-165*60000);assert.deepEqual(hits,['2']);
// Tasks: whoever gets the work hears about it, once
told.length=0;store.rpc=async(_n,p)=>{const old=T('plan_items').find(i=>i.id===p.p_id);if(old)Object.assign(old,p.p_value);else T('plan_items').push({id:p.p_id,board_id:'test',...p.p_value});return {item:{}};};
const task={kind:'task',title:'새 일',owner_id:c.id};await planning.save(a,{id:uid(7),expectedVersion:0,item:task});await planning.save(a,{id:uid(7),expectedVersion:1,item:{...task,title:'이름만 바꿈'}});assert.deepEqual(told.map(t=>t.ids),[[c.id]]);
// Goals: one person arranges them, whoever does a step may only move its status
const {numberPlan,progress}=await import('./plan-number.js'),keep={title:'단계',notes:'',owner_id:null};const made=(user,id,item,v=0)=>planning.save(user,{id:uid(id),expectedVersion:v,item:{...keep,...item}}),raw=n=>db.plan_items.find(i=>i.id===uid(n));
await made(a,20,{kind:'phase'});await made(a,21,{kind:'goal',parent_id:uid(20)});await made(a,22,{kind:'task',parent_id:uid(21),owner_id:b.id});await made(a,23,{kind:'goal',parent_id:uid(20)});
await fails(made(b,24,{kind:'phase'}),403);await fails(made(b,24,{kind:'task',parent_id:uid(21)}),403);await fails(made(b,21,{kind:'goal',parent_id:uid(20),status:'done'}),403);await fails(made(b,22,{...raw(22),title:'바꿈'}),403);await fails(made(b,22,{...raw(22),parent_id:null}),403);await fails(made(c,22,{...raw(22),status:'done'}),403);
await made(b,22,{...raw(22),status:'done'});assert.equal(raw(22).status,'done');await made(b,25,{kind:'task',title:'따로'});
await fails(planning.arrange(b,{parentId:uid(20),ids:[uid(23),uid(21)]}),403);await planning.arrange(a,{parentId:uid(20),ids:[uid(23),uid(21)]});db.profiles=[];db.plan_notes=[];
const plan=await planning.list(b),nums=numberPlan(plan.items,plan.order);assert.equal(plan.canManage,false);assert.deepEqual([20,23,21,22].map(n=>nums.get(uid(n))),['1','1-1','1-2','1-2-1']);assert.equal(nums.get(uid(25)),undefined);assert.deepEqual(progress(plan.items,plan.order,plan.items.find(i=>i.id===uid(20))),{done:1,total:2,started:true});
db.media=[];const result=(user,extra={})=>planning.note(user,{id:uid(30),itemId:uid(22),kind:'result',body:'다 했어요',...extra});await fails(result(b),400);
db.media.push({id:uid(30),board_id:'test',user_id:c.id,kind:'attachment',ready:true,name:'그림.png',mime:'image/png',size:9});await fails(result(b),400);db.media[0].user_id=b.id;await result(b);
assert.deepEqual((await planning.notes(uid(22))).notes.at(-1).file,{id:uid(30),name:'그림.png',mime:'image/png',size:9});
const real={id:'g',kind:'goal',status:'todo',parent_id:null},shown={id:'s',kind:'task',status:'done',parent_id:'g',notes:'예시 단계예요.'};assert.deepEqual(progress([real,shown],{},real),{done:0,total:1,started:false});assert.equal(progress([real,{...shown,notes:''}],{},real).done,1);
told.length=0;await posts.add(b,{id:uid(26),kind:'wish',title:'바라는 점'});assert(told[0].ids.includes(a.id)&&!told[0].ids.includes(b.id));assert.equal(told[0].url,'/#todos/feedback/'+uid(26));
// Do this first: whoever does it, or the one who arranges. The order of steps stays as it was.
await fails(planning.pin(c,{itemId:uid(22),on:true}),403);await planning.pin(b,{itemId:uid(22),on:true});await planning.pin(a,{itemId:uid(7),on:true});const kept=(await planning.list(b)).order;assert.deepEqual(kept.first,[uid(22),uid(7)]);assert.deepEqual(kept[uid(20)],[uid(23),uid(21)]);await planning.pin(b,{itemId:uid(22),on:false});assert.deepEqual((await planning.list(b)).order.first,[uid(7)]);
const {sortWork,sortAsks}=await import('./work-order.js'),w=(id,due,extra={})=>({id,title:id,kind:'task',status:'todo',owner_id:'me',due_date:due,...extra}),phase={id:'P',kind:'phase',status:'todo'},goals=['g1','g2'].map(id=>w(id,null,{kind:'goal',parent_id:'P'}));
assert.deepEqual(sortWork({items:[phase,w('none'),goals[1],goals[0],w('soon','2027-01-08'),w('late','2026-12-01'),w('doing',null,{status:'doing'}),w('pin','2027-03-01'),w('sent','2026-11-01'),w('done','2026-01-01',{status:'done'}),w('other','2026-01-01',{owner_id:'you'})],notes:[{item_id:'sent',kind:'result',created_at:'1'}],order:{first:['pin'],P:['g1','g2']}},'me').map(i=>i.id),['pin','late','soon','doing','g1','g2','none','sent']);
assert.deepEqual(sortAsks([{id:'new',at:'2027-01-02'},{id:'old',at:'2027-01-01'},{id:'far',by:'2027-02-01'},{id:'near',by:'2027-01-05'}]).map(a=>a.id),['near','far','old','new']);
// The bundle survives being taken apart and put together, and the prompt holds every part of it
const {readBundle,writeBundle,missing,askAbout}=await import('./bundle.js'),full={memo:'예시 담당이에요.\n메모 글',background:'배경 글\n둘째 줄',problem:'문제 글',material:'재료 글',steps:'1. 순서 글',shape:'모양 글',avoid:'금지 글'};assert.deepEqual(readBundle(writeBundle(full)),full);assert.equal(writeBundle(readBundle('그냥 메모')),'그냥 메모');assert.deepEqual(missing({why:'',done_when:'끝',notes:writeBundle({memo:'',problem:'x'})}),['왜','재료','하는 순서','결과물 모양']);
const said=askAbout({...w('t','2027-01-04'),title:'제목 글',why:'왜 글',done_when:'끝 글',notes:writeBundle(full)},{items:[],thread:[{kind:'idea',body:'자료: 노트',author:'검증 2',file:{id:'f1',name:'a.md',size:9}},{kind:'idea',body:'자료: 그림',author:'검증 2',file:{id:'f2',name:'b.png',size:9}}],texts:new Map([['f1','파일 속 글']])});for(const t of ['제목 글','왜 글','끝 글','배경 글','문제 글','재료 글','순서 글','모양 글','금지 글','메모 글','2027-01-04','파일 속 글','- b.png'])assert(said.includes(t),t);assert(!said.includes('예시 담당')&&!said.includes('- a.md (')&&!said.includes('아직 안 적힌 칸'));
{ // 할 일의 세 칸: 피드백은 정리하는 사람에게, 답은 남긴 사람에게, 맡긴 일은 시작과 끝만. 내가 한 일은 안 보인다.
 const heard=[],own=createPosts(store,{tell:async(ids,m)=>heard.push({ids,...m}),env:{}}),saved=[],save=async(u,x)=>{saved.push(x);const row={...x.item,id:x.id,board_id:'test',version:x.expectedVersion+1,created_by:u.id,updated_by:u.id,updated_at:new Date().toISOString()};db.plan_items=T('plan_items').filter(i=>i.id!==x.id).concat(row);};
 const keep=db.plan_items,box=async u=>own.inbox(u,[],{items:db.plan_items,notes:[]}),has=(l,id)=>l.some(x=>x.id===id);db.plan_items=[];
 await own.add(b,{id:uid(53),kind:'wish',title:'글자 크게',body:'작아요'});heard.length=0;assert(has((await box(a)).to_answer,uid(53)));assert(!has((await box(c)).to_answer,uid(53)));assert(has((await box(b)).waiting,uid(53)));
 await fails(own.decide(b,{postId:uid(53),choice:'doing'},save),403);await fails(own.decide(a,{postId:uid(53),choice:'x'},save),400);
 for(let i=0;i<2;i++)await own.decide(a,{postId:uid(53),choice:'doing',text:'이번 주에'},save);assert.equal(saved.length,1,'두 번 눌러도 할 일은 하나');assert(saved[0].item.owner_id===a.id&&saved[0].item.title==='글자 크게'&&saved[0].item.why==='작아요');
 assert.equal(heard.length,1);assert.deepEqual(heard[0].ids,[b.id]);assert.match(heard[0].body,/^할게요 · 이번 주에$/);assert(!has((await box(a)).to_answer,uid(53))&&!(await box(a)).new.length);assert.equal((await box(b)).new.find(x=>x.id===uid(53)).people[0].state,'할게요 · 이번 주에');
 await own.decide(a,{postId:uid(53),choice:'no'},save);assert.equal(db.plan_items[0].archived,true,'마음을 바꾸면 시작 전 할 일은 보관함으로');
 await own.add(c,{id:uid(54),kind:'news',title:'소식'});const now=new Date().toISOString(),item=(n,more)=>({id:uid(n),kind:'task',title:'일 '+n,status:'todo',owner_id:b.id,created_by:a.id,updated_by:a.id,updated_at:now,archived:false,...more});
 db.plan_items=[item(55),item(56,{status:'doing',updated_by:b.id}),item(57,{status:'done',updated_by:b.id}),item(58,{status:'done'}),item(59,{seen:{[b.id]:now}})];const A=await box(a),B=await box(b);
 assert(has(A.new,uid(54))&&!has(A.to_answer,uid(54)),'이슈는 새로 온 것으로');assert.deepEqual(A.new.filter(x=>x.kind==='맡긴 일').map(x=>x.says).sort(),['끝냈어요','시작했어요']);assert.deepEqual(A.waiting.filter(x=>x.kind==='맡긴 일').map(x=>x.people[0].state),['아직 안 봄','봤음']);
 {const n=(k,kind,who,item)=>({id:uid(k),item_id:uid(item),author_id:who.id,kind,created_at:now}),notes=[n(61,'idea',b,55),n(62,'result',b,59),n(63,'idea',a,55)],of=async u=>(await own.inbox(u,[],{items:db.plan_items,notes})).new.filter(x=>x.says==='자료나 생각을 올렸어요'||x.says==='결과물을 올렸어요');
  assert.deepEqual((await of(a)).map(x=>[x.id,x.says]),[[uid(55),'자료나 생각을 올렸어요']],'결과는 확인할 것에만, 내가 올린 것은 안 보임');assert.equal((await of(b)).length,1);assert.equal((await of(c)).length,0);await createSeen(store).save(a,{ack:[{id:uid(61),sig:'n'}]},['일반']);assert.equal((await of(a)).length,0);}
 assert.deepEqual(B.new.filter(x=>x.kind==='새 할 일').map(x=>x.id),[uid(55),uid(59)]);await createSeen(store).save(a,{ack:[{id:uid(56),sig:'sdoing'},{id:uid(57),sig:'sdone'}]},['일반']);const later=await box(a);assert(!later.new.some(x=>x.kind==='맡긴 일')&&later.waiting.some(x=>x.id===uid(56)&&x.people[0].state==='하는 중'));
 db.plan_items=keep;db.chat=T('chat').filter(r=>![uid(53),uid(54)].includes(r.id)&&![uid(53),uid(54)].includes(r.reply_to));db.presence=T('presence').filter(p=>!p.client_id.startsWith('seen|'));
 console.log('✓ 할 일 세 칸: 피드백 답하기·할 일 하나만·이슈·새 할 일·시작과 끝·확인하면 사라짐');}
{ // 답이 오면 물어본 사람에게 바로: 누가 남았는지도. 같은 사람이 금방 고쳐도 다시 울리지 않는다. 보기·읽음은 소리 없이 표로만.
 const heard=[],own=createPosts(store,{tell:async(ids,m)=>heard.push({ids,...m}),env:{}}),plan=createPlanning({...store,rpc:async(_n,p)=>{T('votes').push({poll_id:p.p_poll,user_id:p.p_user,choice:p.p_choice});return {ok:true};}},{tell:async(ids,m)=>heard.push({ids,...m})}),day=new Date(Date.now()+9*36e5+864e5).toISOString().slice(0,10);
 await own.add(a,{id:uid(50),kind:'time',dates:[day]});heard.length=0;await own.free(a,{postId:uid(50),slots:[`${day}T20:00`]});assert.equal(heard.length,0,'내 질문에 내가 적은 것');
 await own.free(b,{postId:uid(50),slots:[`${day}T20:00`]});await own.free(b,{postId:uid(50),slots:[`${day}T21:00`]});assert.equal(heard.length,1);assert.deepEqual(heard[0].ids,[a.id]);assert.match(heard[0].title,/회의 시간을 적었어요/);assert.match(heard[0].body,/검증 3님만 남았어요/);await own.free(c,{postId:uid(50),slots:[]});assert.match(heard[1].body,/모두 답했어요/);
 await own.add(a,{id:uid(51),kind:'agenda',title:'안건 둘'});heard.length=0;await own.reply(b,{postId:uid(51)});assert.equal(heard.length,0);await own.think(c,{postId:uid(51),text:'생각'});assert.match(heard[0].body,/^생각 · 검증 2님만 남았어요$/);
 T('polls').push({id:uid(52),board_id:'test',experiment_id:'team',question:'무엇?',options:['가','나'],created_by:a.id,closed:false,created_at:new Date().toISOString()});heard.length=0;for(const choice of [0,1,null,0])await plan.vote(b,{pollId:uid(52),choice});assert.equal(heard.length,1);assert.match(heard[0].title,/투표했어요/);assert(!/가|나/.test(heard[0].body.replace('검증 3님만 남았어요','')),'무엇을 골랐는지는 안 알린다');
 const seen=createSeen(store),CH=['일반'];await seen.save(b,{ids:[uid(51),uid(52)]},CH);await seen.save(b,{channel:'일반',at:'2026-01-01T00:00:00Z'},CH);await seen.save(b,{channel:'일반',at:'2026-01-02T00:00:00Z'},CH);await seen.save(b,{channel:'일반',at:'2026-01-01T12:00:00Z'},CH);await seen.save(a,{ack:{id:uid(51),sig:'a1'}},CH);
 for(const bad of [{channel:'없음',at:'2026-01-01T00:00:00Z'},{ids:['x']},{ack:{id:uid(1),sig:'<'}}])await fails(seen.save(b,bad,CH),400);
 const all=await seen.all();assert.deepEqual(all.reads('일반'),{[b.id]:{from:'2026-01-01T00:00:00Z',at:'2026-01-02T00:00:00Z'}});
 const mine=(await own.list(a)),his=(await own.list(b)).posts.find(p=>p.id===uid(51));assert(mine.posts.find(p=>p.id===uid(51)).seen[b.id]);assert.equal(mine.ack[uid(51)],'a1');assert.equal(his.seen,undefined,'본 사람은 올린 사람에게만');assert((await plan.discussion(a,'team')).polls.find(p=>p.id===uid(52)).seen[b.id]);
 const said=await own.sent(a,(await plan.discussion(a,'team')).polls),topic=said.all_answered.find(x=>x.id===uid(51));assert.equal(topic.answered.length,2);const n=()=>T('chat').filter(r=>r.attachments?.[0]?.tag==='quiet-1').length;const logged=createSchedule({...store,insert:async(x,v)=>{T(x).push({created_at:new Date().toISOString(),...v});return [v];}},{env:{},origin:''});for(let i=0;i<3;i++)await logged.tell([a.id],{by:b.id,only:true,title:'t',body:'b',url:'/',tag:'quiet-1',quiet:600000});assert.equal(n(),1);
 db.chat=T('chat').filter(r=>![uid(50),uid(51)].includes(r.id)&&![uid(50),uid(51)].includes(r.reply_to)&&r.attachments?.[0]?.tag!=='quiet-1');db.polls=[];db.votes=[];db.presence=T('presence').filter(p=>!p.client_id.startsWith('seen|'));
 console.log('✓ 답이 오면 바로 알림·남은 사람 / 고쳐도 한 번 / 본 사람은 올린 사람에게만 / 읽은 곳은 뒤로 가지 않음');}
// Meeting times by date, and the record of what was sent.
{const day=n=>new Date(Date.now()+9*36e5+n*864e5).toISOString().slice(0,10),d1=day(1),d2=day(2),d3=day(3),sent=[],own=createPosts(store,{tell:async(ids,m)=>sent.push({ids,m:typeof m==='function'?ids.map(m):m}),env:{}}),plan=createPlanning({...store,rpc:async(_n,p)=>{const old=T('plan_items').find(i=>i.id===p.p_id);if((old?.version||0)!==p.p_version)return {error:'conflict'};const item={...old,...p.p_value,id:p.p_id,board_id:'test',version:p.p_version+1};if(old)Object.assign(old,item);else T('plan_items').push(item);return {item};}},{tell:async()=>{}}),id=uid(95);
 for(const dates of [[],[day(-1)],[day(61)],['2027-02-30'],Array.from({length:8},(_,i)=>day(i))])await fails(own.add(b,{id,kind:'time',dates}),400);
 await own.add(b,{id,kind:'time',dates:[d2,d1]});assert.deepEqual(sent[0].ids.sort(),[a.id,c.id].sort());
 const night=`${d3}T01:30`;for(const bad of [`${d1}T08:30`,`${d3}T02:00`,`${d3}T09:00`,`${d1}T21:15`,`${d1}T25:00`])await fails(own.free(a,{postId:id,slots:[bad]}),400);
 await own.free(a,{postId:id,slots:[night,`${d1}T21:00`]});await own.free(a,{postId:id,slots:[night]});await own.free(c,{postId:id,slots:[]});const row=(await own.list(a)).posts.find(p=>p.id===id);assert.deepEqual(row.dates,[d1,d2]);assert.deepEqual(row.answers.find(x=>x.user_id===a.id).slots,[night]);assert.equal(row.answers.length,2);
 await fails(own.settle(c,{postId:id,start:night,minutes:60},plan.save),403);await fails(own.settle(b,{postId:id,start:night,minutes:45},plan.save),400);
 await createPrefs(store).save(c,{tz:'Europe/Helsinki'});sent.length=0;const {event}=await own.settle(b,{postId:id,start:`${d2}T23:30`,minutes:60},plan.save),made=()=>T('plan_items').filter(i=>i.id===event);assert.deepEqual([made()[0].start_date,made()[0].start_time,made()[0].due_date,made()[0].due_time,made()[0].event_type],[d2,'23:30',d3,'00:30','회의']);assert.match(sent[0].m[sent[0].ids.indexOf(c.id)].body,/1[67]:30 \(한국 .*23:30\)/);
 await fails(own.free(a,{postId:id,slots:[]}),409);await own.settle(b,{postId:id,start:`${d2}T23:30`,minutes:60},plan.save);assert.equal(sent.length,1);
 await own.mark(b,{postId:id,state:'open'});await own.settle(a,{postId:id,start:night,minutes:30},plan.save);assert.equal(made().length,1);assert.equal(made()[0].start_date,d3);
 const ai=async(u,name,args={})=>JSON.parse((await handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},{user:u,session:{scope:'workboard:read workboard:write'}},store,{},plan,{},own)).result.content[0].text),q=uid(96);
 for(const [n,args] of [[70,{dates:JSON.stringify([d1,d2])}],[71,{dates:`${d1}, ${d2}`}],[72,{dates:[d1,d2]}],[73,{body:`${d1} 아니면 ${d2}`}]]){assert.equal((await ai(b,'add_team_post',{id:uid(n),kind:'time',...args})).ok,true);assert.deepEqual((await own.list(b)).posts.find(p=>p.id===uid(n)).dates,[d1,d2]);}
 assert.equal((await ai(b,'add_team_post',{id:uid(74),kind:'time'})).status,400);
 sent.length=0;await ai(b,'add_team_post',{id:uid(75),kind:'ask',title:'봐줘',recipientIds:JSON.stringify([c.id])});assert.deepEqual(sent[0].ids,[c.id]);assert.deepEqual((await own.list(b)).posts.find(p=>p.id===uid(75)).to,[c.id]);
 await ai(b,'create_experiment_poll',{id:uid(76),experimentId:'team',question:'무엇부터?',options:'["가","나, 다"]',recipientIds:c.id});assert.deepEqual(T('polls').find(p=>p.id===uid(76)).options,['가','나, 다']);assert.deepEqual(T('chat').find(r=>r.id===uid(76)).attachments[0].to,[c.id]);
 const wrote=[];await handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'send_team_chat',arguments:{id:uid(77),text:'안녕',channel:'체크인',roomId:uid(1)}}},{user:b,session:{scope:'workboard:read workboard:write'}},store,{send:async(u,m)=>{wrote.push([u.id,m]);return {message:{id:m.id}};}},plan,{},own);assert.deepEqual(wrote,[[b.id,{id:uid(77),text:'안녕',channel:'일반'}]]);
 const denied=await handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'send_team_chat',arguments:{}}},{user:b,session:{scope:'workboard:read'}},store,{},plan,{},own);assert.equal(JSON.parse(denied.result.content[0].text).status,403);
 sent.length=0;await ai(b,'ask_meeting_time',{id:q,dates:[d1]});assert.equal(sent.length,1);for(const [u,h] of [[a,['21:00','21:30','22:30']],[b,['20:30','21:00','21:30','22:30']]])await own.free(u,{postId:q,slots:h.map(x=>`${d1}T${x}`)});
 const view=(await ai(b,'get_meeting_times')).questions.find(x=>x.id===q);assert.deepEqual(view.common_times,[{start:`${d1}T21:00`,minutes:60,end:`${d1}T22:00`},{start:`${d1}T22:30`,minutes:30,end:`${d1}T23:00`}]);assert.equal(view.not_answered.length,1);assert.equal(view.can_decide,true);
 assert.equal((await ai(c,'decide_meeting_time',{postId:q,start:`${d1}T21:00`,minutes:60})).status,403);const set=await ai(b,'decide_meeting_time',{postId:q,start:`${d1}T21:00`,minutes:'60'});assert(T('plan_items').some(i=>i.id===set.event&&i.start_time==='21:00'));
 // Deleting one's own words, and answering a time question in words.
 const line=(text,who=b,extra={})=>{const r={id:`40000000-0000-4000-8000-${String(T('chat').length).padStart(12,'0')}`,board_id:'test',channel:'일반',room_id:null,user_id:who.id,author:who.username,text,reply_to:null,attachments:[],created_at:new Date().toISOString(),...extra};T('chat').push(r);return r;},cleared=[],wiped=[],oldFetch=globalThis.fetch;globalThis.fetch=async(u,o)=>{wiped.push(JSON.parse(o.body).prefixes);return new Response('[]',{status:200});};
 try{const talk=createMeetings(store,{SUPABASE_URL:'https://x.test',SUPABASE_SERVICE_ROLE_KEY:'k'},{forget:async(...x)=>cleared.push(x)}),f1=uid(60),f2=uid(61);for(const id of [f1,f2])T('media').push({id,board_id:'test',user_id:b.id,kind:'attachment',ready:true,object_path:'p/'+id});
  const one=line('지울 글',b,{attachments:[{id:f1,name:'a'},{id:f2,name:'b'}]}),two=line('답장',c,{reply_to:one.id});line('같은 파일',b,{attachments:[{id:f2,name:'b'}]});
  await fails(talk.erase(c,{id:one.id}),403);await fails(talk.erase(b,{id:uid(62)}),404);await fails(talk.erase(b,{id}),404);await talk.erase(b,{id:one.id});await talk.erase(b,{id:one.id});
  const seen=(await talk.chat({})).messages.find(m=>m.id===one.id);assert.deepEqual([seen.deleted,seen.text,seen.attachments],[true,'',[]]);assert.equal(T('chat').find(r=>r.id===two.id).reply_to,one.id);assert.deepEqual(wiped,[['p/'+f1]]);assert.deepEqual(cleared,[[b,'chat-'+one.id,'지울 글']]);
 }finally{globalThis.fetch=oldFetch;}
 const z=uid(97);await ai(b,'ask_meeting_time',{id:z,dates:[d1,d2]});const words=[{date:d1,ranges:[['00:00','12:30'],['15:00','24:00']]},{date:d2,ranges:[['12:00','17:00']]}],got=await ai(b,'answer_meeting_time',{postId:z,slots:JSON.stringify(words)});
 assert.deepEqual(got.saved.map(s=>[s.start,s.end]),[[`${d1}T09:00`,`${d1}T12:30`],[`${d1}T15:00`,`${d2}T00:00`],[`${d2}T12:00`,`${d2}T17:00`]]);assert.deepEqual(got.left_out,[{date:d1,from:'00:00',to:'09:00'}]);
 const mine=(await own.list(b)).posts.find(p=>p.id===z);assert.deepEqual(mine.answers.map(x=>x.user_id),[b.id]);for(const bad of [[{date:d3,ranges:[['10:00','11:00']]}],[{date:d1,ranges:[['9','11']]}],[{date:d1,ranges:['10:00']}],[]])assert.equal((await ai(b,'answer_meeting_time',{postId:z,slots:bad})).status,400);
 const kept=T('plan_items').length,put=await ai(b,'decide_meeting_time',{postId:z,start:`${d1}T21:00`,minutes:60});assert.equal((await ai(a,'delete_team_post',{id:z})).status,403);assert((await ai(b,'delete_team_post',{id:z})).archived_event);assert.equal(T('plan_items').find(i=>i.id===put.event).archived,true);assert.equal(T('plan_items').filter(i=>i.archived).length,1);assert.equal(T('plan_items').length,kept+1);assert(!(await own.list(a)).posts.some(p=>p.id===z));
 const logged=createSchedule({...store,insert:async(n,v)=>{T(n).push({created_at:new Date().toISOString(),...v});return [v];}},{env:{}}),show=async u=>(await logged.log(u)).items.filter(i=>i.title.startsWith('기록'));
 await logged.tell([b.id],{by:a.id,only:true,title:'기록 하나',body:'x',url:'/#today'});await logged.tell([b.id,c.id],{by:a.id,title:'기록 둘',body:'y',url:'/#today'});
 await logged.tell([c.id],{by:a.id,title:'기록 셋',body:'비밀',url:'/',tag:'chat-1'});await logged.forget(a,'chat-1');assert.equal((await show(c)).find(i=>i.title==='기록 셋').body,'지운 글이에요');T('chat').pop();
 const f=uid(98);await ai(b,'add_team_post',{id:f,kind:'ask',title:'로고 보내줘',recipientIds:[a.id]});await logged.tell([a.id],{by:b.id,only:true,title:'기록 부탁',body:'로고 보내줘',url:'/#today',tag:'post-'+f});const sentRow=async()=>{const r=await ai(b,'get_my_sent_requests');return [r.waiting.find(x=>x.id===f),r.all_answered.find(x=>x.id===f)];},lineOf=async u=>(await show(u)).find(i=>i.title==='기록 부탁');
 assert.equal((await sentRow())[0].not_answered.length,1);assert.equal((await lineOf(b)).answers[a.id],null);await own.reply(a,{postId:f,text:'내일 보낼게'});assert.equal((await sentRow())[1].answered[0].answer,'내일 보낼게');assert.equal((await lineOf(b)).answers[a.id],'내일 보낼게');assert.equal(await lineOf(c),undefined);assert((await ai(c,'get_my_sent_requests')).waiting.every(x=>x.id!==f));T('chat').splice(T('chat').findIndex(r=>r.attachments?.[0]?.title==='기록 부탁'),1);
 assert.equal((await show(a)).length,2);assert.equal((await show(b)).length,2);assert.deepEqual((await show(c)).map(i=>i.title),['기록 둘']);assert.equal((await show(c))[0].result[c.id],'no_device');
}
console.log('✓ 날짜별 회의 시간: 날짜·칸 검사·한 사람 한 답·자정 넘기기·정할 권한·두 번 눌러도 일정 하나·핀란드 시각 / 알림 로그: 둘만의 알림은 둘에게만');
console.log('✓ 먼저 고정 권한·할 일 순서 규칙 / 꾸러미 나누고 합치기·프롬프트에 모든 칸');
console.log('✓ 결과 파일은 올린 본인 것만 / 목표는 정리하는 사람만·맡은 사람은 상태만 / 1-1-1 번호와 순서·완료 정도');
console.log('✓ 올리기(화면·MCP)·미리 생각·상태 권한 / 내 설정 / 반복 알림 하루 한 번(서머타임) / 투표 알림 / 할 일 알림');
