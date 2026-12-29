// Handing over, blocking and finishing a task, over an in-memory store: no accounts, DB or push services are contacted.
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createPlanning} from './cloud/planning.mjs';
import {handleMcp} from './cloud/mcp.mjs';
import {HttpError} from './cloud/store.mjs';
import {normalizeBoard} from './board-ops.js';
import {koreaToday} from './planning-dates.js';
import {assets,mime} from './cloud/assets.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const people=['가','나','다'].map((n,i)=>({id:`00000000-0000-4000-8000-00000000000${i+1}`,username:'검증 '+n})),[boss,maker,other]=people;
const board=normalizeBoard(JSON.parse(await readFile(new URL('study-spatial-seed.json',import.meta.url),'utf8'))),checks=[],errors=[],db={members:people,profiles:[],plan_items:[],plan_notes:[]},chat=[];
const matches=(row,q)=>Object.entries(q).every(([k,v])=>['order','limit','select','enabled'].includes(k)||!String(v).startsWith('eq.')||String(row[k])===v.slice(3));
const rows=async(n,q={})=>db[n].filter(r=>matches(r,q)).map(r=>({...r}));let tick=Date.now();
const store={boardId:'test',rows,first:async(n,q)=>(await rows(n,q))[0]||null,
 rest:async(n,q,{body})=>{const t=db[n.replace('workboard_','')];if(t.some(r=>r.id===body.id))return [];const row={created_at:new Date(tick+=1000).toISOString(),...body};t.push(row);return [row];},
 rpc:async(_n,p)=>{const old=db.plan_items.find(i=>i.id===p.p_id);if((old?.version||0)!==p.p_version)return {error:'conflict'};const item={why:'',done_when:'',created_by:p.p_user,...old,...p.p_value,id:p.p_id,board_id:'test',version:p.p_version+1};if(old)Object.assign(old,item);else db.plan_items.push(item);return {item};}};
