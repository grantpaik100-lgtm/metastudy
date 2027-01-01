// Real screens and the real meeting service over an in-memory store: no accounts, DB or external requests.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createMeetings,CHANNELS} from './cloud/meetings.mjs';
import {TOOLS,handleMcp} from './cloud/mcp.mjs';
import {normalizeBoard} from './board-ops.js';
import {assets,mime} from './cloud/assets.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const people=['가','나','다'].map((n,i)=>({id:`00000000-0000-4000-8000-00000000000${i+1}`,username:'검증 '+n}));
const board=normalizeBoard(JSON.parse(await readFile(new URL('study-spatial-seed.json',import.meta.url),'utf8')));
const chat=[],errors=[],checks=[],meetingId='11111111-1111-4111-8111-111111111111';
const matches=(row,q)=>Object.entries(q).every(([k,v])=>['order','limit','select'].includes(k)||(v==='is.null'?row[k]==null:v.startsWith('eq.')?String(row[k])===v.slice(3):v.startsWith('lt.')?row[k]<v.slice(3):true));
const db={rooms:[],media:[],call_peers:[],meeting_edits:[]};
const table=(name,q)=>db[name]?db[name].filter(r=>matches(r,q)):name==='chat'?chat.filter(r=>matches(r,q)).sort((a,b)=>b.created_at.localeCompare(a.created_at)):[];
const store={boardId:'test',rows:async(n,q)=>table(n,q),first:async(n,q)=>table(n,q)[0]||null,
 insert:async(n,row)=>{const saved={reply_to:null,room_id:null,attachments:[],created_at:new Date().toISOString(),...row};if(n==='chat')chat.push(saved);return [saved];},
 rest:async(n,_q,{body})=>{const saved={reply_to:null,room_id:null,attachments:[],created_at:new Date().toISOString(),...body};if(n==='workboard_chat')chat.push(saved);return [saved];}};
