import {apiFetch} from './transport.js';
export async function teamApi(path,body){const response=await apiFetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),data=await response.json();if(!response.ok)throw new Error(data.message||'변경을 저장하지 못했어요.');return data;}
