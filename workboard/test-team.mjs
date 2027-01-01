// Posts, personal settings, repeating reminders and poll notices. In-memory store only; nothing is sent.
import assert from 'node:assert/strict';
import {createPosts} from './cloud/posts.mjs';
import {createPrefs,prefsKey} from './cloud/prefs.mjs';
import {createPlanning} from './cloud/planning.mjs';
import {createSchedule,dueReminders,pollLead} from './cloud/schedule.mjs';
import {createECDH,randomBytes} from 'node:crypto';
import {handleMcp} from './cloud/mcp.mjs';
import {createVapid} from './cloud/push.mjs';
const [a,b,c]=[1,2,3].map(n=>({id:`00000000-0000-4000-8000-00000000000${n}`,username:'검증 '+n})),uid=n=>`10000000-0000-4000-8000-0000000000${String(n).padStart(2,'0')}`;
const db={};const T=n=>db[n]??=[];db.members=[a,b,c].map((m,i)=>({...m,enabled:true,created_at:`2026-01-0${i+1}`}));
const tests={eq:(x,y)=>String(x)===y,gt:(x,y)=>x>y,gte:(x,y)=>x>=y,lt:(x,y)=>x<y,lte:(x,y)=>x<=y,is:x=>x==null,in:(x,y)=>y.slice(1,-1).split(',').includes(String(x))};
const hit=(n,q={})=>T(n).filter(r=>Object.entries(q).every(([k,v])=>['select','order','limit','on_conflict'].includes(k)||tests[String(v).split('.')[0]](r[k],String(v).slice(String(v).indexOf('.')+1))));
const store={boardId:'test',rows:async(n,q)=>hit(n,q).map(r=>({...r})),first:async(n,q)=>hit(n,q)[0]||null,patch:async(n,q,v)=>hit(n,q).map(r=>Object.assign(r,v)),remove:async(n,q)=>{const gone=hit(n,q);db[n]=T(n).filter(r=>!gone.includes(r));},
 rest:async(n,q,{body,prefer=''})=>{const t=T(n.replace('workboard_','')),keys=(q.on_conflict||'id').split(','),old=t.find(r=>keys.every(k=>r[k]===body[k]));if(old&&prefer.includes('ignore'))return [];if(old)Object.assign(old,body);else t.push({created_at:new Date(n.endsWith('push_sent')?'2099-01-01':Date.now()).toISOString(),closed:false,...body});return [body];}};
const told=[],tell=async(ids,m)=>{told.push({ids,...m});},posts=createPosts(store,{tell,env:{}}),fails=(p,s)=>assert.rejects(p,e=>e.status===s);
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
 await posts.reply(b,{postId:uid(70)});await posts.reply(b,{postId:uid(70)});assert.equal(told.length,n+2,'다시 눌러도 한 번만');assert.deepEqual(told[n+1].ids,[a.id]);
 await posts.reply(b,{postId:uid(70),text:'좋아요'});let p=(await posts.list(a)).posts.find(x=>x.id===uid(70));assert.deepEqual([p.read,p.thoughts.map(t=>t.text),p.to],[[b.id],['좋아요'],[b.id]]);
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
console.log('✓ 먼저 고정 권한·할 일 순서 규칙 / 꾸러미 나누고 합치기·프롬프트에 모든 칸');
console.log('✓ 결과 파일은 올린 본인 것만 / 목표는 정리하는 사람만·맡은 사람은 상태만 / 1-1-1 번호와 순서·완료 정도');
console.log('✓ 올리기(화면·MCP)·미리 생각·상태 권한 / 내 설정 / 반복 알림 하루 한 번(서머타임) / 투표 알림 / 할 일 알림');
