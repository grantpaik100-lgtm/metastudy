// The order of the two lists on my page. Plain rules, no AI: the same facts always give the same order.
import {taskState} from './task-state.js';
import {numberPlan} from './plan-number.js';
const FAR='9999';
// What others wait for: nearest deadline first, then whatever has waited longest. Issues only need reading, so they come last.
export const sortAsks=list=>[...list].sort((a,b)=>(a.kind==='이슈')-(b.kind==='이슈')||(a.by||FAR).localeCompare(b.by||FAR)||(a.at||FAR).localeCompare(b.at||FAR));
export const isOpen=i=>!i.archived&&i.kind!=='event'&&!['done','cancelled'].includes(i.status);
const steps=n=>(n||FAR).split('-').map(Number),byNumber=(a,b)=>{const x=steps(a),y=steps(b);for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]??0)-(y[i]??0);if(d)return d;}return 0;};
// Pinned, then by deadline (late ones are the earliest), then no deadline. Ties: already started, then the step number. Handed-in work waits at the end.
export function sortWork({items,notes,order},person){
 const numbers=numberPlan(items,order),pins=order?.first||[],pin=i=>{const n=pins.indexOf(i.id);return n<0?pins.length:n;},due=i=>i.due_date?i.due_date+' '+(i.due_time||'99'):FAR;
 return items.filter(i=>isOpen(i)&&i.owner_id===person).map(i=>({i,waits:taskState(i,notes)==='review'})).sort((a,b)=>a.waits-b.waits||pin(a.i)-pin(b.i)||due(a.i).localeCompare(due(b.i))||(b.i.status==='doing')-(a.i.status==='doing')||byNumber(numbers.get(a.i.id),numbers.get(b.i.id))).map(x=>x.i);
}
