// Real screens and the real meeting service over an in-memory store: no accounts, DB or external requests.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createMeetings,CHANNELS} from './cloud/meetings.mjs';
import {TOOLS} from './cloud/mcp.mjs';
import {normalizeBoard} from './board-ops.js';
import {assets,mime} from './cloud/assets.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const people=['가','나','다'].map((n,i)=>({id:`00000000-0000-4000-8000-00000000000${i+1}`,username:'검증 '+n}));
const board=normalizeBoard(JSON.parse(await readFile(new URL('study-spatial-seed.json',import.meta.url),'utf8')));
const chat=[],errors=[],checks=[],meetingId='11111111-1111-4111-8111-111111111111';
const matches=(row,q)=>Object.entries(q).every(([k,v])=>['order','limit','select'].includes(k)||(v==='is.null'?row[k]==null:v.startsWith('eq.')?String(row[k])===v.slice(3):v.startsWith('lt.')?row[k]<v.slice(3):true));
const table=(name,q)=>name==='chat'?chat.filter(r=>matches(r,q)).sort((a,b)=>b.created_at.localeCompare(a.created_at)):[];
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
  if(path==='/api/meetings/list')return json({rooms:[],channels:CHANNELS});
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
 await a.screenshot({path:fileURLToPath(new URL('checkin.png',out))});
 const m=await open(1,{width:390,height:844});await m.locator('.checkin-person').nth(2).waitFor();assert(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await m.locator('#checkin-form').scrollIntoViewIfNeeded();await m.screenshot({path:fileURLToPath(new URL('checkin-mobile.png',out))});checks.push('모바일 가로 넘침 없음');
 assert.deepEqual(errors,[]);console.log(checks.map(c=>'✓ '+c).join('\n'));
}finally{await browser?.close();server.close();server.closeAllConnections();}