let told=[],broken=false;const planning=createPlanning(store,{tell:async(ids,m)=>{if(broken)throw Error('push down');told.push({ids,...m});}});
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost'),path=url.pathname,user=people[Number(req.headers['x-test-user']||0)],json=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
 try{
  let body;if(req.method==='POST'){let raw='';for await(const c of req)raw+=c;body=JSON.parse(raw);}
  const fixed={'/api/config':{cloud:true},'/api/session':{user:{id:user.id,name:user.username,username:user.username,mustChangePassword:false}},'/api/profiles':{profiles:people.map(p=>({userId:p.id,displayName:p.username}))},'/api/meetings/list':{rooms:[]},'/api/state':{board,rev:1},'/api/presence':{peers:{}},'/api/meetings/notices':{notices:[]},'/api/planning/history':{changes:[]}}[path];if(fixed)return json(fixed);
  if(path==='/api/planning/items')return json(await planning.list());if(path==='/api/planning/save')return json(await planning.save(user,body));
  if(path==='/api/planning/notes')return json(await planning.notes(url.searchParams.get('item')));if(path==='/api/planning/note')return json(await planning.note(user,body));
  if(path==='/api/meetings/chat')return json({messages:chat,hasMore:false});if(path==='/api/meetings/send'){chat.push({id:body.id,user_id:user.id,author:user.username,text:body.text,reply_to:null,attachments:[],created_at:new Date().toISOString()});return json({ok:true});}
  if(path.startsWith('/api/'))return json({message:'unexpected '+path},404);
  const file=path==='/'?'index.html':path.slice(1);if(!assets.includes(file)){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':mime(file)});res.end(await readFile(new URL(file,import.meta.url)));
 }catch(e){json({message:e.message},e.status||500);}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,out=new URL('test-output/',import.meta.url);await mkdir(out,{recursive:true});let browser;
const shot=(p,name)=>p.screenshot({path:fileURLToPath(new URL(name,out))}),bad=status=>e=>e.status===status;
try{
 const id=randomUUID(),item={kind:'task',title:'서버 검증',why:'이유',done_when:'기준',owner_id:maker.id};
 await planning.save(boss,{id,expectedVersion:0,item});assert.deepEqual(told.map(t=>[t.ids,t.url]),[[[maker.id],'/#todos/'+id]]);
 const {why,done_when,...older}=item;await planning.save(boss,{id,expectedVersion:1,item:older});assert.equal(db.plan_items[0].why,'이유');assert.equal(told.length,1);
 await planning.save(boss,{id,expectedVersion:2,item:{...item,why:''}});assert.equal(db.plan_items[0].why,'');checks.push('맡기면 담당자에게 한 번 알림·모르는 필드는 지우지 않음');
 const say=(user,extra)=>planning.note(user,{id:randomUUID(),itemId:id,kind:'idea',body:'글',...extra});
 told=[];const same={id:randomUUID()};await say(maker,same);assert((await say(maker,same)).duplicate);await assert.rejects(say(other,same),bad(409));assert.deepEqual(told.map(t=>t.ids),[[boss.id]]);
 told=[];await say(other,{kind:'answer'});assert.deepEqual(told[0].ids.sort(),[boss.id,maker.id]);
 for(const extra of [{kind:'x'},{body:' '},{body:'가'.repeat(3001)},{kind:'result'},{kind:'result',url:'javascript:alert(1)'}])await assert.rejects(say(maker,extra),bad(400),JSON.stringify(extra));await assert.rejects(say(maker,{itemId:randomUUID()}),bad(404));checks.push('글은 한 번만·관련된 사람에게만 알림·잘못된 값 거절');
 broken=true;await say(maker);broken=false;const missing=createPlanning({...store,rows:async(n,q)=>{if(n==='plan_notes')throw new HttpError(503,'x');return rows(n,q);}});assert.deepEqual((await missing.list()).notes,[]);checks.push('알림이 실패해도 글은 저장·새 테이블이 없어도 목록은 열림');
 const mcp=(name,args,scope='workboard:read workboard:write')=>handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},{user:maker,session:{scope}},store,null,planning,null),viaAi={id:randomUUID(),itemId:id,kind:'idea',body:'AI로 남김'};
 assert((await mcp('add_task_note',viaAi,'workboard:read')).result.isError);assert(!(await mcp('add_task_note',viaAi)).result.isError);assert.equal((await mcp('get_task_notes',{itemId:id})).result.structuredContent.notes.at(-1).channel,'mcp');checks.push('AI 연결로 남기기·읽기 권한만으로는 거절');
 db.plan_items=[];db.plan_notes=[];told=[];
 // Screens: hand over on a computer, work on a phone, confirm on the computer.
 browser=await chromium.launch(process.env.TEST_BROWSER?{channel:process.env.TEST_BROWSER}:{});
 const open=async(i,options,hash='')=>{const c=await browser.newContext({deviceScaleFactor:2,...options,extraHTTPHeaders:{'x-test-user':String(i)}});await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(origin+'/'+hash);await p.locator('#planning-title:not(:empty)').waitFor();return p;};
 const phone={viewport:{width:390,height:844},isMobile:true,hasTouch:true},fits=p=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('dialog[open]')].every(d=>d.scrollWidth<=d.clientWidth));
 const a=await open(0,{viewport:{width:1280,height:1000}});await a.locator('.today-space').waitFor();assert.equal(await a.locator('#nav .nav-item').count(),5);await a.locator('#nav a[href="#todos"]').click();await a.locator('[data-sub="todos/tasks"][aria-current]').waitFor();
 await a.locator('#plan-add').click();const f=n=>a.locator(`#plan-form [name=${n}]`);await f('title').fill('국어 지문 3개와 변형 문제 준비');await f('why').fill('학생이 안다고 느낀 것과 실제로 푸는 것의 차이를 보려면, 처음 보는 <b>변형 문제</b>가 있어야 해요.');await f('done_when').fill('지문 3개와 문제, 정답이 문서에 있고 다른 팀원이 풀어봤다');await f('owner_id').selectOption(maker.id);await f('due_date').fill(koreaToday());await shot(a,'task-assign.png');
 await f('kind').selectOption('event');assert(await f('why').isHidden());await f('kind').selectOption('task');await a.locator('#plan-form [type=submit]').click();await a.locator('#plan-editor').waitFor({state:'hidden'});assert.equal(told.length,1);const task=db.plan_items[0];checks.push('오늘이 첫 화면·메뉴 다섯 개·왜와 끝의 기준을 적어 맡기기');
 const m=await open(1,phone);await m.locator('.mine-card').waitFor();assert(await fits(m));await shot(m,'task-mine-mobile.png');
 await m.locator('.mine-card').tap();await m.getByText('처음 보는 <b>변형 문제</b>가',{exact:false}).last().waitFor();assert(await fits(m));await m.locator('[data-sheet=start]').tap();await m.getByText('저장했어요.',{exact:true}).waitFor();assert.equal(task.status,'doing');assert.equal(await m.locator('[data-sheet=done]').count(),0);
 await m.locator('[data-sheet=idea]').tap();await m.locator('.sheet-form textarea').fill('변형 문제를 난이도 두 단계로 나누면 차이가 더 잘 보일 것 같아요.');await m.locator('.sheet-form [type=submit]').tap();await m.locator('.sheet-note.idea').waitFor();
 await m.locator('[data-sheet=blocked]').tap();for(const [k,v] of [['try','지문 고르기'],['did','기출 5개를 읽어봄'],['need','비문학만 쓰는지 답이 필요해요']])await m.locator(`.sheet-form [name=${k}]`).fill(v);await m.waitForTimeout(8000);assert.equal(await m.locator('.sheet-form [name=need]').inputValue(),'비문학만 쓰는지 답이 필요해요');await shot(m,'task-blocked-mobile.png');await m.locator('.sheet-form [type=submit]').tap();await m.locator('.sheet-note.blocked').waitFor();assert(await fits(m));await shot(m,'task-sheet-mobile.png');checks.push('시작·제안·막힘·쓰던 글 유지·가로 넘침 없음');
 await a.locator('.task-chip.blocked').waitFor({timeout:15000});await a.evaluate(()=>{location.hash='today';});await a.getByRole('heading',{name:/내 답을 기다려요/}).waitFor();await a.locator('.mine-card').click();await a.locator('[data-sheet=answer]').click();await a.locator('.sheet-form textarea').fill('비문학만 써요.');await a.locator('.sheet-form [type=submit]').click();await a.locator('.sheet-note.answer').waitFor();assert.equal(await a.locator('#task-sheet .task-chip').count(),0);
 await m.locator('.sheet-note.answer').waitFor({timeout:15000});await m.locator('[data-sheet=result]').tap();await m.locator('.sheet-form [name=url]').fill('https://example.com/doc');await m.locator('.sheet-form textarea').fill('다른 팀원이 풀어봤어요.');await m.locator('.sheet-form [type=submit]').tap();await m.locator('.sheet-note.result').waitFor();
 await a.locator('[data-sheet=done]').waitFor({timeout:15000});await a.locator('.sheet-note.result').waitFor();await shot(a,'task-review.png');await a.locator('[data-sheet=done]').click();await a.getByText('완료로 바꿨어요.').waitFor();assert.equal(task.status,'done');assert.equal(task.done_when,'지문 3개와 문제, 정답이 문서에 있고 다른 팀원이 풀어봤다');checks.push('답하기·결과물 확인 요청·맡긴 사람이 완료');
 const link=await open(2,phone,'#todos/'+task.id);await link.locator('#task-sheet[open]').waitFor();await link.locator('[data-sheet=close]').tap();await link.waitForFunction(()=>location.hash==='#todos/tasks');await link.evaluate(()=>{location.hash='todos/tasks';});await link.locator('[data-open-task]').tap();await link.locator('#task-sheet [data-edit-plan]').tap();await link.locator('#plan-editor[open]').waitFor();assert(await fits(link));checks.push('알림 링크로 할 일 열기·편집으로 이동');
 // The first screen and every old address.
 const event=(title,extra)=>db.plan_items.push({id:randomUUID(),board_id:'test',kind:'event',parent_id:null,title,notes:'',why:'',done_when:'',owner_id:null,start_date:koreaToday(),due_date:koreaToday(),start_time:null,due_time:null,category:'team',event_type:'회의',url:'',status:'todo',archived:false,version:1,created_by:boss.id,...extra});event('일하는 방식 정하기',{start_time:'18:30'});event('첫 회의',{start_date:'2199-01-04',due_date:'2199-01-04'});
 db.plan_items.push({...task,id:randomUUID(),title:'기록 화면에서 답 저장하기',why:'답과 확신도가 남아야 본인 예측과 AI 예측을 비교할 수 있어요.',status:'doing',version:1},{...task,id:randomUUID(),title:'실험 합격 기준 쓰기',why:'결과를 보고 기준을 바꾸지 않으려면 시작하기 전에 적어야 해요.',status:'todo',owner_id:boss.id,version:1});
 const home=await open(0,{viewport:{width:1280,height:900}});await home.getByText('일하는 방식 정하기').waitFor();await home.locator('.today-lines [name=done]').fill('쓰던 글');await home.waitForTimeout(8000);assert.equal(await home.locator('.today-lines [name=done]').inputValue(),'쓰던 글');await home.locator('.today-lines [type=submit]').click();await home.locator('.today-people [data-done=true]').waitFor();assert.equal(chat[0].text,'한 것: 쓰던 글\n막힌 것: 없음');await shot(home,'today.png');
 const pocket=await open(1,phone);await pocket.getByText('일하는 방식 정하기').waitFor();assert(await fits(pocket));await shot(pocket,'today-mobile.png');
 const places=[['todos','할 일','todos/tasks'],['todos/calendar','할 일','todos/calendar'],['todos/time','회의','todos/time'],['meetings','회의','meetings'],['chat','대화','chat/일반'],['chat/'+encodeURIComponent('체크인'),'대화','chat/체크인'],['todos/notify','대화','todos/notify'],['home','만들기','home'],['lab','만들기','lab'],['wireframe','만들기','wireframe'],['flow','만들기','flow'],['prototype','만들기','prototype'],['spatial','만들기','spatial'],['idea','만들기','idea'],['backend','만들기','backend']];
 for(const p of [home,pocket])for(const [hash,section,sub] of places){await p.evaluate(h=>{location.hash=h;},hash);await p.waitForFunction(s=>document.querySelector('#subnav [aria-current]')?.dataset.sub===s,sub);assert.equal((await p.locator('#nav [aria-current]').textContent()).trim(),section);assert(await fits(p),hash);if(['todos','chat','lab','meetings'].includes(hash)){await p.waitForTimeout(250);await p.screenshot({path:fileURLToPath(new URL((p===home?'pc-':'phone-')+hash+'.png',out))});}}
 await pocket.locator('#nav a[href="#today"]').tap();await pocket.locator('.today-space').waitFor();await home.locator('.more-menu summary').click();assert(await home.getByText('제품 자료 내보내기').isVisible());checks.push('오늘 화면·쓰던 두 줄 유지·예전 주소 15개가 컴퓨터와 폰에서 모두 열림');
 assert.deepEqual(errors,[]);console.log(checks.map(c=>'✓ '+c).join('\n'));
}finally{await browser?.close();server.close();server.closeAllConnections();}
