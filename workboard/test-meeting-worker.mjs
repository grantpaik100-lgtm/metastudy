// 맥 변환 프로그램과 서버를 함께 검증한다. 메모리 안의 가짜 저장소만 쓰므로 운영 DB와 .env.local이 필요 없다.
// WORKER_PYTHON과 TEST_AUDIO를 주면 가짜 변환기 대신 실제 Whisper로 시험한다.
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,chmodSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createHandler} from './cloud/handler.mjs';
import {createAuth} from './cloud/auth.mjs';
import {createMeetings} from './cloud/meetings.mjs';
const T={rooms:[],media:[],members:[],sessions:[],chat:[],call_peers:[],call_signals:[],meeting_edits:[],meeting_notices:[],meeting_reads:[]},value=v=>v===null||v===undefined?'null':String(v);
const match=(row,q)=>Object.entries(q).every(([k,c])=>{if(['order','limit','select','on_conflict'].includes(k))return true;const [,op,x]=/^(\w+)\.(.*)$/s.exec(c);const v=value(row[k]);
 if(op==='eq'||op==='is')return v===x;if(op==='gt')return v>x;if(op==='gte')return v>=x;if(op==='lt')return v<x;if(op==='in')return x.slice(1,-1).split(',').includes(v);throw new Error('filter '+c);});
const rows=async(t,q)=>{let r=T[t].filter(x=>match(x,q));const [key,dir]=(q.order||'').split(',')[0].split('.');if(key)r=r.toSorted((a,b)=>(value(a[key])<value(b[key])?-1:1)*(dir==='desc'?-1:1));return structuredClone(r.slice(0,q.limit||1000));};
const store={boardId:'t',rows,first:async(t,q)=>(await rows(t,{...q,limit:1}))[0]||null,
 rest:async(p,q,{body})=>{const t=p.replace('workboard_',''),keys=q.on_conflict.split(',');if(T[t].some(x=>keys.every(k=>x[k]===body[k])))return [];const row={id:randomUUID(),created_at:new Date().toISOString(),...body};T[t].push(row);return [row];},
 insert:async(t,b)=>{T[t].push(...[b].flat().map(x=>t==='sessions'?{consumed:false,...x}:x));return [b].flat();},patch:async(t,q,b)=>T[t].filter(x=>match(x,q)).map(x=>Object.assign(x,b)),
 rpc:async(name,a)=>{if(name==='workboard_rate_limit')return true;if(name==='workboard_join_call'){T.call_peers.push({id:a.p_peer,room_id:a.p_room,user_id:a.p_user,seen_at:new Date().toISOString(),joined_at:new Date(Date.now()+T.call_peers.length).toISOString()});return {ok:true};}const r=T.rooms.find(r=>r.id===a.p_room&&r.summary_version===a.p_version);if(!r)return false;Object.assign(r,{summary:a.p_value,summary_version:a.p_version+1,summary_by:a.p_actor});return true;}};
