// 로컬 미리보기: 실제 화면과 서버 코드를 그대로 쓰되, 저장소만 이 컴퓨터의 파일(data/preview.json)로 바꾼다.
// 외부로 나가는 요청은 모두 막는다. 실제 작업판, 팀원 알림, Supabase에는 닿지 않는다.
// 실행: node --watch preview-local.mjs  →  http://localhost:4180  (?as=2, ?as=3 이면 다른 팀원 화면)
import http from 'node:http';
import {copyFileSync,existsSync,mkdirSync,readFileSync,statSync,watch,writeFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createHandler} from './cloud/handler.mjs';
import {hash} from './cloud/auth.mjs';
import {assets,mime} from './cloud/assets.mjs';
import {normalizeBoard} from './board-ops.js';
const PORT=Number(process.env.PORT)||4180,origin=`http://localhost:${PORT}`,BOARD='studymeta',DB=origin;
const at=name=>new URL(name,import.meta.url),FILE=at('data/preview.json'),now=()=>new Date().toISOString();
mkdirSync(at('data/preview-files/'),{recursive:true});
const saved=existsSync(FILE)?JSON.parse(readFileSync(FILE,'utf8')):{};
const db={members:[1,2,3].map(n=>({id:`00000000-0000-4000-8000-00000000000${n}`,username:'팀원 '+n})),plan_items:[],...saved};
db.members=db.members.map(m=>({enabled:true,password_changed:true,created_at:now(),...m}));
db.boards??=[{id:BOARD,rev:1,board:normalizeBoard(JSON.parse(readFileSync(at('study-spatial-seed.json'),'utf8')))}];
const tokens=db.members.map(m=>hash('preview'+m.id)),later=new Date(Date.now()+365*864e5).toISOString();
const session=(user_id,token_hash,kind)=>({token_hash,user_id,kind,consumed:false,family_id:randomUUID(),label:'AI 연결',client_id:null,scope:'workboard:read workboard:write',resource:origin+'/mcp',expires_at:later,created_at:now()});
db.sessions=[...db.members.map((m,i)=>session(m.id,hash(tokens[i]),'web')),session(db.members[0].id,'ai','personal')];
let timer;const save=()=>{clearTimeout(timer);timer=setTimeout(()=>{const {sessions,presence,...keep}=db;keep.presence=(presence||[]).filter(p=>/^(focus|prefs|order|seen)\|/.test(p.client_id));writeFileSync(FILE,JSON.stringify(keep,null,1));},200);};
// 화면이 쓰는 만큼만 흉내 낸 PostgREST.
const tests={eq:(a,b)=>String(a)===b,neq:(a,b)=>String(a)!==b,gt:(a,b)=>a>b,gte:(a,b)=>a>=b,lt:(a,b)=>a<b,lte:(a,b)=>a<=b,is:(a,b)=>b==='null'?a==null:String(a)===b,in:(a,b)=>b.slice(1,-1).split(',').includes(String(a))};
const known=new Set(['order','limit','select','on_conflict']);
const matching=(rows,q)=>rows.filter(r=>[...q].every(([k,v])=>{if(known.has(k))return true;const dot=v.indexOf('.'),test=tests[v.slice(0,dot)];if(!test)throw Error('미리보기에 없는 조건: '+v);return test(r[k],v.slice(dot+1));}));
let signalId=Date.now();
const defaults={get call_signals(){return {id:++signalId};},get meeting_notices(){return {id:randomUUID()};},plan_notes:{url:'',document:''},media:{ready:false,deleted_at:null,expires_at:null,transcript:null},rooms:{ended_at:null,recording:false,summary:{},summary_version:0,links:[]},chat:{text:'',room_id:null,reply_to:null,attachments:[]},polls:{closed:false,version:1},announcements:{result:null}};
const rpc={
 workboard_rate_limit:()=>true,
 workboard_join_call:p=>{const r=(db.rooms||[]).find(x=>x.id===p.p_room),on=(db.call_peers??=[]).filter(x=>x.room_id===p.p_room&&x.id!==p.p_peer&&x.seen_at>new Date(Date.now()-45000).toISOString());if(!r||r.ended_at)return {error:'closed'};if(on.some(x=>x.user_id===p.p_user))return {error:'duplicate'};
  const old=db.call_peers.find(x=>x.id===p.p_peer);if(old)old.seen_at=now();else db.call_peers.push({id:p.p_peer,room_id:p.p_room,user_id:p.p_user,name:db.members.find(m=>m.id===p.p_user)?.username,muted:true,sharing:false,seen_at:now(),joined_at:now()});return {ok:true};},
 workboard_commit:p=>{const b=db.boards[0];if(b.rev!==p.p_expected_rev)return {conflict:true};b.board=p.p_board;b.rev++;(db.changes??=[]).push({board_id:BOARD,rev:b.rev,request_id:p.p_request_id,user_id:p.p_user_id,actor:db.members.find(m=>m.id===p.p_user_id)?.username,channel:p.p_channel,reason:p.p_reason,operations:p.p_operations,created_at:now()});return {ok:true,rev:b.rev};},
 workboard_save_plan_item:p=>{
  const v=p.p_value,old=db.plan_items.find(i=>i.id===p.p_id),parent=db.plan_items.find(i=>i.id===v.parent_id&&!i.archived);
  if((old?.version||0)!==p.p_version)return {error:'conflict'};if(old&&old.kind!==v.kind)return {error:'kind'};
  if(v.parent_id&&parent?.kind!=={goal:'phase',task:'goal'}[v.kind])return {error:'parent'};
  if(v.archived&&db.plan_items.some(i=>i.parent_id===p.p_id&&!i.archived))return {error:'children'};
  const before=old?{...old}:null,item=Object.assign(old||{why:'',done_when:'',created_by:p.p_user,created_at:now()},v,{id:p.p_id,board_id:BOARD,version:p.p_version+1,updated_by:p.p_user,updated_at:now()});if(!old)db.plan_items.push(item);
  (db.plan_edits??=[]).push({id:db.plan_edits.length+1,board_id:BOARD,item_id:item.id,actor:p.p_actor,channel:p.p_channel,before_value:before,after_value:{...item},created_at:now()});return {item};},
 workboard_cast_vote:p=>{const poll=(db.polls||[]).find(x=>x.id===p.p_poll);if(!poll)return {error:'missing'};if(poll.closed)return {error:'closed'};db.votes=(db.votes||[]).filter(v=>v.poll_id!==poll.id||v.user_id!==p.p_user);if(p.p_choice!==null)db.votes.push({poll_id:poll.id,user_id:p.p_user,choice:p.p_choice});return {ok:true};}
};
function rest(url,{method='GET',headers={},body}={}){
 const q=url.searchParams,name=url.pathname.split('/rest/v1/')[1],data=body?JSON.parse(body):null;
 if(name.startsWith('rpc/')){const run=rpc[name.slice(4)];if(!run)throw Error('미리보기에 없는 기능: '+name);const result=run(data);save();return result;}
 const table=name.replace('workboard_',''),rows=db[table]??=[];
 const show=list=>list.map(r=>table==='profiles'?{...r,has_photo:!!r.photo_data,has_character:!!r.character_data}:{...r});
 if(method==='GET'){
  let out=matching(rows,q);const order=(q.get('order')||'').split(',').filter(Boolean).map(o=>o.split('.'));
  out=out.slice().sort((a,b)=>{for(const [k,dir] of order){const c=a[k]<b[k]?-1:a[k]>b[k]?1:0;if(c)return dir==='desc'?-c:c;}return 0;});
  return show(out.slice(0,Number(q.get('limit'))||undefined));}
 if(method==='POST'){
  const keys=(q.get('on_conflict')||'id').split(','),old=rows.find(r=>keys.every(k=>r[k]!==undefined&&r[k]===data[k])),prefer=headers.Prefer||'';
  if(old&&prefer.includes('ignore-duplicates'))return [];
  const row=old?Object.assign(old,data):{created_at:now(),...defaults[table],...data};if(!old)rows.push(row);save();return show([row]);}
 const hit=matching(rows,q);
 if(method==='PATCH')hit.forEach(r=>Object.assign(r,data));
 if(method==='DELETE')db[table]=rows.filter(r=>!hit.includes(r));
 save();return show(hit);
}
// Files stay on this Mac, in data/preview-files, behind the same addresses the real storage uses.
const fileAt=path=>{const id=path.split('/').pop();return /^[0-9a-f-]{36}$/i.test(id)?at('data/preview-files/'+id):null;};
function storage(path,method){
 const file=fileAt(path),rest=path.replace('/storage/v1','');if(!file)return new Response('',{status:400});
 if(method==='POST'&&rest.startsWith('/object/upload/sign/'))return Response.json({url:rest+'?token=preview'});
 if(rest.startsWith('/object/info/'))return existsSync(file)?Response.json({size:statSync(file).size}):new Response('',{status:404});
 if(method==='POST'&&rest.startsWith('/object/sign/'))return Response.json({signedURL:rest+'?token=preview'});
 return new Response('미리보기에 없는 파일 기능이에요.',{status:503});
}
async function serveFile(req,res,url){
 const file=fileAt(url.pathname),row=file&&(db.media||[]).find(m=>m.id===url.pathname.split('/').pop());if(!row){res.writeHead(404);return res.end();}
 if(req.method==='PUT'&&url.pathname.includes('/upload/sign/')){if(req.headers.origin!==origin||row.ready){res.writeHead(403);return res.end();}const parts=[];let n=0;for await(const c of req){n+=c.length;if(n>10*1024*1024){res.writeHead(413);return res.end();}parts.push(c);}writeFileSync(file,Buffer.concat(parts));res.writeHead(200);return res.end('{}');}
 if(req.method!=='GET'||!existsSync(file)){res.writeHead(404);return res.end();}
 const picture=/^image\/(png|jpeg|gif|webp)$/.test(row.mime)&&!url.searchParams.has('download');
 res.writeHead(200,{'Content-Type':picture?row.mime:'application/octet-stream','X-Content-Type-Options':'nosniff','Content-Security-Policy':'sandbox',...(picture?{}:{'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`})});res.end(readFileSync(file));
}
globalThis.fetch=async(input,options)=>{
 if(process.env.PREVIEW_DELAY)await new Promise(r=>setTimeout(r,Number(process.env.PREVIEW_DELAY))); // 속도를 잴 때만: 저장소까지 가는 시간을 흉내 낸다
 const url=new URL(input);if(url.origin===DB&&url.pathname.startsWith('/storage/v1/'))return storage(url.pathname,options?.method||'GET');
 if(url.origin!==DB||!url.pathname.startsWith('/rest/v1/'))return new Response('미리보기에서는 외부로 보내지 않아요.',{status:503});
 try{return Response.json(rest(url,options));}catch(error){console.error(error.message);return new Response('',{status:500});}
};
const handler=createHandler({origin,env:{SUPABASE_URL:DB,SUPABASE_SERVICE_ROLE_KEY:'preview',WORKBOARD_BOARD_ID:BOARD,WORKBOARD_NICKNAMES:existsSync(at('data/nicknames.json'))?readFileSync(at('data/nicknames.json'),'utf8'):''}});
// 예시는 이 미리보기에만 있다. 지우는 주소와 버튼도 이 파일에만 있어서 실제 작업판에는 없다.
function clearSamples(){
 const marked=new Set((db.chat||[]).filter(c=>c.attachments?.[0]?.sample||c.text?.startsWith('예시 · ')).map(c=>c.id)),steps=new Set(db.plan_items.filter(i=>i.notes?.startsWith('예시 단계')).map(i=>i.id));
 mkdirSync(at('data/undo/'),{recursive:true});writeFileSync(FILE,JSON.stringify({...db,sessions:undefined},null,1));copyFileSync(FILE,at(`data/undo/before-clear-${Date.now()}.json`));
 db.chat=(db.chat||[]).filter(c=>!marked.has(c.id)&&!marked.has(c.reply_to));db.polls=(db.polls||[]).filter(p=>!marked.has(p.id));db.votes=(db.votes||[]).filter(v=>!marked.has(v.poll_id));
 db.plan_items=db.plan_items.filter(i=>!steps.has(i.id));db.plan_notes=(db.plan_notes||[]).filter(n=>!steps.has(n.item_id));
 for(const i of db.plan_items){
  const text=db.sampleTexts?.[i.id];if(text)for(const k of ['why','done_when'])if(i[k]===text[k])i[k]='';
  if(i.notes?.startsWith('예시'))Object.assign(i,{owner_id:null,due_date:null,due_time:null,notes:i.notes.split('\n').slice(1).join('\n').trim(),version:i.version+1});
 }
 delete db.sampleTexts;save();
}
// 화면 파일을 저장하면 열려 있는 창이 새로고침된다. 주소의 #은 그대로 남는다.
const open=new Set(),boot=randomUUID();let wait;
watch(fileURLToPath(at('./')),(_,name)=>{if(!/\.(html|css|js|png)$/.test(name||''))return;clearTimeout(wait);wait=setTimeout(()=>{for(const r of open)r.write('data: reload\n\n');},150);});
const live=`<script>{let first;const s=new EventSource('/__live');s.onmessage=e=>{if(e.data==='reload'||first&&first!==e.data)location.reload();first??=e.data;};if(!/preview_as=[23]/.test(document.cookie)){const b=document.createElement('button');b.type='button';b.textContent='예시 한 번에 지우기 (미리보기)';b.onclick=async()=>{if(!confirm('"예시"라고 표시된 것을 모두 지울까요? 예시 요청·투표·이슈·피드백과 예시 단계가 사라지고, 예시로 넣은 담당·마감도 비워져요.'))return;const r=await fetch('/__samples/clear',{method:'POST'});if(r.ok)location.reload();};document.querySelector('.more-menu>div')?.append(b);}}</script><style>#preview-badge{left:14px}#preview-badge{bottom:5px}@media(max-width:1100px){#preview-badge{left:3px;font-size:10px!important;padding:3px 6px!important}}@media(max-width:619px){#preview-badge{display:none!important}}</style><div id="preview-badge" style="position:fixed;z-index:9999;padding:3px 10px;border-radius:99px;background:#1f7a4d;color:#fff;font:600 12px/1.4 system-ui;pointer-events:none">로컬 미리보기</div>`;
http.createServer(async(req,res)=>{
 if(req.headers.host!==`localhost:${PORT}`){res.writeHead(302,{Location:origin+req.url});return res.end();}
 const url=new URL(req.url,origin),path=url.pathname,as=Number(url.searchParams.get('as'));
 if(path==='/__live'){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});res.write(`data: ${boot}\n\n`);open.add(res);req.on('close',()=>open.delete(res));return;}
 if(path==='/__samples/clear'){if(req.method!=='POST'||req.headers.origin!==origin||/preview_as=[23]/.test(req.headers.cookie||'')){res.writeHead(403);return res.end();}clearSamples();res.writeHead(200);return res.end('{}');}
 if(as>=1&&as<=db.members.length){res.writeHead(302,{Location:'/','Set-Cookie':`preview_as=${as}; Path=/; SameSite=Lax`});return res.end();}
 if(path.startsWith('/storage/v1/'))return serveFile(req,res,url);
 if(path.startsWith('/api/')||path==='/mcp'){const who=Number(/preview_as=(\d)/.exec(req.headers.cookie||'')?.[1])||1;req.headers.cookie='workboard_local='+tokens[who-1];return handler(req,res);}
 const file=path==='/'?'index.html':path.slice(1);if(!assets.includes(file)){res.writeHead(404);return res.end();}
 try{let body=await readFile(at(file));if(file==='index.html')body=body.toString().replace('</body>',live+'</body>');res.writeHead(200,{'Content-Type':mime(file),'Cache-Control':'no-store'});res.end(body);}catch{res.writeHead(404);res.end();}
}).listen(PORT,'localhost',()=>console.log('로컬 미리보기: '+origin));
