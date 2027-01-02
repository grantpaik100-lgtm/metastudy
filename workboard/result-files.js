// The file handed in with a finished task. Pictures show in place; everything else is only downloaded, never opened inside the workspace.
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
const MAX=10*1024*1024,pictures=['image/png','image/jpeg','image/gif','image/webp'],links=new Map();
export const isPicture=f=>pictures.includes(f.mime);
const size=n=>n<1024*1024?`${Math.max(1,Math.round(n/1024))}KB`:`${(n/1024/1024).toFixed(1)}MB`;
export const fileView=f=>f?`<div class="result-file">${isPicture(f)?`<button type="button" class="result-picture" data-file="${f.id}" aria-label="${esc(f.name)} 내려받기"><img data-picture="${f.id}" alt="${esc(f.name)}"></button>`:''}<button type="button" class="result-download" data-file="${f.id}">↓ ${esc(f.name)} <span>${size(f.size)}</span></button></div>`:'';
export const resultsView=notes=>{const list=notes.filter(n=>n.kind==='result');return list.length?`<section class="step-results"><h4>결과</h4>${list.map(n=>`<div><p>${esc(n.body)} <span>${esc(n.author)}</span></p>${fileView(n.file)}${n.document?`<details><summary>글로 된 결과 보기</summary><p>${esc(n.document)}</p></details>`:''}${n.url?`<a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">링크 열기 ↗</a>`:''}</div>`).join('')}</section>`:'';};
// Links to a private file last five minutes, so they are asked for when needed.
async function linkOf(id){const old=links.get(id);if(old&&Date.now()-old.at<240000)return old;const got={...await teamApi('meetings/download?id='+id),at:Date.now()};links.set(id,got);return got;}
export const pictureLink=async id=>(await linkOf(id)).url;
export function showPictures(root){for(const img of root.querySelectorAll('img[data-picture]:not([src])'))linkOf(img.dataset.picture).then(l=>{img.src=l.url;}).catch(()=>{img.closest('.result-picture')?.remove();});}
export async function downloadFile(id){const l=await linkOf(id),url=new URL(l.url);url.searchParams.set('download',l.name);const a=document.createElement('a');a.href=url.href;a.download=l.name;a.rel='noopener';document.body.append(a);a.click();a.remove();}
export async function fileBytes(id){const r=await fetch((await linkOf(id)).url);if(!r.ok)throw new Error('파일을 가져오지 못했어요. 다시 눌러주세요.');return new Uint8Array(await r.arrayBuffer());}
// The file takes the id of the note it belongs to.
export async function uploadFile(id,file){
 if(file.size>MAX)throw new Error('파일은 10MB 이하로 넣어주세요.');if(!file.size)throw new Error('빈 파일이에요. 다른 파일을 골라주세요.');
 const mime=/^[\w.+-]+\/[\w.+-]+$/.test(file.type)?file.type:'application/octet-stream',made=await teamApi('meetings/file-prepare',{id,name:file.name.slice(-180),mime,size:file.size}),sent=await fetch(made.url,{method:'PUT',headers:{'Content-Type':mime},body:file});
 if(!sent.ok)throw new Error('파일을 올리지 못했어요. 다시 시도해주세요.');await teamApi('meetings/file-complete',{id});
}