const service=createMeetings(store,{});
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost'),path=url.pathname,user=people[Number(req.headers['x-test-user']||0)];
 const json=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
 try{
  if(path==='/api/config')return json({cloud:true});
  if(path==='/api/session')return json({user:{id:user.id,name:user.username,username:user.username,mustChangePassword:false}});
  if(path==='/api/profiles')return json({profiles:people.map(p=>({userId:p.id,displayName:p.username,photoUrl:null,characterUrl:null,companionEnabled:false,version:0}))});
  if(path==='/api/state')return json({board,rev:1});
  if(path==='/api/presence')return json({peers:{}});
  if(path==='/api/meetings/notices')return json({notices:[]});
  if(path==='/api/meetings/list')return json(await service.list());if(path==='/api/meetings/detail')return json(await service.detail(url.searchParams.get('id')));
  if(path==='/api/meetings/chat')return json(await service.chat(Object.fromEntries(url.searchParams)));
  if(path==='/api/meetings/send'){let body='';for await(const c of req)body+=c;return json(await service.send(user,JSON.parse(body)));}
  if(path.startsWith('/api/'))return json({message:'unexpected '+path},404);
  const file=path==='/'?'index.html':path.slice(1);if(!assets.includes(file)){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':mime(file)});res.end(await readFile(new URL(file,import.meta.url)));
 }catch(e){json({message:e.message},e.status||500);}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const out=new URL('test-output/',import.meta.url);await mkdir(out,{recursive:true});
let browser;
try{
 assert(TOOLS.find(t=>t.name==='read_team_chat').inputSchema.properties.channel.enum.includes('체크인'));
 await assert.rejects(service.send(people[0],{id:meetingId,channel:'없는채널',text:'x'}));checks.push('서버·MCP가 체크인 채널을 허용하고 없는 채널은 거절');
 // Yesterday's entry must not count as today's.
 chat.push({id:'22222222-2222-4222-8222-222222222222',board_id:'test',channel:'체크인',room_id:null,user_id:people[2].id,author:people[2].username,text:'한 것: 어제 일\n막힌 것: 없음',reply_to:null,attachments:[],created_at:new Date(Date.now()-86400000).toISOString()});
 browser=await chromium.launch(process.env.TEST_BROWSER?{channel:process.env.TEST_BROWSER}:{});
 const open=async(i,viewport={width:1440,height:1000})=>{const c=await browser.newContext({viewport,deviceScaleFactor:2,extraHTTPHeaders:{'x-test-user':String(i)}});await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(origin+'/#chat/'+encodeURIComponent('체크인'));await p.locator('#checkin-form').waitFor();return p;};
 const a=await open(0),b=await open(1);
 const done=(p,i)=>p.locator('.checkin-person').nth(i).getAttribute('data-done');
 await a.locator('.checkin-person').nth(2).waitFor();assert.deepEqual([await done(a,0),await done(a,1),await done(a,2)],['false','false','false']);checks.push('바로가기 주소로 열기·어제 기록은 오늘로 세지 않음');
 await a.locator('#checkin-form [type=submit]').click();assert.equal(chat.length,1);
 await a.locator('[name=done]').fill('국어 지문 <b>3개</b> 고름');await a.locator('#checkin-form [type=submit]').click();
 await b.getByText('국어 지문 <b>3개</b> 고름',{exact:false}).waitFor();assert.equal(chat[1].text,'한 것: 국어 지문 <b>3개</b> 고름\n막힌 것: 없음');
 await b.waitForFunction(()=>document.querySelector('.checkin-person').dataset.done==='true');assert.equal(await done(b,1),'false');checks.push('두 줄 저장·다른 팀원 화면에 표시·오늘 남긴 사람 표시·빈 칸 거절');
 await b.locator('[data-reply]').last().click();assert(await b.locator('#checkin-form').isHidden());await b.locator('#chat-text').fill('확인했어요');await b.locator('#chat-form [type=submit]').click();
 await b.locator('blockquote').waitFor();await b.locator('#checkin-form').waitFor();assert.equal(await done(b,1),'false');checks.push('답글은 체크인으로 세지 않음·보낸 뒤 두 줄 칸 복귀');
 await b.locator('[data-channel="일반"]').click();await b.locator('#chat-form').waitFor();assert(await b.locator('#checkin-form').isHidden());checks.push('다른 채널은 기존 입력창 유지');
 await b.goto(origin+'/#meetings');await b.locator('#new-meeting').waitFor();assert(await b.locator('#checkin-form').isHidden());checks.push('음성회의 화면에는 표시되지 않음');
 // A 45-minute meeting: every line reaches the AI once, in time order, in readable parts.
 const began=Date.parse('2027-01-04T09:00:00Z'),clip=(who,i,transcript)=>({id:`${who}-${i}`,board_id:'test',room_id:meetingId,kind:'audio',ready:true,deleted_at:null,author:people[who].username,user_id:people[who].id,name:'x.webm',started_at:new Date(began+i*20000).toISOString(),expires_at:'2027-02-03T09:00:00Z',duration:20,transcript,transcript_version:transcript?1:0});
 db.rooms.push({id:meetingId,board_id:'test',title:'주간 <회의>',created_by:people[0].id,created_at:new Date(began).toISOString(),ended_at:new Date(began+27e5).toISOString(),recording:false,summary:{},summary_version:0,summary_at:null,links:[]});
 for(let i=0;i<135;i++)for(const who of [0,1,2])db.media.push(clip(who,i,{segments:[{start:who*6,end:who*6+5,text:`조각 ${i}-${who} 결정한 내용과 다음에 할 일을 이야기하는 문장입니다`}]}));
 const read=async(part,room=meetingId)=>(await handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_meeting',arguments:{roomId:room,...(part?{part}:{})}}},{user:people[0],session:{scope:'workboard:read'}},store,service,null,null)).result;
 let part=1,all='',count=0;do{const r=(await read(part)).structuredContent;assert(JSON.stringify(r).length<20000);all+=r.transcript;part=r.next_part;count++;}while(part);assert(count>1);
 const order=[...all.matchAll(/조각 (\d+)-(\d)/g)].map(m=>m[1]*3+Number(m[2]));assert.deepEqual(order,Array.from({length:405},(_,i)=>i));assert.match(all,/^\[0:00\] 검증 가: /);assert((await read(count+1)).isError);checks.push('45분 회의도 AI가 나눠서 빠짐없이 시간순으로 읽음');
 db.media.push(clip(0,135,null));assert.equal((await read()).structuredContent.recordings.not_transcribed,1);
 await a.goto(origin+'/#meetings/'+meetingId);await a.locator('#meeting-steps [aria-current=step]').getByText('글로 바꾸기').waitFor();assert.match(await a.locator('#meeting-steps').textContent(),/1개 남음/);assert.match(new URL(await a.locator('#claude-summary').getAttribute('href')).searchParams.get('q'),new RegExp(meetingId));assert.equal(await a.locator('#claude-summary-web').getAttribute('href'),(await a.locator('#claude-summary').getAttribute('href')).replace('claude:','https:'));await a.locator('#meeting-steps').scrollIntoViewIfNeeded();await a.screenshot({path:fileURLToPath(new URL('meeting-steps.png',out))});
 db.media.pop();db.rooms[0].summary_version=1;await a.waitForFunction(()=>document.querySelectorAll('#meeting-steps [data-done=true]').length===3);checks.push('회의 화면이 다음 할 일을 안내하고 Claude로 정리를 넘김');
 await a.goto(origin+'/#chat/'+encodeURIComponent('체크인'));await a.locator('#checkin-form').waitFor();
 await a.screenshot({path:fileURLToPath(new URL('checkin.png',out))});
 const m=await open(1,{width:390,height:844});await m.locator('.checkin-person').nth(2).waitFor();assert(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await m.locator('#checkin-form').scrollIntoViewIfNeeded();await m.screenshot({path:fileURLToPath(new URL('checkin-mobile.png',out))});checks.push('모바일 가로 넘침 없음');
 assert.deepEqual(errors,[]);console.log(checks.map(c=>'✓ '+c).join('\n'));
}finally{await browser?.close();server.close();server.closeAllConnections();}
