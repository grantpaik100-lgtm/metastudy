// Collects what belongs to a task before the button is pressed: the talk on it, results it builds on, and the words inside readable files.
import {teamApi} from './team-api.js';
import {askAbout,related,isMaterial} from './bundle.js';
import {numberPlan} from './plan-number.js';
import {fileBytes} from './result-files.js';
import {saveBlob,zip} from './meeting-storage.js';
const threads=new Map(),texts=new Map(),listeners=new Set();
export const onPack=run=>listeners.add(run);
const tell=()=>{for(const run of listeners)run();};
// Files small enough to be read as words go into the text itself; the rest are handed over as files.
const readable=f=>f.size<=200000&&/\.(md|txt|csv|tsv|json)$/i.test(f.name);
export function threadOf(item,notes){
 if(!item)return [];const key=item.id+':'+notes.filter(n=>n.item_id===item.id).length;
 if(!threads.has(key)){threads.set(key,[]);if(!key.endsWith(':0'))teamApi('planning/notes?item='+item.id).then(d=>{threads.set(key,d.notes);tell();}).catch(()=>threads.delete(key));}
 return threads.get(key);
}
export function packOf(item,{items,order,notes}){
 const thread=threadOf(item,notes),before=related(item,{items,order}).filter(i=>notes.some(n=>n.item_id===i.id&&n.kind==='result')).map(i=>({item:i,notes:threadOf(i,notes).filter(n=>n.kind==='result').slice(-1)})).filter(b=>b.notes.length),files=[...thread,...before.flatMap(b=>b.notes)].map(n=>n.file).filter(Boolean);
 for(const f of files)if(readable(f)&&!texts.has(f.id)){texts.set(f.id,null);fileBytes(f.id).then(b=>texts.set(f.id,new TextDecoder().decode(b))).catch(()=>texts.delete(f.id));}
 return {items,order,thread,before,texts,files,materials:thread.filter(isMaterial)};
}
// Pictures, PDFs and the like cannot go into copied text, so a task that has them is handed over as one zip instead.
export const attached=pack=>pack.files.filter(f=>!readable(f));
const safe=name=>name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g,'_').trim();
export const packName=(item,pack)=>safe(`${numberPlan(pack.items,pack.order).get(item.id)||''} ${item.title}`).replace(/^\.+/,'').slice(0,80).trim()||'할 일';
// One zip: the prompt first, then every file it speaks of under the same name.
export async function savePack(item,pack){
 const files=attached(pack),words=pack.files.filter(readable),used=new Set(['프롬프트.md']),names=new Map();
 for(const f of files){const plain=safe(f.name);let name=plain;for(let i=2;used.has(name);i++)name=`${i}-${plain}`;used.add(name);names.set(f.id,name);}
 const [bytes]=await Promise.all([Promise.all(files.map(f=>fileBytes(f.id))),Promise.all(words.map(async f=>texts.set(f.id,new TextDecoder().decode(await fileBytes(f.id)))))]);
 const notes=[...pack.thread,...pack.before.flatMap(b=>b.notes)],use=f=>notes.find(n=>n.file?.id===f.id).body.replace(/^자료: /,'').replace(/\s+/g,' ').slice(0,200);
 const text=`함께 든 파일: ${files.map(f=>`${names.get(f.id)} (${use(f)})`).join(', ')}\n\n${askAbout(item,{...pack,names})}`;
 saveBlob(zip([{name:'프롬프트.md',bytes:new TextEncoder().encode(text)},...files.map((f,i)=>({name:names.get(f.id),bytes:bytes[i]}))]),packName(item,pack)+'.zip');
}
