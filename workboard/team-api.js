import {apiFetch} from './transport.js';
// Remembers which version of an item this window saved, so only other people's changes are pointed out.
export const ownSaves=new Map();
export async function teamApi(path,body){if(path==='planning/save')ownSaves.set(body.id,body.expectedVersion+1);const response=await apiFetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),data=await response.json();if(!response.ok)throw new Error(data.message||'변경을 저장하지 못했어요.');return data;}
