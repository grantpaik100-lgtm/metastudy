// "What I am looking at": per person, same through the API's function and MCP, never mixed into who is online. In-memory store only.
import assert from 'node:assert/strict';
import {createPlanning} from './cloud/planning.mjs';
import {handleMcp,TOOLS} from './cloud/mcp.mjs';
const [a,b]=[1,2].map(n=>({id:`00000000-0000-4000-8000-00000000000${n}`,username:'검증 '+n})),item={id:'00000000-0000-4000-8000-0000000000aa',board_id:'test',kind:'task',title:'고른 일',why:'이유',done_when:'기준',notes:'',status:'todo',version:3,archived:false},db={presence:[],plan_items:[item],plan_notes:[]};
const rows=async(n,q={})=>db[n].filter(r=>Object.entries(q).every(([k,v])=>!String(v).startsWith('eq.')||String(r[k])===v.slice(3)));
const store={boardId:'test',rows,first:async(n,q)=>(await rows(n,q))[0]||null,rest:async(n,q,{body})=>{const t=db[n.replace('workboard_','')],old=t.find(r=>r.client_id===body.client_id);if(old)Object.assign(old,body);else t.push({...body});return null;}};
const planning=createPlanning(store),mcp=async(user,scope='workboard:read')=>(await handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_current_focus',arguments:{userId:a.id}}},{user,session:{scope}},store,null,planning,null)).result;
assert(TOOLS.find(t=>t.name==='get_current_focus').annotations.readOnlyHint);
assert.equal((await planning.focus(a)).focus,null);await planning.setFocus(a,{itemId:item.id});
const own=(await planning.focus(a)).focus;assert.deepEqual([own.title,own.why,own.done_when,own.version,own.stale],['고른 일','이유','기준',3,false]);
assert.deepEqual((await mcp(a)).structuredContent.focus,own);assert.equal((await mcp(b)).structuredContent.focus,null);assert((await mcp(a,'')).isError);
await assert.rejects(planning.setFocus(a,{itemId:'00000000-0000-4000-8000-0000000000bb'}),e=>e.status===404);await assert.rejects(planning.setFocus(a,{itemId:'x'}),e=>e.status===400);
db.presence[0].seen_at=new Date(Date.now()-3*3600e3).toISOString();assert.equal((await planning.focus(a)).focus.stale,true);
await planning.setFocus(a,{itemId:null});assert.equal((await planning.focus(a)).focus,null);assert.equal(db.presence.length,1);
// "이거 내일까지로": only the deadline changes, every other field survives.
db.plan_items[0]={...item,parent_id:null,notes:'메모',owner_id:null,start_date:null,due_date:null,start_time:null,due_time:null,category:'team',event_type:'기타',url:'https://example.com/'};store.rpc=async(_n,p)=>{const old=db.plan_items[0];if(old.version!==p.p_version)return {error:'conflict'};Object.assign(old,p.p_value,{version:old.version+1});return {item:old};};
await planning.setFocus(a,{itemId:item.id});const before=structuredClone(db.plan_items[0]),f=(await mcp(a)).structuredContent.focus,call=args=>handleMcp({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'save_team_plan_item',arguments:args}},{user:a,session:{scope:'workboard:read workboard:write'}},store,null,planning,null);
assert(!(await call({id:f.id,expectedVersion:f.version,item:{...f.item,due_date:'2027-01-01'}})).result.isError);assert.deepEqual(db.plan_items[0],{...before,due_date:'2027-01-01',version:4});assert((await call({id:f.id,expectedVersion:f.version,item:f.item})).result.isError);
db.presence[0].seen_at=new Date(Date.now()-29*60e3).toISOString();assert.equal((await planning.focus(a)).focus.stale,false);
console.log('✓ 지금 보는 것: 본인만 읽기·API와 MCP가 같음·오래되면 표시·없는 항목 거절·마감만 바꿔도 다른 칸 유지');