const audio=process.env.TEST_AUDIO?readFileSync(process.env.TEST_AUDIO):Buffer.from('audio');
let handler;const server=http.createServer((q,s)=>{const p=q.url;if(p.startsWith('/storage/v1/object/sign/')){s.end(JSON.stringify({signedURL:'/file'}));}else if(p==='/storage/v1/file')s.end(audio);else handler(q,s);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
handler=createHandler({store,origin,env:{SUPABASE_URL:origin,SUPABASE_SERVICE_ROLE_KEY:'x'}});
const auth=createAuth(store,origin),user={id:randomUUID(),username:'검증',enabled:true,password_changed:true};T.members.push(user);
const token=await auth.issue(user,'personal'),readOnly=await auth.issue(user,'personal',{scope:'workboard:read'}),access=await auth.issue(user,'access');
const ago=m=>new Date(Date.now()-m*60000).toISOString();
const room=(title,extra={})=>{const r={id:randomUUID(),board_id:'t',title,created_at:ago(60),ended_at:ago(5),recording:false,summary:{},summary_version:0,...extra};T.rooms.push(r);return r;};
const clip=(r,extra={})=>{const c={id:randomUUID(),board_id:'t',room_id:r.id,author:'검증',kind:'audio',name:'a',mime:'audio/webm',object_path:'t/x',ready:true,deleted_at:null,started_at:ago(30),duration:20,transcript:null,transcript_version:0,...extra};T.media.push(c);return c;};
const peerOf=(r,m=0)=>T.call_peers.push({id:randomUUID(),room_id:r.id,user_id:user.id,seen_at:ago(m),joined_at:ago(50)});
const done=room('끝난 회의'),live=room('진행 중',{ended_at:null,recording:true}),written=room('사람이 정리함',{summary_version:1,summary:{overview:'사람'}});
const left=room('녹음을 끄지 않고 나감',{ended_at:null,recording:true});peerOf(live);peerOf(left,40);clip(left,{started_at:ago(45),transcript:{segments:[]},transcript_version:1});
const paused=room('녹음만 끄고 통화 중',{ended_at:null});peerOf(paused);clip(paused,{transcript:{segments:[]},transcript_version:1});
const a=clip(done),b=clip(live,{started_at:ago(1)}),c=clip(written),gone=clip(done,{deleted_at:ago(1)}),edited=clip(done,{transcript:{segments:[{start:0,end:1,text:'사람이 고친 글 '.repeat(30)}]},transcript_version:1});
const get=(path,{as=token,...o}={})=>fetch(origin+path,{...o,headers:{...(as?{Authorization:'Bearer '+as}:{}),'Content-Type':'application/json'}});
const dir=mkdtempSync(join(tmpdir(),'worker-'));
const run=(env={})=>new Promise(r=>{const p=spawn(process.env.WORKER_PYTHON||'python3',['meeting-worker/worker.py','--once'],{cwd:new URL('.',import.meta.url),env:{...process.env,MEETING_URL:origin,MEETING_TOKEN:token,MEETING_QUIET:'1',...env}});let out='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>out+=d);p.on('close',()=>r(out));});
try{
 // 권한: 토큰 없음·읽기 전용·AI 연결 토큰, 그리고 다른 주소로 넓어지지 않는지
 assert.equal((await get('/api/meetings/pending',{as:null})).status,401);
 assert.equal((await get('/api/meetings/pending',{as:access})).status,403);
 assert.equal((await get('/api/meetings/transcript',{as:readOnly,method:'POST',body:'{}'})).status,403);
 assert.equal((await get('/api/meetings/list')).status,401);assert.equal((await get('/api/state')).status,401);
 assert.equal((await get('/api/meetings/delete',{method:'POST',body:JSON.stringify({roomId:done.id,title:done.title})})).status,403);
 const work=await(await get('/api/meetings/pending')).json();
 assert.deepEqual(work.clips.map(x=>x.id).sort(),[a.id,b.id,c.id].sort());assert.equal(work.recording,true);assert.deepEqual(work.toSummarize.map(x=>x.id),[left.id]);left.summary_version=1;
 // 녹음: 들어가기만 해서는 켜지지 않는다. 누가 켜면 늦게 온 사람도 녹음 중이고, 모두 나간 뒤 다시 모이면 꺼져 있다.
 const meetings=createMeetings(store,{}),fresh=room('새 회의',{ended_at:null,summary_version:1}),enter=async()=>{const peerId=randomUUID();return {peerId,...await meetings.call(user,{action:'join',roomId:fresh.id,peerId})};};
 const one=await enter();assert.equal(one.room.recording,false);
 await meetings.updateRoom(user,{action:'record',roomId:fresh.id,peerId:one.peerId,recording:true});const two=await enter();assert.equal(two.room.recording,true);
 for(const p of [one,two])await meetings.call(user,{action:'leave',roomId:fresh.id,peerId:p.peerId});assert.equal((await enter()).room.recording,false);
 // 회의 시작·끝 알림: 동시에 들어오거나 나갔다 와도 한 번씩, 본인은 빼고. 창을 닫아 끝난 회의도 10분 뒤에 알린다.
 fresh.ended_at=ago(0);const mates=[1,2].map(n=>({id:randomUUID(),username:'동료'+n,enabled:true,password_changed:true}));T.members.push(...mates);
 const told=[],calls=createMeetings(store,{},{tell:async(ids,m)=>told.push([m.title,m.body,m.url,ids.length,ids.includes(user.id)])}),join1=(r,who=user)=>{const peerId=randomUUID();return calls.call(who,{action:'join',roomId:r.id,peerId}).then(()=>({who,peerId}));},go=(r,p)=>calls.call(p.who,{action:'leave',roomId:r.id,peerId:p.peerId});
 const pressed=room('종료 누름',{ended_at:null,summary_version:1}),shut=room('창 닫음',{ended_at:null,summary_version:1}),unused=room('안 쓴 방',{ended_at:null,summary_version:1});
 const both=await Promise.all([join1(pressed),join1(pressed,mates[0])]);assert.equal(told.length,1,'동시 입장에도 한 번');
 await go(pressed,both[0]);await join1(pressed);assert.equal(told.length,1,'다시 들어와도 그대로');
 await Promise.all([1,2].map(()=>calls.updateRoom(user,{action:'end',roomId:pressed.id})));assert.deepEqual(told.at(-1),['음성회의가 끝났어요','종료 누름','/#meetings/'+pressed.id,2,false]);assert.equal(told.length,2);
 await calls.updateRoom(user,{action:'end',roomId:unused.id});assert.equal(told.length,2,'아무도 안 들어온 방은 알리지 않는다');
 const p1=await join1(shut);assert.deepEqual(told.at(-1),['음성회의가 시작됐어요','창 닫음','/#meetings/'+shut.id,2,false]);await go(shut,p1);
 assert.equal(await calls.closeEmpty(Date.now()+5*60000),0,'잠깐 나간 것은 끝이 아니다');assert.equal(shut.ended_at,null);
 assert.equal(await calls.closeEmpty(Date.now()+11*60000),1);assert(shut.ended_at);assert.deepEqual(told.at(-1).slice(0,4),['음성회의가 끝났어요','창 닫음','/#meetings/'+shut.id,3]);
 { // 오래전에 비어 있던 옛 회의는 알림 없이 닫힌다.
  shut.ended_at=null;const n=told.length;assert.equal(await calls.closeEmpty(Date.now()+3*3600000),1);assert(shut.ended_at);assert.equal(told.length,n);live.ended_at=null;
 }
 assert.equal(await calls.closeEmpty(Date.now()+20*60000),0);assert.equal(told.length,4);assert.equal(live.ended_at,null);
 await createMeetings(store,{},{tell:async()=>{throw new Error('전송 실패');}}).call(user,{action:'join',roomId:room('알림 실패',{ended_at:null,summary_version:1}).id,peerId:randomUUID()});
 const engine=join(dir,'engine.py'),fake=join(dir,'claude'),said=join(dir,'said');
 writeFileSync(engine,`import sys,json\nfor l in sys.stdin:\n  assert open(json.loads(l)['path'],'rb').read()\n  print('noise');print('RESULT '+json.dumps({'segments':[{'start':1,'end':25,'text':'회의에서 한 말 '*20}]}),flush=True)\n`);
 writeFileSync(fake,`#!/bin/sh\ncat > "${said}"\necho "$@" >> "${said}"\necho '여기 있어요 {"overview":"개요","decisions":"","openQuestions":"없음","actions":["하나","둘"]}'\n`);chmodSync(fake,0o755);
 const env={MEETING_CLAUDE:fake,...(process.env.TEST_AUDIO?{}:{MEETING_ENGINE:JSON.stringify(['python3','-u',engine])})};
 const log=await run(env);
 for(const x of [a,b,c]){assert(x.transcript?.segments.length,log);assert.equal(x.transcript_version,1);assert(x.transcript.segments.every(s=>s.end<=22));}
 assert.match(edited.transcript.segments[0].text,/^사람이 고친 글/);assert.equal(gone.transcript,null);
 if(process.env.TEST_AUDIO)console.log(a.transcript.segments);
 assert.equal(done.summary_version,0,'한 번에 변환과 초안을 섞지 않는다');
 const log2=await run(env);
 assert.equal(done.summary_version,1,log2);assert.match(done.summary.overview,/자동 초안/);assert.equal(done.summary.actions,'- 하나\n- 둘');assert.match(done.summary_by,/AI/);
 assert.equal(live.summary_version,0,'진행 중인 회의는 정리하지 않는다');assert.equal(written.summary.overview,'사람');
 const input=readFileSync(said,'utf8');assert.match(input,/사람이 고친 글/);assert.match(input,/--tools\s+--strict-mcp-config/);
 assert.match(await run({MEETING_TOKEN:'x'.repeat(43)}),/만료/);
 console.log('PASS 회의 시작·끝 알림 한 번씩 · 녹음은 눌렀을 때만 · 권한 · 변환 · 사람이 쓴 글 보존 · 진행 중 회의 제외 · 자동 초안 · 만료 토큰');
}finally{server.close();rmSync(dir,{recursive:true});}
