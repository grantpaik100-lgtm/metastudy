// The plan as numbered steps: 1, 1-1, 1-1-1. Used by the screen and by the server, so an AI and a person say the same number.
export const isStep=i=>['phase','goal'].includes(i.kind)||i.kind==='task'&&Boolean(i.parent_id);
// Steps keep the order they were made in unless someone moved them; `order` lists ids by parent ('' for the top).
export function children(items,order,parent=null){
 const ids=order?.[parent||'']||[],at=i=>{const n=ids.indexOf(i.id);return n<0?ids.length:n;};
 return items.filter(i=>!i.archived&&i.status!=='cancelled'&&(parent?i.parent_id===parent&&i.kind!=='event':i.kind==='phase')).map((i,n)=>({i,n})).sort((a,b)=>at(a.i)-at(b.i)||a.n-b.n).map(x=>x.i);
}
export function numberPlan(items,order){
 const all=new Map(),walk=(parent,before)=>children(items,order,parent).forEach((i,n)=>{const number=before+(n+1);all.set(i.id,number);walk(i.id,number+'-');});walk(null,'');return all;
}
// Samples say so in the first words of their memo: '예시 단계' is a made-up step, '예시 담당·마감' a real step with made-up owner and date.
export const isSample=i=>(i.notes||'').startsWith('예시');
export const isSampleStep=i=>(i.notes||'').startsWith('예시 단계');
// Made-up steps are never counted. Counted from the smallest steps up. A step that was not divided counts as itself.
export function progress(items,order,item){
 const below=children(items,order,item.id).filter(i=>!isSampleStep(i));if(!below.length)return {done:Number(item.status==='done'),total:1,started:item.status!=='todo'};
 return below.map(i=>progress(items,order,i)).reduce((a,b)=>({done:a.done+b.done,total:a.total+b.total,started:a.started||b.started}),{done:0,total:0,started:false});
}
export const stepState=p=>p.done===p.total?'done':p.started?'doing':'todo';
