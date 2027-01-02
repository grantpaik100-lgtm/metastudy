// Every notification sent so far, newest first. "Sent" only means the phone's server took it.
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {nameTag} from './people.js';
import {moment} from './my-time.js';
const words={sent:'폰으로 보냄',no_device:'기기 없음',failed:'실패',missed:'제때 못 보냄'};
let box,context,data=null,seen='',timer=null;
const name=id=>data.members.find(m=>m.id===id)?.name||'이전 팀원',safe=url=>/^\/(\?[^#]*)?#[\w/%-]+$/.test(url||'')?url.replace(/^\/#/,'#'):'';
const row=i=>`<article><p class="log-top">${i.auto?'<b>자동</b>':`${nameTag(i.by,name(i.by))} 님이 보냄`}<time>${esc(moment(i.at))}</time></p>${i.title?`<h3>${esc(i.title)}</h3>`:''}<p>${esc(i.body||'')}</p><p class="log-to">${i.to.map(id=>`<span class="log-${i.result[id]||'none'}">${nameTag(id,name(id))} ${words[i.result[id]]||'결과 모름'}${i.answers?i.answers[id]?` · <b>답</b> ${esc(i.answers[id])}`:' · 아직 답 없음':''}</span>`).join('')}${safe(i.url)?`<a href="${esc(safe(i.url))}">열기</a>`:''}</p></article>`;
function draw(){const next=JSON.stringify(data);if(next===seen)return;seen=next;box.innerHTML=`<p class="plan-help">"폰으로 보냄"은 폰에 보냈다는 뜻이고, 실제로 봤다는 뜻은 아니에요. 자동 알림은 이 화면이 생긴 뒤부터 기록돼요. 한 사람에게만 간 자동 알림은 보낸 사람과 받은 사람에게만 보여요.</p>${data.items.map(row).join('')||'<p class="planning-empty">아직 보낸 알림이 없어요.</p>'}`;}
const load=async()=>{data=await teamApi('notify/log');draw();};
export function showLog(element,next){
 context=next;box??=Object.assign(document.createElement('div'),{className:'notify-log'});if(box.parentElement!==element){element.replaceChildren(box);load().catch(error=>context.status(error.message));}
 timer??=setInterval(()=>{if(context.visible()&&!document.hidden)load().catch(()=>{});},15000);
}
