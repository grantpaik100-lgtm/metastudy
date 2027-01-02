// Tells the server what is really on this screen: how far the chat was read and which requests were looked at.
// Everything goes through one line, because all of it is kept in one row per person.
import {teamApi} from './team-api.js';
import {identity} from './transport.js';
const told=new Set(),read={};let line=Promise.resolve(),timer=null,ids=[];
const put=body=>{const done=line.then(()=>teamApi('meetings/seen',body));line=done.catch(()=>{});return done;};
export function saw(list){
 if(!identity||document.hidden)return;for(const id of list)if(!told.has(id)){told.add(id);ids.push(id);}
 if(ids.length)timer??=setTimeout(()=>{timer=null;const now=ids.splice(0,50);put({ids:now}).catch(()=>now.forEach(id=>told.delete(id)));if(ids.length)saw([]);},400);
}
export function sawChat(channel,at){if(!identity||document.hidden||read[channel]&&Date.parse(at)<=Date.parse(read[channel]))return;const old=read[channel];read[channel]=at;put({channel,at}).catch(()=>{if(read[channel]===at)read[channel]=old;});}
export const putAway=list=>put({ack:list});
