// The one thing I last picked, on any screen. Saved per person so my own AI can be told "this one".
import {teamApi} from './team-api.js';
let id=null,loaded=null;const listeners=new Set();
export const picked=()=>id;
export const onPick=run=>listeners.add(run);
export async function pick(next){id=next;for(const run of listeners)run();await teamApi('planning/focus',{itemId:next});}
export const loadPick=()=>loaded??=teamApi('planning/focus').then(data=>{if(!id&&data.focus){id=data.focus.id;for(const run of listeners)run();}}).catch(()=>{});
