// The same small sign on every copy and download button: it turns green for two seconds and a line shows at the bottom.
// The screens redraw themselves often, so the sign follows the button by what it does, not by the element.
const SHOW=2000,marks=new Map();let watcher=null,line=null,lineTimer=null;
const keyOf=b=>b.id?'#'+CSS.escape(b.id):'button'+Object.entries(b.dataset).filter(([k])=>k!=='marked').map(([k,v])=>`[data-${k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())}="${CSS.escape(v)}"]`).join('');
function paint(){for(const [key,m] of marks)for(const b of document.querySelectorAll(key))if(b.dataset.marked===undefined||b.textContent!==m.text){m.old.set(b,b.innerHTML);b.dataset.marked='';b.textContent=m.text;}}
function clear(key){const m=marks.get(key);marks.delete(key);for(const [b,html] of m?.old||[]){b.innerHTML=html;delete b.dataset.marked;}if(!marks.size){watcher?.disconnect();watcher=null;}}
export function sayBelow(text){
 line??=Object.assign(document.createElement('div'),{className:'done-line'});line.setAttribute('role','status');line.textContent=text;
 // An open window covers the page, so the line belongs inside it.
 ([...document.querySelectorAll('dialog[open]')].at(-1)||document.body).append(line);clearTimeout(lineTimer);lineTimer=setTimeout(()=>line.remove(),4000);
}
export function markDone(b,text,said){
 if(said)sayBelow(said);if(!b)return;const key=keyOf(b);if(key==='button')return;
 const before=marks.get(key);clearTimeout(before?.timer);if(before)before.text=text;else marks.set(key,{text,old:new Map()});paint();
 watcher??=new MutationObserver(paint);watcher.observe(document.body,{childList:true,subtree:true});marks.get(key).timer=setTimeout(()=>clear(key),SHOW);
}
export const copied=(b,said='복사했어요. 클로드에 붙여넣으세요.')=>markDone(b,'✓ 복사했어요',said);
export const received=(b,said='파일을 받았어요.')=>markDone(b,'✓ 받았어요',said);
